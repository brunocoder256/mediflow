"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { bootstrapOfflineData } from "@/lib/offline/bootstrap";
import { isServerReachable, startConnectivityMonitor } from "@/lib/offline/connectivity";
import { scheduleBackgroundSync } from "@/lib/offline/sync";
import { getActiveIdentity, getActiveIdentityMode } from "@/lib/offline/identity";
import { renewOfflineSessionSignal } from "@/lib/offline/session-signal";
import {
  activatePwaUpdate,
  registerServiceWorker,
  requestPersistentStorage,
  warmAppShell,
} from "@/lib/offline/pwa";

export function PwaRuntime() {
  const [updateAvailable, setUpdateAvailable] = React.useState(false);
  const updateRequested = React.useRef(false);

  React.useEffect(() => {
    let cancelled = false;

    const prepare = async () => {
      if (!isServerReachable()) return;
      await Promise.allSettled([warmAppShell(), bootstrapOfflineData()]);
    };

    void registerServiceWorker({
      onUpdateAvailable: () => {
        if (!cancelled) setUpdateAvailable(true);
      },
    });
    void requestPersistentStorage();
    const renewOfflineGrant = () => {
      if (getActiveIdentityMode() === "offline") renewOfflineSessionSignal(getActiveIdentity());
    };
    renewOfflineGrant();
    startConnectivityMonitor();
    void prepare();
    void scheduleBackgroundSync();
    const sessionRenewal = window.setInterval(renewOfflineGrant, 60 * 60 * 1000);

    const onOnline = () => {
      void prepare();
      void scheduleBackgroundSync();
    };
    const onSynced = () => {
      void bootstrapOfflineData(true);
      void scheduleBackgroundSync();
    };
    const onControllerChange = () => {
      if (updateRequested.current) window.location.reload();
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("mediflow:synced", onSynced);
    navigator.serviceWorker?.addEventListener("controllerchange", onControllerChange);

    return () => {
      cancelled = true;
      window.clearInterval(sessionRenewal);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("mediflow:synced", onSynced);
      navigator.serviceWorker?.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  const applyUpdate = async () => {
    updateRequested.current = true;
    await activatePwaUpdate();
  };

  if (!updateAvailable) return null;

  return (
    <div className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-lg border bg-card px-4 py-3 text-sm shadow-lg">
      <span>A new version is ready.</span>
      <Button size="sm" onClick={() => void applyUpdate()}>
        Update now
      </Button>
    </div>
  );
}
