import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { SuperAdminSignOut } from "@/components/layout/super-admin-signout";
import { MediFlowMark } from "@/components/brand/mediflow-logo";
import { NotificationsMenu } from "@/components/layout/notifications-menu";

export const metadata: Metadata = {
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
};

export default async function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  const sb: any = await createServerSupabaseClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect("/super-admin/login");

  const { data: isAdmin } = await sb.rpc("is_super_admin");
  if (isAdmin !== true) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md rounded-lg border bg-card p-8 text-center">
          <h1 className="text-xl font-bold">Admin access isn&apos;t available for this account</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            You can continue using the main MediFlow IQ application. Sign in there for your normal work.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-muted/30">
      <header className="border-b bg-card">
        <div className="flex h-14 items-center justify-between px-4 lg:px-6">
          <div className="flex items-center gap-4">
            <Link href="/super-admin/accounts" className="flex items-center gap-2">
              <MediFlowMark size={28} />
              <span className="font-semibold">MediFlow IQ Administration</span>
            </Link>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <Link href="/super-admin/accounts" className="rounded-md px-3 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
              Account Management
            </Link>
            <NotificationsMenu />
            <SuperAdminSignOut />
          </div>
        </div>
      </header>
      <main className="p-4 lg:p-6">{children}</main>
    </div>
  );
}