import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getEffectivePermissions, getUserBranches } from "@/lib/auth";
import { sanitizeError } from "@/lib/security";
import { normalizePreferences } from "@/lib/preferences";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "Vary": "Cookie, Authorization",
};

export async function GET() {
  try {
    const sb: any = await createServerSupabaseClient();
    const {
      data: { user },
    } = await sb.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthenticated" }, { status: 401, headers: PRIVATE_HEADERS });

    const { data: profile } = await sb
      .from("profiles")
      .select("*")
      .eq("auth_user_id", user.id)
      .single();
    if (!profile) return NextResponse.json({ error: "Profile not found" }, { status: 404, headers: PRIVATE_HEADERS });

    const permissions = await getEffectivePermissions(sb, profile.id, profile.organization_id);
    const branchIds = await getUserBranches(sb, profile.id);
    const { data: urs } = await sb.from("user_roles").select("role_id, roles(id, name)").eq("user_id", profile.id);
    const { data: branches } = branchIds.length
      ? await sb.from("branches").select("id, name, code").in("id", branchIds)
      : { data: [] };

    const { data: org } = profile.organization_id
      ? await sb.from("organizations").select("*").eq("id", profile.organization_id).maybeSingle()
      : { data: null };

    const { data: gate } = await sb.rpc("get_my_access_status");
    const preferences = normalizePreferences(profile);

    const me = {
      ...profile,
      user_id: profile.id,
      auth_user_id: profile.auth_user_id || user.id,
      email: profile.email || user.email,
      roles: (urs ?? []).map((u: any) => u.roles?.name).filter(Boolean),
      role_ids: (urs ?? []).map((u: any) => u.role_id),
      permissions: [...permissions],
      branch_ids: branchIds,
      branches: branches ?? [],
      default_branch_id: typeof profile.default_branch_id === "string" ? profile.default_branch_id : (branchIds[0] ?? null),
      organization: org ?? null,
      organization_settings: (org as any)?.organization_settings ?? null,
      preferences,
      country_code: (org as any)?.country ?? null,
      org_currency: (org as any)?.currency ?? null,
      org_locale: (org as any)?.locale ?? null,
      org_timezone: (org as any)?.timezone ?? null,
    };

    return NextResponse.json({ me, gate: gate ?? null, preferences }, { headers: PRIVATE_HEADERS });
  } catch (e: any) {
    console.error("[session-context] error:", e?.message);
    return NextResponse.json({ error: sanitizeError(e?.message ?? "") }, { status: 500, headers: PRIVATE_HEADERS });
  }
}
