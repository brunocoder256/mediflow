import { NextResponse } from 'next/server';
import { sanitizeError } from '@/lib/security';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { isSuperAdmin, superAdminProfileId, platformAudit } from '@/lib/super-admin';
import { daysUntil } from '@/lib/billing';

/** Set a client account's trial period (super-admin source of truth). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const rawDays = typeof body.trial_days === 'number' ? body.trial_days : parseInt(String(body.trial_days ?? ''), 10);
    if (!Number.isFinite(rawDays) || !Number.isInteger(rawDays)) {
      return NextResponse.json({ error: 'trial_days must be a whole number.' }, { status: 400 });
    }
    const days = Math.min(365, Math.max(1, rawDays));

    const sb: any = await createServerSupabaseClient();
    if (!(await isSuperAdmin(sb))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const actorId = await superAdminProfileId(sb);

    const admin = createAdminSupabaseClient();
    const { data: reg } = await admin.from('registrations').select('*').eq('id', id).single();
    if (!reg) return NextResponse.json({ error: 'Account not found' }, { status: 404 });
    if (!reg.organization_id) {
      return NextResponse.json({ error: 'This account has no organization to update.' }, { status: 409 });
    }
    if (reg.status !== 'active') {
      return NextResponse.json({ error: 'Only active accounts can have their trial updated.' }, { status: 409 });
    }

    const { data: org } = await admin
      .from('organizations')
      .select('id, plan, status, trial_ends_at')
      .eq('id', reg.organization_id)
      .single();
    if (!org) return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    if (org.status !== 'trial_expired' && org.status !== 'active') {
      return NextResponse.json({ error: `Cannot update trial for a ${org.status} organization.` }, { status: 409 });
    }
    if (org.plan === 'full' && org.status === 'active') {
      return NextResponse.json({ error: 'This account is on an active paid plan. End or expire paid access before setting a trial.' }, { status: 409 });
    }

    const now = new Date();
    const trialEndsAtDate = new Date(now.getTime() + days * 86_400_000);
    const trialEndsAt = trialEndsAtDate.toISOString();
    const trialDays = daysUntil(trialEndsAtDate, now);

    const { data: updated, error } = await admin
      .from('organizations')
      .update({ plan: 'trial', status: 'active', trial_ends_at: trialEndsAt, updated_at: now.toISOString() })
      .eq('id', org.id)
      .select('id, plan, status, trial_ends_at')
      .single();
    if (error || !updated) return NextResponse.json({ error: sanitizeError(error?.message ?? '') || 'Failed to update trial' }, { status: 500 });

    if (actorId) {
      await platformAudit(actorId, {
        action: 'TRIAL_UPDATED',
        entityType: 'registrations',
        entityId: id,
        oldValues: { plan: org.plan, status: org.status, trial_ends_at: org.trial_ends_at },
        newValues: { plan: 'trial', status: 'active', trial_ends_at: trialEndsAt, trial_days: days, source: 'super_admin' },
      });
    }

    return NextResponse.json({ ok: true, plan: 'trial', status: 'active', trial_ends_at: trialEndsAt, trial_days: trialDays });
  } catch (e: any) {
    return NextResponse.json({ error: sanitizeError(e?.message ?? '') || 'Failed to update trial' }, { status: 500 });
  }
}