import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, BookOpen, FileText, LifeBuoy } from "lucide-react";
import { DocsArticleLayout } from "@/components/docs/docs-article-layout";
import { DocCategoryIcon } from "@/components/docs/docs-icons";
import { buildMetadata, JsonLd, siteUrl } from "@/lib/seo";
import {
  DOC_CATEGORIES,
  docsArticleHref,
  docsCategoryHref,
  getArticlesForCategory,
  getDocCategory,
} from "@/lib/docs/navigation";

interface CategoryPageProps {
  params: Promise<{ category: string }>;
}

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: CategoryPageProps): Promise<Metadata> {
  const { category: categorySlug } = await params;
  const category = getDocCategory(categorySlug);
  if (!category) return {};

  return buildMetadata({
    title: `${category.title} — Documentation`,
    description: category.description,
    path: docsCategoryHref(category.slug),
    keywords: [category.title, ...category.keywords],
  });
}

export default async function DocsCategoryPage({ params }: CategoryPageProps) {
  const { category: categorySlug } = await params;
  const category = getDocCategory(categorySlug);
  if (!category) notFound();

  const articles = getArticlesForCategory(category.slug);
  const otherCategories = DOC_CATEGORIES.filter(
    (candidate) => candidate.slug !== category.slug,
  ).slice(0, 3);

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: siteUrl("/") },
      {
        "@type": "ListItem",
        position: 2,
        name: "Documentation",
        item: siteUrl("/docs"),
      },
      {
        "@type": "ListItem",
        position: 3,
        name: category.title,
        item: siteUrl(docsCategoryHref(category.slug)),
      },
    ],
  };

  return (
    <>
      <JsonLd data={breadcrumbSchema} />
      <DocsArticleLayout
        breadcrumbs={[
          { label: "Documentation", href: "/docs" },
          { label: category.title },
        ]}
        eyebrow="Documentation"
        title={category.title}
        description={category.description}
      >
        {articles.length > 0 ? (
          <section aria-labelledby="section-guides">
            <h2
              id="section-guides"
              className="text-xl font-semibold text-slate-900 dark:text-white"
            >
              Guides in this section
            </h2>
            <ul className="mt-4 space-y-3">
              {articles.map((article) => (
                <li key={article.slug}>
                  <Link
                    href={docsArticleHref(article.category, article.slug)}
                    className="group flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-teal-200 hover:shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:hover:border-teal-700"
                  >
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300">
                      <FileText className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-900 dark:text-white">
                        {article.title}
                      </span>
                      <span className="mt-1 block text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                        {article.description}
                      </span>
                    </span>
                    <ArrowRight className="mt-2 h-4 w-4 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 dark:text-slate-600" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <section aria-labelledby="section-empty">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-8 dark:border-slate-800 dark:bg-slate-900/40">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300">
                <DocCategoryIcon icon={category.icon} className="h-5 w-5" />
              </div>
              <h2
                id="section-empty"
                className="mt-4 text-xl font-semibold text-slate-900 dark:text-white"
              >
                Guides for this section are being prepared.
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                This section is part of the MediFlow IQ documentation structure, but
                its detailed articles have not been published yet. Browse the other
                sections, use search, or contact the team if you need help in the
                meantime.
              </p>
              <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                <Link
                  href="/docs"
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800"
                >
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  Browse all sections
                </Link>
                <Link
                  href="/contact"
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <LifeBuoy className="h-4 w-4" aria-hidden="true" />
                  Contact support
                </Link>
              </div>
            </div>
          </section>
        )}

        <section aria-labelledby="other-sections" className="mt-10">
          <h2
            id="other-sections"
            className="text-sm font-semibold uppercase tracking-widest text-slate-400 dark:text-slate-500"
          >
            Other sections
          </h2>
          <ul className="mt-3 grid gap-2 sm:grid-cols-3">
            {otherCategories.map((other) => (
              <li key={other.slug}>
                <Link
                  href={docsCategoryHref(other.slug)}
                  className="group flex h-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:border-teal-200 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-teal-700 dark:hover:text-teal-300"
                >
                  <DocCategoryIcon
                    icon={other.icon}
                    className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400"
                  />
                  <span className="min-w-0 flex-1">{other.title}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 dark:text-slate-600" />
                </Link>
              </li>
            ))}
          </ul>
          <Link
            href="/docs"
            className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to documentation home
          </Link>
        </section>
      </DocsArticleLayout>
    </>
  );
}
