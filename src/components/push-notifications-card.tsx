"use client";

import * as React from "react";
import { BellRing, BellOff, MonitorSmartphone, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import {
  DEFAULT_PUSH_PREFERENCES,
  describeCurrentDevice,
  disablePush,
  getPushPermission,
  getPushPreferences,
  getPushStatus,
  savePushPreferences,
  sendTestPush,
  subscribeToPush,
  type PushPreferences,
  type PushStatus,
} from "@/lib/push-client";

const CATEGORIES: Array<{
  key: keyof PushPreferences;
  label: string;
  description: string;
}> = [
  {
    key: "notify_sales",
    label: "Sales",
    description: "Completed sales — sent to the cashier and managers.",
  },
  {
    key: "notify_low_stock",
    label: "Low stock",
    description: "Items that have fallen below their reorder level.",
  },
  {
    key: "notify_expiry",
    label: "Expiry & expired stock",
    description: "Batches expiring soon or already past their expiry date.",
  },
  {
    key: "notify_purchases",
    label: "Pending purchases",
    description: "Purchase orders awaiting order confirmation or receipt.",
  },
  {
    key: "notify_other",
    label: "Account & platform alerts",
    description: "Plan, trial and other account notices.",
  },
];

function Toggle({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? "bg-primary" : "bg-muted"
      }`}
    >
      <span
        className={`inline-block h-5 w-5 transform rounded-full bg-background shadow transition-transform ${
          checked ? "translate-x-5" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

export function PushNotificationsCard() {
  const [status, setStatus] = React.useState<PushStatus>("checking");
  const [preferences, setPreferences] = React.useState<PushPreferences>(DEFAULT_PUSH_PREFERENCES);
  const [device, setDevice] = React.useState("This device");
  const [busy, setBusy] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [savingKey, setSavingKey] = React.useState<keyof PushPreferences | null>(null);
  const [permission, setPermission] = React.useState<NotificationPermission | "unsupported">("default");
  const { toast } = useToast();

  React.useEffect(() => {
    let cancelled = false;
    setDevice(describeCurrentDevice());
    setPermission(getPushPermission());
    getPushStatus()
      .then(async (next) => {
        if (cancelled) return;
        setStatus(next);
        if (next === "enabled") {
          const saved = await getPushPreferences();
          if (!cancelled && saved) setPreferences(saved);
        }
      })
      .catch(() => {
        if (!cancelled) setStatus("unsupported");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const enable = async () => {
    setBusy(true);
    try {
      const result = await subscribeToPush(preferences);
      setPermission(getPushPermission());
      if (result === "enabled") {
        setStatus("enabled");
        const saved = await getPushPreferences();
        if (saved) setPreferences(saved);
        toast({
          title: "Notifications enabled on this device",
          description: "Alerts will arrive here even when the app is closed.",
        });
      } else if (result === "denied") {
        setStatus("disabled");
        toast({
          title: "Notifications are turned off",
          description: "Allow notifications in your browser when you want alerts on this device.",
          variant: "warning",
        });
      } else {
        setStatus("unsupported");
        toast({
          title: "Push is not configured",
          description: "Ask your administrator to set VAPID keys.",
          variant: "error",
        });
      }
    } catch {
      setStatus("disabled");
      toast({ title: "Notifications weren't enabled", description: "Please try again.", variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      await disablePush();
      setStatus("disabled");
      toast({ title: "Notifications disabled on this device" });
    } catch {
      toast({ title: "Notifications are still on", description: "Please try again.", variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (key: keyof PushPreferences) => {
    if (status !== "enabled" || savingKey) return;
    const previous = preferences;
    const next = { ...preferences, [key]: !preferences[key] };
    setPreferences(next);
    setSavingKey(key);
    const saved = await savePushPreferences({ [key]: next[key] });
    setSavingKey(null);
    if (saved) {
      setPreferences(saved);
    } else {
      setPreferences(previous);
      toast({ title: "Preference wasn't saved", description: "Please try again.", variant: "error" });
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const result = await sendTestPush();
      if (!result) {
        toast({ title: "Test notification wasn't sent", description: "Please try again.", variant: "error" });
        return;
      }
      if (result.sent > 0) {
        toast({
          title: "Test notification sent",
          description: `Delivered to ${result.sent} of ${result.sent + result.failed} device${
            result.sent + result.failed === 1 ? "" : "s"
          }. Check this device's notification tray.`,
        });
      } else {
        toast({
          title: "Test notification wasn't sent",
          description: "The delivery service didn't accept it this time. Try turning notifications off and on again.",
          variant: "error",
        });
      }
    } finally {
      setTesting(false);
    }
  };

  const enabled = status === "enabled";
  const unsupported = status === "unsupported";
  const permissionBlocked = permission === "denied" || permission === "default";

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
            <BellRing className="h-5 w-5 text-primary" />
          </div>
          <div>
            <CardTitle>Notifications on this device</CardTitle>
            <CardDescription>
              {enabled
                ? "Enabled — choose which alerts pop up on this device, even when the app is closed."
                : unsupported
                  ? "Not available here — use HTTPS and a browser with push support."
                  : "Get sale, low stock and expiry alerts on this device, even when the app is closed."}
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <MonitorSmartphone className="h-4 w-4 text-muted-foreground" />
            <div>
              <p className="text-sm font-medium">{device}</p>
              <p className="text-xs text-muted-foreground">
                {enabled ? "Receiving push notifications" : "Notifications not enabled here"}
              </p>
            </div>
            <Badge variant={enabled ? "success" : "secondary"}>
              {status === "checking" ? "checking" : enabled ? "on" : unsupported ? "unavailable" : "off"}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            {enabled && (
              <Button variant="secondary" onClick={() => void test()} loading={testing} loadingLabel="Sending...">
                <Send className="mr-2 h-4 w-4" />
                Send test
              </Button>
            )}
            {enabled ? (
              <Button variant="outline" onClick={disable} loading={busy} loadingLabel="Disabling...">
                <BellOff className="mr-2 h-4 w-4" />
                Disable on this device
              </Button>
            ) : (
              <Button
                onClick={() => void enable()}
                disabled={unsupported || status === "checking"}
                loading={busy}
                loadingLabel="Enabling..."
              >
                <BellRing className="mr-2 h-4 w-4" />
                Enable on this device
              </Button>
            )}
          </div>
        </div>

        {permissionBlocked && (
          <div className="rounded-md border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            This browser is blocking notifications. Open this site&apos;s settings in your browser
            (the lock/tune icon next to the address) and set Notifications to <strong>Allow</strong>,
            then reload and enable again.
          </div>
        )}

        <div className="space-y-2">
          <p className="text-sm font-medium">Alert types</p>
          <div className="space-y-2">
            {CATEGORIES.map((category) => (
              <div
                key={category.key}
                className={`flex items-start justify-between gap-3 rounded-lg border p-3 ${
                  enabled ? "" : "opacity-60"
                }`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium">{category.label}</p>
                  <p className="text-xs text-muted-foreground">{category.description}</p>
                </div>
                <Toggle
                  checked={preferences[category.key]}
                  disabled={!enabled || Boolean(savingKey)}
                  label={`${category.label} notifications`}
                  onChange={() => void toggle(category.key)}
                />
              </div>
            ))}
          </div>
        </div>

        <p className="text-xs text-muted-foreground">
          These settings apply to this device only. Enable notifications separately on each phone,
          tablet or computer you use — signing in on another device never turns notifications off
          here. Alerts are delivered as long as the device has an internet connection.
        </p>
      </CardContent>
    </Card>
  );
}
