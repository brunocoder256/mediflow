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
    matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/api/"),
    handler: new NetworkOnly(),
  },
  {
    matcher: ({ url }) => url.hostname.includes("supabase"),
    handler: new NetworkOnly(),
  },
  {
    // RSC payloads may contain authenticated server-rendered data. Never reuse
    // them across account transitions; offline reads come from account-scoped
    // application caches after identity is established.
    matcher: ({ request, sameOrigin, url }) =>
      sameOrigin &&
      request.method === "GET" &&
      (request.headers.get("RSC") === "1" ||
        request.headers.get("Next-Router-Prefetch") === "1" ||
        url.searchParams.has("_rsc")),
    handler: new NetworkOnly(),
  },
  {
    matcher: ({ request, sameOrigin, url }) => {
      if (!sameOrigin || request.mode !== "navigate") return false;
      const path = url.pathname;
      const publicPaths = [
        "/", "/auth/", "/features", "/pricing", "/about", "/contact",
        "/demo", "/terms", "/privacy", "/docs", "/offline.html",
      ];
      const isPublic = path === "/" || publicPaths.slice(1).some((publicPath) =>
        publicPath.endsWith("/") ? path.startsWith(publicPath) : path === publicPath || path.startsWith(`${publicPath}/`),
      );
      return !isPublic;
    },
    handler: new NetworkOnly(),
  },
  {
    matcher: ({ request, sameOrigin, url }) =>
      sameOrigin &&
      request.mode === "navigate" &&
      (url.pathname === "/" || url.pathname.startsWith("/auth/") ||
        ["/features", "/pricing", "/about", "/contact", "/demo", "/terms", "/privacy", "/docs", "/offline.html"]
          .some((path) => url.pathname === path || url.pathname.startsWith(`${path}/`))),
    handler: new StaleWhileRevalidate({
      cacheName: "mediflow-pages",
      plugins: [new ExpirationPlugin({ maxEntries: 64, maxAgeSeconds: 30 * DAY })],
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
  precacheOptions: {
    // Allow the precached login shell to answer offline navigations that carry
    // a post-login redirect target (e.g. /auth/login?redirect=/pos).
    ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^redirect$/],
  },
  // Activate new service workers immediately so a stale worker (for example one
  // deployed before push support existed) can never swallow push events.
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching,
  // Navigations are normally answered from the mediflow-pages cache by the
  // StaleWhileRevalidate route above. When a page was never cached, serving this
  // precached shell avoids the browser's raw "This site can't be reached"
  // ERR_FAILED screen and keeps the user inside MediFlow IQ.
  fallbacks: {
    entries: [
      {
        url: "/offline.html",
        matcher: ({ request }) =>
          request.mode === "navigate" || request.destination === "document",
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
  const options: NotificationOptions & { renotify?: boolean } = {
    body: message.body ?? "You have a new alert.",
    icon: "/icon-192.png",
    badge: "/icon-32.png",
    // Reuse one notification per alert type, but always re-alert when a new
    // one replaces it instead of silently updating in the background.
    tag: `mediflow-${message.type ?? "alert"}`,
    renotify: true,
    data: { url },
  };
  event.waitUntil(self.registration.showNotification(message.title ?? "MediFlow IQ", options));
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
