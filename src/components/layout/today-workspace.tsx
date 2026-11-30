"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cachedFetch } from "@/lib/offline/cached-fetch";
import { NAV_PERMISSION_MAP } from "@/lib/permissions-catalog";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  ClipboardCheck,
  Package,
  Receipt,
  ShoppingCart,
  Sparkles,
  TrendingUp,
  Truck,
  type LucideIcon,
} from "lucide-react";

interface TodayWorkspaceProps {
  data: any;
  pendingCount: number;
}

interface MeResponse {
  id?: string;
  permissions?: string[];
  roles?: string[];
}

interface Task {
  id: string;
  title: string;
  detail: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
}

type Focus = "owner" | "cashier" | "sales" | "inventory" | "purchasing";

const money = new Intl.NumberFormat("en-UG", { style: "currency", currency: "UGX", maximumFractionDigits: 0 });

function canOpen(href: string, permissions: string[] | null) {
  if (permissions === null) return true;
  const required = NAV_PERMISSION_MAP[href];
  if (!required) return true;
  if (permissions.includes(required)) return true;
  if (required.startsWith("users.") && permissions.includes("users.manage")) return true;
  if (required.startsWith("settings.") && permissions.includes("settings.manage")) return true;
  if (required.startsWith("customers.") && permissions.includes("customers.manage")) return true;
  return false;
}

function focusFor(permissions: string[] | null, roles: string[]) {
  const p = permissions ?? [];
  const names = roles.map((role) => role.toLowerCase());
  if (names.some((role) => role.includes("owner") || role.includes("admin") || role.includes("manager"))) return "owner" as const;
  if (names.some((role) => role.includes("cashier"))) return "cashier" as const;
  if (names.some((role) => role.includes("pharmacist") || role.includes("inventory"))) return "inventory" as const;
  if (p.includes("users.manage") || p.includes("users.manage_permissions") || p.includes("reports.view_financial")) return "owner" as const;
  if (p.includes("cashier.process_payment")) return "cashier" as const;
  if (p.includes("sales.create")) return "sales" as const;
  if (p.includes("purchases.create") || p.includes("purchases.approve")) return "purchasing" as const;
  if (p.includes("inventory.view")) return "inventory" as const;
  return "owner" as const;
}

const focusLabel: Record<Focus, string> = {
  owner: "Owner overview",
  cashier: "Cash desk",
  sales: "Sales floor",
  inventory: "Stock room",
  purchasing: "Purchasing",
};

export function TodayWorkspace({ data, pendingCount }: TodayWorkspaceProps) {
  const [permissions, setPermissions] = React.useState<string[] | null>(null);
  const [roles, setRoles] = React.useState<string[]>([]);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await cachedFetch<MeResponse>("/api/me");
        if (!cancelled) {
          setPermissions(me.permissions ?? []);
          setRoles(me.roles ?? []);
        }
      } catch {
        if (!cancelled) setPermissions([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const focus = React.useMemo(() => focusFor(permissions, roles), [permissions, roles]);

  const tasks = React.useMemo(() => {
    const value = (n: unknown) => money.format(Number(n ?? 0));
    const all: Record<Focus, Task[]> = {
      owner: [
        { id: "profit", title: "Net profit today", detail: "See margins after expenses", href: "/reports", icon: TrendingUp, badge: value(data?.netProfit) },
        { id: "stock", title: "Low stock", detail: "Items at or below reorder level", href: "/inventory", icon: AlertTriangle, badge: String(data?.lowStock ?? 0) },
        { id: "cash", title: data?.openCashSession ? "Cash register open" : "Cash register closed", detail: "Reconcile before close", href: "/cash", icon: Banknote },
        { id: "purchases", title: "Pending purchases", detail: "Orders awaiting delivery", href: "/purchases", icon: Truck, badge: String(data?.pendingPurchases ?? 0) },
      ],
      cashier: [
        { id: "bill", title: "Process next bill", detail: "Collect payment and issue receipt", href: "/cashier", icon: Receipt },
        { id: "register", title: data?.openCashSession ? "Cash register open" : "Open cash register", detail: "Start or reconcile your shift", href: "/cash", icon: Banknote },
        { id: "sales", title: "Today's sales", detail: `${data?.todayCount ?? 0} transactions`, href: "/sales", icon: ShoppingCart, badge: value(data?.todaySales) },
      ],
      sales: [
        { id: "new-sale", title: "New sale", detail: "Search a product and complete a sale", href: "/pos", icon: ShoppingCart },
        { id: "today", title: "Today's sales", detail: "Review completed transactions", href: "/sales", icon: Receipt, badge: value(data?.todaySales) },
        { id: "products", title: "Product list", detail: "Check prices and stock quickly", href: "/products", icon: Package },
      ],
      inventory: [
        { id: "low", title: "Low stock", detail: "Plan a reorder", href: "/inventory", icon: AlertTriangle, badge: String(data?.lowStock ?? 0) },
        { id: "expiry", title: "Expiring soon", detail: "Batches within 30 days", href: "/inventory", icon: ClipboardCheck, badge: String(data?.expiringSoon ?? 0) },
        { id: "purchases", title: "Purchase orders", detail: `${data?.pendingPurchases ?? 0} awaiting delivery`, href: "/purchases", icon: Truck },
      ],
      purchasing: [
        { id: "orders", title: "Pending purchases", detail: "Orders awaiting delivery", href: "/purchases", icon: Truck, badge: String(data?.pendingPurchases ?? 0) },
        { id: "low", title: "Low stock", detail: "Build a purchase list", href: "/inventory", icon: AlertTriangle, badge: String(data?.lowStock ?? 0) },
        { id: "suppliers", title: "Suppliers", detail: "Review contacts and terms", href: "/suppliers", icon: Package },
      ],
    };
    return all[focus].filter((task) => canOpen(task.href, permissions));
  }, [data, focus, permissions]);

  if (!data) return null;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 border-b pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-sm font-medium">
            <Sparkles className="h-4 w-4 text-primary" />
            Today workspace
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">Role-aware shortcuts built from today&apos;s figures.</p>
        </div>
        <Badge variant="outline" className="text-xs">{focusLabel[focus]}</Badge>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tasks.length ? tasks.map((task) => (
          <button
            key={task.id}
            type="button"
            onClick={() => window.location.assign(task.href)}
            className="group flex h-full flex-col items-start gap-2 rounded-lg border p-3 text-left transition-colors hover:bg-accent"
          >
            <div className="flex w-full items-center justify-between gap-2">
              <div className="rounded-md bg-primary/10 p-2 text-primary">
                <task.icon className="h-4 w-4" />
              </div>
              {task.badge && <Badge variant="secondary" className="text-[11px]">{task.badge}</Badge>}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium">{task.title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{task.detail}</p>
            </div>
            <span className="mt-auto flex items-center gap-1 text-xs font-medium text-primary">
              Open
              <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
            </span>
          </button>
        )) : (
          <p className="text-sm text-muted-foreground">No role-specific shortcuts available for this account.</p>
        )}
        {pendingCount > 0 && (
          <button
            type="button"
            onClick={() => window.location.assign("/sync")}
            className="group flex h-full flex-col items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-left transition-colors hover:bg-amber-100"
          >
            <div className="flex w-full items-center justify-between gap-2">
              <div className="rounded-md bg-amber-500/15 p-2 text-amber-700"><AlertTriangle className="h-4 w-4" /></div>
              <Badge variant="warning" className="text-[11px]">{pendingCount}</Badge>
            </div>
            <p className="text-sm font-medium">Offline sales waiting</p>
            <p className="text-xs text-muted-foreground">Open Sync Center to push them when online.</p>
            <span className="mt-auto flex items-center gap-1 text-xs font-medium text-amber-700">Review <ArrowRight className="h-3 w-3" /></span>
          </button>
        )}
      </CardContent>
    </Card>
  );
}
