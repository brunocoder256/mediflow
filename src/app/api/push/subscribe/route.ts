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

async function getAuthProfile() {
  const sb = await getSB();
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

export async function POST(req: Request) {
  try {
    const profile = await getAuthProfile();
    if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
    const p256dh = typeof body.keys?.p256dh === "string" ? body.keys.p256dh : "";
    const authSecret = typeof body.keys?.auth === "string" ? body.keys.auth : "";
    const deviceLabel = typeof body.device_label === "string" ? body.device_label.slice(0, 120) : null;
    if (!endpoint || !p256dh || !authSecret) {
      return NextResponse.json({ error: "Invalid push subscription" }, { status: 400 });
    }

    const preferences: Record<string, boolean> = {};
    for (const key of PREFERENCE_KEYS) {
      if (typeof body[key] === "boolean") preferences[key] = body[key];
    }

    const admin = createAdminSupabaseClient();
    const { error } = await admin.from("push_subscriptions").upsert(
      {
        organization_id: profile.organization_id,
        user_id: profile.id,
        endpoint,
        p256dh,
        auth_secret: authSecret,
        device_label: deviceLabel,
        ...preferences,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" },
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Failed to save push subscription";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const profile = await getAuthProfile();
    if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const endpoint = typeof body.endpoint === "string" ? body.endpoint : null;
    const admin = createAdminSupabaseClient();
    let query = admin.from("push_subscriptions").delete().eq("user_id", profile.id);
    if (endpoint) query = query.eq("endpoint", endpoint);
    const { error } = await query;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Failed to remove push subscription";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
