import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { dispatchPendingPushNotifications } from '@/lib/push';

function friendlyError(message: string): { error: string; status: number } {
  if (/already pending/i.test(message)) {
    return { error: 'An upgrade request is already pending.', status: 409 };
  }
  if (/already on the pharmacy plan/i.test(message)) {
    return { error: 'This account is already on the Pharmacy plan.', status: 409 };
  }
  if (/cannot be requested while/i.test(message) || /no organization found/i.test(message)) {
    return { error: 'This account cannot request an upgrade right now.', status: 409 };
  }
  return { error: 'Unable to submit your upgrade request. Please try again.', status: 400 };
}

/** Owner-initiated request to upgrade from the Drug Shop plan to Pharmacy. */
export async function POST(req: Request) {
  try {
    const sb: any = await createServerSupabaseClient();
    const {
      data: { user },
    } = await sb.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : null;

    const { data, error } = await sb.rpc('request_plan_upgrade', {
      p_to_tier: 'pharmacy',
      p_note: note,
    });

    if (error) {
      console.error('[plan-upgrade] request failed', error.message);
      const result = friendlyError(error.message ?? '');
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    await dispatchPendingPushNotifications().catch(() => 0);
    return NextResponse.json({ ok: true, request: data });
  } catch (e: any) {
    console.error('[plan-upgrade] error', e?.message);
    return NextResponse.json({ error: 'Unable to submit your upgrade request.' }, { status: 500 });
  }
}
