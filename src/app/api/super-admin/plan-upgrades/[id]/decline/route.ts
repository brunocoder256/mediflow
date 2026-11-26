import { NextResponse } from 'next/server';
import { sanitizeError } from '@/lib/security';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { isSuperAdmin, superAdminProfileId, platformAudit } from '@/lib/super-admin';

/** Super Admin: decline a plan tier upgrade request without changing the tenant. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const sb: any = await createServerSupabaseClient();
    if (!(await isSuperAdmin(sb))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const actorId = await superAdminProfileId(sb);
    const body = await req.json().catch(() => ({}));
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : null;

    const admin = createAdminSupabaseClient();
    const { data: previous } = await admin
      .from('plan_upgrade_requests')
      .select('id, organization_id, from_tier, to_tier, status')
      .eq('id', id)
      .maybeSingle();

    const { data, error } = await admin.rpc('decline_plan_upgrade', {
      p_request_id: id,
      p_note: note,
      p_actor_profile_id: actorId,
    });

    if (error || !data) {
      console.error('[plan-upgrade] decline failed', error?.message);
      return NextResponse.json({ error: 'Unable to decline this upgrade request.' }, { status: 400 });
    }

    if (actorId && previous) {
      await platformAudit(actorId, {
        action: 'PLAN_UPGRADE_DECLINED',
        entityType: 'plan_upgrade_requests',
        entityId: id,
        oldValues: { request_status: previous.status },
        newValues: { request_status: 'declined', organization_id: previous.organization_id },
      });
    }

    return NextResponse.json({ ok: true, ...data });
  } catch (e: any) {
    return NextResponse.json({ error: sanitizeError(e?.message ?? '') || 'Unable to decline request' }, { status: 500 });
  }
}
