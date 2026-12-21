"use client";

import * as React from "react";
import {
  isTrialActive,
  isPaidActive,
  daysLeftInTrial,
  daysLeftInAccess,
  cyclesLeftInAccess,
  cacheGate,
  readCachedGate,
  type TrialGate,
} from "@/lib/trial-utils";
import { Phone } from "lucide-react";
import { getIdentityScope } from "@/lib/offline/identity";
import { useSessionContext } from "@/hooks/session-context";
import { formatBillingDate } from "@/lib/billing";

export function TrialBanner({ gate }: { gate?: TrialGate | null }) {
  const { gate: sessionGate } = useSessionContext();
  const identityScope = getIdentityScope();
  // Prefer the fresh server gate, but fall back to the last-known cached gate so
  // the countdown still renders (and still counts down) while offline.
  const serverGate = sessionGate ?? gate ?? null;
  const [effective, setEffective] = React.useState<TrialGate | null>(() => serverGate ?? readCachedGate(identityScope));
  const effectiveRef = React.useRef(effective);
  effectiveRef.current = effective;
  const gateRef = React.useRef(serverGate);
  gateRef.current = serverGate;

  // Keep the cache in sync with the freshest server data.
  React.useEffect(() => {
    setEffective(serverGate ?? readCachedGate(identityScope));
  }, [serverGate, identityScope]);

  React.useEffect(() => {
    if (serverGate) {
      cacheGate(serverGate, identityScope);
      setEffective(serverGate);
    }
  }, [serverGate, identityScope]);

  const [live, setLive] = React.useState(() =>
    isTrialActive(effective) ? daysLeftInTrial(effective) : isPaidActive(effective) ? daysLeftInAccess(effective) : 0,
  );

  React.useEffect(() => {
    const compute = () => {
      const g = effectiveRef.current;
      setLive(isTrialActive(g) ? daysLeftInTrial(g) : isPaidActive(g) ? daysLeftInAccess(g) : 0);
      const t = isTrialActive(g) ? daysLeftInTrial(g) : isPaidActive(g) ? daysLeftInAccess(g) : 0;
      if (t === 0 && gateRef.current) {
        // Expired while the dashboard is open and the server still thinks it's
        // active — let the gate refresh handle the transition.
        window.location.reload();
      }
    };
    compute();
    const t = setInterval(compute, 60_000);
    return () => clearInterval(t);
  }, []);

  if (!isTrialActive(effective) && !isPaidActive(effective)) return null;
  const isTrial = isTrialActive(effective);
  if (live <= 0) return null;

  const cyclesLeft = cyclesLeftInAccess(effective);

  const phone1 = effective?.contact_phone_1 ?? "0768082948";
  const phone2 = effective?.contact_phone_2 ?? "0746047086";
  const billingCycle = effective?.billing_cycle || formatBillingDate(isTrial ? effective?.trial_ends_at : effective?.access_ends_at);

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-md border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <span>
        {isTrial ? (
          <>
            MediFlow IQ billing cycle is on <span className="font-semibold">{billingCycle}</span>. Settle your payment
            by this billing day to keep using the system. You have{" "}
            <span className="font-semibold">
              {live} day{live !== 1 ? "s" : ""}
            </span>{" "}
            left.
          </>
        ) : (
          <>
            MediFlow IQ billing cycle is on <span className="font-semibold">{billingCycle}</span>. Settle your payment
            by this billing day. Paid access ends in{" "}
            <span className="font-semibold">
              {live} day{live !== 1 ? "s" : ""}
            </span>
            {cyclesLeft > 0 && (
              <span className="text-muted-foreground"> · {cyclesLeft} cycle{cyclesLeft !== 1 ? "s" : ""} remaining</span>
            )}
            .
          </>
        )}
      </span>
      <span className="flex items-center gap-1 text-xs font-medium">
        <Phone className="h-3.5 w-3.5" />
        {phone1} / {phone2}
      </span>
    </div>
  );
}
