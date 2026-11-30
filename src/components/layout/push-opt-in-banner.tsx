"use client";

import * as React from "react";
import { BellRing, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { getPushStatus, subscribeToPush } from "@/lib/push-client";

const DISMISS_KEY = "mediflow.push.optin.dismissed";

export function PushOptInBanner() {
  const [visible, setVisible] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();

  React.useEffect(() => {
    let cancelled = false;
    const check = async () => {
      if (typeof window === "undefined" || window.localStorage.getItem(DISMISS_KEY)) return;
      const status = await getPushStatus().catch(() => "unsupported" as const);
      if (!cancelled && status === "disabled" && Notification.permission !== "denied") setVisible(true);
    };
    void check();
    return () => { cancelled = true; };
  }, []);

  const dismiss = () => {
    window.localStorage.setItem(DISMISS_KEY, "1");
    setVisible(false);
  };

  const enable = async () => {
    setBusy(true);
    try {
      const result = await subscribeToPush();
      window.localStorage.setItem(DISMISS_KEY, "1");
      setVisible(false);
      if (result === "enabled") {
        toast({ title: "Phone notifications enabled", description: "Sale and stock alerts will reach this device.", variant: "success" });
      } else if (result === "denied") {
        toast({ title: "Notification permission denied", description: "You can enable it later in Settings.", variant: "warning" });
      }
    } catch {
      toast({ title: "Could not enable notifications", description: "Try again from Settings.", variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  if (!visible) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex max-w-sm items-start gap-3 rounded-lg border bg-card p-4 shadow-lg">
      <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
      <div className="flex-1 space-y-2">
        <p className="text-sm font-medium">Get sale alerts on this phone</p>
        <p className="text-xs text-muted-foreground">One-time setup. Your browser will ask permission — nothing is enabled until you allow it.</p>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => void enable()} loading={busy} loadingLabel="Enabling...">Enable</Button>
          <Button size="sm" variant="ghost" onClick={dismiss}>Not now</Button>
        </div>
      </div>
      <Button variant="ghost" size="icon" className="h-6 w-6" onClick={dismiss} aria-label="Dismiss">
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}
