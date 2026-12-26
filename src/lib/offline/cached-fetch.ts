"use client";

import { db, type DataCacheEntry } from "./db";
import {
  fetchForSession,
  getActiveIdentityMode,
  getIdentityScope,
  getSessionGeneration,
  isIdentityCurrent,
  type SessionIdentity,
} from "./identity";
import { isServerReachable } from "./connectivity";

const KNOWN_GET_METHOD = "GET";
const STALE_WHILE_REVALIDATE_MS = 2_500;

export interface CachedFetchOptions {
  forceNetwork?: boolean;
  staleWhileRevalidateMs?: number;
}

function currentSession(): { scope: string; generation: number } {
  const scope = getIdentityScope();
  if (!scope) throw new Error("Cannot access private cached data before account identity is established.");
  return { scope, generation: getSessionGeneration() };
}

export function isCacheScopeCurrent(scope: string | null | undefined): boolean {
  return !!scope && scope === getIdentityScope();
}

async function readCache<T>(url: string, scope: string, generation: number): Promise<T | undefined> {
  try {
    const exactRows = await db.dataCache.where("url").equals(url).toArray();
    const exact = exactRows.find((entry) => entry.scope === scope);
    if (!isIdentityCurrent(scope, generation)) return undefined;
    if (exact) return exact.payload as T;

    // Only fall back to a prefix match for bare endpoints (no query). Query URLs
    // (e.g. ?id=...) must not reuse a different query's cached payload.
    if (url.includes("?")) return undefined;

    const prefix = url.split("?")[0];
    const candidates = await db.dataCache.where("url").startsWith(prefix).toArray();
    if (!isIdentityCurrent(scope, generation)) return undefined;
    const match = candidates
      .filter((entry) => entry.scope === scope && entry.payload !== undefined && !entry.url.includes("?"))
      .sort((a, b) => new Date(b.cached_at).getTime() - new Date(a.cached_at).getTime())[0];
    return match ? (match.payload as T) : undefined;
  } catch {
    return undefined;
  }
}

async function writeCache(
  url: string,
  payload: unknown,
  scope: string,
  generation: number,
): Promise<void> {
  if (!isIdentityCurrent(scope, generation)) return;
  const rows = await db.dataCache.where("url").equals(url).toArray();
  if (!isIdentityCurrent(scope, generation)) return;
  const existing = rows.find((row) => row.scope === scope);
  const entry: DataCacheEntry = {
    id: existing?.id ?? crypto.randomUUID(),
    url,
    payload,
    cached_at: new Date().toISOString(),
    scope,
  };
  await db.dataCache.put(entry);
}

async function raceWithStale<T>(
  network: Promise<T>,
  cached: T,
  delayMs: number,
  scope: string,
  generation: number,
): Promise<T> {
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
  if (!isIdentityCurrent(scope, generation)) throw new Error("Account changed while loading private data.");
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
  const url = input;
  const { scope, generation } = currentSession();
  const isGet = !init || (init.method ?? KNOWN_GET_METHOD).toUpperCase() === KNOWN_GET_METHOD;
  const offlineIdentity = getActiveIdentityMode() === "offline";

  if (!isGet) {
    if (offlineIdentity) throw new Error("A server-verified session is required before saving account data.");
    const response = await fetchForSession(url, init, generation);
    if (!response.ok) throw new Error(`Request failed: ${response.status}`);
    const data = await response.json() as T;
    if (!isIdentityCurrent(scope, generation)) throw new Error("Account changed while saving private data.");
    return data;
  }

  const cached = await readCache<T>(url, scope, generation);
  if (!isIdentityCurrent(scope, generation)) throw new Error("Account changed while loading private data.");
  if (offlineIdentity) {
    if (cached !== undefined) return cached;
    throw new Error("Offline account-scoped cached copy is not available.");
  }

  const network = (async () => {
    const response = await fetchForSession(url, { ...init, cache: "no-store" }, generation);
    if (!response.ok) throw new Error(`Request failed: ${response.status}`);
    const data = await response.json() as T;
    if (!isIdentityCurrent(scope, generation)) throw new Error("Account changed while loading private data.");
    await writeCache(url, data, scope, generation);
    return data;
  })();

  // When the connectivity probe says "unreachable", still attempt the network for
  // explicit force-refresh requests (avoids false negatives pinning stale cache),
  // but fall back to cache on failure.
  if (!isServerReachable()) {
    if (options.forceNetwork) {
      try {
        return await network;
      } catch (error) {
        if (!isIdentityCurrent(scope, generation)) throw new Error("Account changed while loading private data.");
        if (cached !== undefined) return cached;
        throw error;
      }
    }
    if (cached !== undefined) return cached;
    throw new Error("Offline and no account-scoped cached copy is available.");
  }

  try {
    if (cached !== undefined && !options.forceNetwork) {
      const delay = options.staleWhileRevalidateMs ?? STALE_WHILE_REVALIDATE_MS;
      if (delay > 0) return await raceWithStale(network, cached, delay, scope, generation);
    }
    return await network;
  } catch (error) {
    if (!isIdentityCurrent(scope, generation)) throw new Error("Account changed while loading private data.");
    if (cached !== undefined) return cached;
    throw error;
  }
}

export async function readCached<T = unknown>(url: string): Promise<T | undefined> {
  const { scope, generation } = currentSession();
  return readCache<T>(url, scope, generation);
}

export async function invalidateCache(urlPrefix: string): Promise<void> {
  const { scope } = currentSession();
  try {
    const rows = await db.dataCache.toArray();
    const toDelete = rows.filter((entry) => entry.url.startsWith(urlPrefix) && entry.scope === scope);
    await db.dataCache.bulkDelete(toDelete.map((entry) => entry.id));
  } catch {
    // Cache invalidation is best-effort; the next fetch remains scope-checked.
  }
}

export async function filterRowsByCurrentOwner<T extends { operation_id?: string | null }>(
  rows: T[],
  identity?: SessionIdentity | null,
): Promise<T[]> {
  const owner = identity ?? undefined;
  if (!owner || !getIdentityScope(owner)) return [];
  const scope = getIdentityScope(owner);
  const generation = getSessionGeneration();
  const operationIds = [...new Set(rows.map((row) => row.operation_id).filter((id): id is string => !!id))];
  if (!operationIds.length) return [];
  const queueEntries = await db.syncQueue.where("operation_id").anyOf(operationIds).toArray();
  if (!isIdentityCurrent(scope, generation)) return [];
  const allowed = new Set(
    queueEntries
      .filter((entry) =>
        entry.organization_id === owner.organization_id &&
        entry.user_id === owner.user_id &&
        (entry.status === "pending" || entry.status === "failed" || entry.status === "processing"),
      )
      .map((entry) => entry.operation_id),
  );
  return rows.filter((row) => !!row.operation_id && allowed.has(row.operation_id));
}
