import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Boxes,
  Compass,
  LifeBuoy,
  Phone,
  Settings2,
} from "lucide-react";
import { Container } from "@/components/site/container";
import { SectionHeading } from "@/components/site/section-heading";
import { DocsSearch } from "@/components/docs/docs-search";
import { DocsCategoryCard } from "@/components/docs/docs-category-card";
import { buildMetadata, CONTACT_PHONES } from "@/lib/seo";
import {
  DOC_CATEGORIES,
  docsCategoryHref,
} from "@/lib/docs/navigation";

export const metadata: Metadata = buildMetadata({
  title: "Documentation",
  description:
    "Explore the MediFlow IQ documentation center — guides, feature explanations and answers to help you manage your pharmacy with confidence.",
  path: "/docs",
  keywords: [
    "MediFlow IQ documentation",
    "pharmacy management help",
    "pharmacy software guides",
    "inventory management guide",
    "point of sale guide",
    "pharmacy reports help",
  ],
});

const QUICK_LINKS = ["getting-started", "products-inventory", "point-of-sale", "reports"];

const OUTCOMES = [
  {
    icon: Compass,
    title: "Understand the platform",
    description:
      "Learn what each part of MediFlow IQ does and how the pieces fit together.",
  },
  {
    icon: Settings2,
    title: "Set up with confidence",
    description:
      "Follow the planned guidance for accounts, products, stock and day-to-day configuration.",
  },
  {
    icon: Boxes,
    title: "Run daily operations",
    description:
      "Reference sales, purchasing, returns, reporting and inventory workflows.",
  },
  {
    icon: LifeBuoy,
    title: "Find help quickly",
    description:
      "Search the available documentation index and reach the team when you need more.",
  },
];

export default function DocsHomePage() {
  return (
    <>
      <section className="border-b border-slate-200 bg-gradient-to-b from-teal-50 to-white dark:border-slate-800 dark:from-teal-950/30 dark:to-slate-950">
        <Container className="mx-auto max-w-4xl py-16 text-center lg:py-24">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-white px-3 py-1 text-xs font-semibold uppercase tracking-widest text-teal-700 shadow-sm dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300">
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Documentation
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl dark:text-white">
            Everything you need to know about MediFlow IQ.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-slate-600 dark:text-slate-400">
            Explore guides, understand features, learn how to manage your pharmacy
            operations and get the most out of MediFlow IQ.
          </p>

          <div id="docs-search" className="mx-auto mt-8 max-w-2xl scroll-mt-24">
            <DocsSearch variant="hero" />
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              Search by topic, feature or question. Detailed guides are added over time.
            </p>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Popular:
            </span>
            {QUICK_LINKS.map((slug) => {
              const category = DOC_CATEGORIES.find((item) => item.slug === slug);
              if (!category) return null;
              return (
                <Link
                  key={slug}
                  href={docsCategoryHref(slug)}
                  className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-teal-300 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-teal-700 dark:hover:text-teal-300"
                >
                  {category.title}
                </Link>
              );
            })}
          </div>
          <Link
            href="/docs/getting-started"
            className="mt-5 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800"
          >
            Get Started
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Container>
      </section>

      <section className="py-16 lg:py-20">
        <Container>
          <SectionHeading
            eyebrow="Browse by topic"
            title="Documentation categories."
            description="The documentation is organised around the parts of MediFlow IQ you use every day. Open a section to see what it covers."
          />
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {DOC_CATEGORIES.map((category) => (
              <DocsCategoryCard key={category.slug} category={category} />
            ))}
          </div>
          <p className="mx-auto mt-8 max-w-2xl text-center text-sm text-slate-500 dark:text-slate-400">
            The Getting Started guides are available now. Guides for the remaining
            sections are being added gradually, and no section is presented as
            complete until its articles are published.
          </p>
        </Container>
      </section>

      <section className="border-y border-slate-200 bg-slate-50/70 py-16 lg:py-20 dark:border-slate-800 dark:bg-slate-900/40">
        <Container>
          <SectionHeading
            eyebrow="What you can do here"
            title="A documentation center built to help you work smarter."
            description="MediFlow IQ documentation is designed to help owners, pharmacists and staff get answers without guesswork."
          />
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {OUTCOMES.map((item) => (
              <div
                key={item.title}
                className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300">
                  <item.icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </Container>
      </section>

      <section className="py-16 lg:py-20">
        <Container>
          <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-10">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300">
              <LifeBuoy className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Need help right now?
            </h2>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              If you cannot find what you need in the documentation, contact the
              MediFlow IQ team and we will help.
            </p>
            <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link
                href="/contact"
                className="btn-lift inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-800 hover:shadow-md"
              >
                Contact support
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <a
                href={`tel:${CONTACT_PHONES[0]}`}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Phone className="h-4 w-4" aria-hidden="true" />
                {CONTACT_PHONES[0]}
              </a>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
