import { DocsHeader } from "@/components/docs/docs-header";
import { SiteFooter } from "@/components/site/site-footer";

export default function DocsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-white dark:bg-slate-950">
      <DocsHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
}
