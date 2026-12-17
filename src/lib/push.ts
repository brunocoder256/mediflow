import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { createVapidHeaders, encryptPushMessage } from '@/lib/web-push';

export type PushPayload = {
  title: string;
  body: string;
  type: string;
  url?: string;
};

/** Maps a notification type to the per-device preference column that gates it. */
export type PushPreferenceColumn =
  | 'notify_sales'
  | 'notify_low_stock'
  | 'notify_expiry'
  | 'notify_purchases'
  | 'notify_other';

export function pushPreferenceColumnFor(type: string): PushPreferenceColumn {
  switch (type) {
    case 'sale_created':
    case 'sale':
      return 'notify_sales';
    case 'low_stock':
      return 'notify_low_stock';
    case 'expiry':
    case 'expired':
      return 'notify_expiry';
    case 'pending_purchases':
    case 'purchase':
    case 'purchase_created':
      return 'notify_purchases';
    default:
      return 'notify_other';
  }
}

export function getConfiguredVapidPublicKey(): string | null {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null;
}

export type StoredPushSubscription = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth_secret: string;
};

export type PushDeliveryResult = {
  subscriptionId: string;
  host: string;
  ok: boolean;
  status: number | null;
  error?: string;
};

async function deliverPush(
  sub: StoredPushSubscription,
  payload: PushPayload,
  publicKey: string,
  privateKey: string,
): Promise<PushDeliveryResult> {
  let host = 'unknown';
  try {
    host = new URL(sub.endpoint).host;
    const vapidHeaders = await createVapidHeaders(
      new URL(sub.endpoint).origin,
      process.env.VAPID_SUBJECT || 'mailto:admin@mediflow.ug',
      publicKey,
      privateKey,
    );
    const encrypted = await encryptPushMessage(
      { p256dh: sub.p256dh, auth: sub.auth_secret },
      JSON.stringify(payload),
    );
    const response = await fetch(sub.endpoint, {
      method: 'POST',
      headers: { ...vapidHeaders, ...encrypted.headers },
      body: encrypted.body,
    });
    if (!response.ok) {
      const error = await response.text().catch(() => '');
      console.error(`push: ${host} returned ${response.status} ${error.slice(0, 300)}`);
      return { subscriptionId: sub.id, host, ok: false, status: response.status, error: error.slice(0, 300) };
    }
    return { subscriptionId: sub.id, host, ok: true, status: response.status };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown error';
    console.error(`push: delivery to ${host} failed: ${message}`);
    return { subscriptionId: sub.id, host, ok: false, status: null, error: message };
  }
}

/** Send a payload to explicit subscriptions and report the push service response. */
export async function sendPushToSubscriptions(
  subscriptions: StoredPushSubscription[],
  payload: PushPayload,
): Promise<PushDeliveryResult[]> {
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!privateKey || !publicKey) return [];
  const results: PushDeliveryResult[] = [];
  for (const sub of subscriptions) {
    results.push(await deliverPush(sub, payload, publicKey, privateKey));
  }
  return results;
}

export async function sendPushToUser(userId: string, payload: PushPayload): Promise<number> {
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!privateKey || !publicKey) return 0;

  const admin = createAdminSupabaseClient();
  const preferenceColumn = pushPreferenceColumnFor(payload.type);

  // Only devices that opted in to this category receive the alert.
  let { data: subscriptions, error } = await admin
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth_secret')
    .eq('user_id', userId)
    .eq(preferenceColumn, true);

  if (error) {
    // Older deployments that have not run migration 00070 yet: deliver to all
    // of the user's devices rather than dropping the notification.
    ({ data: subscriptions, error } = await admin
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth_secret')
      .eq('user_id', userId));
  }

  if (error || !subscriptions?.length) return 0;

  const results = await sendPushToSubscriptions(
    subscriptions as StoredPushSubscription[],
    payload,
  );
  for (const result of results) {
    if (result.status === 404 || result.status === 410) {
      await admin.from('push_subscriptions').delete().eq('id', result.subscriptionId);
    }
  }
  return results.filter((result) => result.ok).length;
}

export async function dispatchPendingPushNotifications(limit = 50): Promise<number> {
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!privateKey || !publicKey) return 0;

  const admin = createAdminSupabaseClient();
  const { data: notifications, error } = await admin.rpc('claim_push_notifications', { p_limit: limit });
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
      url: notification.link_url ?? '/dashboard',
    });
    delivered += result;
  }
  return delivered;
}
