import { Container } from "@/components/site/container";
import { DocsSidebar } from "./docs-sidebar";
import { DocsBreadcrumbs, type BreadcrumbItem } from "./docs-breadcrumbs";

export function DocsArticleLayout({
  breadcrumbs,
  eyebrow,
  title,
  description,
  children,
}: {
  breadcrumbs: BreadcrumbItem[];
  eyebrow?: string;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Container className="py-8 lg:py-12">
      <div className="grid gap-10 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-12">
        <DocsSidebar className="hidden lg:block" />
        <div className="min-w-0">
          <DocsBreadcrumbs items={breadcrumbs} />
          <header className="mt-6 max-w-3xl">
            {eyebrow && (
              <p className="text-xs font-semibold uppercase tracking-widest text-teal-700 dark:text-teal-400">
                {eyebrow}
              </p>
            )}
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-white">
              {title}
            </h1>
            {description && (
              <p className="mt-4 text-lg leading-relaxed text-slate-600 dark:text-slate-400">
                {description}
              </p>
            )}
          </header>
          <div className="mt-8 max-w-3xl">{children}</div>
        </div>
      </div>
    </Container>
  );
}
