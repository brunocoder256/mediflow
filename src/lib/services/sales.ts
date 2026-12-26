/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck
import { getOne, insertOne, updateOne, createAuditLog, getSB, getOrgId, getProfileId } from './supabase';

export async function getSalesList(params: {
    branch_id?: string; page?: number; perPage?: number; status?: string; handover_status?: string;
}) {
    const sb = await getSB();
    const { branch_id, page = 1, perPage = 20, status, handover_status } = params;
    // sale_items included so offline (cached) searches can match product name/SKU/barcode
    let query = sb.from('sales').select('*, customers(name, phone), profiles!sales_cashier_id_fkey(full_name), salesperson:profiles!sales_salesperson_id_fkey(full_name), sale_items(product_id, batch_id, product_name_snapshot, product_sku_snapshot, batch_number_snapshot, products(name,sku,barcode))', { count: 'exact' });
    if (branch_id && branch_id !== 'all') query = query.eq('branch_id', branch_id);
    if (status && status !== 'all') query = query.eq('status', status);
    if (handover_status && handover_status !== 'all') query = query.eq('handover_status', handover_status);
    query = query.order('sold_at', { ascending: false });
    const from = (page - 1) * perPage;
    const { data, error, count } = await query.range(from, from + perPage - 1);
    if (error) throw new Error(`Failed to fetch sales: ${error.message}`);
    return { data, count };
}

export async function getSaleById(id: string) {
    const sb = await getSB();
    const { data, error } = await sb.from('sales')
        .select(`*, sale_items(*, product_name_snapshot, product_sku_snapshot, batch_number_snapshot, products(name,sku,barcode), product_batches!sale_items_batch_id_fkey(batch_number, expiry_date)), payments(*), customers(name, phone, email), profiles!sales_cashier_id_fkey(full_name), salesperson:profiles!sales_salesperson_id_fkey(full_name)`)
        .eq('id', id)
        .single();
    if (error) {
        // fallback without joins if FK name mismatched
        const { data: d2, error: e2 } = await sb.from('sales').select(`*, sale_items(*, products(name,sku,barcode)), payments(*)`).eq('id', id).single();
        if (e2) throw new Error(`Failed to fetch sale: ${error.message}`);
        // enrich fallback
        const [movs, audit, returns] = await Promise.all([
            sb.from('stock_movements').select('*').eq('reference_id', id).eq('reference_type','SALE').then((r:any)=> r.data ?? []).catch(()=>[]),
            sb.from('audit_logs').select('*').eq('entity_id', id).order('created_at',{ascending:false}).limit(50).then((r:any)=> r.data ?? []).catch(()=>[]),
            sb.from('returns').select('id, return_number, status, total, created_at').eq('sale_id', id).then((r:any)=> r.data ?? []).catch(()=>[]),
        ]);
        return { ...d2, stock_movements: movs, audit_logs: audit, returns };
    }
    // enrich with movements/audit/returns even when first query succeeded
    const [movs, audit, returns] = await Promise.all([
        sb.from('stock_movements').select('*').eq('reference_id', id).eq('reference_type','SALE').then((r:any)=> r.data ?? []).catch(()=>[]),
        sb.from('audit_logs').select('*').eq('entity_id', id).order('created_at',{ascending:false}).limit(50).then((r:any)=> r.data ?? []).catch(()=>[]),
        sb.from('returns').select('id, return_number, status, total, created_at').eq('sale_id', id).then((r:any)=> r.data ?? []).catch(()=>[]),
    ]);
    return { ...data, stock_movements: movs, audit_logs: audit, returns };
}

export async function getSalesCashiers() {
    const sb = await getSB();
    const orgId = await getOrgId();
    if (!orgId) return [];
    const { data, error } = await sb
        .from('profiles')
        .select('id, full_name, status, is_active')
        .eq('organization_id', orgId)
        .order('full_name', { ascending: true });
    if (error) throw new Error(`Failed to fetch sales cashiers: ${error.message}`);
    return (data ?? []).map((p: any) => ({
        id: p.id,
        full_name: p.full_name,
        status: p.status,
        is_active: p.is_active,
    }));
}

export function buildCashierAnalytics(list: any[], saleItems: any[], names: Record<string, string>) {
    const itemsBySale: Record<string, number> = {};
    for (const item of saleItems) {
        itemsBySale[item.sale_id] = (itemsBySale[item.sale_id] ?? 0) + Number(item.quantity ?? 0);
    }

    const byCashier: Record<string, any> = {};
    for (const sale of list) {
        const id = sale.cashier_id as string | null;
        if (!id) continue;
        if (!byCashier[id]) {
            byCashier[id] = {
                cashier_id: id,
                cashier_name: names[id] ?? id.slice(0, 8),
                salesCount: 0,
                revenue: 0,
                discounts: 0,
                voids: 0,
                refunds: 0,
                items: 0,
            };
        }
        if (sale.status === 'COMPLETED') {
            byCashier[id].salesCount += 1;
            byCashier[id].revenue += Number(sale.total ?? 0);
            byCashier[id].discounts += Number(sale.discount ?? 0);
            byCashier[id].items += itemsBySale[sale.id] ?? 0;
        }
        if (sale.status === 'VOIDED') byCashier[id].voids += 1;
        if (sale.status === 'REFUNDED' || sale.status === 'PARTIALLY_REFUNDED') byCashier[id].refunds += 1;
    }

    return Object.values(byCashier).map((row: any) => ({
        ...row,
        revenue: Math.round(row.revenue * 100) / 100,
        discounts: Math.round(row.discounts * 100) / 100,
        avgSale: row.salesCount ? Math.round((row.revenue / row.salesCount) * 100) / 100 : 0,
    })).sort((a: any, b: any) => b.revenue - a.revenue);
}

export function buildCashierTrend(list: any[], cashierId?: string, dateFrom?: string, dateTo?: string) {
    const filtered = cashierId && cashierId !== 'all'
        ? list.filter((sale) => sale.cashier_id === cashierId)
        : list;
    const now = new Date();
    const end = dateTo ? new Date(dateTo + 'T12:00:00') : now;
    let start = dateFrom ? new Date(dateFrom + 'T12:00:00') : new Date(now);
    if (!dateFrom) start.setDate(start.getDate() - 13);
    const maxDays = 31;
    const span = Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;
    if (span > maxDays) start = new Date(end.getTime() - (maxDays - 1) * 86400000);

    const points: Array<{ date: string; label: string; revenue: number; sales: number }> = [];
    for (let cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
        const date = cursor.toISOString().slice(0, 10);
        points.push({ date, label: date.slice(5), revenue: 0, sales: 0 });
    }
    for (const sale of filtered) {
        if (sale.status !== 'COMPLETED') continue;
        const date = sale.sold_at?.slice(0, 10);
        const point = points.find((p) => p.date === date);
        if (!point) continue;
        point.revenue += Number(sale.total ?? 0);
        point.sales += 1;
    }
    for (const point of points) {
        point.revenue = Math.round(point.revenue * 100) / 100;
    }
    return points;
}

export async function getSalesKPIs(params: {
    branch_id?: string;
    cashier_id?: string;
    status?: string;
    payment_method?: string;
    date_from?: string;
    date_to?: string;
    customer_id?: string;
    product_id?: string;
    batch_id?: string;
    category_id?: string;
    amount_min?: number;
    amount_max?: number;
    search?: string;
} = {}){
    const sb:any = await getSB();
    const orgId = await getOrgId();
    let q = sb.from('sales').select('id, sale_number, status, total, discount, tax, subtotal, sold_at, branch_id, customer_id, cashier_id').eq('organization_id', orgId);
    if(params.branch_id && params.branch_id!=='all') q=q.eq('branch_id', params.branch_id);
    if(params.cashier_id && params.cashier_id!=='all') q=q.eq('cashier_id', params.cashier_id);
    if(params.status && params.status!=='all') q=q.eq('status', params.status);
    if(params.customer_id) q=q.eq('customer_id', params.customer_id);
    if(params.date_from) q=q.gte('sold_at', params.date_from);
    if(params.date_to) q=q.lte('sold_at', params.date_to + 'T23:59:59');
    if(params.amount_min) q=q.gte('total', params.amount_min);
    if(params.amount_max) q=q.lte('total', params.amount_max);
    if(params.search?.trim()) q=q.ilike('sale_number', `%${params.search.trim()}%`);
    const { data } = await q;
    let list = (data ?? []) as any[];

    if(params.payment_method && params.payment_method!=='all'){
        const saleIds = list.map((r:any)=>r.id);
        if(saleIds.length){
            const { data: pays } = await sb.from('payments').select('sale_id').eq('payment_method', params.payment_method).in('sale_id', saleIds);
            const ids = new Set((pays ?? []).map((p:any)=>p.sale_id));
            list = list.filter((r:any)=>ids.has(r.id));
        } else {
            list = [];
        }
    }

    if(params.product_id || params.batch_id || params.category_id){
        const saleIds = list.map((r:any)=>r.id);
        if(saleIds.length){
            let itemQuery = sb.from('sale_items').select('sale_id, product_id, batch_id, products(category_id)');
            itemQuery = itemQuery.in('sale_id', saleIds);
            const { data: items } = await itemQuery;
            const matchingIds = new Set((items ?? []).filter((it:any)=>{
                if(params.product_id && it.product_id!==params.product_id) return false;
                if(params.batch_id && it.batch_id!==params.batch_id) return false;
                if(params.category_id && it.products?.category_id!==params.category_id) return false;
                return true;
            }).map((it:any)=>it.sale_id));
            list = list.filter((r:any)=>matchingIds.has(r.id));
        } else {
            list = [];
        }
    }

    const today = new Date().toISOString().slice(0,10);
    const todaySales = list.filter(r=> r.sold_at?.slice(0,10)===today && r.status==='COMPLETED');
    const totalToday = todaySales.reduce((a:any,r:any)=> a+Number(r.total),0);
    const grossToday = todaySales.reduce((a:any,r:any)=> a+Number(r.subtotal),0);
    const discountToday = todaySales.reduce((a:any,r:any)=> a+Number(r.discount),0);
    const taxToday = todaySales.reduce((a:any,r:any)=> a+Number(r.tax),0);
    const avgSale = todaySales.length ? totalToday / todaySales.length : 0;
    const completed = list.filter(r=> r.status==='COMPLETED');
    const held = list.filter(r=> r.status==='HELD').length;
    const voided = list.filter(r=> r.status==='VOIDED').length;
    const refunded = list.filter(r=> r.status==='REFUNDED' || r.status==='PARTIALLY_REFUNDED').length;
    // payment method breakdown via payments table
    let paid = 0;
    try{
        const saleIds = list.map((r:any)=>r.id);
        if(saleIds.length){
            const { data: pays } = await sb.from('payments').select('amount, payment_method, sale_id').in('sale_id', saleIds);
            paid = (pays ?? []).reduce((a:any,p:any)=> a+Number(p.amount),0);
        }
    }catch{}

    const cashierIds = [...new Set(list.map((r:any)=>r.cashier_id).filter(Boolean))] as string[];
    const names: Record<string,string> = {};
    if(cashierIds.length){
        const { data: profiles } = await sb.from('profiles').select('id, full_name').in('id', cashierIds);
        for(const profile of (profiles ?? []) as any[]) names[profile.id] = profile.full_name;
    }

    let saleItems: any[] = [];
    const saleIds = list.map((r:any)=>r.id);
    if(saleIds.length){
        const { data: items } = await sb.from('sale_items').select('sale_id, quantity').in('sale_id', saleIds);
        saleItems = items ?? [];
    }
    const cashier_analytics = buildCashierAnalytics(list, saleItems, names);
    const selected = params.cashier_id && params.cashier_id !== 'all'
        ? cashier_analytics.find((row:any)=>row.cashier_id===params.cashier_id) ?? null
        : null;
    const trend = buildCashierTrend(list, params.cashier_id, params.date_from, params.date_to);
    const midpoint = Math.floor(trend.length / 2);
    const firstHalf = trend.slice(0, midpoint).reduce((sum, point)=>sum+point.revenue, 0);
    const secondHalf = trend.slice(midpoint).reduce((sum, point)=>sum+point.revenue, 0);
    const progressPercent = firstHalf > 0
        ? Math.round(((secondHalf - firstHalf) / firstHalf) * 1000) / 10
        : (secondHalf > 0 ? 100 : 0);

    return {
        today: { count: todaySales.length, total: totalToday, subtotal: grossToday, discount: discountToday, tax: taxToday, avg: avgSale },
        total: { count: list.length, completed: completed.length, held, voided, refunded },
        paid,
        gross: completed.reduce((a:any,r:any)=> a+Number(r.total),0),
        selected,
        cashier_analytics,
        trend,
        progressPercent,
    };
}

export async function getSalesHistory(params: {
    branch_id?: string; page?: number; perPage?: number; cashier_id?: string;
    payment_method?: string; customer_id?: string; status?: string;
    date_from?: string; date_to?: string; search?: string;
    product_id?: string; batch_id?: string; category_id?: string;
    amount_min?: number; amount_max?: number;
}) {
    const sb = await getSB();
    const { branch_id, page = 1, perPage = 20, search, product_id, batch_id, category_id, amount_min, amount_max, ...filters } = params as any;
    let query = sb.from('sales').select('*, customers(name, phone), profiles!sales_cashier_id_fkey(full_name), salesperson:profiles!sales_salesperson_id_fkey(full_name), sale_items(product_id, batch_id, product_name_snapshot, product_sku_snapshot, batch_number_snapshot, products(name,sku,barcode))', { count: 'exact' });
    // exact filters
    Object.entries(filters).forEach(([key, value]) => {
        if (value && value!=='all') query = query.eq(key as any, value);
    });
    if (branch_id && branch_id!=='all') query = query.eq('branch_id', branch_id);
    if (search && search.trim()){
        // try server ilike on sale_number ; broader search fallback client-side
        const s = search.trim();
        query = query.or(`sale_number.ilike.%${s}%`);
    }
    if (params.date_from) query = query.gte('sold_at', params.date_from);
    if (params.date_to) query = query.lte('sold_at', params.date_to + 'T23:59:59');
    if (amount_min) query = query.gte('total', amount_min);
    if (amount_max) query = query.lte('total', amount_max);
    query = query.order('sold_at', { ascending: false });
    const from = (page - 1) * perPage;
    // fetch slightly larger window if we have product/batch search to filter
    const fetchSize = (product_id || batch_id || category_id || search) ? perPage * 5 : perPage;
    const rangeFrom = search || product_id || batch_id || category_id ? 0 : from;
    const rangeTo = search || product_id || batch_id || category_id ? fetchSize -1 : from + perPage -1;
    const { data, error, count } = await query.range(rangeFrom, rangeTo);
    if (error) throw new Error(`Failed to fetch sales history: ${error.message}`);
    let list = (data ?? []) as any[];

    // product/batch/category filtering via sale_items
    if(product_id || batch_id || category_id){
        list = list.filter((s:any)=> (s.sale_items ?? []).some((it:any)=>{
            if(product_id && it.product_id!==product_id) return false;
            if(batch_id && it.batch_id!==batch_id) return false;
            if(category_id && it.products?.category_id!==category_id) return false;
            return true;
        }));
    }
    // comprehensive search fallback: check across customer, cashier, product, sku, barcode, batch, payment ref
    if(search && search.trim()){
        const s = search.trim().toLowerCase();
        // fetch payment refs for these sales
        const payMap:Record<string,string> = {};
        try{
            const { data: pays } = await sb.from('payments').select('sale_id, reference, payment_method').in('sale_id', list.map((x:any)=>x.id));
            for(const p of (pays??[]) as any[]) payMap[p.sale_id] = (payMap[p.sale_id] ? payMap[p.sale_id]+' ' : '') + `${p.reference ?? ''} ${p.payment_method ?? ''}`;
        }catch{}
        list = list.filter((srow:any)=>
            srow.sale_number?.toLowerCase().includes(s) ||
            srow.customers?.name?.toLowerCase().includes(s) ||
            srow.customers?.phone?.toLowerCase().includes(s) ||
            srow.profiles?.full_name?.toLowerCase().includes(s) ||
            srow.cashier_id?.toLowerCase().includes(s) ||
            (payMap[srow.id] ?? '').toLowerCase().includes(s) ||
            (srow.sale_items ?? []).some((it:any)=> it.products?.name?.toLowerCase().includes(s) || it.products?.sku?.toLowerCase().includes(s) || it.products?.barcode?.toLowerCase().includes(s) || it.batch_id?.toLowerCase().includes(s) )
        );
        // re-paginate after filter
        const paged = list.slice(from, from+perPage);
        // payment_method post-filter if needed (more accurate than earlier simple)
        if (params.payment_method && params.payment_method!=='all') {
          const { data: pays } = await sb.from('payments').select('sale_id').eq('payment_method', params.payment_method);
          const ids = new Set((pays ?? []).map((p:any)=>p.sale_id));
          const filtered = paged.filter((s:any)=> ids.has(s.id));
          return { data: filtered, count: filtered.length + (list.length>filtered.length? list.length:0) };
        }
        return { data: paged, count: list.length };
    }

    // payment_method filter (if not already handled via search)
    if (params.payment_method && params.payment_method!=='all' && data) {
      const { data: pays } = await sb.from('payments').select('sale_id').eq('payment_method', params.payment_method);
      const ids = new Set((pays ?? []).map((p:any)=>p.sale_id));
      const filtered = list.filter((s:any)=> ids.has(s.id));
      // paginate filtered
      const paged = filtered.slice(from, from+perPage);
      return { data: paged, count: filtered.length };
    }
    // if we fetched larger window for filtering, slice to page
    if(product_id || batch_id || category_id){
        const paged = list.slice(from, from+perPage);
        return { data: paged, count: list.length };
    }
    return { data, count };
}

export async function voidSale(id: string, reason: string) {
    const sb = await getSB();
    const existing = await getOne('sales', id);
    if(!existing) throw new Error('Sale not found');
    if(existing.status==='VOIDED') throw new Error('Already voided');
    const profileId = await getProfileId();

    const { data, error } = await sb.from('sales')
        .update({ status: 'VOIDED', updated_at: new Date().toISOString() }).eq('id', id).select().single();
    if (error) throw new Error(`Failed to void sale: ${error.message}`);

    const saleItems = await sb.from('sale_items').select('*').eq('sale_id', id);
    const branchId = existing.branch_id;
    const orgId = existing.organization_id;

    // HELD sales never decremented stock — do not reverse it, or stock would be inflated
    if (existing.status !== 'HELD') {
      for (const item of (saleItems.data ?? [])) {
        await sb.from('stock_movements').insert({
            organization_id: orgId,
            branch_id: branchId,
            product_id: item.product_id,
            batch_id: item.batch_id,
            movement_type: 'SALE_RETURN',
            quantity: item.quantity,
            reference_type: 'SALE',
            reference_id: id,
            unit_cost: item.unit_price,
            notes: `Void reversal for sale ${existing.sale_number} — ${reason}`,
            created_by: profileId,
        });
        await increaseBatchQty(item.batch_id, item.quantity);
    }
    }

    await createAuditLog('SALE_VOIDED', 'sales', id, existing as any, { ...data, reason });
    // create void audit for returns visibility
    return data;
}

async function increaseBatchQty(batchId: string, quantity: number) {
    const sb = await getSB();
    const existing = await getOne('product_batches', batchId);
    if(!existing) return;
    await sb.from('product_batches')
        .update({ quantity_available: Number((existing as any).quantity_available) + quantity, updated_at: new Date().toISOString() }).eq('id', batchId);
}

function genOpId(): string {
    const c: any = (globalThis as any).crypto;
    if (c?.randomUUID) return c.randomUUID();
    return `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Workflow B — salesperson submits a bill. Creates a single persistent sale in
 * AWAITING_PAYMENT state (no stock decrement) that the cashier later completes.
 * The backend re-validates the org plan, workflow, permission, branch access and
 * discounts; the browser-supplied total is never trusted.
 */
export async function submitBill(input: {
    branch_id: string;
    customer_id?: string;
    items: Array<{ product_id: string; quantity: number; discount?: number; discount_type?: 'fixed'|'percent' }>;
    operation_id?: string;
    sold_at?: string;
}) {
    const sb = await getSB();
    const op = input.operation_id ?? genOpId();
    const { data, error } = await sb.rpc('submit_bill', {
        p_branch_id: input.branch_id,
        p_customer_id: input.customer_id ?? null,
        p_items: JSON.parse(JSON.stringify(input.items)),
        p_operation_id: op,
        p_sold_at: input.sold_at ?? null,
    });
    if (error) throw new Error(error.message);
    const res: any = data;
    const { data: sale } = await sb.from('sales').select('*, customers(name, phone)').eq('id', res.sale_id).maybeSingle();
    const { data: items } = await sb.from('sale_items').select('*, products(name,sku,barcode), product_batches!sale_items_batch_id_fkey(batch_number, expiry_date)').eq('sale_id', res.sale_id);
    return { sale: sale ?? { id: res.sale_id, sale_number: res.sale_number, status: res.status, total: data.total }, items: data?.items ?? [], billTotal: data?.total, billSubtotal: data?.subtotal, duplicate: !!data?.duplicate };
}

/**
 * Workflow B — cashier completes the original bill. Revalidates stock/expiry
 * atomically, records exactly one payment set and completes the existing sale
 * (a second sale is never created). Idempotent via payment_operation_id.
 */
export async function completeBillPayment(input: {
    sale_id: string;
    payments: Array<{ method: 'CASH'|'MOBILE_MONEY'|'CARD'|'BANK'|'OTHER'; amount: number; reference?: string; provider?: string }>;
    payment_operation_id?: string;
}) {
    const sb = await getSB();
    const op = input.payment_operation_id ?? genOpId();
    const { data, error } = await sb.rpc('complete_bill_payment', {
        p_sale_id: input.sale_id,
        p_payments: JSON.parse(JSON.stringify(input.payments)),
        p_payment_operation_id: op,
    });
    if (error) throw new Error(error.message);
    const res: any = data;
    let sale: any = null, items: any[] = [];
    if (!res.duplicate) {
        const { data: s } = await sb.from('sales').select('*').eq('id', input.sale_id).single();
        const { data: its } = await sb.from('sale_items').select('*').eq('sale_id', input.sale_id);
        sale = s; items = its ?? [];
    } else {
        const { data: s } = await sb.from('sales').select('*').eq('id', input.sale_id).maybeSingle();
        sale = s;
    }
    return { sale, items, saleTotal: res.total ?? sale?.total, saleSubtotal: res.subtotal ?? sale?.subtotal, duplicate: !!res.duplicate };
}

/** Cancel a pending bill (only valid while AWAITING_PAYMENT; nothing is reserved). */
export async function cancelBill(saleId: string, reason: string) {
    const sb = await getSB();
    const { data, error } = await sb.rpc('cancel_bill', { p_sale_id: saleId, p_reason: reason ?? 'Cancelled' });
    if (error) throw new Error(error.message);
    return data;
}

/** Three-stage workflow — confirm that the medicines were handed to the customer. */
export async function confirmHandover(saleId: string) {
    const sb = await getSB();
    const { data, error } = await sb.rpc('confirm_handover', { p_sale_id: saleId });
    if (error) throw new Error(error.message);
    return data;
}
