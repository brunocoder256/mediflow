import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/seo";
import {
  DOC_ARTICLES,
  DOC_CATEGORIES,
  docsArticleHref,
  docsCategoryHref,
} from "@/lib/docs/navigation";

type Entry = {
  path: string;
  changeFrequency: "weekly" | "monthly" | "yearly";
  priority: number;
};

const PAGES: Entry[] = [
  { path: "/", changeFrequency: "weekly", priority: 1 },
  { path: "/features", changeFrequency: "monthly", priority: 0.9 },
  { path: "/pricing", changeFrequency: "monthly", priority: 0.9 },
  { path: "/demo", changeFrequency: "monthly", priority: 0.8 },
  { path: "/about", changeFrequency: "yearly", priority: 0.6 },
  { path: "/contact", changeFrequency: "yearly", priority: 0.6 },
  { path: "/privacy", changeFrequency: "yearly", priority: 0.3 },
  { path: "/terms", changeFrequency: "yearly", priority: 0.3 },
];

const DOC_PAGES: Entry[] = [
  { path: "/docs", changeFrequency: "monthly", priority: 0.8 },
  ...DOC_CATEGORIES.map<Entry>((category) => ({
    path: docsCategoryHref(category.slug),
    changeFrequency: "monthly",
    priority: 0.6,
  })),
  ...DOC_ARTICLES.map<Entry>((article) => ({
    path: docsArticleHref(article.category, article.slug),
    changeFrequency: "monthly",
    priority: 0.5,
  })),
];

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [...PAGES, ...DOC_PAGES].map((p) => ({
    url: siteUrl(p.path),
    lastModified: now,
    changeFrequency: p.changeFrequency,
    priority: p.priority,
  }));
}