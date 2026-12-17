import { NextResponse } from "next/server";
import { getSB } from "@/lib/services/supabase";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const PREFERENCE_KEYS = [
  "notify_sales",
  "notify_low_stock",
  "notify_expiry",
  "notify_purchases",
  "notify_other",
] as const;

type PreferenceKey = (typeof PREFERENCE_KEYS)[number];

const DEFAULT_PREFERENCES: Record<PreferenceKey, boolean> = {
  notify_sales: true,
  notify_low_stock: true,
  notify_expiry: true,
  notify_purchases: true,
  notify_other: true,
};

async function getAuthProfile() {
  const sb: any = await getSB();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data: profile } = await sb
    .from("profiles")
    .select("id, organization_id")
    .eq("auth_user_id", user.id)
    .single();
  if (!profile) return null;
  return profile as { id: string; organization_id: string };
}

function pickPreferences(row: Record<string, unknown> | null | undefined): Record<PreferenceKey, boolean> {
  const preferences = { ...DEFAULT_PREFERENCES };
  if (!row) return preferences;
  for (const key of PREFERENCE_KEYS) {
    if (typeof row[key] === "boolean") preferences[key] = row[key] as boolean;
  }
  return preferences;
}

/** Preferences for the device identified by its push endpoint (current device). */
export async function GET(req: Request) {
  try {
    const profile = await getAuthProfile();
    if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const endpoint = new URL(req.url).searchParams.get("endpoint");
    if (!endpoint) return NextResponse.json({ error: "endpoint is required" }, { status: 400 });

    const admin = createAdminSupabaseClient();
    const { data, error } = await admin
      .from("push_subscriptions")
      .select(`id, device_label, ${PREFERENCE_KEYS.join(", ")}`)
      .eq("user_id", profile.id)
      .eq("endpoint", endpoint)
      .maybeSingle();

    if (error) {
      // Migration 00070 not applied yet — report the defaults so the UI works.
      return NextResponse.json({ enabled: false, preferences: DEFAULT_PREFERENCES, device_label: null });
    }

    if (!data) {
      return NextResponse.json({ enabled: false, preferences: DEFAULT_PREFERENCES, device_label: null });
    }

    return NextResponse.json({
      enabled: true,
      device_label: (data as any).device_label ?? null,
      preferences: pickPreferences(data as unknown as Record<string, unknown>),
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Failed to load notification preferences";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** Update this device's notification categories. */
export async function PATCH(req: Request) {
  try {
    const profile = await getAuthProfile();
    if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
    if (!endpoint) return NextResponse.json({ error: "endpoint is required" }, { status: 400 });

    const patch: Record<string, boolean> = {};
    for (const key of PREFERENCE_KEYS) {
      if (typeof body[key] === "boolean") patch[key] = body[key];
    }
    if (!Object.keys(patch).length) {
      return NextResponse.json({ error: "No valid preference keys supplied" }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const { data, error } = await admin
      .from("push_subscriptions")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("user_id", profile.id)
      .eq("endpoint", endpoint)
      .select(`id, device_label, ${PREFERENCE_KEYS.join(", ")}`)
      .maybeSingle();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ error: "This device is not registered" }, { status: 404 });

    return NextResponse.json({
      enabled: true,
      device_label: (data as any).device_label ?? null,
      preferences: pickPreferences(data as unknown as Record<string, unknown>),
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Failed to save notification preferences";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
