import { NextResponse } from 'next/server';
import { getSB } from '@/lib/services/supabase';
import { getInventoryValuation, getNetProfitReport } from '@/lib/services/financial';
import { sanitizeError } from '@/lib/security';

const round2 = (n: number) => Math.round(n * 100) / 100;
const DASHBOARD_TZ = 'Africa/Kampala';

function dateKeyInTz(d: Date, tz = DASHBOARD_TZ) {
  // en-CA yields YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function dayStartIso(dateKey: string, tz = DASHBOARD_TZ) {
  // Build a UTC instant corresponding to local midnight in tz.
  const [y, m, day] = dateKey.split('-').map(Number);
  const approx = new Date(Date.UTC(y, m - 1, day, 0, 0, 0));
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(approx);
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value ?? '0');
  const asTz = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  const offsetMs = asTz - approx.getTime();
  return new Date(Date.UTC(y, m - 1, day, 0, 0, 0) - offsetMs).toISOString();
}
function addDays(dateKey: string, days: number) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const branch_id = searchParams.get('branch_id') ?? undefined;
    const sb: any = await getSB();

    const now = new Date();
    const todayKey = dateKeyInTz(now);
    const yesterdayKey = addDays(todayKey, -1);
    const sevenAgoKey = addDays(todayKey, -6);
    const todayStart = dayStartIso(todayKey);
    const tomorrowStart = dayStartIso(addDays(todayKey, 1));
    const yesterdayStart = dayStartIso(yesterdayKey);
    const sevenAgoStart = dayStartIso(sevenAgoKey);

    // Today's sales (local-day window)
    let salesQ = sb.from('sales').select('id, total, discount, tax, sale_number, sold_at, status').eq('status', 'COMPLETED').gte('sold_at', todayStart).lt('sold_at', tomorrowStart);
    if (branch_id) salesQ = salesQ.eq('branch_id', branch_id);
    const { data: todaySales } = await salesQ;

    // Yesterday's sales (for trends)
    let yQ = sb.from('sales').select('id, total, discount').eq('status', 'COMPLETED').gte('sold_at', yesterdayStart).lt('sold_at', todayStart);
    if (branch_id) yQ = yQ.eq('branch_id', branch_id);
    const { data: yesterdaySales } = await yQ;

    const netOf = (rows: any[]) => rows.reduce((s: number, r: any) => s + (Number(r.total) - Number(r.discount ?? 0)), 0);

    // Refunds issued (money returned to customers) - Net Sales = Sale Total - Refunds.
    // Bucketed by refund date so "Today's Sales" reflects what was actually kept today.
    let refundQ = sb.from('refunds').select('amount, created_at').gte('created_at', sevenAgoStart).neq('status', 'failed').neq('status', 'cancelled');
    if (branch_id) refundQ = refundQ.eq('branch_id', branch_id);
    const { data: refunds, error: refundErr } = await refundQ;
    if (refundErr) console.error('[dashboard] refunds query failed:', refundErr.message);
    const refundsByDay: Record<string, number> = {};
    for (const r of (refunds ?? []) as any[]) {
      const key = dateKeyInTz(new Date(r.created_at));
      refundsByDay[key] = round2((refundsByDay[key] ?? 0) + Number(r.amount));
    }
    const todayRefunds = round2(refundsByDay[todayKey] ?? 0);
    const yesterdayRefunds = round2(refundsByDay[yesterdayKey] ?? 0);

    const todayRevenue = round2(netOf(todaySales ?? []) - todayRefunds);
    const todayCount = (todaySales ?? []).length;
    const yesterdayRevenue = round2(netOf(yesterdaySales ?? []) - yesterdayRefunds);
    const yesterdayCount = (yesterdaySales ?? []).length;

    // Last 7 days series (daily net revenue + count)
    let weekQ = sb.from('sales').select('total, discount, sold_at').eq('status', 'COMPLETED').gte('sold_at', sevenAgoStart);
    if (branch_id) weekQ = weekQ.eq('branch_id', branch_id);
    const { data: weekSales } = await weekQ;
    const series: Record<string, { label: string; revenue: number; count: number }> = {};
    for (let i = 6; i >= 0; i--) {
      const key = addDays(todayKey, -i);
      series[key] = { label: key.slice(5), revenue: 0, count: 0 };
    }
    for (const r of (weekSales ?? []) as any[]) {
      const key = dateKeyInTz(new Date(r.sold_at));
      if (series[key]) {
        series[key].revenue = round2(series[key].revenue + (Number(r.total) - Number(r.discount ?? 0)));
        series[key].count += 1;
      }
    }
    for (const [key, amt] of Object.entries(refundsByDay)) {
      if (series[key]) series[key].revenue = round2(series[key].revenue - amt);
    }
    const salesSeries = Object.values(series);

    // Inventory alerts
    let batchQ = sb.from('product_batches').select('quantity_available, expiry_date, product_id, products(id,name,reorder_level)').eq('is_active', true);
    if (branch_id) batchQ = batchQ.eq('branch_id', branch_id);
    const { data: batches } = await batchQ;
    const lowRows = (batches ?? []).filter((b: any) => b.quantity_available <= (b.products?.reorder_level ?? 10));
    const low = lowRows.length;
    const nowDate = new Date(); const soon = new Date(); soon.setDate(soon.getDate() + 30);
    const expiringRows = (batches ?? []).filter((b: any) => { const d = new Date(b.expiry_date); return d > nowDate && d <= soon; });
    const expiredRows = (batches ?? []).filter((b: any) => new Date(b.expiry_date) <= nowDate);
    const expiring = expiringRows.length;
    const expired = expiredRows.length;
    const pickNames = (rows: any[]) => {
      const seen = new Set<string>();
      const out: { id: string; name: string; expiry_date?: string; quantity_available?: number }[] = [];
      for (const r of rows) {
        const id = String(r.product_id || r.products?.id || '');
        const name = String(r.products?.name || 'Unnamed product');
        const key = id || name;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ id, name, expiry_date: r.expiry_date, quantity_available: Number(r.quantity_available ?? 0) });
        if (out.length >= 5) break;
      }
      return out;
    };
    const lowStockItems = pickNames(lowRows);
    const expiringItems = pickNames(expiringRows);
    const expiredItems = pickNames(expiredRows);

    // Valuation & profit (today + prior comparison for profit/expenses)
    const [valuation, profit, yesterdayProfit] = await Promise.all([
      getInventoryValuation({ branch_id }),
      getNetProfitReport({ branch_id, date_from: todayStart, date_to: tomorrowStart, expense_date_from: todayKey, expense_date_to: todayKey }),
      getNetProfitReport({ branch_id, date_from: yesterdayStart, date_to: todayStart, expense_date_from: yesterdayKey, expense_date_to: yesterdayKey }),
    ]);

    // Pending purchases
    let poQ = sb.from('purchase_orders').select('id').in('status', ['DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED']);
    if (branch_id) poQ = poQ.eq('branch_id', branch_id);
    const { data: pendingPO } = await poQ;

    // Open cash session
    let sessQ = sb.from('cash_sessions').select('id, status').eq('status', 'OPEN');
    if (branch_id) sessQ = sessQ.eq('branch_id', branch_id);
    const { data: openSess } = await sessQ.limit(1).maybeSingle();

    // Top products by revenue today (with qty)
    const saleIds = (todaySales ?? []).map((s: any) => s.id);
    let topProducts: any[] = [];
    if (saleIds.length) {
      const { data: items } = await sb.from('sale_items').select('product_id, quantity, unit_price, discount, product_name_snapshot, products(name)').in('sale_id', saleIds);
      const map: Record<string, { name: string; qty: number; revenue: number }> = {};
      for (const it of (items ?? []) as any[]) {
        const pid = it.product_id ?? it.product_name_snapshot ?? 'deleted';
        if (!map[pid]) map[pid] = { name: it.products?.name ?? it.product_name_snapshot ?? "Deleted product", qty: 0, revenue: 0 };
        map[pid].qty += Number(it.quantity);
        map[pid].revenue = round2(map[pid].revenue + (Number(it.unit_price) * Number(it.quantity) - Number(it.discount ?? 0)));
      }
      topProducts = Object.entries(map).sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 5).map(([id, v]) => ({ product_id: id, ...v }));
    }

    return NextResponse.json({
      todaySales: todayRevenue,
      todaySalesGross: round2((todaySales ?? []).reduce((s: number, r: any) => s + Number(r.total), 0)),
      todayRefunds,
      todayCount,
      todaySalesLast: yesterdayRevenue,
      todayCountLast: yesterdayCount,
      grossProfit: round2(profit.grossProfit),
      grossProfitLast: round2(yesterdayProfit.grossProfit),
      expenses: round2(profit.totalExpenses),
      expensesLast: round2(yesterdayProfit.totalExpenses),
      netProfit: round2(profit.netProfit),
      netProfitLast: round2(yesterdayProfit.netProfit),
      inventoryValue: valuation.valuation,
      lowStock: low,
      lowStockItems,
      expiringSoon: expiring,
      expiringItems,
      expired,
      expiredItems,
      pendingPurchases: (pendingPO ?? []).length,
      openCashSession: openSess ?? null,
      topProducts,
      recentTxns: (todaySales ?? []).slice(0, 5),
      salesSeries,
    });
  } catch (e: any) {
    console.error('[dashboard] error:', e?.message);
    return NextResponse.json({ error: sanitizeError(e?.message ?? '') }, { status: 500 });
  }
}
