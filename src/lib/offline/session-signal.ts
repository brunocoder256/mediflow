"use client";

import { normalizeIdentity, type SessionIdentity } from "./identity";

const SESSION_LOCAL_KEY = "mediflow_offline_session";
export const OFFLINE_SESSION_COOKIE = "mediflow_offline_session";
const COOKIE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface OfflineGrant {
  exp: number;
  granted_at: string;
  nonce: string;
  identity: SessionIdentity;
}

export function authorizeOfflineSessionSignal(
  identityValue: unknown,
  ttlMs: number = COOKIE_TTL_MS,
): boolean {
  const identity = normalizeIdentity(identityValue);
  if (!identity || typeof window === "undefined") return false;
  try {
    const exp = Date.now() + ttlMs;
    const grant: OfflineGrant = {
      exp,
      granted_at: new Date().toISOString(),
      nonce: crypto.randomUUID(),
      identity,
    };
    window.localStorage.setItem(SESSION_LOCAL_KEY, JSON.stringify(grant));
    const expires = new Date(exp).toUTCString();
    document.cookie = `${OFFLINE_SESSION_COOKIE}=1; Path=/; Expires=${expires}; SameSite=Lax`;
    return true;
  } catch {
    return false;
  }
}

export function getOfflineSessionIdentity(): SessionIdentity | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SESSION_LOCAL_KEY);
    if (!raw || !raw.startsWith("{")) return null;
    const grant = JSON.parse(raw) as Partial<OfflineGrant>;
    if (!grant.exp || Date.now() > grant.exp) {
      expireOfflineSessionSignal();
      return null;
    }
    return normalizeIdentity(grant.identity);
  } catch {
    return null;
  }
}

export function isOfflineSessionAuthorized(): boolean {
  return getOfflineSessionIdentity() !== null;
}

export function renewOfflineSessionSignal(expectedIdentity: SessionIdentity | null): void {
  if (!expectedIdentity) return;
  const identity = getOfflineSessionIdentity();
  if (identity && identity.auth_user_id === expectedIdentity.auth_user_id &&
      identity.user_id === expectedIdentity.user_id &&
      identity.organization_id === expectedIdentity.organization_id) {
    authorizeOfflineSessionSignal(identity);
  }
}

export function expireOfflineSessionSignal(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SESSION_LOCAL_KEY);
    document.cookie = `${OFFLINE_SESSION_COOKIE}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
  } catch {
    // Nothing else should be cleared if the browser blocks storage access.
  }
}
