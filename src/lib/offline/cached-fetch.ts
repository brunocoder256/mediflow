"use client";

import { db, type DataCacheEntry } from "./db";
import { getSyncOrgId } from "./identity";
import { isServerReachable } from "./connectivity";

const KNOWN_GET_METHOD = "GET";
const STALE_WHILE_REVALIDATE_MS = 2_500;

export interface CachedFetchOptions {
  forceNetwork?: boolean;
  staleWhileRevalidateMs?: number;
}

function normalizeUrl(input: string): string {
  return input;
}

function getCacheScope(): string {
  return getSyncOrgId() ?? "anonymous";
}

function isCurrentScope(entry: DataCacheEntry): boolean {
  return entry.scope == null || entry.scope === getCacheScope();
}

async function readCache<T>(url: string): Promise<T | undefined> {
  try {
    const scope = getCacheScope();
    const exact = await db.dataCache.where("url").equals(url).first();
    if (exact && (exact.scope == null || exact.scope === scope)) {
      return exact.payload as T;
    }

    const prefix = url.split("?")[0];
    const candidates = await db.dataCache.where("url").startsWith(prefix).toArray();
    const match = candidates
      .filter((entry) => (entry.scope == null || entry.scope === scope) && entry.payload !== undefined)
      .sort((a, b) => new Date(b.cached_at).getTime() - new Date(a.cached_at).getTime())[0];
    return match ? (match.payload as T) : undefined;
  } catch {
    return undefined;
  }
}

async function writeCache(url: string, payload: unknown): Promise<void> {
  try {
    const scope = getCacheScope();
    const rows = await db.dataCache.where("url").equals(url).toArray();
    const existing = rows.find((row) => row.scope == null || row.scope === scope);
    const entry: DataCacheEntry = {
      id: existing?.id ?? crypto.randomUUID(),
      url,
      payload,
      cached_at: new Date().toISOString(),
      scope,
    };
    await db.dataCache.put(entry);
  } catch {
  }
}

async function raceWithStale<T>(network: Promise<T>, cached: T, delayMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fresh = network.then(
    (value) => ({ source: "network" as const, value }),
    (error) => ({ source: "error" as const, error }),
  );
  const stale = new Promise<{ source: "stale"; value: T }>((resolve) => {
    timer = setTimeout(() => resolve({ source: "stale", value: cached }), delayMs);
  });

  const result = await Promise.race([fresh, stale]);
  if (timer) clearTimeout(timer);

  if (result.source === "stale") {
    void fresh.catch(() => {});
    return result.value;
  }
  if (result.source === "error") throw result.error;
  return result.value;
}

export async function cachedFetch<T = unknown>(
  input: string,
  init?: RequestInit,
  options: CachedFetchOptions = {},
): Promise<T> {
  const url = normalizeUrl(input);
  const isGet = !init || (init.method ?? KNOWN_GET_METHOD).toUpperCase() === KNOWN_GET_METHOD;

  if (!isGet) {
    const response = await fetch(url, init);
    if (!response.ok) throw new Error(`Request failed: ${response.status}`);
    return (await response.json()) as T;
  }

  const cached = await readCache<T>(url);
  if (!isServerReachable()) {
    if (cached !== undefined) return cached;
    throw new Error("Offline and no cached copy available");
  }

  const network = (async () => {
    const response = await fetch(url, init);
    if (!response.ok) throw new Error(`Request failed: ${response.status}`);
    const data = (await response.json()) as T;
    await writeCache(url, data);
    return data;
  })();

  try {
    if (cached !== undefined && !options.forceNetwork) {
      const delay = options.staleWhileRevalidateMs ?? STALE_WHILE_REVALIDATE_MS;
      if (delay > 0) return await raceWithStale(network, cached, delay);
    }
    return await network;
  } catch (error) {
    if (cached !== undefined) return cached;
    throw error;
  }
}

export async function readCached<T = unknown>(url: string): Promise<T | undefined> {
  return readCache<T>(normalizeUrl(url));
}

export async function invalidateCache(urlPrefix: string): Promise<void> {
  try {
    const rows = await db.dataCache.toArray();
    const toDelete = rows.filter(
      (entry) => entry.url.startsWith(urlPrefix) && isCurrentScope(entry),
    );
    await db.dataCache.bulkDelete(toDelete.map((entry) => entry.id));
  } catch {
  }
}
