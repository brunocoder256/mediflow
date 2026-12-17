"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { navItems } from "./sidebar-items";
import { NAV_PERMISSION_MAP } from "@/lib/permissions-catalog";
import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { MediFlowMark } from "@/components/brand/mediflow-logo";
import { useT } from "@/hooks/preferences-context";
import { cachedFetch } from "@/lib/offline/cached-fetch";

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

export function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const pathname = usePathname();
  const t = useT();
  const [permissions, setPermissions] = React.useState<string[] | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await cachedFetch<{ permissions?: string[] }>("/api/me");
        if (!cancelled) setPermissions(data.permissions ?? []);
      } catch {
        if (!cancelled) setPermissions([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = navItems.filter((item) => {
    if (permissions === null) return true; // show all while loading to avoid flash-empty
    const required = NAV_PERMISSION_MAP[item.href];
    if (!required) return true;
    if (permissions.includes(required)) return true;
    // legacy manage grants
    if (required.startsWith("users.") && permissions.includes("users.manage")) return true;
    if (required.startsWith("settings.") && permissions.includes("settings.manage")) return true;
    if (required.startsWith("customers.") && permissions.includes("customers.manage")) return true;
    // owners with many perms: if they have users.manage show almost everything already covered
    return false;
  });

  return (
    <aside
      className={cn(
        "hidden md:flex flex-col border-r bg-card transition-all duration-300",
        collapsed ? "w-[68px]" : "w-[240px]",
      )}
    >
      <div className="flex h-14 items-center border-b px-4">
        <Link href="/dashboard" className="flex items-center gap-2">
          <MediFlowMark size={28} />
          {!collapsed && <span className="font-semibold text-lg">MediFlow IQ</span>}
        </Link>
      </div>

      <nav className="flex-1 overflow-y-auto py-4">
        <ul className="space-y-1 px-2">
          {visible.map((item) => {
            const isActive = pathname === item.href || pathname?.startsWith(item.href + "/");
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150 border-l-2",
                    isActive
                      ? "bg-primary/10 text-primary border-primary shadow-sm"
                      : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground hover:translate-x-0.5",
                    collapsed && "justify-center px-2 border-l-0",
                  )}
                  title={collapsed ? t(item.titleKey) : undefined}
                >
                  <item.icon className={cn("h-5 w-5 shrink-0 transition-colors", isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground")} />
                  {!collapsed && <span className="truncate">{t(item.titleKey)}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t p-2">
        <button
          onClick={onToggle}
          className="flex w-full items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          {collapsed ? (
            <ChevronsRight className="h-5 w-5" />
          ) : (
            <>
              <ChevronsLeft className="h-5 w-5" />
              <span>{t("common.collapse")}</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
}
