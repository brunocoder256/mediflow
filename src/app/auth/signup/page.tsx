"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { registrationSchema, type RegistrationInput } from "@/lib/validations/auth";
import { PLANS, getPlan, formatPlanPrice, annualPrice } from "@/lib/plans";
import { formatBillingDate } from "@/lib/billing";
import { COUNTRIES } from "@/lib/regions";
import { CountryFlag } from "@/components/ui/country-flag";
import { availableLanguages } from "@/lib/i18n/config";
import { createBrowserClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Eye, EyeOff } from "lucide-react";

type Created = {
  reference: string;
  trial_ends_at: string;
  billing_cycle: string;
  plan_tier: string;
};

export default function SignupPage() {
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<RegistrationInput>({
    resolver: zodResolver(registrationSchema),
    mode: "onBlur",
    defaultValues: { plan_tier: "starter" },
  });

  const selectedPlan = watch("plan_tier") ?? "starter";

  async function onSubmit(data: RegistrationInput) {
    setIsLoading(true);
    try {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const j = await res.json();
      if (!res.ok) {
        toast({
          title: "Account not created",
          description: j.error || "An unexpected error occurred. Please try again.",
          variant: "error",
        });
        return;
      }
      const reg = j.registration;
      setCreated({
        reference: reg.reference,
        trial_ends_at: reg.trial_ends_at,
        billing_cycle: reg.billing_cycle ?? formatBillingDate(reg.trial_ends_at),
        plan_tier: reg.plan_tier ?? data.plan_tier,
      });

      // Sign the owner in immediately so they land straight on their dashboard.
      const supabase = createBrowserClient();
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: data.owner_email,
        password: data.password,
      });
      if (!signInErr) {
        toast({ title: "Welcome to MediFlow IQ!", description: "Your account is free until the next billing cycle.", variant: "success" });
        setTimeout(() => window.location.assign("/dashboard"), 1200);
      } else {
        toast({ title: "Account created!", description: "Sign in with your new password to continue.", variant: "success" });
      }
    } catch {
      toast({
        title: "Something went wrong",
        description: "An unexpected error occurred. Please try again.",
        variant: "error",
      });
    } finally {
      setIsLoading(false);
    }
  }

  if (created) {
    return (
      <>
        <div className="space-y-4">
          <Card>
            <CardHeader className="text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300">
                <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <path d="m9 11 3 3L22 4" />
                </svg>
              </div>
              <CardTitle className="text-2xl">Your MediFlow IQ account is ready</CardTitle>
              <CardDescription>
                Your account is free until the next billing cycle — your dashboard is loading.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-center">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border bg-muted p-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Account reference</p>
                  <p className="mt-1 font-mono text-lg font-bold text-[var(--primary)]">{created.reference}</p>
                </div>
                <div className="rounded-lg border bg-muted p-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Billing cycle</p>
                  <p className="mt-1 font-semibold">{created.billing_cycle}</p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                Before {created.billing_cycle}, settle your{" "}
                <span className="font-semibold">{getPlan(created.plan_tier).name}</span> payment:{" "}
                <span className="font-semibold">{formatPlanPrice(getPlan(created.plan_tier).price)} / month</span> or{" "}
                <span className="font-semibold">{formatPlanPrice(annualPrice(getPlan(created.plan_tier).price))} / year</span>.
                A MediFlow IQ administrator will confirm your payment.
              </p>
              <Button onClick={() => window.location.assign("/dashboard")}>Go to Dashboard</Button>
            </CardContent>
          </Card>
        </div>
      </>
    );
  }

  return (
    <>
      <Card>
        <CardHeader className="text-center">
          <CardTitle className="text-2xl">Create your MediFlow IQ account</CardTitle>
          <CardDescription>
            Open a <span className="font-semibold">free MediFlow IQ account</span> — no payment needed today.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="business_name">Pharmacy / Business name</Label>
              <Input
                id="business_name"
                type="text"
                placeholder="ABC Pharmacy"
                autoComplete="organization"
                disabled={isLoading}
                {...register("business_name")}
              />
              {errors.business_name && (
                <p className="text-sm text-[var(--destructive)]">{errors.business_name.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="business_type">Business type</Label>
              <Select id="business_type" disabled={isLoading} defaultValue="pharmacy" {...register("business_type")}>
                <option value="pharmacy">Pharmacy</option>
                <option value="drug_shop">Drug Shop</option>
                <option value="clinic">Clinic Pharmacy</option>
                <option value="wholesale">Wholesale / Distributor</option>
                <option value="">Other</option>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Choose your plan</Label>
              <div className="grid gap-2 sm:grid-cols-3">
                {PLANS.map((plan) => {
                  const active = selectedPlan === plan.tier;
                  return (
                    <label
                      key={plan.tier}
                      className={`relative cursor-pointer rounded-lg border p-3 text-left transition-colors ${
                        active
                          ? "border-[var(--primary)] bg-[var(--primary)]/5 ring-1 ring-[var(--primary)]"
                          : "border-input hover:border-[var(--primary)]/50"
                      }`}
                    >
                      <input
                        type="radio"
                        value={plan.tier}
                        disabled={isLoading}
                        className="sr-only"
                        {...register("plan_tier")}
                      />
                      <span className="flex items-center justify-between">
                        <span className="text-sm font-semibold">{plan.name}</span>
                        {plan.recommended && (
                          <span className="rounded-full bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-900/40 dark:text-teal-300">
                            Popular
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                        {plan.audience.replace(/^For /, "")}
                      </span>
                      <span className="mt-1 block text-sm font-bold text-[var(--primary)]">
                        {formatPlanPrice(plan.price)}
                        <span className="text-xs font-normal text-muted-foreground"> / month</span>
                      </span>
                      <span className="mt-0.5 block text-xs font-medium text-muted-foreground">
                        {formatPlanPrice(annualPrice(plan.price))} / year
                      </span>
                    </label>
                  );
                })}
              </div>
              {errors.plan_tier && (
                <p className="text-sm text-[var(--destructive)]">{errors.plan_tier.message}</p>
              )}
              <p className="text-xs text-muted-foreground">
                Pick the plan that matches your business — you can change it later.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="owner_full_name">Owner / Administrator name</Label>
              <Input
                id="owner_full_name"
                type="text"
                placeholder="John Doe"
                autoComplete="name"
                disabled={isLoading}
                {...register("owner_full_name")}
              />
              {errors.owner_full_name && (
                <p className="text-sm text-[var(--destructive)]">{errors.owner_full_name.message}</p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="owner_email">Email</Label>
                <Input
                  id="owner_email"
                  type="email"
                  placeholder="owner@example.com"
                  autoComplete="email"
                  disabled={isLoading}
                  {...register("owner_email")}
                />
                {errors.owner_email && (
                  <p className="text-sm text-[var(--destructive)]">{errors.owner_email.message}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="owner_phone">Phone number</Label>
                <Input
                  id="owner_phone"
                  type="tel"
                  placeholder="+256 700 000 000"
                  autoComplete="tel"
                  disabled={isLoading}
                  {...register("owner_phone")}
                />
                {errors.owner_phone && (
                  <p className="text-sm text-[var(--destructive)]">{errors.owner_phone.message}</p>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="location">Location / Address</Label>
              <Input
                id="location"
                type="text"
                placeholder="Plot 123, Kampala Road"
                autoComplete="street-address"
                disabled={isLoading}
                {...register("location")}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="country" className="flex items-center gap-2">
                  Country / Region
                  <CountryFlag code={watch("country")} className="h-4 w-6 rounded-[3px] shadow-sm ring-1 ring-black/10" />
                </Label>
                <Select id="country" disabled={isLoading} defaultValue="UG" {...register("country")}>
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                <p className="text-xs text-muted-foreground">
                  Suggests your currency, time zone and formats.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="language">Interface language</Label>
                <Select id="language" disabled={isLoading} defaultValue="en" {...register("language")}>
                  {availableLanguages().map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.nativeName}
                    </option>
                  ))}
                </Select>
                <p className="text-xs text-muted-foreground">
                  You can change this any time in Settings.
                </p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Min 8 chars, A-z, 0-9"
                    autoComplete="new-password"
                    disabled={isLoading}
                    className="pr-10"
                    {...register("password")}
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.password && (
                  <p className="text-sm text-[var(--destructive)]">{errors.password.message}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="confirmPassword">Confirm password</Label>
                <div className="relative">
                  <Input
                    id="confirmPassword"
                    type={showConfirm ? "text" : "password"}
                    placeholder="Re-type your password"
                    autoComplete="new-password"
                    disabled={isLoading}
                    className="pr-10"
                    {...register("confirmPassword")}
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setShowConfirm((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.confirmPassword && (
                  <p className="text-sm text-[var(--destructive)]">{errors.confirmPassword.message}</p>
                )}
              </div>
            </div>

            <Button type="submit" className="w-full" disabled={isLoading}>
              {isLoading ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  Creating your account...
                </>
              ) : (
                "Open Free Account"
              )}
            </Button>
          </form>

          <div className="mt-6 text-center text-sm text-[var(--muted-foreground)]">
            Already have an account?{" "}
            <Link
              href="/auth/login"
              className="font-medium text-[var(--primary)] hover:underline"
            >
              Sign in
            </Link>
          </div>
        </CardContent>
      </Card>
    </>
  );
}