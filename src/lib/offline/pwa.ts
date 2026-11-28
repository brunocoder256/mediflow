"use client";

const SW_URL = "/sw.js";
const BACKGROUND_SYNC_TAG = "mediflow-sync";
const PAGES_CACHE_NAME = "mediflow-pages";

const APP_SHELL_ROUTES = [
  "/dashboard",
  "/pos",
  "/inventory",
  "/products",
  "/sales",
  "/purchases",
  "/suppliers",
  "/customers",
  "/returns",
  "/expenses",
  "/cash",
  "/cashier",
  "/transfers",
  "/stock-counts",
  "/reports",
  "/audit",
  "/settings",
  "/users",
  "/sync",
  "/help",
];

const DYNAMIC_CACHE_NAMES = [
  PAGES_CACHE_NAME,
  "mediflow-api",
  "mediflow-static",
  "mediflow-assets",
  "pages",
  "pages-rsc",
  "pages-rsc-prefetch",
  "apis",
  "next-data",
  "others",
  "cross-origin",
];

export interface PwaUpdateHandlers {
  onUpdateAvailable?: () => void;
}

export interface PwaStorageStatus {
  supported: boolean;
  persisted: boolean;
  usage: number;
  quota: number;
}

let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let activeRegistration: ServiceWorkerRegistration | null = null;
const updateHandlers = new Set<() => void>();

function notifyUpdateHandlers(): void {
  for (const handler of updateHandlers) handler();
}

export function registerServiceWorker(handlers: PwaUpdateHandlers = {}): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return Promise.resolve(null);
  }

  if (handlers.onUpdateAvailable) {
    updateHandlers.add(handlers.onUpdateAvailable);
    if (activeRegistration?.waiting) handlers.onUpdateAvailable();
  }
  if (registrationPromise) return registrationPromise;

  registrationPromise = navigator.serviceWorker.register(SW_URL, { scope: "/" }).then((registration) => {
    activeRegistration = registration;

    if (registration.waiting) notifyUpdateHandlers();
    registration.addEventListener("updatefound", () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener("statechange", () => {
        if (installing.state === "installed" && navigator.serviceWorker.controller) notifyUpdateHandlers();
      });
    });

    return registration;
  }).catch(() => null);

  return registrationPromise;
}

export async function activatePwaUpdate(): Promise<void> {
  const registration = await registrationPromise;
  if (!registration?.waiting) return;
  registration.waiting.postMessage({ type: "MEDIFLOW_SKIP_WAITING" });
}

export async function requestBackgroundSync(): Promise<boolean> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return false;
  try {
    const registration = registrationPromise ? await registrationPromise : await navigator.serviceWorker.ready;
    const sync = (registration as (ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } }) | null)?.sync;
    if (!sync?.register) return false;
    await sync.register(BACKGROUND_SYNC_TAG);
    return true;
  } catch {
    return false;
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
  try {
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function getPwaStorageStatus(): Promise<PwaStorageStatus> {
  const fallback: PwaStorageStatus = { supported: false, persisted: false, usage: 0, quota: 0 };
  if (typeof navigator === "undefined" || !navigator.storage) return fallback;
  try {
    const estimate = await navigator.storage.estimate();
    return {
      supported: true,
      persisted: navigator.storage.persisted ? await navigator.storage.persisted() : false,
      usage: estimate.usage ?? 0,
      quota: estimate.quota ?? 0,
    };
  } catch {
    return fallback;
  }
}

async function mapWithConcurrency<T>(items: string[], limit: number, task: (item: string) => Promise<T>): Promise<void> {
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        await task(items[index]);
      }
    }),
  );
}

export async function warmAppShell(): Promise<number> {
  if (typeof window === "undefined" || !navigator.onLine || !("caches" in window)) return 0;
  let stored = 0;

  await mapWithConcurrency(APP_SHELL_ROUTES, 4, async (route) => {
    try {
      const response = await fetch(route, {
        credentials: "same-origin",
        cache: "reload",
        headers: { Accept: "text/html" },
      });
      if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) return;
      const cache = await caches.open(PAGES_CACHE_NAME);
      await cache.put(route, response.clone());
      stored += 1;
    } catch {
    }
  });

  return stored;
}

export async function clearPwaPageCaches(): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window)) return;
  await Promise.all(DYNAMIC_CACHE_NAMES.map((name) => caches.delete(name).catch(() => false)));
}
