import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import withSerwistInit from "@serwist/next";
import type { NextConfig } from "next";

const revision = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).stdout?.trim() || randomUUID();
// Dynamic routes are re-fetched on every build so the precached offline shell
// can never drift from the deployed login page. Static assets use the stable
// git revision above to avoid needless re-downloads.
const pageRevision = `${revision}:${randomUUID()}`;

const withSerwist = withSerwistInit({
  swSrc: "src/sw.ts",
  swDest: "public/sw.js",
  register: false,
  reloadOnOnline: false,
  cacheOnNavigation: true,
  additionalPrecacheEntries: [
    { url: "/manifest.json", revision },
    { url: "/icon-32.png", revision },
    { url: "/icon-192.png", revision },
    { url: "/icon-512.png", revision },
    // Guarantees the app can always be opened offline even before the runtime
    // shell warmer has run (fresh install, cleared storage, after logout).
    { url: "/offline.html", revision: pageRevision },
    { url: "/auth/login", revision: pageRevision },
    { url: "/", revision: pageRevision },
  ],
  exclude: [/\.map$/, /^manifest.*\.js$/],
});

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-XSS-Protection", value: "1; mode=block" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), notifications=(*)" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
];

const nextConfig: NextConfig = {
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: false },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
  headers: async () => [
    {
      source: "/(.*)",
      headers: securityHeaders,
    },
    {
      source: "/api/(.*)",
      headers: [
        ...securityHeaders,
        { key: "Cache-Control", value: "no-store, no-cache, must-revalidate" },
        { key: "Pragma", value: "no-cache" },
      ],
    },
    {
      source: "/sw.js",
      headers: [
        { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
        { key: "Service-Worker-Allowed", value: "/" },
      ],
    },
  ],
};

export default withSerwist(nextConfig);

initOpenNextCloudflareForDev();
