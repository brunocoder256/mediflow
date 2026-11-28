"use client";

import * as React from "react";
import { ArrowUpRight, ChevronsUpDown, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useToast } from "@/hooks/use-toast";
import { useMediaQuery } from "@/hooks/use-media-query";
import { planTierLabel, type TrialGate } from "@/lib/trial-utils";

interface UpgradeMenuProps {
  planTier: string;
  gate: TrialGate | null;
  onGateRefresh?: () => Promise<void> | void;
}

function isPharmacyTier(tier: string): boolean {
  return tier === "pro" || tier === "enterprise" || tier === "pharmacy";
}

export function UpgradeMenu({ planTier, gate, onGateRefresh }: UpgradeMenuProps) {
  const isDesktop = useMediaQuery("(min-width: 640px)");
  const { toast } = useToast();
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [upgradeOpen, setUpgradeOpen] = React.useState(false);
  const [upgradeNote, setUpgradeNote] = React.useState("");
  const [upgradeBusy, setUpgradeBusy] = React.useState(false);
  const tierLabel = planTierLabel(planTier);

  const openUpgrade = () => {
    setSheetOpen(false);
    setUpgradeOpen(true);
  };

  const submitUpgrade = async () => {
    setUpgradeBusy(true);
    try {
      const res = await fetch("/api/plan/upgrade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: upgradeNote }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({ title: "Upgrade request failed", description: json.error ?? "Please try again.", variant: "error" });
        return;
      }
      toast({
        title: "Upgrade requested",
        description: "Your Pharmacy plan is waiting for confirmation. All your data stays untouched.",
        variant: "success",
      });
      setUpgradeOpen(false);
      setUpgradeNote("");
      await onGateRefresh?.();
    } catch {
      toast({ title: "Upgrade request failed", description: "Network error. Please try again.", variant: "error" });
    } finally {
      setUpgradeBusy(false);
    }
  };

  const trigger = (
    <Button
      variant="outline"
      className="flex h-9 shrink-0 items-center justify-center gap-2 px-2.5 lg:px-4"
      title="Your plan"
    >
      <span className="text-sm font-medium lg:hidden">Upgrade</span>
      <Sparkles className="hidden h-4 w-4 text-primary lg:block" />
      <span className="hidden text-sm text-muted-foreground lg:inline">Plan:</span>
      <span className="hidden text-sm font-medium lg:inline">{tierLabel}</span>
      {gate?.pending_upgrade && (
        <>
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500 lg:hidden" aria-label="Pending upgrade" />
          <Badge variant="warning" className="hidden px-1.5 py-0 text-[10px] lg:inline-flex">Pending</Badge>
        </>
      )}
      <ChevronsUpDown className="hidden h-3.5 w-3.5 text-muted-foreground lg:block" />
    </Button>
  );

  const upgradeDialog = (
    <Dialog open={upgradeOpen} onOpenChange={setUpgradeOpen}>
      <DialogContent className="max-h-[92dvh] w-[calc(100%-1.5rem)] p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle>Upgrade to the Pharmacy plan</DialogTitle>
          <DialogDescription>
            Move from Drug Shop to Pharmacy without losing any data. Your organization, branches, products,
            sales and customer records stay exactly where they are — only the plan changes.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="rounded-md bg-muted/40 p-3 text-xs text-muted-foreground">
            Submit a request and the MediFlow team will confirm it. Your current plan stays active until the
            upgrade is approved.
          </div>
          <div className="space-y-2">
            <label htmlFor="upgrade-note" className="text-sm font-medium">
              Note for the team <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <textarea
              id="upgrade-note"
              className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              placeholder="e.g. Payment completed — please upgrade my account"
              maxLength={500}
              value={upgradeNote}
              onChange={(event) => setUpgradeNote(event.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setUpgradeOpen(false)} disabled={upgradeBusy}>
            Cancel
          </Button>
          <Button onClick={() => void submitUpgrade()} loading={upgradeBusy} loadingLabel="Submitting...">
            Request Upgrade
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  if (isDesktop) {
    return (
      <>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
          <DropdownMenuContent className="w-[min(calc(100vw-2rem),320px)]" align="end">
            <DropdownMenuLabel>Current plan: {tierLabel}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {isPharmacyTier(planTier) ? (
              <div className="px-3 py-2 text-sm text-muted-foreground">You are on the {tierLabel} plan.</div>
            ) : gate?.pending_upgrade ? (
              <div className="px-3 py-2 text-sm text-muted-foreground">
                Your Pharmacy upgrade is waiting for confirmation.
              </div>
            ) : (
              <DropdownMenuItem onSelect={openUpgrade}>
                <ArrowUpRight className="mr-2 h-4 w-4" />
                <span>Upgrade to Pharmacy</span>
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <div className="px-3 py-2 text-xs text-muted-foreground">
              Upgrading keeps all branches, products, sales and customers.
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
        {upgradeDialog}
      </>
    );
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="h-7 gap-1 px-2 text-xs"
        title="Your plan"
        onClick={() => setSheetOpen(true)}
      >
        <Sparkles className="h-3.5 w-3.5 text-primary" />
        Upgrade
        {gate?.pending_upgrade && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-label="Pending upgrade" />}
      </Button>
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="bottom" className="px-4 pb-6 pt-4">
          <SheetHeader className="pr-10 text-left">
            <SheetTitle>Your plan</SheetTitle>
            <SheetDescription>Current plan: {tierLabel}</SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-3 text-sm">
            {isPharmacyTier(planTier) ? (
              <p className="text-muted-foreground">You are on the {tierLabel} plan.</p>
            ) : gate?.pending_upgrade ? (
              <p className="text-muted-foreground">Your Pharmacy upgrade is waiting for confirmation.</p>
            ) : (
              <Button className="w-full" onClick={openUpgrade}>
                <ArrowUpRight className="h-4 w-4" />
                Upgrade to Pharmacy
              </Button>
            )}
            <div className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">
              Upgrading keeps all branches, products, sales and customers.
            </div>
          </div>
        </SheetContent>
      </Sheet>
      {upgradeDialog}
    </>
  );
}
