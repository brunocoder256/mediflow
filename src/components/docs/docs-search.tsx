"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, X, BookOpen, FileText, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { searchDocs } from "@/lib/docs/navigation";

interface DocsSearchProps {
  variant?: "hero" | "compact";
  className?: string;
  autoFocus?: boolean;
  onNavigate?: () => void;
}

export function DocsSearch({
  variant = "hero",
  className,
  autoFocus,
  onNavigate,
}: DocsSearchProps) {
  const router = useRouter();
  const inputId = React.useId();
  const [query, setQuery] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const results = React.useMemo(() => searchDocs(query), [query]);
  const hasQuery = query.trim().length > 0;
  const showPanel = open && hasQuery;
  const isHero = variant === "hero";

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (results[0]) {
      setOpen(false);
      onNavigate?.();
      router.push(results[0].href);
    }
  }

  return (
    <div className={cn("relative w-full", className)}>
      <form role="search" onSubmit={handleSubmit}>
        <label htmlFor={inputId} className="sr-only">
          Search documentation
        </label>
        <div className="relative">
          <Search
            className={cn(
              "pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400",
              isHero ? "h-5 w-5" : "h-4 w-4 left-3",
            )}
            aria-hidden="true"
          />
          <input
            id={inputId}
            type="search"
            value={query}
            autoFocus={autoFocus}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setOpen(false);
                setQuery("");
                event.currentTarget.blur();
              }
            }}
            placeholder={isHero ? "Search documentation…" : "Search docs…"}
            autoComplete="off"
            aria-controls={`${inputId}-results`}
            className={cn(
              "w-full rounded-xl border border-slate-200 bg-white text-slate-900 shadow-sm outline-none transition-colors placeholder:text-slate-400 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500",
              isHero ? "h-14 pl-12 pr-12 text-base" : "h-9 pl-9 pr-8 text-sm",
            )}
          />
          {hasQuery && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setOpen(false);
              }}
              aria-label="Clear search"
              className={cn(
                "absolute top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200",
                isHero ? "right-3" : "right-2",
              )}
            >
              <X className={isHero ? "h-5 w-5" : "h-4 w-4"} />
            </button>
          )}
        </div>
      </form>

      {showPanel && (
        <div
          id={`${inputId}-results`}
          aria-live="polite"
          className="absolute left-0 right-0 top-full z-40 mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          {results.length > 0 ? (
            <ul className="max-h-80 divide-y divide-slate-100 overflow-auto dark:divide-slate-800">
              {results.slice(0, 8).map((result) => {
                const Icon = result.type === "article" ? FileText : BookOpen;
                return (
                  <li key={`${result.type}-${result.href}`}>
                    <Link
                      href={result.href}
                      onClick={() => {
                        setOpen(false);
                        onNavigate?.();
                      }}
                      className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none dark:hover:bg-slate-800/60 dark:focus-visible:bg-slate-800/60"
                    >
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {result.title}
                          </span>
                          {result.categoryTitle && (
                            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              {result.categoryTitle}
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                          {result.description}
                        </span>
                      </span>
                      <ArrowRight
                        className="mt-1.5 h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="px-4 py-5">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                No results for &ldquo;{query.trim()}&rdquo;
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Detailed guides are still being added. Try a broader term such as
                &ldquo;inventory&rdquo;, &ldquo;returns&rdquo; or &ldquo;reports&rdquo;, or browse the
                categories below.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
