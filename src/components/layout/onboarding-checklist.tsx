"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cachedFetch } from "@/lib/offline/cached-fetch";
import { ArrowRight, Check, ClipboardCheck, Package, ShoppingCart, Users, X, type LucideIcon } from "lucide-react";

interface OnboardingChecklistProps {
  data: any;
}

interface MeResponse {
  id?: string;
  permissions?: string[];
}

interface SetupStep {
  id: string;
  title: string;
  detail: string;
  href: string;
  icon: LucideIcon;
  required: string;
  trackVisit: boolean;
}

interface ChecklistState {
  completed: Record<string, boolean>;
  dismissed: boolean;
}

const STEPS: SetupStep[] = [
  { id: "product", title: "Add your first product", detail: "Build a searchable catalogue with price and stock", href: "/products", icon: Package, required: "products.view", trackVisit: true },
  { id: "sale", title: "Complete a first sale", detail: "Try the POS from search to receipt", href: "/pos", icon: ShoppingCart, required: "sales.create", trackVisit: false },
  { id: "inventory", title: "Check stock alerts", detail: "Review low stock and expiring batches", href: "/inventory", icon: ClipboardCheck, required: "inventory.view", trackVisit: true },
  { id: "team", title: "Invite your team", detail: "Set roles so staff see only what they need", href: "/users", icon: Users, required: "users.view", trackVisit: true },
];

function canOpen(required: string, permissions: string[]) {
  if (permissions.includes(required)) return true;
  if (required.startsWith("users.") && permissions.includes("users.manage")) return true;
  if (required.startsWith("settings.") && permissions.includes("settings.manage")) return true;
  if (required.startsWith("customers.") && permissions.includes("customers.manage")) return true;
  return false;
}

function readState(key: string, fallback: ChecklistState): ChecklistState {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ChecklistState>;
    return {
      completed: parsed.completed && typeof parsed.completed === "object" ? parsed.completed : {},
      dismissed: Boolean(parsed.dismissed),
    };
  } catch {
    return fallback;
  }
}

export function OnboardingChecklist({ data }: OnboardingChecklistProps) {
  const pathname = usePathname();
  const [me, setMe] = React.useState<MeResponse | null>(null);
  const [meLoaded, setMeLoaded] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const [state, setState] = React.useState<ChecklistState>({ completed: {}, dismissed: false });

  const hasActivity = React.useMemo(
    () => Number(data?.todayCount ?? 0) > 0 || (Array.isArray(data?.recentTxns) && data.recentTxns.length > 0),
    [data],
  );
  const storageKey = React.useMemo(() => `mediflow:onboarding:v1:${me?.id ?? "anonymous"}`, [me?.id]);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await cachedFetch<MeResponse>("/api/me");
        if (!cancelled) setMe(response);
      } catch {
        if (!cancelled) setMe({});
      } finally {
        if (!cancelled) setMeLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  React.useEffect(() => {
    if (!meLoaded) return;
    setReady(false);
    setState(readState(storageKey, { completed: {}, dismissed: hasActivity }));
    setReady(true);
  }, [meLoaded, storageKey]);

  React.useEffect(() => {
    if (!ready || !hasActivity) return;
    setState((prev) => {
      if (prev.dismissed && prev.completed.sale) return prev;
      return {
        dismissed: true,
        completed: { ...prev.completed, sale: true },
      };
    });
  }, [hasActivity, ready]);

  React.useEffect(() => {
    if (!ready || !meLoaded) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
    }
  }, [meLoaded, ready, state, storageKey]);

  React.useEffect(() => {
    if (!ready || !pathname) return;
    const match = STEPS.find((step) => step.trackVisit && (pathname === step.href || pathname.startsWith(`${step.href}/`)));
    if (!match) return;
    setState((prev) => prev.completed[match.id] ? prev : { ...prev, completed: { ...prev.completed, [match.id]: true } });
  }, [pathname, ready]);

  const visibleSteps = React.useMemo(() => {
    const permissions = me?.permissions ?? [];
    return STEPS.filter((step) => canOpen(step.required, permissions));
  }, [me?.permissions]);

  const completed = React.useMemo(() => {
    const result = { ...state.completed };
    if (hasActivity) result.sale = true;
    if (data && Number(data.lowStock ?? 0) === 0 && Number(data.expiringSoon ?? 0) === 0 && Number(data.expired ?? 0) === 0) result.inventory = true;
    return result;
  }, [data, hasActivity, state.completed]);

  const doneCount = visibleSteps.filter((step) => completed[step.id]).length;
  const allDone = visibleSteps.length > 0 && doneCount === visibleSteps.length;

  if (!ready || !data || state.dismissed || allDone || visibleSteps.length === 0) return null;

  const progress = Math.round((doneCount / visibleSteps.length) * 100);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 border-b pb-3">
        <div>
          <CardTitle className="text-sm font-medium">Get set up in minutes</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">A short checklist for a smoother first week.</p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          aria-label="Dismiss setup checklist"
          onClick={() => setState((prev) => ({ ...prev, dismissed: true }))}
        >
          <X className="h-4 w-4" />
        </Button>
      </CardHeader>
      <CardContent className="space-y-3 pt-4">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{doneCount} of {visibleSteps.length} complete</span>
          <span>{progress}%</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${progress}%` }} />
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {visibleSteps.map((step) => {
            const isDone = Boolean(completed[step.id]);
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => window.location.assign(step.href)}
                className="flex items-start gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-accent"
              >
                <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${isDone ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground"}`}>
                  {isDone ? <Check className="h-3 w-3" /> : <step.icon className="h-3 w-3" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm font-medium ${isDone ? "text-muted-foreground line-through" : ""}`}>{step.title}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{step.detail}</span>
                </span>
                {!isDone && <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />}
              </button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
