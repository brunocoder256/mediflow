"use client";

const PROBE_URL = "/api/health";
const PROBE_INTERVAL_MS = 15_000;
const PROBE_TIMEOUT_MS = 8_000;
const DISCONNECT_THRESHOLD = 3;
const RECONNECTED_NOTICE_MS = 3_000;

export interface ConnectivitySnapshot {
  isOnline: boolean;
  wasOffline: boolean;
  lastCheckedAt: number | null;
}

let snapshot: ConnectivitySnapshot = {
  isOnline: typeof navigator === "undefined" ? true : navigator.onLine,
  wasOffline: false,
  lastCheckedAt: null,
};

const listeners = new Set<(value: ConnectivitySnapshot) => void>();
let started = false;
let failures = 0;
let probeInFlight: Promise<boolean> | null = null;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

function emit(): void {
  for (const listener of listeners) listener(snapshot);
}

function markOffline(): void {
  if (noticeTimer) {
    clearTimeout(noticeTimer);
    noticeTimer = null;
  }
  snapshot = { ...snapshot, isOnline: false, wasOffline: false, lastCheckedAt: Date.now() };
  emit();
}

function markOnline(): void {
  failures = 0;
  snapshot = { ...snapshot, isOnline: true, wasOffline: true, lastCheckedAt: Date.now() };
  emit();
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    snapshot = { ...snapshot, wasOffline: false };
    noticeTimer = null;
    emit();
  }, RECONNECTED_NOTICE_MS);
}

async function probe(): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    markOffline();
    return false;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(PROBE_URL, {
      cache: "no-store",
      signal: controller.signal,
      headers: { "x-mediflow-probe": "1" },
    });
    if (response.ok) {
      markOnline();
      return true;
    }
  } catch {
  } finally {
    clearTimeout(timer);
  }

  failures += 1;
  if (failures >= DISCONNECT_THRESHOLD) markOffline();
  return false;
}

export function getConnectivitySnapshot(): ConnectivitySnapshot {
  return snapshot;
}

export function isServerReachable(): boolean {
  return snapshot.isOnline;
}

export function subscribeConnectivity(listener: (value: ConnectivitySnapshot) => void): () => void {
  listeners.add(listener);
  startConnectivityMonitor();
  listener(snapshot);
  return () => listeners.delete(listener);
}

export function refreshConnectivity(): Promise<boolean> {
  if (probeInFlight) return probeInFlight;
  probeInFlight = probe().finally(() => {
    probeInFlight = null;
  });
  return probeInFlight;
}

export function startConnectivityMonitor(): void {
  if (started || typeof window === "undefined") return;
  started = true;

  window.addEventListener("offline", markOffline);
  window.addEventListener("online", () => {
    failures = 0;
    void refreshConnectivity();
  });
  window.setInterval(() => void refreshConnectivity(), PROBE_INTERVAL_MS);
  void refreshConnectivity();
}
