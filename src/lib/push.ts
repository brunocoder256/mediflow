import { sendNotification, setVapidDetails } from "web-push";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export type PushPayload = {
  title: string;
  body: string;
  type: string;
  url?: string;
};

function configureWebPush(): void {
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@mediflow.ug";
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!privateKey) throw new Error("VAPID_PRIVATE_KEY is not configured");
  setVapidDetails(subject, process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "", privateKey);
}

export function getConfiguredVapidPublicKey(): string | null {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null;
}

export async function sendPushToUser(userId: string, payload: PushPayload): Promise<number> {
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!privateKey || !publicKey) return 0;
  configureWebPush();

  const admin = createAdminSupabaseClient();
  const { data: subscriptions, error } = await admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth_secret")
    .eq("user_id", userId);
  if (error || !subscriptions?.length) return 0;

  let delivered = 0;
  for (const sub of subscriptions as Array<{ id: string; endpoint: string; p256dh: string; auth_secret: string }>) {
    try {
      await sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth_secret } },
        JSON.stringify(payload),
      );
      delivered += 1;
    } catch (err) {
      const statusCode = (err as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await admin.from("push_subscriptions").delete().eq("id", sub.id);
      }
    }
  }
  return delivered;
}

export async function dispatchPendingPushNotifications(limit = 50): Promise<number> {
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!privateKey || !publicKey) return 0;
  configureWebPush();

  const admin = createAdminSupabaseClient();
  const { data: notifications, error } = await admin.rpc("claim_push_notifications", { p_limit: limit });
  if (error || !notifications?.length) return 0;

  let delivered = 0;
  for (const notification of notifications as Array<{
    id: string;
    user_id: string;
    title: string;
    message: string;
    type: string;
    link_url?: string | null;
    created_at: string;
  }>) {
    const result = await sendPushToUser(notification.user_id, {
      title: notification.title,
      body: notification.message,
      type: notification.type,
      url: notification.link_url ?? "/dashboard",
    });
    delivered += result;
  }
  return delivered;
}
