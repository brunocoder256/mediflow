"use client";

import { cachedFetch } from "./cached-fetch";
import { refreshConnectivity } from "./connectivity";
import {
  getIdentityScope,
  getSessionGeneration,
  isIdentityCurrent,
} from "./identity";

const BOOTSTRAP_TTL_MS = 6 * 60 * 60 * 1000;
const CONCURRENCY = 4;

const ENDPOINTS = [
  "/api/me",
  "/api/settings",
  "/api/branches",
  "/api/permissions",
  "/api/preferences",
  "/api/trial",
  "/api/dashboard",
  "/api/products",
  "/api/categories",
  "/api/inventory",
  "/api/sales",
  "/api/purchases",
  "/api/suppliers",
  "/api/returns",
  "/api/purchase-returns",
  "/api/expenses",
  "/api/customers",
  "/api/cash",
  "/api/cash/registers",
  "/api/cash/sessions?current=true",
  "/api/disposals",
  "/api/transfers",
  "/api/stock-counts",
  "/api/stock-movements?perPage=200",
  "/api/supplier-payments",
  "/api/reports",
  "/api/audit",
  "/api/notifications",
];

function markerKey(scope: string): string {
  return `mediflow_offline_bootstrap_${encodeURIComponent(scope)}`;
}

async function mapWithConcurrency<T>(items: string[], limit: number, task: (item: string) => Promise<T>): Promise<T[]> {
  const results: T[] = new Array(items.length);
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await task(items[index]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

export async function bootstrapOfflineData(force = false): Promise<number> {
  if (typeof window === "undefined" || !navigator.onLine) return 0;
  const scope = getIdentityScope();
  if (!scope) return 0;
  const generation = getSessionGeneration();
  if (!(await refreshConnectivity())) return 0;

  if (!isIdentityCurrent(scope, generation)) return 0;
  const key = markerKey(scope);
  const last = Number(localStorage.getItem(key) ?? 0);
  if (!force && last > 0 && Date.now() - last < BOOTSTRAP_TTL_MS) return 0;

  const results = await mapWithConcurrency(ENDPOINTS, CONCURRENCY, async (url) => {
    try {
      await cachedFetch(url, undefined, { forceNetwork: true, staleWhileRevalidateMs: 0 });
      return true;
    } catch {
      return false;
    }
  });

  if (!isIdentityCurrent(scope, generation)) return 0;
  const stored = results.filter(Boolean).length;
  if (stored > 0) localStorage.setItem(key, String(Date.now()));
  return stored;
}
