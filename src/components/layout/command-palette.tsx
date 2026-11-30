"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { navItems } from "@/components/layout/sidebar-items";
import { NAV_PERMISSION_MAP } from "@/lib/permissions-catalog";
import { cachedFetch } from "@/lib/offline/cached-fetch";
import { useT } from "@/hooks/preferences-context";
import { ArrowDown, ArrowUp, CornerDownLeft, HelpCircle, Search, type LucideIcon } from "lucide-react";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface MeResponse {
  permissions?: string[];
}

interface CommandItem {
  id: string;
  title: string;
  subtitle: string;
  keywords: string;
  icon: LucideIcon;
  href?: string;
  action?: () => void;
}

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

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const router = useRouter();
  const pathname = usePathname();
  const t = useT();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);
  const [permissions, setPermissions] = React.useState<string[] | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await cachedFetch<MeResponse>("/api/me");
        if (!cancelled) setPermissions(me.permissions ?? []);
      } catch {
        if (!cancelled) setPermissions([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      if (pathname === "/pos" || pathname.startsWith("/pos/")) return;
      event.preventDefault();
      onOpenChange(!open);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpenChange, open, pathname]);

  React.useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  React.useEffect(() => {
    setActive(0);
  }, [query]);

  React.useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const commands = React.useMemo(() => {
    const navCommands: CommandItem[] = navItems
      .filter((item) => canOpen(item.href, permissions))
      .map((item) => ({
        id: item.href,
        title: t(item.titleKey),
        subtitle: item.title,
        keywords: `${item.title} ${t(item.titleKey)} ${item.href}`.toLowerCase(),
        icon: item.icon,
        href: item.href,
      }));
    const helpCommand: CommandItem = {
      id: "help",
      title: "Help & tutorials",
      subtitle: "Open in-app documentation",
      keywords: "help documentation docs tutorials support guide",
      icon: HelpCircle,
      action: () => window.dispatchEvent(new Event("mediflow:open-help")),
    };
    const all = [...navCommands, helpCommand];
    const needle = query.trim().toLowerCase();
    return needle ? all.filter((item) => `${item.title} ${item.subtitle} ${item.keywords}`.toLowerCase().includes(needle)) : all;
  }, [permissions, query, t]);

  const run = (item: CommandItem) => {
    onOpenChange(false);
    if (item.action) {
      item.action();
      return;
    }
    if (item.href) router.push(item.href);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[18%] flex max-w-xl translate-y-0 flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b px-4 py-3 pr-12 text-left">
          <DialogTitle className="flex items-center gap-2 text-sm">
            <Search className="h-4 w-4 text-primary" />
            Quick actions
          </DialogTitle>
          <DialogDescription className="text-xs">Search pages and jump straight there.</DialogDescription>
        </DialogHeader>
        <div className="px-4 py-3">
          <Input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActive((current) => Math.min(current + 1, Math.max(commands.length - 1, 0)));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setActive((current) => Math.max(current - 1, 0));
              } else if (event.key === "Enter") {
                event.preventDefault();
                const item = commands[active];
                if (item) run(item);
              }
            }}
            placeholder="Search dashboard, POS, inventory…"
            aria-label="Search quick actions"
          />
        </div>
        <div className="max-h-[50vh] overflow-y-auto border-t px-2 py-2">
          {commands.length ? commands.map((item, index) => (
            <button
              key={item.id}
              type="button"
              onMouseEnter={() => setActive(index)}
              onClick={() => run(item)}
              className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left transition-colors ${index === active ? "bg-accent" : "hover:bg-accent/60"}`}
            >
              <item.icon className="h-4 w-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{item.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{item.subtitle}</span>
              </span>
              {index === active && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
            </button>
          )) : (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">No matching actions.</p>
          )}
        </div>
        <div className="flex items-center gap-3 border-t bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1"><ArrowUp className="h-3 w-3" /><ArrowDown className="h-3 w-3" /> to navigate</span>
          <span className="flex items-center gap-1"><CornerDownLeft className="h-3 w-3" /> to open</span>
          <span className="ml-auto hidden sm:inline">Ctrl/⌘ K to toggle</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
