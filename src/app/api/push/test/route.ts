import { NextResponse } from "next/server";
import { getSB } from "@/lib/services/supabase";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { sendPushToSubscriptions, type StoredPushSubscription } from "@/lib/push";

async function getAuthProfile() {
  const sb = await getSB();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data: profile } = await sb
    .from("profiles")
    .select("id")
    .eq("auth_user_id", user.id)
    .single();
  return (profile as { id: string } | null) ?? null;
}

/** Send a test notification to every device registered to the current account. */
export async function POST() {
  try {
    const profile = await getAuthProfile();
    if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const admin = createAdminSupabaseClient();
    const { data, error } = await admin
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth_secret")
      .eq("user_id", profile.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const subscriptions = (data ?? []) as StoredPushSubscription[];
    if (!subscriptions.length) {
      return NextResponse.json({ sent: 0, failed: 0, devices: 0 });
    }

    const results = await sendPushToSubscriptions(subscriptions, {
      title: "MediFlow test notification",
      body: "Push notifications are working on this device.",
      type: "test",
      url: "/settings",
    });

    return NextResponse.json({
      sent: results.filter((result) => result.ok).length,
      failed: results.filter((result) => !result.ok).length,
      devices: subscriptions.length,
      failures: results
        .filter((result) => !result.ok)
        .map((result) => ({ host: result.host, status: result.status })),
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Push test failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
