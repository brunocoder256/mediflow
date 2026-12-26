import { NextResponse } from 'next/server';
import { requireAuth, hasPermissionInOrg } from '@/lib/auth';
import { sanitizeError } from '@/lib/security';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BATCH_NUMBER_RE = /^[A-Za-z0-9._\-/ ]{1,100}$/;

function statusForError(message: string): number {
  if (/unauthenticated|not authenticated|profile not found|no organization/i.test(message)) return 401;
  if (/deactivated|disabled|suspended|locked/i.test(message)) return 403;
  if (/forbidden|permission|unauthorized/i.test(message)) return 403;
  if (/not found/i.test(message)) return 404;
  if (/required|invalid|must be|already exists/i.test(message)) return 400;
  return 500;
}

export async function POST(req: Request) {
  try {
    const { sb, ctx } = await requireAuth();
    const db: any = sb;

    const canEdit =
      (await hasPermissionInOrg(db, ctx.organizationId, 'inventory.adjust')) ||
      (await hasPermissionInOrg(db, ctx.organizationId, 'products.edit'));
    if (!canEdit) {
      return NextResponse.json({ error: 'Forbidden: no permission to edit batch numbers' }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    const id = String(body?.id ?? '').trim();
    const batchNumber = String(body?.batch_number ?? '').trim();

    if (!UUID_RE.test(id)) {
      return NextResponse.json({ error: 'id must be a valid UUID' }, { status: 400 });
    }
    if (!BATCH_NUMBER_RE.test(batchNumber)) {
      return NextResponse.json(
        { error: 'Batch number must be 1-100 characters using letters, numbers, spaces, or . _ - /' },
        { status: 400 },
      );
    }

    const { data: existing, error: existingError } = await db
      .from('product_batches')
      .select('id, organization_id, branch_id, product_id, batch_number')
      .eq('id', id)
      .maybeSingle();
    if (existingError) throw new Error(existingError.message);
    if (!existing || existing.organization_id !== ctx.organizationId) {
      return NextResponse.json({ error: 'Batch not found' }, { status: 404 });
    }

    if (String(existing.batch_number ?? '') === batchNumber) {
      return NextResponse.json({ success: true, unchanged: true, data: existing });
    }

    const { data: duplicate } = await db
      .from('product_batches')
      .select('id')
      .eq('product_id', existing.product_id)
      .eq('branch_id', existing.branch_id)
      .eq('batch_number', batchNumber)
      .neq('id', id)
      .limit(1)
      .maybeSingle();
    if (duplicate) {
      return NextResponse.json({ error: 'Batch number already exists for this product and branch' }, { status: 409 });
    }

    const { data: updated, error: updateError } = await db
      .from('product_batches')
      .update({ batch_number: batchNumber, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (updateError) throw new Error(updateError.message);

    const { error: auditError } = await db.from('audit_logs').insert({
      organization_id: ctx.organizationId,
      branch_id: existing.branch_id,
      user_id: ctx.profileId,
      action: 'BATCH_NUMBER_UPDATED',
      entity_type: 'product_batches',
      entity_id: id,
      old_values: { batch_number: existing.batch_number },
      new_values: { batch_number: batchNumber },
    });
    if (auditError) console.error('[batch-number] audit insert failed:', auditError.message);

    return NextResponse.json({ success: true, data: updated });
  } catch (e: any) {
    const message = String(e?.message ?? '');
    const status = statusForError(message);
    return NextResponse.json(
      { error: status === 500 ? sanitizeError(message) : message },
      { status },
    );
  }
}

