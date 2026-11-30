/// <reference lib="webworker" />

import {
  CacheFirst,
  ExpirationPlugin,
  NetworkFirst,
  NetworkOnly,
  Serwist,
  StaleWhileRevalidate,
} from "serwist";
import type { PrecacheEntry, RuntimeCaching, SerwistGlobalConfig } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope & typeof globalThis;

const DAY = 24 * 60 * 60;

const runtimeCaching: RuntimeCaching[] = [
  {
    matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname === "/api/health",
    handler: new NetworkOnly(),
  },
  {
    matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/api/auth/"),
    handler: new NetworkOnly(),
  },
  {
    matcher: ({ url }) => url.hostname.includes("supabase"),
    handler: new NetworkOnly(),
  },
  {
    matcher: ({ request, sameOrigin, url }) =>
      sameOrigin && request.mode === "navigate" && !url.pathname.startsWith("/api/") && !url.pathname.startsWith("/auth/signup"),
    handler: new StaleWhileRevalidate({
      cacheName: "mediflow-pages",
      plugins: [new ExpirationPlugin({ maxEntries: 64, maxAgeSeconds: 30 * DAY })],
    }),
  },
  {
    matcher: ({ request, url, sameOrigin }) =>
      sameOrigin && request.method === "GET" && url.pathname.startsWith("/api/"),
    handler: new NetworkFirst({
      cacheName: "mediflow-api",
      networkTimeoutSeconds: 8,
      plugins: [new ExpirationPlugin({ maxEntries: 128, maxAgeSeconds: 7 * DAY })],
    }),
  },
  {
    matcher: ({ url, sameOrigin }) =>
      sameOrigin && url.pathname.startsWith("/_next/static/") && /\.(js|css|woff2?|png|svg|webp|ico)$/i.test(url.pathname),
    handler: new CacheFirst({
      cacheName: "mediflow-static",
      plugins: [new ExpirationPlugin({ maxEntries: 128, maxAgeSeconds: 30 * DAY })],
    }),
  },
  {
    matcher: ({ url }) => /\.(?:js|css|json|xml|csv|woff2?|ttf|otf|eot|png|jpg|jpeg|gif|svg|webp|ico)$/i.test(url.pathname),
    handler: new StaleWhileRevalidate({
      cacheName: "mediflow-assets",
      plugins: [new ExpirationPlugin({ maxEntries: 128, maxAgeSeconds: 30 * DAY })],
    }),
  },
];

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: false,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching,
  fallbacks: {
    entries: [
      {
        url: "/offline.html",
        matcher({ request }) {
          return request.destination === "document";
        },
      },
    ],
  },
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "MEDIFLOW_SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("sync", (event) => {
  if (event.tag !== "mediflow-sync") return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      if (clients.length > 0) {
        clients.forEach((client) => client.postMessage({ type: "mediflow:flush" }));
        return;
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow("/dashboard");
      }
    }),
  );
});

type PushMessage = { title?: string; body?: string; type?: string; url?: string };

self.addEventListener("push", (event) => {
  let message: PushMessage = {};
  if (event.data) {
    try {
      message = event.data.json() as PushMessage;
    } catch {
      message = { body: event.data.text() };
    }
  }
  const url = message.url ?? "/dashboard";
  event.waitUntil(
    self.registration.showNotification(message.title ?? "MediFlow IQ", {
      body: message.body ?? "You have a new alert.",
      icon: "/icon-192.png",
      badge: "/icon-32.png",
      tag: `mediflow-${message.type ?? "alert"}`,
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data as { url?: string } | undefined;
  const target = new URL(data?.url ?? "/dashboard", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
      const client = (clients as WindowClient[]).find((c) => c.url.startsWith(self.location.origin));
      if (client) {
        await client.focus();
        await client.navigate(target);
        return;
      }
      if (self.clients.openWindow) await self.clients.openWindow(target);
    }),
  );
});

serwist.addEventListeners();
