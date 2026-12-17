"use client";

import {
  getActiveIdentity,
  getIdentityScope,
  isIdentityCurrent,
  getSessionGeneration,
  type SessionIdentity,
} from "./identity";

const KEY_PREFIX = "mediflow_user_context_v2:";

interface UserContext {
  full_name: string;
  email?: string | null;
  organization_id?: string | null;
  user_id?: string | null;
  auth_user_id?: string | null;
  identity_scope?: string;
  branch?: string | null;
  branches?: Array<{ id: string; name: string; code: string }>;
  organization?: Record<string, unknown> | null;
  organization_settings?: Record<string, unknown>;
  cached_at: string;
}

function contextKey(identity: SessionIdentity | null): string | null {
  return identity ? `${KEY_PREFIX}${identity.user_id}:${identity.organization_id}` : null;
}

export function readUserContext(identity: SessionIdentity | null = getActiveIdentity()): UserContext | null {
  if (typeof window === "undefined") return null;
  const key = contextKey(identity);
  if (!key || !identity) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const context = JSON.parse(raw) as UserContext;
    if (
      context.user_id !== identity.user_id ||
      context.organization_id !== identity.organization_id ||
      context.auth_user_id !== identity.auth_user_id ||
      context.identity_scope !== getIdentityScope(identity)
    ) return null;
    return context;
  } catch {
    return null;
  }
}

export function writeUserContext(
  patch: Partial<UserContext>,
  identity: SessionIdentity | null = getActiveIdentity(),
  expectedGeneration: number = getSessionGeneration(),
): void {
  if (typeof window === "undefined" || !identity) return;
  const scope = getIdentityScope(identity);
  if (!isIdentityCurrent(scope, expectedGeneration)) return;
  const key = contextKey(identity);
  if (!key) return;
  try {
    const existing = readUserContext(identity) ?? ({} as UserContext);
    const next: UserContext = {
      ...existing,
      ...patch,
      user_id: identity.user_id,
      auth_user_id: identity.auth_user_id,
      organization_id: identity.organization_id,
      identity_scope: scope ?? undefined,
      cached_at: new Date().toISOString(),
    };
    if (!isIdentityCurrent(scope, expectedGeneration)) return;
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Local context is an optional offline convenience; private data remains scoped in IndexedDB.
  }
}

export function clearUserContext(identity: SessionIdentity | null = getActiveIdentity()): void {
  if (typeof window === "undefined") return;
  const key = contextKey(identity);
  if (!key) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Preserve the context if browser storage is unavailable.
  }
}

export function getCachedCashierName(): string {
  return readUserContext()?.full_name ?? "";
}
