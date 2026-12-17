import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { sendPushToSubscriptions, type StoredPushSubscription } from "@/lib/push";

function isAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return (
    req.headers.get("authorization") === `Bearer ${secret}` ||
    req.headers.get("x-cron-secret") === secret
  );
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function vapidPairMatches(publicKey: string, privateKey: string): Promise<boolean> {
  try {
    const pub = decodeBase64Url(publicKey);
    const d = decodeBase64Url(privateKey);
    if (pub.length !== 65 || pub[0] !== 4 || d.length !== 32) return false;
    const signingKey = await crypto.subtle.importKey(
      "jwk",
      {
        kty: "EC",
        crv: "P-256",
        x: encodeBase64Url(pub.slice(1, 33)),
        y: encodeBase64Url(pub.slice(33, 65)),
        d: encodeBase64Url(d),
      },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
    const verifyKey = await crypto.subtle.importKey(
      "raw",
      pub,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const data = new TextEncoder().encode("vapid-pair-check");
    const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signingKey, data);
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifyKey, signature, data);
  } catch {
    return false;
  }
}

function maskId(id: string | null | undefined): string | null {
  return id ? `${id.slice(0, 8)}…` : null;
}

function endpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return "invalid";
  }
}

/** Protected operational view of the push pipeline. Requires CRON_SECRET. */
export async function GET(req: Request) {
  if (!isAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;

  try {
    const admin = createAdminSupabaseClient();

    const { count: subscriptionCount, error: subscriptionError } = await admin
      .from("push_subscriptions")
      .select("id", { count: "exact", head: true });

    const { data: subscriptions } = await admin
      .from("push_subscriptions")
      .select("id, user_id, endpoint, device_label, created_at, updated_at, notify_sales")
      .order("created_at", { ascending: false })
      .limit(20);

    const { count: pendingPush, error: pendingError } = await admin
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("push_sent", false);

    const { data: recentNotifications } = await admin
      .from("notifications")
      .select("id, user_id, type, title, push_sent, push_sent_at, created_at")
      .order("created_at", { ascending: false })
      .limit(10);

    return NextResponse.json({
      vapid: {
        publicKeySet: Boolean(publicKey),
        privateKeySet: Boolean(privateKey),
        pairMatches: publicKey && privateKey ? await vapidPairMatches(publicKey, privateKey) : false,
      },
      subscriptions: {
        count: subscriptionCount ?? 0,
        error: subscriptionError?.message ?? null,
        items: ((subscriptions ?? []) as Array<Record<string, unknown>>).map((row) => ({
          id: maskId(row.id as string),
          user_id: maskId(row.user_id as string),
          endpoint_host: endpointHost(row.endpoint as string),
          device_label: row.device_label ?? null,
          notify_sales: row.notify_sales ?? null,
          created_at: row.created_at ?? null,
          updated_at: row.updated_at ?? null,
        })),
      },
      pendingPush: { count: pendingPush ?? 0, error: pendingError?.message ?? null },
      recentNotifications: ((recentNotifications ?? []) as Array<Record<string, unknown>>).map((row) => ({
        id: maskId(row.id as string),
        user_id: maskId(row.user_id as string),
        type: row.type ?? null,
        title: row.title ?? null,
        push_sent: row.push_sent ?? null,
        push_sent_at: row.push_sent_at ?? null,
        created_at: row.created_at ?? null,
      })),
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Push diagnostics failed" },
      { status: 500 },
    );
  }
}

/**
 * Send a real test notification to registered devices and return each push
 * service's HTTP status. Requires CRON_SECRET. Pass `?user_id=<uuid>` to target
 * one account; otherwise every registered device is tested.
 */
export async function POST(req: Request) {
  if (!isAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const userId = new URL(req.url).searchParams.get("user_id");
    const admin = createAdminSupabaseClient();
    let query = admin
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth_secret, device_label")
      .limit(50);
    if (userId) query = query.eq("user_id", userId);
    const { data, error } = await query;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const rows = (data ?? []) as Array<StoredPushSubscription & { user_id: string; device_label: string | null }>;
    const results = await sendPushToSubscriptions(rows, {
      title: "MediFlow test notification",
      body: "If you can see this, push notifications are working on this device.",
      type: "test",
      url: "/settings",
    });

    const labels = new Map(rows.map((row) => [row.id, row]));
    return NextResponse.json({
      sent: results.filter((result) => result.ok).length,
      failed: results.filter((result) => !result.ok).length,
      results: results.map((result) => ({
        ...result,
        subscriptionId: maskId(result.subscriptionId),
        device_label: labels.get(result.subscriptionId)?.device_label ?? null,
        user_id: maskId(labels.get(result.subscriptionId)?.user_id),
      })),
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Push test failed" },
      { status: 500 },
    );
  }
}
