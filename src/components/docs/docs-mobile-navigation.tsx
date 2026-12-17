"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { DOC_CATEGORIES, docsCategoryHref } from "@/lib/docs/navigation";
import { DocsSearch } from "./docs-search";

export function DocsMobileNavigation({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const pathname = usePathname();
  if (!open) return null;

  return (
    <div
      id="docs-mobile-navigation"
      className="border-t border-slate-200 bg-white/95 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-slate-950/95"
    >
      <div className="mx-auto w-full max-w-7xl px-4 py-4 sm:px-6">
        <DocsSearch variant="compact" onNavigate={onClose} />
        <nav className="mt-4 flex flex-col" aria-label="Documentation">
          <Link
            href="/docs"
            onClick={onClose}
            className={cn(
              "rounded-md px-3 py-2.5 text-sm font-semibold transition-colors",
              pathname === "/docs"
                ? "bg-teal-50 text-teal-800 dark:bg-teal-900/40 dark:text-teal-200"
                : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800",
            )}
          >
            Documentation home
          </Link>
          {DOC_CATEGORIES.map((category) => {
            const href = docsCategoryHref(category.slug);
            const active = pathname.startsWith(href);
            return (
              <Link
                key={category.slug}
                href={href}
                onClick={onClose}
                className={cn(
                  "rounded-md px-3 py-2.5 text-sm transition-colors",
                  active
                    ? "bg-teal-50 font-semibold text-teal-800 dark:bg-teal-900/40 dark:text-teal-200"
                    : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800",
                )}
              >
                {category.title}
              </Link>
            );
          })}
        </nav>
        <div className="mt-3 flex flex-col gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
          <Link
            href="/"
            onClick={onClose}
            className="rounded-md px-3 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Back to MediFlow IQ
          </Link>
          <Link
            href="/contact"
            onClick={onClose}
            className="rounded-md px-3 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Contact support
          </Link>
        </div>
      </div>
    </div>
  );
}
