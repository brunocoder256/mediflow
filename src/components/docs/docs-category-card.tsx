import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { docsCategoryHref, type DocCategory } from "@/lib/docs/navigation";
import { DocCategoryIcon } from "./docs-icons";

export function DocsCategoryCard({
  category,
  className,
}: {
  category: DocCategory;
  className?: string;
}) {
  return (
    <Link
      href={docsCategoryHref(category.slug)}
      className={cn(
        "group relative flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-teal-200 hover:shadow-lg hover:shadow-teal-900/5 focus-visible:-translate-y-1 focus-visible:border-teal-400 focus-visible:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-teal-700 dark:focus-visible:border-teal-500 dark:focus-visible:ring-offset-slate-950",
        className,
      )}
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700 transition-colors group-hover:bg-teal-700 group-hover:text-white group-focus-visible:bg-teal-700 group-focus-visible:text-white dark:bg-teal-900/40 dark:text-teal-300 dark:group-hover:bg-teal-700 dark:group-hover:text-white">
        <DocCategoryIcon icon={category.icon} className="h-5 w-5" />
      </div>
      <h3 className="mt-4 text-lg font-semibold text-slate-900 dark:text-white">
        {category.title}
      </h3>
      <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
        {category.description}
      </p>
      <span className="mt-auto inline-flex items-center gap-1 pt-5 text-sm font-semibold text-teal-700 transition-colors group-hover:text-teal-800 dark:text-teal-400 dark:group-hover:text-teal-300">
        View section
        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
      </span>
    </Link>
  );
}
