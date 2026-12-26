"use client";

import * as React from "react";
import { cachedFetch, invalidateCache } from "@/lib/offline/cached-fetch";
import {
  getIdentityScope,
  getSessionGeneration,
  isIdentityCurrent,
  subscribeToIdentityChanges,
} from "@/lib/offline/identity";
import { cacheGate, type TrialGate } from "@/lib/trial-utils";
import type { UserPreferences } from "@/lib/preferences";

export type SessionBranch = { id: string; name: string; code: string };

export type SessionMe = {
  id?: string;
  user_id?: string;
  auth_user_id?: string;
  organization_id?: string;
  email?: string | null;
  full_name?: string;
  avatar_url?: string | null;
  permissions?: string[];
  branch_ids?: string[];
  branches?: SessionBranch[];
  default_branch_id?: string | null;
  roles?: string[];
  role_ids?: string[];
  preferences?: UserPreferences;
  language?: string | null;
  timezone?: string | null;
  date_format?: string | null;
  number_format?: string | null;
  country_code?: string | null;
  org_currency?: string | null;
  org_locale?: string | null;
  org_timezone?: string | null;
  organization?: unknown;
  organization_settings?: unknown;
  [key: string]: unknown;
};

type SessionPayload = {
  me: SessionMe | null;
  gate: TrialGate | null;
  preferences: UserPreferences | null;
};

type SessionContextValue = SessionPayload & {
  loading: boolean;
  refresh: () => Promise<void>;
  refreshGate: () => Promise<TrialGate | null>;
};

const EMPTY_SESSION: SessionPayload = { me: null, gate: null, preferences: null };

const SessionContext = React.createContext<SessionContextValue | null>(null);

function normalizePayload(value: unknown): SessionPayload {
  if (!value || typeof value !== "object") return EMPTY_SESSION;
  const record = value as Record<string, unknown>;
  const me = record.me && typeof record.me === "object" ? (record.me as SessionMe) : null;
  const gate = record.gate && typeof record.gate === "object" ? (record.gate as TrialGate) : null;
  const preferences = record.preferences && typeof record.preferences === "object"
    ? (record.preferences as UserPreferences)
    : null;
  return { me, gate, preferences };
}

export function SessionContextProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = React.useState<SessionPayload>(EMPTY_SESSION);
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(async (opts?: { force?: boolean }) => {
    const scope = getIdentityScope();
    if (!scope) {
      setData(EMPTY_SESSION);
      setLoading(true);
      return;
    }
    const generation = getSessionGeneration();
    setLoading(true);
    try {
      const payload = normalizePayload(
        await cachedFetch<unknown>("/api/session-context", undefined, {
          forceNetwork: true,
          staleWhileRevalidateMs: 0,
        }),
      );
      if (!isIdentityCurrent(scope, generation)) return;
      setData(payload);
      if (payload.gate) cacheGate(payload.gate, scope);
    } catch {
      // Keep last known session/gate on transient failures so banner/dashboard
      // don't regress to yesterday/empty when offline or a refresh hiccups.
    } finally {
      if (isIdentityCurrent(scope, generation)) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    const run = () => {
      if (active) void load();
    };
    run();
    const unsubscribe = subscribeToIdentityChanges(run);
    const refresh = () => { if (active && typeof navigator !== "undefined" && navigator.onLine) void load({ force: true }); };
    window.addEventListener("online", refresh);
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  const refresh = React.useCallback(async () => {
    try {
      await invalidateCache("/api/session-context");
    } catch {}
    await load();
  }, [load]);

  const refreshGate = React.useCallback(async () => {
    const scope = getIdentityScope();
    if (!scope) return null;
    const generation = getSessionGeneration();
    try {
      const response = await fetch("/api/trial", { cache: "no-store" });
      if (!response.ok) return null;
      const gate = normalizePayload({ gate: await response.json() }).gate;
      if (!isIdentityCurrent(scope, generation)) return null;
      if (gate) {
        setData((current) => ({ ...current, gate }));
        cacheGate(gate, scope);
      }
      return gate;
    } catch {
      return null;
    }
  }, []);

  const value = React.useMemo<SessionContextValue>(
    () => ({ ...data, loading, refresh, refreshGate }),
    [data, loading, refresh, refreshGate],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSessionContext(): SessionContextValue {
  const value = React.useContext(SessionContext);
  if (!value) throw new Error("useSessionContext must be used within a SessionContextProvider");
  return value;
}
