"use client";

// Silent online re-authentication for offline-passcode sessions.
//
// When a user signs in with their passcode while offline, there is no live
// Supabase server session (the app renders from the offline Dexie cache). As
// soon as the device regains connectivity, this module silently re-establishes
// the REAL server session from the stored Supabase refresh token + email
// (see storeReauthToken in lib/passcode), without prompting or losing any data.
// Once the server session is restored, the existing auto-sync (setupAutoSync)
// flushes all queued offline writes.

import { createBrowserClient } from "@/lib/supabase/client";
import { readReauthToken, clearReauthToken } from "@/lib/passcode";
import {
  fetchVerifiedIdentity,
  getActiveIdentity,
  getActiveIdentityMode,
  getSessionGeneration,
  setVerifiedIdentity,
} from "@/lib/offline/identity";

export interface ReauthResult {
  restored: boolean;
  reason: "online-session" | "refresh" | "login-fallback" | "none";
}

/**
 * Attempt to restore a live Supabase server session when we detect we came in
 * via offline passcode and are now online. Safe to call repeatedly; it is a
 * no-op when a live session already exists or no reauth token is present.
 */
export async function tryRestoreServerSession(): Promise<ReauthResult> {
  if (typeof window === "undefined") return { restored: false, reason: "none" };
  if (!navigator.onLine) return { restored: false, reason: "none" };

  const identity = getActiveIdentity();
  if (!identity || getActiveIdentityMode() !== "offline") return { restored: false, reason: "none" };
  const generation = getSessionGeneration();
  const supabase = createBrowserClient();

  const verifyServerIdentity = async (): Promise<boolean> => {
    try {
      const verified = await fetchVerifiedIdentity(identity.auth_user_id, generation);
      return !!setVerifiedIdentity(verified, identity.auth_user_id, generation);
    } catch {
      return false;
    }
  };

  // A local SDK session is not itself proof of the active tenant; verify it
  // against the account-bound offline identity before enabling online work.
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token && session.user.id === identity.auth_user_id) {
      if (await verifyServerIdentity()) return { restored: true, reason: "online-session" };
      return { restored: false, reason: "none" };
    }
  } catch {
    // Continue to the account-specific refresh token.
  }

  const creds = readReauthToken(identity);
  if (!creds) return { restored: false, reason: "none" };

  // Exchange the stored refresh token for a fresh server session. We use
  // refreshSession (NOT setSession with an empty access token, which the API
  // rejects) so the SDK performs the real token refresh round-trip.
  try {
    const { data, error } = await supabase.auth.refreshSession({
      refresh_token: creds.refresh_token,
    });
    if (!error && data.session?.access_token) {
      if (data.session.user.id !== identity.auth_user_id) {
        clearReauthToken(identity);
        return { restored: false, reason: "none" };
      }
      if (await verifyServerIdentity()) return { restored: true, reason: "refresh" };
      return { restored: false, reason: "none" };
    }
  } catch {
    /* fall through to clearing stale token below */
  }

  // The refresh token was expired/revoked (long offline window). Drop it so we
  // don't attempt endlessly; the user can sign in normally when convenient.
  clearReauthToken(identity);
  return { restored: false, reason: "none" };
}
