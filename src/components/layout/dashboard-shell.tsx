"use client";

import * as React from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { MobileNav } from "@/components/layout/mobile-nav";
import { BranchProvider } from "@/hooks/branch-context";
import { PreferencesProvider } from "@/hooks/preferences-context";
import { SessionContextProvider } from "@/hooks/session-context";
import { ConfirmProvider } from "@/hooks/use-confirm";
import { PwaRuntime } from "@/components/layout/pwa-runtime";
import { PushOptInBanner } from "@/components/layout/push-opt-in-banner";
import { CommandPalette } from "@/components/layout/command-palette";
import { Loader2 } from "lucide-react";
import { setupAutoSync } from "@/lib/offline/sync";
import { invalidateCache } from "@/lib/offline/cached-fetch";
import { isServerReachable, subscribeConnectivity } from "@/lib/offline/connectivity";
import { tryRestoreServerSession } from "@/lib/offline/reauth";
import { getOfflineSessionIdentity } from "@/lib/offline/session-signal";
import {
  beginIdentityTransition,
  fetchVerifiedIdentity,
  getActiveIdentity,
  getActiveIdentityMode,
  getIdentityScope,
  getSessionGeneration,
  isSessionGenerationCurrent,
  setOfflineIdentity,
  setVerifiedIdentity,
  subscribeToCrossTabTransitions,
  subscribeToIdentityChanges,
  type IdentityMode,
  type SessionIdentity,
} from "@/lib/offline/identity";
import { writeUserContext } from "@/lib/offline/user-context";
import { clearSessionCaches } from "@/lib/offline/pwa";
import { createBrowserClient } from "@/lib/supabase/client";
import { useToast } from "@/hooks/use-toast";

interface IdentitySnapshot {
  identity: SessionIdentity | null;
  mode: IdentityMode | null;
}

export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const { toast } = useToast();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = React.useState(false);
  const [snapshot, setSnapshot] = React.useState<IdentitySnapshot>(() => ({
    identity: getActiveIdentity(),
    mode: getActiveIdentityMode(),
  }));
  const [authResolved, setAuthResolved] = React.useState(false);
  const identity = snapshot.identity;
  const identityScope = getIdentityScope(identity);
  const identityKey = identityScope ? `${identityScope}:${snapshot.mode ?? "none"}` : null;

  React.useEffect(() => {
    let active = true;
    let resolvingAuthUserId: string | null = null;
    const supabase = createBrowserClient();
    const syncSnapshot = () => {
      if (!active) return;
      const currentIdentity = getActiveIdentity();
      setSnapshot({ identity: currentIdentity, mode: getActiveIdentityMode() });
    };

    const restoreOfflineIdentity = (expectedAuthUserId?: string): boolean => {
      const current = getActiveIdentity();
      if (current && getActiveIdentityMode() === "offline") {
        setAuthResolved(true);
        syncSnapshot();
        return true;
      }
      const grant = getOfflineSessionIdentity();
      if (!grant || (expectedAuthUserId && grant.auth_user_id !== expectedAuthUserId)) return false;
      const offlineIdentity = setOfflineIdentity(grant, getSessionGeneration());
      if (!offlineIdentity) return false;
      setAuthResolved(true);
      syncSnapshot();
      return true;
    };

    const resolveVerifiedSession = async (authUserId: string, opts?: { background?: boolean }) => {
      const previousIdentity = getActiveIdentity();
      const sameVerifiedUser =
        previousIdentity?.auth_user_id === authUserId && getActiveIdentityMode() === "verified";

      if (sameVerifiedUser && opts?.background) return;
      if (resolvingAuthUserId === authUserId) return;
      resolvingAuthUserId = authUserId;

      const disruptive = !sameVerifiedUser;
      const generation = disruptive ? beginIdentityTransition() : getSessionGeneration();
      if (disruptive) {
        setAuthResolved(false);
        syncSnapshot();
      }

      try {
        const verified = await fetchVerifiedIdentity(authUserId, generation);
        if (!active || !isSessionGenerationCurrent(generation)) return;
        if (
          previousIdentity &&
          getIdentityScope(previousIdentity) !== getIdentityScope(verified)
        ) await clearSessionCaches();
        if (!active || !isSessionGenerationCurrent(generation)) return;
        const established = setVerifiedIdentity(verified, authUserId, generation);
        if (!established) return;
        writeUserContext({
          full_name: established.full_name ?? "",
          email: established.email,
        }, established, generation);
        setAuthResolved(true);
        syncSnapshot();
      } catch {
        if (!active || !isSessionGenerationCurrent(generation)) return;
        if (!isServerReachable() && restoreOfflineIdentity(authUserId)) return;
        if (disruptive) beginIdentityTransition();
        setAuthResolved(true);
        syncSnapshot();
      } finally {
        if (resolvingAuthUserId === authUserId) resolvingAuthUserId = null;
      }
    };

    const handleNoSession = () => {
      if (restoreOfflineIdentity()) return;
      if (getActiveIdentity()) beginIdentityTransition();
      setAuthResolved(true);
      syncSnapshot();
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user?.id) {
        void resolveVerifiedSession(session.user.id, { background: event === "TOKEN_REFRESHED" });
      } else {
        handleNoSession();
      }
    });

    const unsubscribeIdentity = subscribeToIdentityChanges(syncSnapshot);
    const unsubscribeCrossTab = subscribeToCrossTabTransitions(() => {
      void supabase.auth.getSession().then(({ data }) => {
        if (data.session?.user?.id) void resolveVerifiedSession(data.session.user.id, { background: true });
        else handleNoSession();
      }).catch(() => handleNoSession());
    });
    const unsubscribeConnectivity = subscribeConnectivity(() => {
      if (!isServerReachable()) return;
      const current = getActiveIdentity();
      if (current && getActiveIdentityMode() === "verified") return;
      void supabase.auth.getSession().then(({ data }) => {
        if (data.session?.user?.id) void resolveVerifiedSession(data.session.user.id);
      }).catch(() => {});
    });

    return () => {
      active = false;
      subscription.unsubscribe();
      unsubscribeIdentity();
      unsubscribeCrossTab();
      unsubscribeConnectivity();
    };
  }, []);

  React.useEffect(() => {
    if (!authResolved || identity) return;
    const path = `${window.location.pathname}${window.location.search}`;
    window.location.replace(`/auth/login?redirect=${encodeURIComponent(path)}`);
  }, [authResolved, identity]);

  React.useEffect(() => {
    if (!identity || !identityKey) return;
    const invalidateLists = () => {
      for (const prefix of [
        "/api/products", "/api/inventory", "/api/sales", "/api/purchases",
        "/api/customers", "/api/suppliers", "/api/returns", "/api/purchase-returns",
        "/api/expenses", "/api/cash", "/api/disposals", "/api/stock-movements",
        "/api/reports",
      ]) void invalidateCache(prefix);
    };
    return setupAutoSync((result) => {
      if (!result || result.processed < 1) return;
      invalidateLists();
      window.dispatchEvent(new Event("mediflow:synced"));
      toast({ description: "Offline changes synced" });
    });
  }, [identityKey, identity, toast]);

  React.useEffect(() => {
    if (!identity || snapshot.mode !== "offline" || typeof window === "undefined") return;
    const reauth = async () => {
      try {
        await tryRestoreServerSession();
      } catch {
        // Offline access remains available; online APIs stay disabled until verified.
      }
    };
    void reauth();
    window.addEventListener("online", reauth);
    return () => window.removeEventListener("online", reauth);
  }, [identityKey, identity, snapshot.mode]);

  if (!identity || !identityKey) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-background px-6 text-center" role="status" aria-live="polite">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">Getting your workspace ready</p>
          <p className="text-xs text-muted-foreground">MediFlow IQ is confirming your account access. This will only take a moment.</p>
        </div>
      </div>
    );
  }

  if (snapshot.mode === "offline" && isServerReachable()) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <p className="text-sm text-muted-foreground" role="status">
          Reconnecting this offline account. Verify your online session before continuing.
        </p>
        <button
          type="button"
          className="text-sm font-medium text-primary underline"
          onClick={() => {
            const path = `${window.location.pathname}${window.location.search}`;
            window.location.replace(`/auth/login?redirect=${encodeURIComponent(path)}`);
          }}
        >
          Sign in online
        </button>
      </div>
    );
  }

  return (
    <SessionContextProvider key={identityKey}>
      <BranchProvider key={identityKey}>
        <PreferencesProvider key={identityKey}>
          <ConfirmProvider>
            <PwaRuntime />
            <PushOptInBanner />
            <CommandPalette open={commandPaletteOpen} onOpenChange={setCommandPaletteOpen} />
            <div className="flex h-screen overflow-hidden bg-background">
              <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
              <MobileNav open={mobileNavOpen} onOpenChange={setMobileNavOpen} />
              <div className="flex flex-1 flex-col overflow-hidden">
                <Topbar onMenuClick={() => setMobileNavOpen(true)} onOpenCommandPalette={() => setCommandPaletteOpen(true)} />
                <main className="flex-1 overflow-y-auto p-4 lg:p-6">{children}</main>
              </div>
            </div>
          </ConfirmProvider>
        </PreferencesProvider>
      </BranchProvider>
    </SessionContextProvider>
  );
}
