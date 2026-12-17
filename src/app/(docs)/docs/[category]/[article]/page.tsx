import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { DocsArticleLayout } from "@/components/docs/docs-article-layout";
import { buildMetadata, JsonLd, siteUrl } from "@/lib/seo";
import {
  docsArticleHref,
  docsCategoryHref,
  getAdjacentArticles,
  getDocArticle,
  getDocCategory,
  getRelatedArticles,
} from "@/lib/docs/navigation";

interface ArticlePageProps {
  params: Promise<{ category: string; article: string }>;
}

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: ArticlePageProps): Promise<Metadata> {
  const { category: categorySlug, article: articleSlug } = await params;
  const article = getDocArticle(categorySlug, articleSlug);
  if (!article) return {};

  return buildMetadata({
    title: article.title,
    description: article.description,
    path: docsArticleHref(article.category, article.slug),
    keywords: article.keywords,
  });
}

export default async function DocsArticlePage({ params }: ArticlePageProps) {
  const { category: categorySlug, article: articleSlug } = await params;
  const article = getDocArticle(categorySlug, articleSlug);
  const category = getDocCategory(categorySlug);
  if (!article || !category) notFound();

  const { previous, next } = getAdjacentArticles(article.category, article.slug);
  const related = getRelatedArticles(article);

  const articleSchema = {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    headline: article.title,
    description: article.description,
    url: siteUrl(docsArticleHref(article.category, article.slug)),
    ...(article.updatedAt ? { dateModified: article.updatedAt } : {}),
    publisher: { "@type": "Organization", name: "MediFlow IQ", url: siteUrl("/") },
    isPartOf: {
      "@type": "CollectionPage",
      name: category.title,
      url: siteUrl(docsCategoryHref(category.slug)),
    },
  };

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
      {
        "@type": "ListItem",
        position: 4,
        name: article.title,
        item: siteUrl(docsArticleHref(article.category, article.slug)),
      },
    ],
  };

  const isFounderArticle = article.slug === "meet-the-founder-ewo-bruno";

  return (
    <>
      <JsonLd data={articleSchema} />
      <JsonLd data={breadcrumbSchema} />
      <DocsArticleLayout
        breadcrumbs={[
          { label: "Documentation", href: "/docs" },
          { label: category.title, href: docsCategoryHref(category.slug) },
          { label: article.title },
        ]}
        eyebrow={category.title}
        title={article.title}
        description={article.description}
      >
        {isFounderArticle && (
          <div className="mb-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-8">
            <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
              <div className="relative mx-auto h-40 w-40 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800 sm:mx-0 sm:h-48 sm:w-48">
                <Image
                  src="/bruno-ewo.png"
                  alt="Ewo Bruno, Founder and Software Engineer behind MediFlow IQ."
                  fill
                  className="object-cover"
                  sizes="(max-width: 640px) 160px, 192px"
                  priority
                />
              </div>
              <div className="min-w-0 flex-1 text-center sm:text-left">
                <p className="text-xs font-semibold uppercase tracking-widest text-teal-700 dark:text-teal-400">
                  Founder &amp; Software Engineer
                </p>
                <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Ewo Bruno
                </h2>
                <p className="mt-2 text-sm font-medium text-slate-600 dark:text-slate-300">
                  Founder and Software Engineer, MediFlow IQ
                </p>
                <p className="mt-4 text-base leading-relaxed text-slate-700 dark:text-slate-300">
                  Ewo Bruno created and develops MediFlow IQ, a pharmacy and drug-shop management platform designed to help teams run daily operations with clearer records and more reliable workflows.
                </p>
              </div>
            </div>
          </div>
        )}

        <article className="space-y-8">
          {article.sections.map((section) => (
            <section key={section.id} id={section.id} className="scroll-mt-24">
              <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                {section.heading}
              </h2>
              <div className="mt-3 space-y-3">
                {section.paragraphs.map((paragraph, index) => (
                  <p
                    key={`${section.id}-${index}`}
                    className="text-base leading-relaxed text-slate-700 dark:text-slate-300"
                  >
                    {paragraph}
                  </p>
                ))}
              </div>
            </section>
          ))}
        </article>

        {related.length > 0 && (
          <section aria-labelledby="related-articles" className="mt-10">
            <h2
              id="related-articles"
              className="text-sm font-semibold uppercase tracking-widest text-slate-400 dark:text-slate-500"
            >
              Related articles
            </h2>
            <ul className="mt-3 space-y-2">
              {related.map((item) => (
                <li key={item.slug}>
                  <Link
                    href={docsArticleHref(item.category, item.slug)}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
                  >
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    {item.title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {(previous || next) && (
          <nav
            aria-label="Article navigation"
            className="mt-10 grid gap-3 border-t border-slate-200 pt-6 sm:grid-cols-2 dark:border-slate-800"
          >
            {previous ? (
              <Link
                href={docsArticleHref(previous.category, previous.slug)}
                className="group rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-teal-200 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-teal-700"
              >
                <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Previous
                </span>
                <span className="mt-1 block text-sm font-semibold text-slate-900 dark:text-white">
                  {previous.title}
                </span>
              </Link>
            ) : (
              <span aria-hidden="true" />
            )}
            {next && (
              <Link
                href={docsArticleHref(next.category, next.slug)}
                className="group rounded-xl border border-slate-200 bg-white p-4 text-right transition-colors hover:border-teal-200 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-teal-700"
              >
                <span className="flex items-center justify-end gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Next
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <span className="mt-1 block text-sm font-semibold text-slate-900 dark:text-white">
                  {next.title}
                </span>
              </Link>
            )}
          </nav>
        )}
      </DocsArticleLayout>
    </>
  );
}
