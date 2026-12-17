/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck
import { getOne, insertOne, updateOne, createAuditLog, getProfileId, getOrgId } from './supabase';
import { productSchema, productUpdateSchema, productSupplierSchema } from '@/lib/validations/products';
import type { ProductInput, ProductUpdateInput, ProductSupplierInput } from '@/lib/validations/products';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Offline-queued product creates carry the curated category/unit NAME (not a UUID)
// because the vocab couldn't be loaded offline. Resolve the name to this org's real
// FK on save (provisioning the row if missing) so the queued payload persists correctly.
async function resolveNameToId(sb: any, table: 'categories' | 'units', orgId: string, value: any) {
    if (!value || UUID_RE.test(String(value))) return value ?? null;
    const name = String(value).trim();
    if (!name) return null;
    const { data: existing } = await sb.from(table).select('id').eq('organization_id', orgId).eq('name', name).maybeSingle();
    if (existing) return existing.id;
    try {
        const { data: created, error } = await sb.from(table).insert({ organization_id: orgId, name }).select('id').single();
        if (!error && created) return created.id;
    } catch { /* fall through to re-lookup on duplicate-race */ }
    const { data: re } = await sb.from(table).select('id').eq('organization_id', orgId).eq('name', name).maybeSingle();
    return re?.id ?? null;
}

export async function getProducts(params?: { category_id?: string; product_type?: string; status?: string; supplier_id?: string; search?: string; page?: number; perPage?: number; expiring?: boolean; lowStock?: boolean }) {
    const sb = await import('./supabase').then(m => m.getSB());
    let query = sb.from('products').select('*, categories(name), units(name, abbreviation)', { count: 'exact' }).order('name');
    if (params?.category_id) query = query.eq('category_id', params.category_id);
    if (params?.product_type) query = query.eq('product_type', params.product_type);
    if (params?.status === 'active') query = query.eq('is_active', true);
    if (params?.status === 'inactive') query = query.eq('is_active', false);
    if (params?.search) {
        const q = params.search;
        query = query.or(`name.ilike.%${q}%,generic_name.ilike.%${q}%,brand_name.ilike.%${q}%,sku.ilike.%${q}%,barcode.ilike.%${q}%,manufacturer.ilike.%${q}%`);
    }
    if (params?.page && params?.perPage) {
        const from = (params.page - 1) * params.perPage;
        query = query.range(from, from + params.perPage - 1);
    }
    const { data, error, count } = await query;
    if (error) throw new Error(`Failed to fetch products: ${error.message}`);
    // Post-filter supplier if needed (requires join)
    let filtered = data as any[];
    if (params?.supplier_id) {
        const { data: links } = await sb.from('product_suppliers').select('product_id').eq('supplier_id', params.supplier_id);
        const ids = new Set((links ?? []).map((l: any) => l.product_id));
        filtered = filtered.filter((p: any) => ids.has(p.id));
    }
    return { data: filtered, count };
}

export async function getProductById(id: string) {
    const sb = await import('./supabase').then(m => m.getSB());
    const { data, error } = await sb.from('products').select('*, categories(name), units(name, abbreviation)').eq('id', id).single();
    if (error) throw new Error(`Failed to fetch product: ${error.message}`);
    return data;
}

export async function getProductDetail(id: string) {
    const sb = await import('./supabase').then(m => m.getSB());
    const [product, batches, suppliers, movements, priceHistory, audit] = await Promise.all([
        sb.from('products').select('*, categories(name), units(name, abbreviation)').eq('id', id).single().then(r => { if (r.error) throw new Error(r.error.message); return r.data; }),
        sb.from('product_batches').select('*, branches(name), suppliers(name)').eq('product_id', id).order('expiry_date').then(r => (r.error ? [] : r.data ?? [])),
        sb.from('product_suppliers').select('*, suppliers(id, name)').eq('product_id', id).then(r => (r.error ? [] : r.data ?? [])),
        sb.from('stock_movements').select('*, branches(name), product_batches(batch_number)').eq('product_id', id).order('created_at', { ascending: false }).limit(50).then(r => (r.error ? [] : r.data ?? [])),
        sb.from('price_history').select('*').eq('product_id', id).order('created_at', { ascending: false }).limit(20).then(r => (r.error ? [] : r.data ?? [])),
        sb.from('audit_logs').select('*').eq('entity_type', 'products').eq('entity_id', id).order('created_at', { ascending: false }).limit(20).then(r => (r.error ? [] : r.data ?? [])),
    ]);
    // Compute stock by branch
    const stockByBranch: Record<string, number> = {};
    let totalStock = 0;
    let lowStock = false;
    let expiringQty = 0;
    const now = new Date();
    const warnDays = 30;
    for (const b of (batches as any[]) ?? []) {
        totalStock += Number(b.quantity_available);
        const br = b.branch_id ?? 'unknown';
        stockByBranch[br] = (stockByBranch[br] ?? 0) + Number(b.quantity_available);
        if (b.expiry_date) {
            const days = Math.ceil((new Date(b.expiry_date).getTime() - now.getTime()) / 86400000);
            if (days >= 0 && days <= warnDays) expiringQty += Number(b.quantity_available);
        }
    }
    const p = product as any;
    if (p.reorder_level != null && totalStock <= Number(p.reorder_level)) lowStock = true;

    return { product, batches, suppliers, movements, priceHistory, audit, stockByBranch, totalStock, lowStock, expiringQty };
}

export async function createProduct(input: ProductInput) {
    const parsed = productSchema.parse(input);
    const sb = await import('./supabase').then(m => m.getSB());
    const profileId = await getProfileId();
    const orgId = await getOrgId();
    // Clean empty UUID strings -> null
    const clean: any = { ...parsed, organization_id: orgId };
    if (!clean.category_id) clean.category_id = null;
    if (!clean.unit_id) clean.unit_id = null;
    clean.category_id = await resolveNameToId(sb, 'categories', orgId, clean.category_id);
    clean.unit_id = await resolveNameToId(sb, 'units', orgId, clean.unit_id);
    if (!clean.preferred_supplier_id) clean.preferred_supplier_id = null;
    // Uniqueness checks (server will also enforce via index where possible)
    if (clean.sku) {
        const { data: dup } = await sb.from('products').select('id').eq('organization_id', orgId).eq('sku', clean.sku).maybeSingle();
        if (dup) throw new Error(`SKU already exists: ${clean.sku}`);
    }
    if (clean.barcode) {
        const { data: dup } = await sb.from('products').select('id').eq('organization_id', orgId).eq('barcode', clean.barcode).maybeSingle();
        if (dup) throw new Error(`Barcode already exists: ${clean.barcode}`);
    }
    const { data, error } = await sb.from('products').insert(clean).select().single();
    if (error) throw new Error(`Failed to create product: ${error.message}`);
    await createAuditLog('PRODUCT_CREATED', 'products', data.id, null, data);
    // Price history if pricing provided (field_name CHECK allows 'purchase_price'/'selling_price' only)
    if (parsed.default_selling_price != null) {
        await sb.from('price_history').insert({ organization_id: orgId, product_id: data.id, field_name: 'selling_price', old_value: null, new_value: String(parsed.default_selling_price), changed_by: profileId, reason: 'Product created' });
    }
    if (parsed.default_purchase_cost != null) {
        await sb.from('price_history').insert({ organization_id: orgId, product_id: data.id, field_name: 'purchase_price', old_value: null, new_value: String(parsed.default_purchase_cost), changed_by: profileId, reason: 'Product created' });
    }
    // Opening stock (optional initial_stock) — creates a sellable FEFO batch + stock movement
    // so the product is immediately available in POS instead of locked at 0 until a purchase is received.
    const opening = (input as any).initial_stock;
    if (opening && Number(opening.quantity) > 0) {
        const qty = Math.floor(Number(opening.quantity));
        const { data: branchesRes } = await sb.from('branches').select('id').eq('organization_id', orgId).eq('is_active', true).order('created_at', { ascending: true }).limit(1);
        const branchId = opening.branch_id || branchesRes?.[0]?.id;
        if (!branchId) throw new Error(`Created product but no active branch for opening stock`);
        const today = new Date();
        const openYmd = today.toISOString().slice(0, 10).replace(/-/g, '');
        const batchNumber = (opening.batch_number || '').trim() || `OPEN-${openYmd}-${String(Math.floor(1000 + Math.random() * 9000))}`;
        const expiryDate = opening.expiry_date ? new Date(opening.expiry_date) : new Date(today.getFullYear() + 2, today.getMonth(), today.getDate());
        const purchasePrice = Number(opening.purchase_price ?? parsed.default_purchase_cost ?? 0);
        const sellingPrice = Number(opening.selling_price ?? parsed.default_selling_price ?? 0);
        const { data: batch, error: bErr } = await sb.from('product_batches').insert({
            organization_id: orgId, branch_id: branchId, product_id: data.id, batch_number: batchNumber,
            expiry_date: expiryDate.toISOString().slice(0, 10), purchase_price: purchasePrice, selling_price: sellingPrice,
            quantity_received: qty, quantity_available: qty, received_at: today.toISOString().slice(0, 10),
        }).select().single();
        if (bErr) throw new Error(`Created product — opening stock failed: ${bErr.message}`);
        const { error: mErr } = await sb.from('stock_movements').insert({
            organization_id: orgId, branch_id: branchId, product_id: data.id, batch_id: batch.id,
            movement_type: 'OPENING_BALANCE', quantity: qty, reference_type: 'PRODUCT', reference_id: data.id,
            unit_cost: purchasePrice, notes: 'Opening balance — product created', created_by: profileId,
        });
        if (mErr) { await sb.from('product_batches').delete().eq('id', batch.id); throw new Error(`Opening stock movement failed: ${mErr.message}`); }
        await createAuditLog('BATCH_CREATED', 'product_batches', batch.id, null, batch);
        await createAuditLog('STOCK_OPENING', 'products', data.id, null, { quantity: qty, batch_number: batchNumber, expiry_date: expiryDate.toISOString().slice(0, 10), branch_id: branchId });
    }
    return data;
}

export async function updateProduct(id: string, input: ProductUpdateInput) {
    const parsed = productUpdateSchema.parse(input);
    const existing = await getOne('products', id);
    const sb = await import('./supabase').then(m => m.getSB());
    const clean: any = { ...parsed, updated_at: new Date().toISOString() };
    if (clean.category_id === '') clean.category_id = null;
    if (clean.unit_id === '') clean.unit_id = null;
    if (clean.preferred_supplier_id === '') clean.preferred_supplier_id = null;
    // Track price changes (min_selling_price is a policy floor — not recorded in price_history)
    const priceFields = ['default_selling_price', 'default_purchase_cost'] as const;
    const orgId = await getOrgId();
    const profileId = await getProfileId();
    if (clean.category_id != null) clean.category_id = await resolveNameToId(sb, 'categories', orgId, clean.category_id);
    if (clean.unit_id != null) clean.unit_id = await resolveNameToId(sb, 'units', orgId, clean.unit_id);
    const { data, error } = await sb.from('products').update(clean).eq('id', id).select().single();
    if (error) throw new Error(`Failed to update product: ${error.message}`);
    await createAuditLog('PRODUCT_UPDATED', 'products', id, existing as any, data);
    for (const f of priceFields) {
        if (clean[f] !== undefined && clean[f] !== (existing as any)?.[f]) {
            await sb.from('price_history').insert({ organization_id: orgId, product_id: id, field_name: f === 'default_selling_price' ? 'selling_price' : 'purchase_price', old_value: (existing as any)?.[f] != null ? String((existing as any)[f]) : null, new_value: clean[f] != null ? String(clean[f]) : null, changed_by: profileId, reason: 'Product updated' });
        }
    }
    // Stock Quantity edit (edit-product form) — read off the raw input because
    // productUpdateSchema only covers product-master columns (zod strips unknown keys).
    // Applies the delta between the requested total and the current sum of ACTIVE batch
    // quantities as an audited stock adjustment, so batch/POS/inventory totals stay truthful.
    const targetStockRaw = (input as any).stock_quantity;
    if (targetStockRaw !== undefined && targetStockRaw !== null && String(targetStockRaw).trim() !== '') {
        const target = Math.floor(Number(targetStockRaw));
        if (!Number.isFinite(target) || target < 0) throw new Error('Stock quantity must be a whole number of 0 or more');
        const { data: batchRows, error: bErr } = await sb.from('product_batches')
            .select('id, branch_id, expiry_date, received_at, quantity_available, purchase_price, selling_price')
            .eq('product_id', id)
            .eq('is_active', true)
            .order('expiry_date', { ascending: true });
        if (bErr) throw new Error(`Stock quantity update failed: ${bErr.message}`);
        const batches = (batchRows ?? []) as any[];
        const current = batches.reduce((s, b) => s + Number(b.quantity_available ?? 0), 0);
        const delta = target - current;
        if (delta > 0) {
            // Increase: top up the most recently received batch; create an adjustment
            // batch (same shape as an opening-stock batch) when the product has none.
            const newest = [...batches].sort((a, b) => String(b.received_at ?? '').localeCompare(String(a.received_at ?? '')))[0];
            let batchId: string, branchId: string, unitCost: number;
            if (newest) {
                batchId = newest.id; branchId = newest.branch_id; unitCost = Number(newest.purchase_price ?? 0);
                const { error } = await sb.from('product_batches')
                    .update({ quantity_available: Number(newest.quantity_available) + delta, updated_at: new Date().toISOString() })
                    .eq('id', newest.id);
                if (error) throw new Error(`Stock quantity update failed: ${error.message}`);
            } else {
                const { data: branchesRes } = await sb.from('branches').select('id').eq('organization_id', orgId).eq('is_active', true).order('created_at', { ascending: true }).limit(1);
                branchId = branchesRes?.[0]?.id;
                if (!branchId) throw new Error('Stock quantity update failed: no active branch for adjustment batch');
                const today = new Date();
                const adjYmd = today.toISOString().slice(0, 10).replace(/-/g, '');
                const batchNumber = `ADJ-${adjYmd}-${String(Math.floor(1000 + Math.random() * 9000))}`;
                const expiryDate = new Date(today.getFullYear() + 2, today.getMonth(), today.getDate()).toISOString().slice(0, 10);
                unitCost = Number(data.default_purchase_cost ?? 0);
                const { data: batch, error: bIns } = await sb.from('product_batches').insert({
                    organization_id: orgId, branch_id: branchId, product_id: id, batch_number: batchNumber,
                    expiry_date: expiryDate, purchase_price: unitCost, selling_price: Number(data.default_selling_price ?? 0),
                    quantity_received: delta, quantity_available: delta, received_at: today.toISOString().slice(0, 10),
                    is_active: true,
                }).select('id').single();
                if (bIns) throw new Error(`Stock quantity update failed: ${bIns.message}`);
                batchId = batch.id;
                await createAuditLog('BATCH_CREATED', 'product_batches', batch.id, null, batch);
            }
            const { error: mErr } = await sb.from('stock_movements').insert({
                organization_id: orgId, branch_id: branchId, product_id: id, batch_id: batchId,
                movement_type: 'ADJUSTMENT_IN', quantity: delta, reference_type: 'PRODUCT', reference_id: id,
                unit_cost: unitCost, notes: `Product edit — stock set to ${target} (was ${current})`, created_by: profileId,
            });
            if (mErr) throw new Error(`Stock quantity update failed: ${mErr.message}`);
        } else if (delta < 0) {
            // Decrease: deduct FEFO (earliest expiry first), never below 0 on a batch.
            let toRemove = -delta;
            for (const b of batches) {
                if (toRemove <= 0) break;
                const avail = Number(b.quantity_available ?? 0);
                if (avail <= 0) continue;
                const take = Math.min(avail, toRemove);
                const { error } = await sb.from('product_batches')
                    .update({ quantity_available: avail - take, updated_at: new Date().toISOString() })
                    .eq('id', b.id);
                if (error) throw new Error(`Stock quantity update failed: ${error.message}`);
                const { error: mErr } = await sb.from('stock_movements').insert({
                    organization_id: orgId, branch_id: b.branch_id, product_id: id, batch_id: b.id,
                    movement_type: 'ADJUSTMENT_OUT', quantity: -take, reference_type: 'PRODUCT', reference_id: id,
                    unit_cost: Number(b.purchase_price ?? 0), notes: `Product edit — stock set to ${target} (was ${current})`, created_by: profileId,
                });
                if (mErr) throw new Error(`Stock quantity update failed: ${mErr.message}`);
                toRemove -= take;
            }
            if (toRemove > 0) throw new Error(`Stock quantity update failed: could only remove ${(-delta) - toRemove} of ${-delta} units`);
        }
        if (delta !== 0) {
            await createAuditLog('STOCK_ADJUSTED', 'products', id, { stock_quantity: current } as any, { stock_quantity: target, delta });
        }
    }
    return data;
}

export async function deactivateProduct(id: string) {
    const existing = await getOne('products', id);
    const sb = await import('./supabase').then(m => m.getSB());
    const { data, error } = await sb.from('products').update({ is_active: false, updated_at: new Date().toISOString() }).eq('id', id).select().single();
    if (error) throw new Error(`Failed to deactivate product: ${error.message}`);
    await createAuditLog('PRODUCT_DEACTIVATED', 'products', id, existing as any, data);
    return data;
}

export async function reactivateProduct(id: string) {
    const existing = await getOne('products', id);
    const sb = await import('./supabase').then(m => m.getSB());
    const { data, error } = await sb.from('products').update({ is_active: true, updated_at: new Date().toISOString() }).eq('id', id).select().single();
    if (error) throw new Error(`Failed to reactivate: ${error.message}`);
    await createAuditLog('PRODUCT_REACTIVATED', 'products', id, existing as any, data);
    return data;
}

export async function searchProducts(query: string) {
    const sb = await import('./supabase').then(m => m.getSB());
    const { data, error } = await sb.from('products')
        .select('*')
        .or(`name.ilike.%${query}%,generic_name.ilike.%${query}%,brand_name.ilike.%${query}%,sku.ilike.%${query}%,barcode.ilike.%${query}%,manufacturer.ilike.%${query}%`)
        .eq('is_active', true)
        .limit(20);
    if (error) throw new Error(`Failed to search products: ${error.message}`);
    return data;
}

/**
 * Fast POS search across the whole catalog, returned in the exact shape the POS
 * grid needs (stock + FEFO batch + price for a branch), so a cashier can search
 * for a product that isn't in the in-memory grid, tap it, and sell it.
 */
export async function searchPosProducts(query: string, branchId?: string | null, limit: number = 25) {
    const sb = await import('./supabase').then(m => m.getSB());
    const q = query.trim();
    if (!q) return [];
    const searchOr = [
        `name.ilike.%${q}%`,
        `generic_name.ilike.%${q}%`,
        `brand_name.ilike.%${q}%`,
        `manufacturer.ilike.%${q}%`,
        `sku.ilike.%${q}%`,
        `barcode.ilike.%${q}%`,
        `strength.ilike.%${q}%`,
        `dosage_form.ilike.%${q}%`,
    ].join(',');
    const { data, error } = await sb.from('products')
        .select(`
            id, name, generic_name, brand_name, manufacturer, dosage_form, strength,
            sku, barcode, category_id, is_active, default_selling_price,
            categories(name),
            product_batches(
                id, branch_id, batch_number, expiry_date, quantity_available,
                selling_price, purchase_price, is_active
            )
        `)
        .or(searchOr)
        .eq('is_active', true)
        .order('name')
        .limit(limit);
    if (error) throw new Error(`Failed to search products: ${error.message}`);

    const now = new Date();
    return (data ?? []).map((p: any) => {
        const batches: any[] = (p.product_batches ?? [])
            .filter((b: any) => b.is_active !== false && (!branchId || b.branch_id === branchId))
            .sort((a: any, b: any) => new Date(a.expiry_date).getTime() - new Date(b.expiry_date).getTime());
        const qty = batches.reduce((s: number, b: any) => s + Number(b.quantity_available ?? 0), 0);
        const valid = batches.find((b: any) => Number(b.quantity_available) > 0 && new Date(b.expiry_date) > now);
        const price = valid?.selling_price ?? batches.find((b: any) => Number(b.quantity_available) > 0)?.selling_price ?? Number(p.default_selling_price ?? 0);
        const expiry_status = !batches.length ? (qty > 0 ? 'ok' : 'out')
            : valid ? (() => {
                const d = Math.ceil((new Date(valid.expiry_date).getTime() - now.getTime()) / 86400000);
                return d <= 90 ? 'near' : 'ok';
            })()
            : qty > 0 ? 'expired' : 'out';
        return {
            id: p.id,
            name: p.name,
            generic_name: p.generic_name ?? null,
            brand_name: p.brand_name ?? null,
            manufacturer: p.manufacturer ?? null,
            dosage_form: p.dosage_form ?? null,
            strength: p.strength ?? null,
            sku: p.sku ?? '',
            barcode: p.barcode ?? null,
            category_id: p.category_id ?? null,
            category_name: p.categories?.name ?? null,
            is_active: p.is_active,
            stock: qty,
            price,
            batches,
            fefo_batch: valid ? { batch_number: valid.batch_number, expiry_date: valid.expiry_date } : null,
            expiry_status,
            near_expiry_days: expiry_status === 'near' && valid ? Math.ceil((new Date(valid.expiry_date).getTime() - now.getTime()) / 86400000) : null,
        };
    });
}

export async function getProductsWithStock() {
    const sb = await import('./supabase').then(m => m.getSB());
    const { data, error } = await sb.from('products')
        .select(`
            *,
            product_batches(
                id, batch_number, expiry_date, quantity_available, purchase_price, selling_price
            )
        `)
        .eq('is_active', true)
        .order('name');
    if (error) throw new Error(`Failed to fetch products with stock: ${error.message}`);
    return data;
}

// Product-Supplier
export async function getProductSuppliers(productId: string) {
    const sb = await import('./supabase').then(m => m.getSB());
    const { data, error } = await sb.from('product_suppliers').select('*, suppliers(id, name, phone)').eq('product_id', productId);
    if (error) throw new Error(error.message);
    return data;
}
export async function linkSupplier(input: ProductSupplierInput) {
    const parsed = productSupplierSchema.parse(input);
    const sb = await import('./supabase').then(m => m.getSB());
    const orgId = await getOrgId();
    const { data, error } = await sb.from('product_suppliers').insert({ ...parsed, organization_id: orgId }).select().single();
    if (error) throw new Error(`Failed to link supplier: ${error.message}`);
    await createAuditLog('PRODUCT_SUPPLIER_LINKED', 'product_suppliers', data.id, null, data);
    return data;
}
export async function unlinkSupplier(id: string) {
    const sb = await import('./supabase').then(m => m.getSB());
    const { error } = await sb.from('product_suppliers').delete().eq('id', id);
    if (error) throw new Error(error.message);
    return true;
}

// Bulk import preview + commit
export async function bulkImportProducts(rows: any[]) {
    const results: { success: number; failed: number; errors: any[]; created?: any[] } = { success: 0, failed: 0, errors: [] };
    const toNum = (v: any) => {
        if (v === '' || v === null || v === undefined) return undefined;
        const s = String(v).replace(/,/g, '').trim();
        if (!s) return undefined;
        const n = Number(s);
        return Number.isFinite(n) ? n : undefined;
    };
    const toInt = (v: any) => {
        const n = toNum(v);
        return n === undefined ? undefined : Math.max(0, Math.floor(n));
    };
    const pickEnum = (value: any, allowed: string[]) => {
        const v = String(value ?? '').trim();
        if (!v) return undefined;
        const found = allowed.find((a) => a.toLowerCase() === v.toLowerCase());
        return undefinedOrValue(found);
    };
    function undefinedOrValue(v: string | undefined) { return v; }
    const productTypes = ["Human Medicine","Medical Device","Diagnostic / Test Product","Personal Care","Hygiene & Sanitation","First Aid","Nutrition & Wellness","Baby & Maternal Care","Other Pharmacy Product"];
    const dosageForms = ["Tablet","Capsule","Syrup","Oral Liquid","Suspension","Cream","Ointment","Gel","Lotion","Drops","Inhaled Product","Injectable","Suppository","Powder","Sachet","Medical Device","Other"];
    const strengthUnits = ["mg","g","mcg","ml","IU","%","mg/ml","units"];
    const taxCategories = ["standard","zero","exempt"];

    for (let i = 0; i < rows.length; i++) {
        const r = rows[i] ?? {};
        try {
            const name = String(r.name ?? '').trim();
            if (!name) throw new Error('Product Name is required');

            const payload: any = {
                name,
                sku: String(r.sku ?? '').trim(),
                barcode: String(r.barcode ?? '').trim(),
                category_id: String(r.category_id ?? '').trim(),
                // accept unit_id (uuid/name) or selling_unit/unit aliases from CSV
                unit_id: String(r.unit_id ?? r.selling_unit ?? r.unit ?? r.unit_of_measure ?? '').trim(),
                description: String(r.description ?? '').trim(),
                generic_name: String(r.generic_name ?? '').trim(),
                brand_name: String(r.brand_name ?? '').trim(),
                reorder_level: toInt(r.reorder_level) ?? 0,
                min_stock: toInt(r.min_stock) ?? 0,
                max_stock: toInt(r.max_stock),
                manufacturer: String(r.manufacturer ?? '').trim(),
                strength: String(r.strength ?? '').trim(),
                pack_size: toInt(r.pack_size),
                product_type: pickEnum(r.product_type, productTypes) || 'Human Medicine',
                default_selling_price: toNum(r.default_selling_price ?? r.selling_price),
                default_purchase_cost: toNum(r.default_purchase_cost ?? r.purchase_cost),
                tax_category: pickEnum(r.tax_category, taxCategories) || 'standard',
            };

            const dosage = pickEnum(r.dosage_form, dosageForms);
            const strengthUnit = pickEnum(r.strength_unit, strengthUnits);
            if (dosage) payload.dosage_form = dosage;
            if (strengthUnit) payload.strength_unit = strengthUnit;
            if (payload.max_stock === undefined) delete payload.max_stock;
            if (payload.pack_size === undefined) delete payload.pack_size;
            if (payload.default_selling_price === undefined) delete payload.default_selling_price;
            if (payload.default_purchase_cost === undefined) delete payload.default_purchase_cost;
            if (!payload.unit_id) delete payload.unit_id;
            if (!payload.category_id) delete payload.category_id;
            if (!payload.sku) delete payload.sku;
            if (!payload.barcode) delete payload.barcode;

            const qty = toInt(r.quantity ?? r.qty ?? r.opening_stock ?? r.stock_quantity);
            if (qty !== undefined && qty < 0) throw new Error('Quantity must be 0 or more');
            if (qty !== undefined && qty > 0) {
                payload.initial_stock = {
                    quantity: qty,
                    purchase_price: toNum(r.default_purchase_cost ?? r.purchase_cost) ?? 0,
                    selling_price: toNum(r.default_selling_price ?? r.selling_price) ?? 0,
                };
            }

            const created = await createProduct(payload);
            results.success++;
            (results.created ??= []).push({ id: (created as any)?.id, name: (created as any)?.name });
        } catch (e: any) {
            results.failed++;
            results.errors.push({ row: i + 1, name: r?.name ?? '', error: e?.message || 'Import failed' });
        }
    }
    return results;
}
