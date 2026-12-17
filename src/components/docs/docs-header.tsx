"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, Menu, X } from "lucide-react";
import { MediFlowMark } from "@/components/brand/mediflow-logo";
import { DocsSearch } from "./docs-search";
import { DocsMobileNavigation } from "./docs-mobile-navigation";

export function DocsHeader() {
  const [menuOpen, setMenuOpen] = React.useState(false);
  const pathname = usePathname();

  React.useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  return (
    <header className="sticky top-0 z-50 w-full border-b border-slate-200 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/90">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <Link href="/" aria-label="MediFlow IQ home" className="shrink-0">
            <MediFlowMark size={34} priority />
          </Link>
          <Link
            href="/"
            className="hidden text-base font-bold tracking-tight text-teal-700 hover:text-teal-800 sm:inline dark:text-teal-400 dark:hover:text-teal-300"
          >
            MediFlow IQ
          </Link>
          <span aria-hidden className="hidden h-5 w-px bg-slate-200 sm:block dark:bg-slate-700" />
          <Link
            href="/docs"
            className="truncate rounded-md px-2 py-1.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            Documentation
          </Link>
        </div>

        <div className="hidden items-center gap-3 lg:flex">
          <DocsSearch variant="compact" className="w-64" />
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to site
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          className="inline-flex items-center justify-center rounded-md p-2 text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 lg:hidden dark:text-slate-200 dark:hover:bg-slate-800"
          aria-expanded={menuOpen}
          aria-controls="docs-mobile-navigation"
          aria-label={menuOpen ? "Close documentation navigation" : "Open documentation navigation"}
        >
          {menuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      <DocsMobileNavigation open={menuOpen} onClose={() => setMenuOpen(false)} />
    </header>
  );
}
