"use client";

import * as React from "react";
import { BellRing, BellOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { disablePush, getPushStatus, subscribeToPush, type PushStatus } from "@/lib/push-client";

export function PushNotificationsCard() {
  const [status, setStatus] = React.useState<PushStatus>("checking");
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();

  React.useEffect(() => {
    let cancelled = false;
    getPushStatus()
      .then((next) => { if (!cancelled) setStatus(next); })
      .catch(() => { if (!cancelled) setStatus("unsupported"); });
    return () => { cancelled = true; };
  }, []);

  const enable = async (silent = false) => {
    setBusy(true);
    try {
      const result = await subscribeToPush();
      if (result === "enabled") {
        setStatus("enabled");
        if (!silent) toast({ title: "Phone notifications enabled", description: "You will receive alerts even when the app is closed." });
      } else if (result === "denied") {
        setStatus("disabled");
        if (!silent) toast({ title: "Permission denied", description: "Allow notifications in your browser to receive alerts.", variant: "error" });
      } else {
        setStatus("unsupported");
        if (!silent) toast({ title: "Push is not configured", description: "Ask your administrator to set VAPID keys.", variant: "error" });
      }
    } catch {
      setStatus("disabled");
      if (!silent) toast({ title: "Could not enable notifications", variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      await disablePush();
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
                  : "Get alerts for sales, approvals, plan requests and low stock."}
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
          <Button onClick={() => void enable()} disabled={status === "unsupported"} loading={busy} loadingLabel="Enabling...">
            <BellRing className="h-4 w-4 mr-2" />
            Enable notifications
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
