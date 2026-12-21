import { after, NextResponse } from 'next/server';
import { sanitizeError } from '@/lib/security';
import { getPurchases, getPurchaseById, createPurchase, receivePurchase, updatePurchaseStatus, cancelPurchase, getPurchaseKPIs, getSupplierPurchaseHistory } from '@/lib/services/purchases';
import { createPurchaseSchema, receivePurchaseSchema, purchaseStatusSchema } from '@/lib/validations/purchases';
import { getSB } from '@/lib/services/supabase';
import { syncInventoryNotifications } from '@/lib/services/notifications';
import { dispatchPendingPushNotifications } from '@/lib/push';

function broadcastInventoryAlerts(): void {
  try {
    after(async () => {
      try {
        const sb: any = await getSB();
        const { data: { user } } = await sb.auth.getUser();
        if (!user) return;
        const { data: prof } = await sb.from('profiles').select('organization_id').eq('auth_user_id', user.id).maybeSingle();
        if (!prof?.organization_id) return;
        await syncInventoryNotifications(prof.organization_id, null);
        await dispatchPendingPushNotifications();
      } catch { /* notification failure must not fail the purchase action */ }
    });
  } catch {
  }
}

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const branch_id = searchParams.get('branch_id') ?? undefined;
        const status = searchParams.get('status') ?? undefined;
        const supplier_id = searchParams.get('supplier_id') ?? undefined;
        const search = searchParams.get('search') ?? searchParams.get('q') ?? undefined;
        const date_from = searchParams.get('date_from') ?? undefined;
        const date_to = searchParams.get('date_to') ?? undefined;
        const product_id = searchParams.get('product_id') ?? undefined;
        const page = parseInt(searchParams.get('page') ?? '1');
        const perPage = parseInt(searchParams.get('perPage') ?? '20');
        const kpi = searchParams.get('kpi');
        const id = searchParams.get('id');
        if (kpi === '1' || kpi === 'true') {
            const data = await getPurchaseKPIs(branch_id);
            return NextResponse.json(data);
        }
        if(id){ const d=await getPurchaseById(id); return NextResponse.json(d); }
        const supplierHistory = searchParams.get('supplierHistory');
        if(supplierHistory){ const d=await getSupplierPurchaseHistory(supplierHistory, product_id); return NextResponse.json(d); }
        const data = await getPurchases({ branch_id, status, supplier_id, search, date_from, date_to, product_id, page, perPage });
        return NextResponse.json(data);
    } catch (error: any) {
        return NextResponse.json({ error: sanitizeError(error?.message ?? '') }, { status: 500 });
    }
}
export async function POST(request: Request){
  try{
    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Validation error — request body must be valid JSON' }, { status:400 });
    }
    if(body.action === 'receive'){
      const parsed = receivePurchaseSchema.parse({ purchase_order_id: body.purchase_order_id, received_items: body.received_items, operation_id: body.operation_id ?? body._operationId });
      const data = await receivePurchase(parsed as any);
      broadcastInventoryAlerts();
      return NextResponse.json(data, {status:(data as any)?.duplicate ? 200 : 201});
    }
    if(body.action === 'status'){
      const parsed = purchaseStatusSchema.parse({ purchase_order_id: body.purchase_order_id, status: body.status });
      const data = await updatePurchaseStatus(parsed.purchase_order_id, parsed.status);
      broadcastInventoryAlerts();
      return NextResponse.json(data);
    }
    if(body.action === 'cancel'){
      const data = await cancelPurchase(body.purchase_order_id);
      broadcastInventoryAlerts();
      return NextResponse.json(data);
    }
    const parsed = createPurchaseSchema.parse(body);
    const normalized = { ...parsed, items: parsed.items.map(i=>({ ...i, discount: i.discount ?? 0, tax: i.tax ?? 0 })) };
    const data = await createPurchase(normalized as any);
    broadcastInventoryAlerts();
    return NextResponse.json(data, {status:(data as any)?.duplicate ? 200 : 201});
  }catch(e:any){
    if(e?.name === 'ZodError' || Array.isArray(e?.issues)){
      const first = e.issues[0];
      const field = Array.isArray(first?.path) && first.path.length ? `${first.path.join('.')}: ` : '';
      return NextResponse.json({
        error: `Validation error — ${field}${first?.message ?? 'invalid input'}`,
        issues: e.issues,
      }, { status:400 });
    }
    const rawMessage = e?.message ?? '';
    console.error('[api/purchases] POST error:', rawMessage);

    if (
      rawMessage.includes('purchase_orders_purchase_number_key')
      || rawMessage.includes('purchase number collision')
      || rawMessage.includes('Purchase number collision')
    ) {
      return NextResponse.json({
        error: 'Purchase number conflict. Please retry the draft.',
      }, { status:409 });
    }

    if (rawMessage === 'Unauthenticated' || rawMessage === 'Missing organization' || rawMessage === 'Not authenticated') {
      return NextResponse.json({ error: rawMessage === 'Not authenticated' ? 'Unauthenticated' : rawMessage }, { status:401 });
    }
    if (rawMessage.startsWith('Forbidden:') || rawMessage === 'Unauthorized branch access') {
      return NextResponse.json({ error: rawMessage }, { status:403 });
    }
    if (
      rawMessage === 'Invalid supplier'
      || rawMessage === 'Invalid branch'
      || rawMessage === 'Supplier is inactive'
      || rawMessage === 'Branch is inactive'
      || rawMessage.startsWith('Invalid product ')
      || rawMessage.startsWith('Invalid product_id')
      || rawMessage.startsWith('Invalid supplier_id')
      || rawMessage.startsWith('Invalid selling_price')
      || rawMessage.startsWith('Product is inactive ')
    ) {
      return NextResponse.json({ error: rawMessage }, { status:400 });
    }
    if (
      rawMessage === 'Purchase order not found'
      || rawMessage === 'Cannot receive cancelled purchase'
      || rawMessage === 'Purchase already fully received'
      || rawMessage === 'No items to receive'
      || rawMessage.startsWith('Invalid purchase_item_id')
      || rawMessage.startsWith('Product mismatch')
      || rawMessage.startsWith('Invalid quantity')
      || rawMessage === 'Batch number required'
      || rawMessage === 'Batch number too long'
      || rawMessage.startsWith('Expiry required')
      || rawMessage.startsWith('Invalid expiry date')
      || rawMessage.includes('already expired')
      || rawMessage.startsWith('Invalid unit_cost')
      || rawMessage === 'Negative quantity not allowed'
      || rawMessage.includes('Cannot transition from')
      || rawMessage.includes('Cannot cancel purchase with received quantities')
      || rawMessage.includes('GRN create failed') || rawMessage.includes('GRN items create failed')
      || rawMessage.startsWith('Failed to check existing')
      || rawMessage.startsWith('Failed to create batch')
      || rawMessage.startsWith('Failed to create movement')
      || rawMessage.startsWith('Failed to update item')
    ) {
      const status = rawMessage === 'Purchase order not found' ? 404
        : rawMessage === 'Purchase already fully received' ? 409
        : rawMessage.includes('GRN create failed') || rawMessage.includes('GRN items create failed') || rawMessage.startsWith('Failed to check existing') || rawMessage.startsWith('Failed to create') || rawMessage.startsWith('Failed to update') ? 500
        : 400;
      return NextResponse.json({ error: rawMessage }, { status });
    }
    if (rawMessage.startsWith('Duplicate batch ') || rawMessage.startsWith('Operation id already used') || /duplicate key|unique constraint/i.test(rawMessage)) {
      const friendly = rawMessage.startsWith('Duplicate batch ') || rawMessage.startsWith('Operation id already used')
        ? rawMessage
        : 'This receipt conflicts with existing data (duplicate batch/record). Refresh and check if goods were already received.';
      return NextResponse.json({ error: friendly }, { status:409 });
    }
    return NextResponse.json({ error: sanitizeError(rawMessage) }, { status:500 });
  }
}
export async function PATCH(request: Request){
  try{
    const body = await request.json();
    if(body.action === 'cancel' || body.status === 'CANCELLED'){
      const data = await cancelPurchase(body.purchase_order_id ?? body.id);
      broadcastInventoryAlerts();
      return NextResponse.json(data);
    }
    if(body.purchase_order_id && body.status){
      const parsed = purchaseStatusSchema.parse({ purchase_order_id: body.purchase_order_id, status: body.status });
      const data = await updatePurchaseStatus(parsed.purchase_order_id, parsed.status);
      broadcastInventoryAlerts();
      return NextResponse.json(data);
    }
    return NextResponse.json({error:'Invalid PATCH payload'},{status:400});
  }catch(e:any){ return NextResponse.json({ error: sanitizeError(e?.message ?? '') },{status:400}); }
}
