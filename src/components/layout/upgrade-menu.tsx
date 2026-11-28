"use client";

import * as React from "react";
import { ArrowUpRight, ChevronsUpDown, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { useMediaQuery } from "@/hooks/use-media-query";
import { planTierLabel, type TrialGate } from "@/lib/trial-utils";

interface UpgradeMenuProps {
  planTier: string;
  gate: TrialGate | null;
  onUpgrade: () => void;
}

function isPharmacyTier(tier: string): boolean {
  return tier === "pro" || tier === "enterprise" || tier === "pharmacy";
}

export function UpgradeMenu({ planTier, gate, onUpgrade }: UpgradeMenuProps) {
  const isDesktop = useMediaQuery("(min-width: 640px)");
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const tierLabel = planTierLabel(planTier);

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

  if (isDesktop) {
    return (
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
            <DropdownMenuItem onSelect={onUpgrade}>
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
    );
  }

  return (
    <>
      <Button
        variant="outline"
        className="flex h-9 shrink-0 items-center justify-center gap-2 px-2.5"
        title="Your plan"
        onClick={() => setSheetOpen(true)}
      >
        <span className="text-sm font-medium">Upgrade</span>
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
              <Button
                className="w-full"
                onClick={() => {
                  setSheetOpen(false);
                  onUpgrade();
                }}
              >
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
    </>
  );
}
