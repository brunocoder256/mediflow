// Notification generation + queries.
// Alerts are derived live from authoritative data (low stock, expiry,
// pending purchases) and written to the `notifications` table so the bell
// reflects real inventory conditions — not mock data.
import { getSB } from '@/lib/services/supabase';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';

interface AlertDraft {
  type: string;
  title: string;
  message: string;
}

/** Compute current alert drafts for an org (optionally one branch). */
async function computeAlertDrafts(
  orgId: string,
  branchId: string | null | undefined,
  sb: any,
): Promise<AlertDraft[]> {
  const drafts: AlertDraft[] = [];

  let batchQ = sb
    .from('product_batches')
    .select('product_id, quantity_available, expiry_date, products(name, reorder_level)')
    .eq('organization_id', orgId)
    .eq('is_active', true);
  if (branchId) batchQ = batchQ.eq('branch_id', branchId);
  const { data: batches } = await batchQ;

  const now = new Date();
  const soon = new Date();
  soon.setDate(soon.getDate() + 30);
  const lowNames: string[] = [];
  const seenLow = new Set<string>();
  let expiring = 0;
  let expired = 0;
  for (const b of (batches ?? []) as any[]) {
    const level = Number(b.products?.reorder_level ?? 10);
    if (Number(b.quantity_available) <= level && !seenLow.has(b.product_id)) {
      seenLow.add(b.product_id);
      lowNames.push(b.products?.name ?? 'Item');
    }
    const d = new Date(b.expiry_date);
    if (d <= now) expired += 1;
    else if (d <= soon) expiring += 1;
  }

  if (lowNames.length) {
    const shown = lowNames.slice(0, 4);
    const more = lowNames.length - shown.length;
    drafts.push({
      type: 'low_stock',
      title: `Low stock: ${lowNames.length} item${lowNames.length === 1 ? '' : 's'}`,
      message: `${shown.join(', ')}${more > 0 ? ` +${more} more` : ''} below reorder level. Order more stock soon.`,
    });
  }
  if (expiring) {
    drafts.push({
      type: 'expiry',
      title: `Expiring soon: ${expiring} batch${expiring === 1 ? '' : 'es'}`,
      message: 'Stock expires within the next 30 days. Review and prioritize FEFO dispatch.',
    });
  }
  if (expired) {
    drafts.push({
      type: 'expired',
      title: `Expired: ${expired} batch${expired === 1 ? '' : 'es'}`,
      message: 'Mark expired stock unusable or process a return with the supplier.',
    });
  }

  let poQ = sb
    .from('purchase_orders')
    .select('id')
    .eq('organization_id', orgId)
    .in('status', ['DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED']);
  if (branchId) poQ = poQ.eq('branch_id', branchId);
  const { data: pendingPO } = await poQ;
  const pending = (pendingPO ?? []).length;
  if (pending) {
    drafts.push({
      type: 'pending_purchases',
      title: `Pending purchases: ${pending}`,
      message: `${pending} purchase order${pending === 1 ? '' : 's'} awaiting receipt or order confirmation.`,
    });
  }

  return drafts;
}

/**
 * Insert fresh alerts for every active user of the org. De-duplicated against
 * an existing unread notification, or a same-type/title notification created
 * recently (last 12h), so ongoing issues re-surface but are not spammy.
 */
export async function syncInventoryNotifications(
  orgId: string,
  branchId?: string | null,
  options: { client?: any } = {},
): Promise<number> {
  // Authenticated callers keep their RLS branch scoping; the push cron passes
  // the service-role client so it can refresh every organization in the background.
  const readClient = options.client ?? (await getSB());
  const drafts = await computeAlertDrafts(orgId, branchId, readClient);
  if (!drafts.length) return 0;

  const admin = createAdminSupabaseClient();
  const { data: profiles } = await admin.from('profiles').select('id').eq('organization_id', orgId).eq('is_active', true);
  const userIds = (profiles ?? []).map((p: any) => p.id);
  if (!userIds.length) return 0;

  const since = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();
  let inserted = 0;
  for (const uid of userIds) {
    for (const d of drafts) {
      const { data: existing, error: existErr } = await admin
        .from('notifications')
        .select('id')
        .eq('user_id', uid)
        .eq('type', d.type)
        .eq('title', d.title)
        .or(`is_read.eq.false,created_at.gte.${since}`)
        .limit(1);
      if (existErr || (existing ?? []).length) continue;
      const { error } = await admin.from('notifications').insert({
        organization_id: orgId,
        user_id: uid,
        type: d.type,
        title: d.title,
        message: d.message,
        link_url: d.type === 'pending_purchases' ? '/purchases' : '/inventory?tab=alerts',
      });
      if (error) {
        // Backward-compatible fallback if link_url column is unavailable.
        if (/link_url/i.test(error.message)) {
          await admin.from('notifications').insert({
            organization_id: orgId,
            user_id: uid,
            type: d.type,
            title: d.title,
            message: d.message,
          }).then(({ error: e2 }) => { if (!e2) inserted += 1; });
        }
      } else {
        inserted += 1;
      }
    }
  }
  return inserted;
}

/**
 * Generate inventory alerts for every active organization. Called by the
 * scheduled push cron so low-stock and expiry notifications are created (and
 * then pushed) even when nobody has the app open.
 */
export async function refreshAllOrganizationNotifications(): Promise<number> {
  const admin = createAdminSupabaseClient();
  const { data: orgs, error } = await admin
    .from('organizations')
    .select('id')
    .eq('status', 'active');
  if (error || !orgs?.length) return 0;

  let inserted = 0;
  for (const org of orgs as Array<{ id: string }>) {
    try {
      inserted += await syncInventoryNotifications(org.id, null, { client: admin });
    } catch {
      // One organization's bad data must not stop alerts for the others.
    }
  }
  return inserted;
}

/** Refresh low-stock/expiry alerts after a sale changes stock levels. */
export async function syncInventoryNotificationsForSale(saleId: string): Promise<number> {
  const admin = createAdminSupabaseClient();
  const { data: sale, error } = await admin
    .from('sales')
    .select('organization_id, branch_id')
    .eq('id', saleId)
    .maybeSingle();
  if (error || !sale) return 0;
  return syncInventoryNotifications((sale as any).organization_id, (sale as any).branch_id, { client: admin });
}

/** Create a sale alert for the cashier and org managers, deduplicated per sale. */
export async function notifySaleCreated(saleId: string): Promise<number> {
  const admin = createAdminSupabaseClient();
  const { data: sale, error: saleError } = await admin
    .from("sales")
    .select("id, sale_number, total, organization_id, branch_id, cashier_id, sale_items(product_id, quantity, product_name_snapshot, products(name))")
    .eq("id", saleId)
    .maybeSingle();
  if (saleError || !sale) return 0;

  const productNames = [...new Set(
    ((sale as any).sale_items ?? [])
      .map((it: any) => it.products?.name ?? it.product_name_snapshot)
      .filter(Boolean),
  )] as string[];
  const shown = productNames.slice(0, 3).join(", ");
  const extra = productNames.length > 3 ? ` +${productNames.length - 3} more` : "";
  const title = `New sale ${(sale as any).sale_number}`;
  const message = `${shown || "Sale items"}${extra} • UGX ${Number((sale as any).total).toLocaleString("en-UG")}`;

  const { data: profiles } = await admin
    .from("profiles")
    .select("id, full_name")
    .eq("organization_id", (sale as any).organization_id)
    .eq("is_active", true);

  const managerIds = new Set<string>();
  try {
    const { data: roleRows } = await admin
      .from("user_roles")
      .select("user_id, roles!inner(name)")
      .in("roles.name", ["Owner", "Administrator", "Manager", "Branch Manager"]);
    for (const row of (roleRows ?? []) as any[]) managerIds.add(row.user_id);
  } catch {
    // If role lookup is unavailable, the cashier still receives the alert.
  }

  const recipients = ((profiles ?? []) as any[]).filter(
    (p) => p.id === (sale as any).cashier_id || managerIds.has(p.id),
  );
  if (!recipients.length) return 0;

  const { data: existing } = await admin
    .from("notifications")
    .select("user_id")
    .eq("type", "sale_created")
    .eq("title", title)
    .in("user_id", recipients.map((p) => p.id));
  const already = new Set(((existing ?? []) as any[]).map((n) => n.user_id));
  const rows = recipients
    .filter((p) => !already.has(p.id))
    .map((p) => ({
      organization_id: (sale as any).organization_id,
      user_id: p.id,
      type: "sale_created",
      title,
      message,
      link_url: `/sales?id=${saleId}`,
    }));
  if (!rows.length) return 0;

  const { error } = await admin.from("notifications").insert(rows);
  if (error && /link_url/i.test(error.message)) {
    const { error: fallbackError } = await admin
      .from("notifications")
      .insert(rows.map(({ link_url: _linkUrl, ...rest }) => rest));
    return fallbackError ? 0 : rows.length;
  }
  return error ? 0 : rows.length;
}

export async function getNotificationsForUser(userId: string, limit = 50) {
  const sb: any = await getSB();
  const { data, error } = await sb
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  const { count: unreadCount } = await sb
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('is_read', false);
  return { notifications: error ? [] : (data ?? []), unreadCount: unreadCount ?? 0 };
}

export async function markNotificationRead(userId: string, id?: string, all?: boolean) {
  const sb: any = await getSB();
  const now = new Date().toISOString();
  if (all) {
    const { error } = await sb
      .from('notifications')
      .update({ is_read: true, read_at: now })
      .eq('user_id', userId)
      .eq('is_read', false);
    return { ok: !error, error: error?.message ?? null };
  }
  if (!id) return { ok: false, error: 'id required' };
  const { error } = await sb
    .from('notifications')
    .update({ is_read: true, read_at: now })
    .eq('id', id)
    .eq('user_id', userId);
  return { ok: !error, error: error?.message ?? null };
}