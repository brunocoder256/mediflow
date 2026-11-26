import { NextResponse } from 'next/server';
import { sanitizeError } from '@/lib/security';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { isSuperAdmin, superAdminProfileId, platformAudit } from '@/lib/super-admin';

/** Super Admin: approve a plan tier upgrade in place (no tenant data is touched). */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const sb: any = await createServerSupabaseClient();
    if (!(await isSuperAdmin(sb))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const actorId = await superAdminProfileId(sb);

    const admin = createAdminSupabaseClient();
    const { data: previous } = await admin
      .from('plan_upgrade_requests')
      .select('id, organization_id, from_tier, to_tier, status')
      .eq('id', id)
      .maybeSingle();

    const { data, error } = await admin.rpc('approve_plan_upgrade', {
      p_request_id: id,
      p_actor_profile_id: actorId,
    });

    if (error || !data) {
      console.error('[plan-upgrade] approve failed', error?.message);
      return NextResponse.json({ error: 'Unable to approve this upgrade request.' }, { status: 400 });
    }

    if (actorId && previous) {
      await platformAudit(actorId, {
        action: 'PLAN_UPGRADE_APPROVED',
        entityType: 'plan_upgrade_requests',
        entityId: id,
        oldValues: { plan_tier: previous.from_tier, request_status: previous.status },
        newValues: { plan_tier: data.to_tier, request_status: 'approved', organization_id: previous.organization_id },
      });
    }

    return NextResponse.json({ ok: true, ...data });
  } catch (e: any) {
    return NextResponse.json({ error: sanitizeError(e?.message ?? '') || 'Unable to approve request' }, { status: 500 });
  }
}
