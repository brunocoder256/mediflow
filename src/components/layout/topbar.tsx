"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  fetchForSession,
  getActiveIdentity,
  getIdentityScope,
  getSessionGeneration,
  isIdentityCurrent,
} from "@/lib/offline/identity";
import { performLogout } from "@/lib/logout";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cacheGate, readCachedGate, type TrialGate } from "@/lib/trial-utils";
import { ThemeToggle } from "./theme-toggle";
import { NotificationsMenu } from "./notifications-menu";
import { UpgradeMenu } from "./upgrade-menu";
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
  Building2,
  LogOut,
  Search,
} from "lucide-react";

interface TopbarProps {
  onMenuClick: () => void;
  title?: string;
  children?: React.ReactNode;
  onOpenCommandPalette?: () => void;
}

export function Topbar({ onMenuClick, title, children, onOpenCommandPalette }: TopbarProps) {
  const identity = getActiveIdentity();
  const identityScope = getIdentityScope(identity);
  const router = useRouter();
  const [user, setUser] = useState<{ name: string; email: string; avatar: string }>({
    name: identity?.full_name || "User",
    email: identity?.email || "",
    avatar: identity?.avatar_url || "",
  });
  const { isOnline, wasOffline } = useOnlineStatus();
  const { branches, currentBranchId, defaultBranchId, setCurrentBranch } = useBranch();
  const [gate, setGate] = useState<TrialGate | null>(() => readCachedGate(identityScope));
  const { country, countryCode } = useRegion();
  const t = useT();

  const currentBranch = branches.find((b) => b.id === currentBranchId) ?? null;
  const planTier = gate?.plan_tier ?? "starter";

  const loadGate = useCallback(async () => {
    if (!identity || !identityScope) return;
    const generation = getSessionGeneration();
    try {
      const res = await fetchForSession("/api/trial", { cache: "no-store" }, generation);
      if (!res.ok) return;
      const data = await res.json();
      if (
        data &&
        !data.error &&
        data.organization_id === identity.organization_id &&
        isIdentityCurrent(identityScope, generation)
      ) {
        setGate(data);
        cacheGate(data, identityScope);
      }
    } catch {
      return;
    }
  }, [identity, identityScope]);

  useEffect(() => {
    void loadGate();
  }, [loadGate]);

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
    setUser({
      name: identity?.full_name || identity?.email?.split("@")[0] || "User",
      email: identity?.email || "",
      avatar: identity?.avatar_url || "",
    });
  }, [identity?.full_name, identity?.email, identity?.avatar_url, identityScope]);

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

      <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
        <div className="hidden md:block">
          <UpgradeMenu
            planTier={planTier}
            gate={gate}
            onGateRefresh={loadGate}
          />
        </div>

        {countryCode && (
          <div
            className="hidden md:flex items-center justify-center h-9 w-9 rounded-md border bg-card"
            title={country ? t("topbar.operatingCountry", { country }) : t("topbar.operatingCountryGeneric")}
            aria-label={country ? t("topbar.operatingCountry", { country }) : t("topbar.operatingCountryGeneric")}
          >
            <CountryFlag
              code={countryCode}
              className="h-4 w-6 rounded-[3px] shadow-sm ring-1 ring-black/10"
            />
          </div>
        )}

        {onOpenCommandPalette && (
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9"
            onClick={onOpenCommandPalette}
            title="Quick actions (Ctrl+K)"
            aria-label="Quick actions"
          >
            <Search className="h-4 w-4" />
          </Button>
        )}

        {/* Branch Selector — icon-only, label on hover */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              title={currentBranch ? `${t("topbar.branch")}: ${currentBranch.name}` : t("topbar.switchBranch")}
              aria-label={currentBranch ? `${t("topbar.branch")}: ${currentBranch.name}` : t("topbar.switchBranch")}
            >
              <Building2 className="h-4 w-4" />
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

        {/* Online/Offline Status — icon-only, details on hover */}
        <div
          className="flex h-9 w-9 items-center justify-center rounded-md"
          title={isOnline ? (wasOffline ? t("common.backOnline") : t("topbar.serverReachable")) : t("topbar.serverUnreachable")}
          aria-label={isOnline ? t("topbar.serverReachable") : t("topbar.serverUnreachable")}
        >
          {isOnline ? (
            <span className="relative flex items-center justify-center text-green-600">
              <Wifi className="h-4 w-4" />
              {wasOffline && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-green-500 animate-pulse" />}
            </span>
          ) : (
            <span className="relative flex items-center justify-center text-red-600">
              <WifiOff className="h-4 w-4" />
              <AlertCircle className="absolute -right-1 -top-1 h-3 w-3 text-red-500" />
            </span>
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
            <DropdownMenuItem onSelect={() => router.push("/users")}>
              <User className="mr-2 h-4 w-4" />
              <span>{t("topbar.myAccountTeam")}</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => router.push("/settings")}>
              <Settings className="mr-2 h-4 w-4" />
              <span>{t("topbar.settings")}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>

    </>
  );
}