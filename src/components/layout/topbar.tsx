"use client";

import { useCallback, useEffect, useState } from "react";
import { createBrowserClient } from "@/lib/supabase/client";
import { performLogout } from "@/lib/logout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { cacheGate, planTierLabel, type TrialGate } from "@/lib/trial-utils";
import { ThemeToggle } from "./theme-toggle";
import { NotificationsMenu } from "./notifications-menu";
import { HelpMenu } from "./help-menu";
import { HelpAssistantButton } from "./help-assistant-button";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { useBranch } from "@/hooks/branch-context";
import { useRegion, useT } from "@/hooks/preferences-context";
import { CountryFlag } from "@/components/ui/country-flag";
import {
  Menu,
  User,
  Settings,
  CheckCircle2,
  AlertCircle,
  Wifi,
  WifiOff,
  ChevronsUpDown,
  LogOut,
  Sparkles,
  ArrowUpRight,
} from "lucide-react";

interface TopbarProps {
  onMenuClick: () => void;
  title?: string;
  children?: React.ReactNode;
}

function isPharmacyTier(tier: string): boolean {
  return tier === "pro" || tier === "enterprise" || tier === "pharmacy";
}

export function Topbar({ onMenuClick, title, children }: TopbarProps) {
  const [user, setUser] = useState<{ name: string; email: string; avatar: string }>({
    name: "User",
    email: "",
    avatar: "",
  });
  const { toast } = useToast();
  const { isOnline, wasOffline } = useOnlineStatus();
  const { branches, currentBranchId, defaultBranchId, setCurrentBranch } = useBranch();
  const [gate, setGate] = useState<TrialGate | null>(null);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeNote, setUpgradeNote] = useState("");
  const [upgradeBusy, setUpgradeBusy] = useState(false);
  const { country, countryCode } = useRegion();
  const t = useT();

  const currentBranch = branches.find((b) => b.id === currentBranchId) ?? null;
  const planTier = gate?.plan_tier ?? "starter";

  const loadGate = useCallback(async () => {
    try {
      const res = await fetch("/api/trial", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data && !data.error) {
        setGate(data);
        cacheGate(data);
      }
    } catch {
      return;
    }
  }, []);

  useEffect(() => {
    void loadGate();
  }, [loadGate]);

  const submitUpgrade = async () => {
    setUpgradeBusy(true);
    try {
      const res = await fetch("/api/plan/upgrade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: upgradeNote }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({ title: "Upgrade request failed", description: json.error ?? "Please try again.", variant: "error" });
        return;
      }
      toast({
        title: "Upgrade requested",
        description: "Your Pharmacy plan is waiting for confirmation. All your data stays untouched.",
        variant: "success",
      });
      setUpgradeOpen(false);
      setUpgradeNote("");
      await loadGate();
    } catch {
      toast({ title: "Upgrade request failed", description: "Network error. Please try again.", variant: "error" });
    } finally {
      setUpgradeBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await performLogout();
    } catch (err) {
      console.error("[logout] failed", err);
    } finally {
      window.location.assign("/auth/login");
    }
  };

  useEffect(() => {
    const supabase = createBrowserClient();
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) {
        setUser({
          name: data.user.user_metadata?.full_name || data.user.email?.split("@")[0] || "User",
          email: data.user.email || "",
          avatar: data.user.user_metadata?.avatar_url || "",
        });
      }
    });
  }, []);

  return (
    <>
    <header className="flex h-14 items-center border-b bg-card px-4 lg:px-6">
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="icon"
          className="md:hidden"
          onClick={onMenuClick}
        >
          <Menu className="h-5 w-5" />
          <span className="sr-only">{t("topbar.toggleMenu")}</span>
        </Button>
        {title && (
          <h1 className="text-lg font-semibold">{title}</h1>
        )}
        {children}
      </div>

      <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              className="flex h-9 shrink-0 items-center justify-center gap-2 px-2.5 lg:px-4"
              title="Your plan"
            >
              <span className="text-sm font-medium lg:hidden">Upgrade</span>
              <Sparkles className="hidden h-4 w-4 text-primary lg:block" />
              <span className="hidden text-sm text-muted-foreground lg:inline">Plan:</span>
              <span className="hidden text-sm font-medium lg:inline">{planTierLabel(planTier)}</span>
              {gate?.pending_upgrade && (
                <Badge variant="warning" className="hidden px-1.5 py-0 text-[10px] lg:inline-flex">Pending</Badge>
              )}
              <ChevronsUpDown className="hidden h-3.5 w-3.5 text-muted-foreground lg:block" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-64" align="end">
            <DropdownMenuLabel>Current plan: {planTierLabel(planTier)}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {isPharmacyTier(planTier) ? (
              <div className="px-3 py-2 text-sm text-muted-foreground">You are on the {planTierLabel(planTier)} plan.</div>
            ) : gate?.pending_upgrade ? (
              <div className="px-3 py-2 text-sm text-muted-foreground">
                Your Pharmacy upgrade is waiting for confirmation.
              </div>
            ) : (
              <DropdownMenuItem onSelect={() => setUpgradeOpen(true)}>
                <ArrowUpRight className="mr-2 h-4 w-4" />
                <span>Upgrade to Pharmacy</span>
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <div className="px-3 py-2 text-xs text-muted-foreground">
              Upgrading keeps all branches, products, sales and customers.
            </div>
          </DropdownMenuContent>
        </DropdownMenu>

        {countryCode && (
          <div
            className="hidden sm:flex items-center gap-1.5 h-9 px-2.5 rounded-md border bg-card"
            title={country ? t("topbar.operatingCountry", { country }) : t("topbar.operatingCountryGeneric")}
            aria-label={country ? t("topbar.operatingCountry", { country }) : t("topbar.operatingCountryGeneric")}
          >
            <CountryFlag
              code={countryCode}
              className="h-4 w-6 rounded-[3px] shadow-sm ring-1 ring-black/10"
            />
            <span className="text-xs font-medium text-muted-foreground">
              {countryCode}
            </span>
          </div>
        )}

        {/* Branch Selector — only authorized branches */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              className="hidden sm:flex items-center gap-2 h-9"
              title={t("topbar.switchBranch")}
            >
              <span className="text-muted-foreground text-sm">{t("topbar.branch")}:</span>
              <span className="font-medium text-sm">
                {currentBranch ? currentBranch.name : defaultBranchId ? t("topbar.selectBranch") : "—"}
              </span>
              <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56" align="start">
            <DropdownMenuLabel>{t("topbar.authorizedBranches")}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {branches.length === 0 ? (
              <div className="px-3 py-2 text-sm text-muted-foreground">{t("topbar.noBranchAccess")}</div>
            ) : (
              branches.map((b) => (
                <DropdownMenuItem key={b.id} onClick={() => setCurrentBranch(b.id)}>
                  <span className="flex-1">{b.name}</span>
                  <span className="text-xs text-muted-foreground">{b.code}</span>
                  {b.id === currentBranchId && <CheckCircle2 className="ml-2 h-4 w-4 text-green-600" />}
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Online/Offline Status — real server-reachability based */}
        <div className="flex items-center gap-2" title={isOnline ? t("topbar.serverReachable") : t("topbar.serverUnreachable")}>
          {isOnline ? (
            <div className="flex items-center gap-1 text-green-600">
              <Wifi className="h-4 w-4" />
              <span className="text-xs hidden sm:inline">{wasOffline ? t("common.backOnline") : t("common.online")}</span>
            </div>
          ) : (
            <div className="flex items-center gap-1 text-red-600">
              <WifiOff className="h-4 w-4" />
              <span className="text-xs hidden sm:inline">{t("common.offline")}</span>
              <AlertCircle className="h-3.5 w-3.5 text-red-500" />
            </div>
          )}
          {wasOffline && isOnline && (
            <span className="text-xs text-green-700 animate-pulse sm:hidden" aria-hidden>{t("common.reconnected")}</span>
          )}
        </div>

        {/* Notifications — real, live from the database */}
        <NotificationsMenu />

        {/* Ask MediFlow IQ — context-aware help assistant */}
        <HelpAssistantButton />

        {/* Help — in-app documentation & tutorials */}
        <HelpMenu />

        {/* Logout */}
        <Button
          variant="ghost"
          size="icon"
          className="relative h-9 w-9"
          title={t("topbar.logout")}
          onClick={handleLogout}
        >
          <LogOut className="h-4 w-4 text-destructive" />
          <span className="sr-only">{t("topbar.logout")}</span>
        </Button>

        {/* Theme Toggle */}
        <ThemeToggle />

        {/* User Profile */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="relative h-9 w-9 rounded-full">
              <Avatar className="h-9 w-9">
                {user.avatar && <AvatarImage src={user.avatar} alt={user.name} />}
                <AvatarFallback>{user.name.slice(0, 2).toUpperCase()}</AvatarFallback>
              </Avatar>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56" align="end">
            <DropdownMenuLabel>
              <div className="flex flex-col space-y-1">
                <p className="text-sm font-medium">{user.name}</p>
                <p className="text-xs text-muted-foreground">{user.email}</p>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => window.location.assign("/users")}>
              <User className="mr-2 h-4 w-4" />
              <span>{t("topbar.myAccountTeam")}</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => window.location.assign("/settings")}>
              <Settings className="mr-2 h-4 w-4" />
              <span>{t("topbar.settings")}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>

    <Dialog open={upgradeOpen} onOpenChange={setUpgradeOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Upgrade to the Pharmacy plan</DialogTitle>
          <DialogDescription>
            Move from Drug Shop to Pharmacy without losing any data. Your organization, branches, products,
            sales and customer records stay exactly where they are — only the plan changes.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="rounded-md bg-muted/40 p-3 text-xs text-muted-foreground">
            Submit a request and the MediFlow team will confirm it. Your current plan stays active until the
            upgrade is approved.
          </div>
          <div className="space-y-2">
            <label htmlFor="upgrade-note" className="text-sm font-medium">
              Note for the team <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <textarea
              id="upgrade-note"
              className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              placeholder="e.g. Payment completed — please upgrade my account"
              maxLength={500}
              value={upgradeNote}
              onChange={(e) => setUpgradeNote(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setUpgradeOpen(false)} disabled={upgradeBusy}>
            Cancel
          </Button>
          <Button onClick={submitUpgrade} loading={upgradeBusy} loadingLabel="Submitting...">
            Request Upgrade
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}