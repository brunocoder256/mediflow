import type { Metadata } from "next";
import { Suspense } from "react";
import { TrialBanner } from "@/components/layout/trial-banner";
import { SubscriptionGatePopup } from "@/components/layout/subscription-gate-popup";
import DashboardShell from "@/components/layout/dashboard-shell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
};

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Keep the owner signed in and on the dashboard, but gate data access with
  // a dismissible popup (data APIs already refuse non-active organizations).
  // Both components read the gate from the shared session payload, so the
  // dashboard no longer performs a separate server-side gate RPC per navigation.
  return (
    <DashboardShell>
      <Suspense fallback={null}>
        <SubscriptionGatePopup />
        <TrialBanner />
      </Suspense>
      {children}
    </DashboardShell>
  );
}