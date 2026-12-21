"use client";

export interface SessionIdentity {
  auth_user_id: string;
  user_id: string;
  organization_id: string;
  branch_ids: string[];
  permissions: string[];
  full_name?: string;
  email?: string | null;
  avatar_url?: string | null;
}

export interface SyncOwner {
  organization_id: string;
  user_id: string;
}

export type IdentityMode = "verified" | "offline";

let activeIdentity: SessionIdentity | null = null;
let activeMode: IdentityMode | null = null;
let generation = 0;
let generationController = new AbortController();

const SESSION_TRANSITION_KEY = "mediflow_session_transition";
const SESSION_CHANNEL_NAME = "mediflow-session-isolation";

export class StaleSessionError extends Error {
  constructor() {
    super("The authenticated session changed while this request was running.");
    this.name = "StaleSessionError";
  }
}

export function normalizeIdentity(value: unknown): SessionIdentity | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const authUserId = typeof record.auth_user_id === "string" ? record.auth_user_id : null;
  const userId = typeof record.user_id === "string" ? record.user_id : (typeof record.id === "string" ? record.id : null);
  const orgId = typeof record.organization_id === "string" ? record.organization_id : null;
  if (!authUserId || !userId || !orgId) return null;

  const stringArray = (candidate: unknown): string[] =>
    Array.isArray(candidate)
      ? candidate.filter((item): item is string => typeof item === "string")
      : [];

  return {
    auth_user_id: authUserId,
    user_id: userId,
    organization_id: orgId,
    branch_ids: [...new Set(stringArray(record.branch_ids))].sort(),
    permissions: [...new Set(stringArray(record.permissions))].sort(),
    full_name: typeof record.full_name === "string" ? record.full_name : undefined,
    email: typeof record.email === "string" ? record.email : null,
    avatar_url: typeof record.avatar_url === "string" ? record.avatar_url : null,
  };
}

export function getIdentityScope(identity: SessionIdentity | null = activeIdentity): string | null {
  if (!identity) return null;
  return JSON.stringify({
    auth_user_id: identity.auth_user_id,
    user_id: identity.user_id,
    organization_id: identity.organization_id,
    branch_ids: [...identity.branch_ids].sort(),
    permissions: [...identity.permissions].sort(),
  });
}

export function getActiveIdentity(): SessionIdentity | null {
  return activeIdentity;
}

export function getActiveIdentityMode(): IdentityMode | null {
  return activeMode;
}

export function getSessionGeneration(): number {
  return generation;
}

export function isSessionGenerationCurrent(expectedGeneration: number): boolean {
  return expectedGeneration === generation;
}

export function isIdentityCurrent(scope: string | null, expectedGeneration: number): boolean {
  return isSessionGenerationCurrent(expectedGeneration) && scope !== null && scope === getIdentityScope();
}

export function getSessionAbortSignal(): AbortSignal {
  return generationController.signal;
}

export function beginIdentityTransition(broadcast = false): number {
  generation += 1;
  generationController.abort();
  generationController = new AbortController();
  activeIdentity = null;
  activeMode = null;
  dispatchIdentityChange();
  if (broadcast) broadcastSessionTransition();
  return generation;
}

export function setVerifiedIdentity(
  value: unknown,
  expectedAuthUserId: string,
  expectedGeneration: number,
): SessionIdentity | null {
  const identity = normalizeIdentity(value);
  if (
    !identity ||
    identity.auth_user_id !== expectedAuthUserId ||
    !isSessionGenerationCurrent(expectedGeneration)
  ) return null;
  const changedScope = getIdentityScope(activeIdentity) !== getIdentityScope(identity) || activeMode !== "verified";
  activeIdentity = identity;
  activeMode = "verified";
  if (changedScope) dispatchIdentityChange();
  return identity;
}

export function setOfflineIdentity(
  value: unknown,
  expectedGeneration: number = generation,
): SessionIdentity | null {
  const identity = normalizeIdentity(value);
  if (!identity || !isSessionGenerationCurrent(expectedGeneration)) return null;
  const changedScope = getIdentityScope(activeIdentity) !== getIdentityScope(identity) || activeMode !== "offline";
  activeIdentity = identity;
  activeMode = "offline";
  if (changedScope) dispatchIdentityChange();
  return identity;
}

export function getSyncOwner(): SyncOwner | null {
  if (!activeIdentity) return null;
  return {
    organization_id: activeIdentity.organization_id,
    user_id: activeIdentity.user_id,
  };
}

export function getSyncOrgId(): string | null {
  return activeIdentity?.organization_id ?? null;
}

export async function fetchForSession(
  input: RequestInfo | URL,
  init: RequestInit = {},
  expectedGeneration: number = generation,
  allowOfflineIdentityVerification = false,
): Promise<Response> {
  if (!isSessionGenerationCurrent(expectedGeneration)) throw new StaleSessionError();
  const method = (init.method ?? "GET").toUpperCase();
  const requestUrl = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
  if (
    activeMode === "offline" &&
    !(
      allowOfflineIdentityVerification &&
      method === "GET" &&
      (requestUrl.startsWith("/api/me") || requestUrl.startsWith("/api/session-context"))
    )
  ) {
    throw new Error("A live, server-verified session is required for this request.");
  }

  const sessionSignal = generationController.signal;
  const controller = new AbortController();
  const abort = () => controller.abort();

  if (sessionSignal.aborted || init.signal?.aborted) throw new StaleSessionError();
  sessionSignal.addEventListener("abort", abort, { once: true });
  init.signal?.addEventListener("abort", abort, { once: true });

  try {
    const response = await globalThis.fetch(input, { ...init, signal: controller.signal });
    if (!isSessionGenerationCurrent(expectedGeneration)) throw new StaleSessionError();
    return response;
  } catch (error) {
    if (!isSessionGenerationCurrent(expectedGeneration)) throw new StaleSessionError();
    throw error;
  } finally {
    sessionSignal.removeEventListener("abort", abort);
    init.signal?.removeEventListener("abort", abort);
  }
}

export async function fetchVerifiedIdentity(
  expectedAuthUserId: string,
  expectedGeneration: number,
): Promise<SessionIdentity> {
  const response = await fetchForSession(
    `/api/session-context?identity_check=${encodeURIComponent(crypto.randomUUID())}`,
    { cache: "no-store", headers: { Accept: "application/json" } },
    expectedGeneration,
    true,
  );
  if (!response.ok) throw new Error(`Could not verify account identity (${response.status}).`);
  const payload = await response.json() as Record<string, unknown>;
  if (!isSessionGenerationCurrent(expectedGeneration)) throw new StaleSessionError();
  const me = payload.me && typeof payload.me === "object" ? payload.me : payload;
  const identity = normalizeIdentity(me);
  if (!identity || identity.auth_user_id !== expectedAuthUserId) {
    throw new Error("The server returned an identity that does not match the active Supabase session.");
  }
  return identity;
}

export function subscribeToIdentityChanges(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("mediflow:identity-change", listener);
  return () => window.removeEventListener("mediflow:identity-change", listener);
}

export function broadcastSessionTransition(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SESSION_TRANSITION_KEY, `${Date.now()}:${crypto.randomUUID()}`);
  } catch {
    // The Supabase auth storage event remains a second cross-tab signal.
  }
  if ("BroadcastChannel" in window) {
    const channel = new BroadcastChannel(SESSION_CHANNEL_NAME);
    channel.postMessage({ type: "session-transition" });
    channel.close();
  }
}

export function subscribeToCrossTabTransitions(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === SESSION_TRANSITION_KEY) listener();
  };
  window.addEventListener("storage", onStorage);

  let channel: BroadcastChannel | null = null;
  if ("BroadcastChannel" in window) {
    channel = new BroadcastChannel(SESSION_CHANNEL_NAME);
    channel.addEventListener("message", (event) => {
      if (event.data?.type === "session-transition") listener();
    });
  }
  return () => {
    window.removeEventListener("storage", onStorage);
    channel?.close();
  };
}

function dispatchIdentityChange(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("mediflow:identity-change"));
  }
}
