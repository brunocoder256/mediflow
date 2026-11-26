"use client";

import * as React from "react";
import { BellRing, BellOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { urlBase64ToUint8Array } from "@/lib/push-client";

type PushStatus = "checking" | "enabled" | "disabled" | "unsupported";

export function PushNotificationsCard() {
  const [status, setStatus] = React.useState<PushStatus>("checking");
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();

  const subscribe = React.useCallback(
    async (silent = false) => {
      if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || !window.isSecureContext) {
        setStatus("unsupported");
        return;
      }
      setBusy(true);
      try {
        const keyRes = await fetch("/api/push/public-key");
        if (!keyRes.ok) {
          setStatus("unsupported");
          if (!silent) toast({ title: "Push is not configured", description: "Ask your administrator to set VAPID keys.", variant: "error" });
          return;
        }
        const { publicKey } = (await keyRes.json()) as { publicKey: string };
        if (!publicKey) {
          setStatus("unsupported");
          return;
        }
        const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
        if (permission !== "granted") {
          setStatus("disabled");
          if (!silent) toast({ title: "Permission denied", description: "Allow notifications in your browser to receive alerts.", variant: "error" });
          return;
        }
        const registration = await navigator.serviceWorker.ready;
        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
          });
        }
        const json = subscription.toJSON();
        const saveRes = await fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            endpoint: json.endpoint,
            keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth },
            device_label: navigator.userAgent.slice(0, 120),
          }),
        });
        if (!saveRes.ok) throw new Error("Could not save subscription");
        setStatus("enabled");
        if (!silent) toast({ title: "Phone notifications enabled", description: "You will receive alerts even when the app is closed." });
      } catch {
        setStatus("disabled");
        if (!silent) toast({ title: "Could not enable notifications", variant: "error" });
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );

  React.useEffect(() => {
    let cancelled = false;
    const init = async () => {
      if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || !window.isSecureContext) {
        setStatus("unsupported");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (cancelled) return;
      setStatus(subscription ? "enabled" : "disabled");
      if (!subscription && Notification.permission === "granted") await subscribe(true);
    };
    init().catch(() => setStatus("unsupported"));
    return () => {
      cancelled = true;
    };
  }, [subscribe]);

  const disable = async () => {
    setBusy(true);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      const endpoint = subscription?.endpoint;
      if (subscription) await subscription.unsubscribe();
      await fetch("/api/push/subscribe", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      });
      setStatus("disabled");
      toast({ title: "Phone notifications disabled" });
    } catch {
      toast({ title: "Could not disable notifications", variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
            <BellRing className="h-5 w-5 text-primary" />
          </div>
          <div>
            <CardTitle>Phone notifications</CardTitle>
            <CardDescription>
              {status === "enabled"
                ? "Enabled — alerts arrive even when MediFlow IQ is closed."
                : status === "unsupported"
                  ? "Not available here — use HTTPS and a browser with push support."
                  : "Get alerts for approvals, plan requests and low stock."}
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {status === "enabled" ? (
          <Button variant="outline" onClick={disable} loading={busy} loadingLabel="Disabling...">
            <BellOff className="h-4 w-4 mr-2" />
            Disable notifications
          </Button>
        ) : (
          <Button onClick={() => subscribe()} disabled={status === "unsupported"} loading={busy} loadingLabel="Enabling...">
            <BellRing className="h-4 w-4 mr-2" />
            Enable notifications
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
