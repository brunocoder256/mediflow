"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  registerServiceWorker,
  requestPersistentStorage,
  warmPublicShell,
} from "@/lib/offline/pwa";

type BeforeInstallPromptEvent = Event & {
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt: () => Promise<void>;
};

type InstallUi = "hidden" | "prompt" | "ios";

const DISMISS_KEY = "mediflow_install_prompt_dismissed_at";
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const userAgent = navigator.userAgent;
  return (
    /iPad|iPhone|iPod/.test(userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function wasDismissedRecently(): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const dismissedAt = Number(raw);
    return Number.isFinite(dismissedAt) && Date.now() - dismissedAt < DISMISS_MS;
  } catch {
    return false;
  }
}

function rememberDismissal(): void {
  try {
    window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {
  }
}

function clearDismissal(): void {
  try {
    window.localStorage.removeItem(DISMISS_KEY);
  } catch {
  }
}

export function InstallPrompt() {
  const [ui, setUi] = React.useState<InstallUi>("hidden");
  const deferredPrompt = React.useRef<BeforeInstallPromptEvent | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    void registerServiceWorker();
    void requestPersistentStorage();
    // Root-level shell warmer: the login/public pages are outside the dashboard
    // runtime, but they still need to be cached so the app can be opened and
    // signed into offline. Runs regardless of the install prompt state.
    void warmPublicShell();

    if (isStandaloneMode() || wasDismissedRecently()) return;

    const onBeforeInstallPrompt = (event: Event) => {
      const promptEvent = event as BeforeInstallPromptEvent;
      promptEvent.preventDefault();
      deferredPrompt.current = promptEvent;
      if (!cancelled) setUi("prompt");
    };
    const onAppInstalled = () => {
      deferredPrompt.current = null;
      clearDismissal();
      if (!cancelled) setUi("hidden");
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    if (isIosDevice()) setUi("ios");

    return () => {
      cancelled = true;
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const install = async () => {
    const promptEvent = deferredPrompt.current;
    if (!promptEvent) return;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "accepted") clearDismissal();
      else rememberDismissal();
    } catch {
      rememberDismissal();
    } finally {
      deferredPrompt.current = null;
      setUi("hidden");
    }
  };

  const dismiss = () => {
    rememberDismissal();
    deferredPrompt.current = null;
    setUi("hidden");
  };

  if (ui === "hidden") return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4" role="status" aria-live="polite">
      <div className="pointer-events-auto flex w-full max-w-md flex-col gap-3 rounded-lg border bg-card px-4 py-3 text-sm shadow-lg sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <p className="font-medium">Install MediFlow IQ</p>
          <p className="text-xs text-muted-foreground">
            MediFlow IQ is from Brodev ·{" "}
            {ui === "ios" ? "Tap Share, then Add to Home Screen." : "Use it like an app, even offline."}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {ui === "prompt" && (
            <Button size="sm" onClick={() => void install()}>
              Install
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={dismiss}>
            {ui === "ios" ? "Got it" : "Not now"}
          </Button>
        </div>
      </div>
    </div>
  );
}
