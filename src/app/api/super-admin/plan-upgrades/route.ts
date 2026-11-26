import { NextResponse } from 'next/server';
import { sanitizeError } from '@/lib/security';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isSuperAdmin } from '@/lib/super-admin';

/** Super Admin: pending plan upgrade requests awaiting confirmation. */
export async function GET() {
  try {
    const sb: any = await createServerSupabaseClient();
    if (!(await isSuperAdmin(sb))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const admin = createAdminSupabaseClient();
    const { data: requests, error } = await admin
      .from('plan_upgrade_requests')
      .select('id, organization_id, from_tier, to_tier, status, note, created_at, organizations(id, name, business_type, plan_tier)')
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      return NextResponse.json({ error: sanitizeError(error.message) || 'Failed to load requests' }, { status: 500 });
    }

    const orgIds = [...new Set((requests ?? []).map((r: any) => r.organization_id).filter(Boolean))];
    const { data: registrations } = orgIds.length
      ? await admin
          .from('registrations')
          .select('organization_id, business_name, reference, owner_email, owner_phone')
          .in('organization_id', orgIds)
      : { data: [] };

    const byOrg = new Map((registrations ?? []).map((r: any) => [r.organization_id, r]));

    const data = (requests ?? []).map((r: any) => {
      const registration: any = byOrg.get(r.organization_id);
      const org: any = r.organizations;
      return {
        id: r.id,
        organization_id: r.organization_id,
        from_tier: r.from_tier,
        to_tier: r.to_tier,
        status: r.status,
        note: r.note,
        created_at: r.created_at,
        business_name: registration?.business_name ?? org?.name ?? 'Unknown account',
        reference: registration?.reference ?? null,
        owner_email: registration?.owner_email ?? null,
        owner_phone: registration?.owner_phone ?? null,
      };
    });

    return NextResponse.json({ data });
  } catch (e: any) {
    return NextResponse.json({ error: sanitizeError(e?.message ?? '') || 'Failed to load requests' }, { status: 500 });
  }
}
