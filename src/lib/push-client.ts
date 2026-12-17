export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  return Uint8Array.from(rawData, (char) => char.charCodeAt(0));
}

export type PushStatus = "checking" | "enabled" | "disabled" | "unsupported";

export type PushPreferences = {
  notify_sales: boolean;
  notify_low_stock: boolean;
  notify_expiry: boolean;
  notify_purchases: boolean;
  notify_other: boolean;
};

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  notify_sales: true,
  notify_low_stock: true,
  notify_expiry: true,
  notify_purchases: true,
  notify_other: true,
};

const PREFERENCE_KEYS = Object.keys(DEFAULT_PUSH_PREFERENCES) as Array<keyof PushPreferences>;

function normalizePreferences(input: unknown): PushPreferences {
  const preferences = { ...DEFAULT_PUSH_PREFERENCES };
  if (!input || typeof input !== "object") return preferences;
  const row = input as Record<string, unknown>;
  for (const key of PREFERENCE_KEYS) {
    if (typeof row[key] === "boolean") preferences[key] = row[key] as boolean;
  }
  return preferences;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function getPushPermission(): NotificationPermission | "unsupported" {
  if (typeof Notification === "undefined") return "unsupported";
  return Notification.permission;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window &&
    window.isSecureContext
  );
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const registration = await navigator.serviceWorker.ready;
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

async function getPublicKey(): Promise<string | null> {
  const res = await fetch("/api/push/public-key", { cache: "no-store" }).catch(() => null);
  if (!res?.ok) return null;
  const body = (await res.json().catch(() => ({}))) as { publicKey?: string };
  return body.publicKey ?? null;
}

export async function getPushStatus(): Promise<PushStatus> {
  if (!isPushSupported()) return "unsupported";
  const publicKey = await getPublicKey();
  if (!publicKey) return "unsupported";
  if (Notification.permission !== "granted") return "disabled";
  const subscription = await getCurrentPushSubscription();
  return subscription ? "enabled" : "disabled";
}

export function describeCurrentDevice(): string {
  if (typeof navigator === "undefined") return "This device";
  const ua = navigator.userAgent;
  const browser =
    /Edg\//.test(ua) ? "Edge"
    : /OPR\//.test(ua) ? "Opera"
    : /Chrome\//.test(ua) ? "Chrome"
    : /Firefox\//.test(ua) ? "Firefox"
    : /Safari\//.test(ua) ? "Safari"
    : "Browser";
  const os =
    /Android/.test(ua) ? "Android"
    : /iPhone|iPad|iPod/.test(ua) ? "iOS"
    : /Windows/.test(ua) ? "Windows"
    : /Mac OS X/.test(ua) ? "macOS"
    : /Linux/.test(ua) ? "Linux"
    : "";
  return os ? `${browser} on ${os}` : browser;
}

/** Read this device's saved notification categories. */
export async function getPushPreferences(): Promise<PushPreferences | null> {
  const subscription = await getCurrentPushSubscription();
  if (!subscription) return null;
  const res = await fetch(
    `/api/push/preferences?endpoint=${encodeURIComponent(subscription.endpoint)}`,
    { cache: "no-store" },
  ).catch(() => null);
  if (!res?.ok) return null;
  const body = (await res.json().catch(() => ({}))) as { preferences?: unknown };
  return normalizePreferences(body.preferences);
}

/** Save this device's notification categories. */
export async function savePushPreferences(
  patch: Partial<PushPreferences>,
): Promise<PushPreferences | null> {
  const subscription = await getCurrentPushSubscription();
  if (!subscription) return null;
  const res = await fetch("/api/push/preferences", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: subscription.endpoint, ...patch }),
  }).catch(() => null);
  if (!res?.ok) return null;
  const body = (await res.json().catch(() => ({}))) as { preferences?: unknown };
  return normalizePreferences(body.preferences);
}

export async function subscribeToPush(
  preferences: Partial<PushPreferences> = {},
): Promise<"enabled" | "denied" | "unsupported"> {
  if (!isPushSupported()) return "unsupported";
  const publicKey = await getPublicKey();
  if (!publicKey) return "unsupported";

  const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission !== "granted") return "denied";

  const registration = await navigator.serviceWorker.ready;
  const applicationServerKey = urlBase64ToUint8Array(publicKey);
  let subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    // A subscription is permanently bound to the VAPID public key it was created
    // with. If the server key changed, reusing the old subscription makes every
    // later push fail at the browser, so replace it.
    const existingKey = subscription.options.applicationServerKey;
    const matches = existingKey
      ? sameBytes(new Uint8Array(existingKey), applicationServerKey)
      : false;
    if (!matches) {
      await subscription.unsubscribe();
      subscription = null;
    }
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey as BufferSource,
    });
  }
  const json = subscription.toJSON();
  const saveRes = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth },
      device_label: describeCurrentDevice(),
      ...preferences,
    }),
  });
  if (!saveRes.ok) throw new Error("Could not save subscription");
  return "enabled";
}

export async function sendTestPush(): Promise<{ sent: number; failed: number } | null> {
  const res = await fetch("/api/push/test", { method: "POST" }).catch(() => null);
  if (!res?.ok) return null;
  const body = (await res.json().catch(() => ({}))) as { sent?: number; failed?: number };
  return { sent: body.sent ?? 0, failed: body.failed ?? 0 };
}

export async function disablePush(): Promise<void> {
  if (!isPushSupported()) return;
  const subscription = await getCurrentPushSubscription();
  const endpoint = subscription?.endpoint;
  if (subscription) await subscription.unsubscribe();
  // Never send a DELETE without an endpoint — the API would remove every
  // device registered to this account instead of just this one.
  if (!endpoint) return;
  await fetch("/api/push/subscribe", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint }),
  });
}
