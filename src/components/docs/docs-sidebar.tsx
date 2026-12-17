import Link from "next/link";
import { BookOpen, LifeBuoy, Phone } from "lucide-react";
import {
  DOC_CATEGORIES,
  docsCategoryHref,
} from "@/lib/docs/navigation";
import { CONTACT_PHONES } from "@/lib/seo";
import { DocsNavLink } from "./docs-nav-link";

export function DocsSidebar({ className }: { className?: string }) {
  return (
    <aside className={className}>
      <div className="lg:sticky lg:top-24">
        <nav aria-label="Documentation sections">
          <p className="px-3 text-xs font-semibold uppercase tracking-widest text-slate-400 dark:text-slate-500">
            Documentation
          </p>
          <div className="mt-2 space-y-0.5">
            <DocsNavLink href="/docs" exact>
              Documentation home
            </DocsNavLink>
          </div>
          <div className="mt-4 space-y-0.5">
            {DOC_CATEGORIES.map((category) => (
              <DocsNavLink key={category.slug} href={docsCategoryHref(category.slug)}>
                {category.title}
              </DocsNavLink>
            ))}
          </div>
        </nav>

        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/40">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <BookOpen className="h-4 w-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
            Getting Started guides
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            New to MediFlow IQ? Start with the Getting Started section, or search
            for a feature and get in touch with the team if you need more help.
          </p>
          <Link
            href="/contact"
            className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
          >
            <LifeBuoy className="h-3.5 w-3.5" aria-hidden="true" />
            Contact support
          </Link>
          <a
            href={`tel:${CONTACT_PHONES[0]}`}
            className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            <Phone className="h-3.5 w-3.5" aria-hidden="true" />
            {CONTACT_PHONES[0]}
          </a>
        </div>
      </div>
    </aside>
  );
}
