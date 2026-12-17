import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import {
  hasPermission,
  isLastAdmin,
  syncUserBranches,
  writeAudit,
  getEffectivePermissions,
} from '@/lib/auth';

async function getActor(sb: any) {
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return null;
  const { data: profile } = await sb
    .from('profiles')
    .select('id, organization_id, full_name, status, is_active')
    .eq('auth_user_id', user.id)
    .single();
  if (!profile) return null;
  return { user, profile };
}

export async function GET(req: Request) {
  try {
    const sb: any = await createServerSupabaseClient();
    const actor = await getActor(sb);
    if (!actor) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });

    const canView = await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.view');
    const canManage = await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.manage');
    if (!canView && !canManage) {
      return NextResponse.json({ error: 'Forbidden: users.view required' }, { status: 403 });
    }

    const url = new URL(req.url);
    const search = (url.searchParams.get('search') ?? '').trim();
    const status = url.searchParams.get('status');
    const roleId = url.searchParams.get('role_id');
    const branchId = url.searchParams.get('branch_id');
    const detailId = url.searchParams.get('id');
    const page = Math.max(1, Number(url.searchParams.get('page') ?? 1));
    const perPage = Math.min(100, Math.max(1, Number(url.searchParams.get('perPage') ?? 50)));

    // Single-user detail enrichment
    if (detailId) {
      const { data: profile, error } = await sb
        .from('profiles')
        .select(
          `id, full_name, phone, email, username, avatar_url, is_active, last_login_at, created_at,
           organization_id, auth_user_id, status, default_branch_id, failed_login_attempts,
           invited_by, invitation_sent_at, invitation_accepted_at, suspended_reason, deactivated_reason, locked_until`,
        )
        .eq('id', detailId)
        .eq('organization_id', actor.profile.organization_id)
        .single();
      if (error || !profile) return NextResponse.json({ error: 'User not found' }, { status: 404 });

      const { data: urs } = await sb.from('user_roles').select('role_id, branch_id, roles(id, name)').eq('user_id', detailId);
      const { data: ubs } = await sb.from('user_branches').select('branch_id, is_default, branches(id, name, code)').eq('user_id', detailId);
      const perms = await getEffectivePermissions(sb, detailId, actor.profile.organization_id);
      const roleIds = (urs ?? []).map((u: any) => u.role_id).filter(Boolean);
      const rolePermRows = roleIds.length
        ? (await sb.from('role_permissions').select('permissions(code)').in('role_id', roleIds)).data ?? []
        : [];
      const rolePermissions = [...new Set(rolePermRows.map((r: any) => r.permissions?.code).filter(Boolean))];

      let overrideSource: any = sb;
      try {
        overrideSource = createAdminSupabaseClient();
      } catch {
        overrideSource = sb;
      }
      const { data: overrideRows } = await overrideSource
        .from('user_permission_overrides')
        .select('effect, permissions(code)')
        .eq('user_id', detailId);
      const permissionOverrides: Record<string, 'grant' | 'deny'> = {};
      for (const row of overrideRows ?? []) {
        const code = (row as any).permissions?.code;
        if (code && (row.effect === 'grant' || row.effect === 'deny')) permissionOverrides[code] = row.effect;
      }

      const canManagePermissions =
        (await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.manage_permissions')) ||
        (await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.manage'));
      const { data: activity } = await sb
        .from('audit_logs')
        .select('id, action, entity_type, entity_id, old_values, new_values, created_at, user_id')
        .or(`entity_id.eq.${detailId},user_id.eq.${detailId}`)
        .order('created_at', { ascending: false })
        .limit(30);

      return NextResponse.json({
        ...profile,
        roles: (urs ?? []).map((u: any) => u.roles?.name).filter(Boolean),
        role_ids: (urs ?? []).map((u: any) => u.role_id),
        role_entries: urs ?? [],
        branches: (ubs ?? []).map((b: any) => ({
          id: b.branch_id,
          name: b.branches?.name,
          code: b.branches?.code,
          is_default: b.is_default,
        })),
        branch_ids: (ubs ?? []).map((b: any) => b.branch_id),
        permissions: [...perms],
        role_permissions: rolePermissions,
        permission_overrides: permissionOverrides,
        can_manage_permissions: canManagePermissions,
        activity: activity ?? [],
      });
    }

    let query = sb
      .from('profiles')
      .select(
        `id, full_name, phone, email, username, avatar_url, is_active, last_login_at, created_at,
         organization_id, auth_user_id, status, default_branch_id, failed_login_attempts,
         invited_by, invitation_sent_at, invitation_accepted_at`,
        { count: 'exact' },
      )
      .eq('organization_id', actor.profile.organization_id)
      .order('created_at', { ascending: false });

    if (status && status !== 'all') query = query.eq('status', status);
    if (branchId && branchId !== 'all') query = query.eq('default_branch_id', branchId);
    if (search) {
      query = query.or(
        `full_name.ilike.%${search}%,phone.ilike.%${search}%,email.ilike.%${search}%,username.ilike.%${search}%`,
      );
    }

    const from = (page - 1) * perPage;
    query = query.range(from, from + perPage - 1);

    const { data: profiles, error, count } = await query;
    if (error) throw new Error(error.message);

    let filtered = profiles ?? [];
    const ids = filtered.map((p: any) => p.id);
    const rolesByUser: Record<string, string[]> = {};
    const roleIdsByUser: Record<string, string[]> = {};
    const branchesByUser: Record<string, string[]> = {};

    if (ids.length) {
      const { data: urs } = await sb.from('user_roles').select('user_id, role_id, roles(name)').in('user_id', ids);
      for (const ur of urs ?? []) {
        const name = (ur as any).roles?.name ?? 'unknown';
        if (!rolesByUser[ur.user_id]) rolesByUser[ur.user_id] = [];
        if (!roleIdsByUser[ur.user_id]) roleIdsByUser[ur.user_id] = [];
        rolesByUser[ur.user_id].push(name);
        roleIdsByUser[ur.user_id].push(ur.role_id);
      }
      const { data: ubs } = await sb.from('user_branches').select('user_id, branch_id').in('user_id', ids);
      for (const ub of ubs ?? []) {
        if (!branchesByUser[ub.user_id]) branchesByUser[ub.user_id] = [];
        branchesByUser[ub.user_id].push(ub.branch_id);
      }
    }

    if (roleId && roleId !== 'all') {
      filtered = filtered.filter((p: any) => (roleIdsByUser[p.id] ?? []).includes(roleId));
    }

    const enriched = filtered.map((p: any) => ({
      ...p,
      roles: rolesByUser[p.id] ?? [],
      role_ids: roleIdsByUser[p.id] ?? [],
      branch_ids: branchesByUser[p.id] ?? [],
      statusDisplay:
        p.status === 'active'
          ? 'Active'
          : p.status === 'inactive'
            ? 'Inactive'
            : p.status === 'invited' || p.status === 'pending_invitation'
              ? 'Invited'
              : (p.status ?? 'Active'),
    }));

    return NextResponse.json({ data: enriched, count: count ?? enriched.length, page, perPage });
  } catch (e: any) {
    console.error('[users] GET error:', e?.message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const sb: any = await createServerSupabaseClient();
    const actor = await getActor(sb);
    if (!actor) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });

    const canCreate =
      (await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.create')) ||
      (await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.manage'));
    if (!canCreate) return NextResponse.json({ error: 'Forbidden: users.create required' }, { status: 403 });

    const fullName = (body.full_name ?? '').trim();
    const email = (body.email ?? '').trim().toLowerCase();
    if (!fullName) return NextResponse.json({ error: 'Full name is required' }, { status: 400 });
    if (!email || !email.includes('@')) return NextResponse.json({ error: 'Valid email is required' }, { status: 400 });

    // Password policy matches the rest of the app (signup/registration). Never
    // returned in responses and never written to the audit log.
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8 || password.length > 128) {
      return NextResponse.json({ error: 'Password must be 8–128 characters' }, { status: 400 });
    }
    if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
      return NextResponse.json(
        { error: 'Password must include an uppercase letter, a lowercase letter, and a number' },
        { status: 400 },
      );
    }

    let admin: ReturnType<typeof createAdminSupabaseClient>;
    try {
      admin = createAdminSupabaseClient();
    } catch (e: any) {
      console.error('[users] admin client error:', e?.message);
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }

    // Direct creation: the account owner sets the password now, so the new user
    // is immediately active and signs in with their email + this password (no
    // email invite round-trip). Supabase enforces email uniqueness globally.
    const username = (body.username ?? '').toString().trim().toLowerCase();
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        username: username || email.split('@')[0],
        organization_id: actor.profile.organization_id,
      },
    });
    if (createErr || !created.user) {
      return NextResponse.json(
        { error: createErr?.message || 'Unable to create auth user' },
        { status: 400 },
      );
    }
    const authUserId = created.user.id;

    const { data: newProfile, error: profileErr } = await admin
      .from('profiles')
      .insert({
        auth_user_id: authUserId,
        organization_id: actor.profile.organization_id,
        full_name: fullName,
        email,
        phone: body.phone ?? null,
        username: username || email.split('@')[0],
        avatar_url: body.avatar_url ?? null,
        status: 'active',
        is_active: true,
        default_branch_id: body.default_branch_id ?? body.branch_ids?.[0] ?? null,
        failed_login_attempts: 0,
        invitation_sent_at: null,
        invitation_accepted_at: null,
      })
      .select()
      .single();

    if (profileErr) {
      // Cleanup orphan auth user
      try {
        await admin.auth.admin.deleteUser(authUserId);
      } catch {
        /* ignore */
      }
      throw new Error(profileErr.message);
    }

    const roleId = body.role_id || null;
    const branchIds: string[] = Array.isArray(body.branch_ids)
      ? body.branch_ids
      : body.branch_id
        ? [body.branch_id]
        : body.default_branch_id
          ? [body.default_branch_id]
          : [];

    if (roleId) {
      const defaultBranch = body.default_branch_id ?? branchIds[0] ?? null;
      await admin.from('user_roles').insert({
        user_id: newProfile.id,
        role_id: roleId,
        branch_id: defaultBranch,
      });
    }

    if (branchIds.length) {
      await syncUserBranches(admin, newProfile.id, branchIds, body.default_branch_id ?? branchIds[0], roleId);
    }

    await writeAudit(admin, {
      organizationId: actor.profile.organization_id,
      actorProfileId: actor.profile.id,
      action: 'USER_CREATED',
      entityType: 'profiles',
      entityId: newProfile.id,
      newValues: {
        full_name: fullName,
        email,
        role_id: roleId,
        branch_ids: branchIds,
        status: newProfile.status,
      },
    });

    return NextResponse.json(
      {
        ...newProfile,
        roles: roleId ? [roleId] : [],
      },
      { status: 201 },
    );
  } catch (e: any) {
    console.error('[users] POST error:', e?.message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
  try {
    const body = await req.json();
    const url = new URL(req.url);
    const id = body.id || url.searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

    const sb: any = await createServerSupabaseClient();
    const actor = await getActor(sb);
    if (!actor) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });

    const admin = createAdminSupabaseClient();
    const { data: existing } = await admin
      .from('profiles')
      .select('*')
      .eq('id', id)
      .eq('organization_id', actor.profile.organization_id)
      .single();
    if (!existing) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    const isSelf = actor.profile.id === id;
    const canEdit =
      isSelf ||
      (await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.edit')) ||
      (await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.manage'));
    const canDeactivate =
      (await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.deactivate')) ||
      (await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.manage'));
    const canManageRoles =
      (await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.manage_roles')) ||
      (await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.manage'));
    const canManagePermissions =
      (await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.manage_permissions')) ||
      (await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.manage'));

    if (!canEdit && !(body.status !== undefined && canDeactivate)) {
      return NextResponse.json({ error: 'Forbidden: insufficient permissions' }, { status: 403 });
    }

    // Self-edit: never allow privilege escalation
    if (isSelf && (body.role_id !== undefined || body.branch_ids !== undefined || body.permission_overrides !== undefined)) {
      return NextResponse.json({ error: 'You cannot change your own role, branches, or permission overrides' }, { status: 403 });
    }

    const normalizedOverrides = new Map<string, 'grant' | 'deny' | null>();
    if (body.permission_overrides !== undefined) {
      if (!canManagePermissions) {
        return NextResponse.json({ error: 'Forbidden: manage_permissions permission required' }, { status: 403 });
      }
      if (!Array.isArray(body.permission_overrides)) {
        return NextResponse.json({ error: 'permission_overrides must be an array' }, { status: 400 });
      }
      for (const item of body.permission_overrides) {
        const code = typeof item?.code === 'string' ? item.code.trim() : '';
        const effect = item?.effect;
        if (!code || (effect !== 'grant' && effect !== 'deny' && effect !== null && effect !== 'inherit')) {
          return NextResponse.json({ error: 'Invalid permission override' }, { status: 400 });
        }
        normalizedOverrides.set(code, effect === 'inherit' ? null : effect);
      }
    }

    const adminPermissionCodes = new Set(['users.manage', 'users.manage_roles', 'users.manage_permissions']);
    const targetIsLastAdmin = await isLastAdmin(admin, actor.profile.organization_id, id);
    if (
      targetIsLastAdmin &&
      [...normalizedOverrides.entries()].some(([code, effect]) => effect === 'deny' && adminPermissionCodes.has(code))
    ) {
      return NextResponse.json({ error: 'Cannot remove user-management permissions from the last administrator' }, { status: 403 });
    }

    const updates: Record<string, unknown> = {};
    const allowedSelf = ['full_name', 'phone', 'avatar_url'];
    const allowedAdmin = [...allowedSelf, 'email', 'username', 'status', 'default_branch_id', 'suspended_reason', 'deactivated_reason'];
    const allowed = isSelf && !canEdit ? allowedSelf : allowedAdmin;

    for (const k of allowed) {
      if (body[k] !== undefined) updates[k] = body[k];
    }

    if (body.status !== undefined) {
      if (!canDeactivate && !canEdit) {
        return NextResponse.json({ error: 'Forbidden: users.deactivate required' }, { status: 403 });
      }
      if (body.status === 'inactive' || body.status === 'suspended') {
        if (await isLastAdmin(admin, actor.profile.organization_id, id)) {
          return NextResponse.json({ error: 'Cannot deactivate the last administrator' }, { status: 403 });
        }
        if (isSelf) return NextResponse.json({ error: 'Cannot deactivate your own account' }, { status: 403 });
        updates.is_active = false;
      }
      if (body.status === 'active') {
        updates.is_active = true;
        updates.failed_login_attempts = 0;
        updates.locked_until = null;
      }
      if (body.status === 'locked' && body.unlock === true) {
        updates.status = 'active';
        updates.failed_login_attempts = 0;
        updates.locked_until = null;
        updates.is_active = true;
      }
    }

    if (body.role_id !== undefined) {
      if (!canManageRoles) return NextResponse.json({ error: 'Forbidden: manage_roles permission required' }, { status: 403 });
      if (targetIsLastAdmin) {
        const rolePermRows = body.role_id
          ? (await admin.from('role_permissions').select('permissions(code)').eq('role_id', body.role_id)).data ?? []
          : [];
        const keepsAdminAccess = rolePermRows.some((r: any) => adminPermissionCodes.has(r.permissions?.code));
        if (!keepsAdminAccess) {
          return NextResponse.json({ error: 'Cannot remove administrator access from the last administrator' }, { status: 403 });
        }
      }
      await admin.from('user_roles').delete().eq('user_id', id);
      if (body.role_id) {
        const def = body.default_branch_id ?? existing.default_branch_id ?? null;
        await admin.from('user_roles').insert({ user_id: id, role_id: body.role_id, branch_id: def });
      }
    }

    if (body.branch_ids && Array.isArray(body.branch_ids)) {
      if (!canManageRoles && !canEdit) {
        return NextResponse.json({ error: 'Forbidden: manage_roles required for branch assignments' }, { status: 403 });
      }
      const roleId = body.role_id ?? (await admin.from('user_roles').select('role_id').eq('user_id', id).limit(1).maybeSingle()).data?.role_id;
      const def = await syncUserBranches(admin, id, body.branch_ids, body.default_branch_id ?? existing.default_branch_id, roleId);
      if (def) updates.default_branch_id = def;
    }

    if (updates.email !== undefined && typeof updates.email === 'string') {
      const nextEmail = updates.email.trim().toLowerCase();
      updates.email = nextEmail || null;
      if (nextEmail && nextEmail !== (existing.email ?? '').toLowerCase()) {
        const { error: authEmailError } = await admin.auth.admin.updateUserById(existing.auth_user_id, {
          email: nextEmail,
          email_confirm: true,
        });
        if (authEmailError) {
          return NextResponse.json({ error: authEmailError.message || 'Unable to update sign-in email' }, { status: 400 });
        }
      }
    }

    if (updates.full_name !== undefined && typeof updates.full_name === 'string') {
      const nextName = updates.full_name.trim();
      updates.full_name = nextName;
      if (nextName && nextName !== (existing.full_name ?? '')) {
        await admin.auth.admin.updateUserById(existing.auth_user_id, {
          user_metadata: { full_name: nextName },
        }).catch(() => null);
      }
    }

    let auditPermissionOverrides: Record<string, string> | null = null;
    if (body.permission_overrides !== undefined) {
      const codes = [...normalizedOverrides.keys()];
      const permissionIds = new Map<string, string>();
      if (codes.length > 0) {
        const { data: permissionRows, error: permissionError } = await admin
          .from('permissions')
          .select('id, code')
          .in('code', codes);
        if (permissionError) throw new Error(permissionError.message);
        for (const row of permissionRows ?? []) permissionIds.set(row.code, row.id);
        if (permissionIds.size !== codes.length) {
          return NextResponse.json({ error: 'Unknown permission code' }, { status: 400 });
        }
      }

      const { data: existingOverrideRows, error: overrideReadError } = await admin
        .from('user_permission_overrides')
        .select('effect, permissions(code)')
        .eq('user_id', id);
      if (overrideReadError) throw new Error(overrideReadError.message);
      const oldOverrides: Record<string, string> = {};
      for (const row of existingOverrideRows ?? []) {
        const code = (row as any).permissions?.code;
        if (code) oldOverrides[code] = row.effect;
      }

      const removesLastAdminGrant =
        (codes.length === 0 &&
          Object.entries(oldOverrides).some(([code, effect]) => effect === 'grant' && adminPermissionCodes.has(code))) ||
        [...normalizedOverrides.entries()].some(
          ([code, effect]) =>
            adminPermissionCodes.has(code) && (effect === 'deny' || (effect === null && oldOverrides[code] === 'grant')),
        );
      if (targetIsLastAdmin && removesLastAdminGrant) {
        return NextResponse.json({ error: 'Cannot remove user-management permissions from the last administrator' }, { status: 403 });
      }

      auditPermissionOverrides = {};
      if (codes.length === 0) {
        const { error: clearError } = await admin.from('user_permission_overrides').delete().eq('user_id', id);
        if (clearError) throw new Error(clearError.message);
      } else {
        for (const [code, effect] of normalizedOverrides) {
          const permissionId = permissionIds.get(code);
          if (!permissionId) continue;
          await admin.from('user_permission_overrides').delete().eq('user_id', id).eq('permission_id', permissionId);
          if (effect) {
            const { error: overrideWriteError } = await admin
              .from('user_permission_overrides')
              .insert({ user_id: id, permission_id: permissionId, effect });
            if (overrideWriteError) throw new Error(overrideWriteError.message);
            auditPermissionOverrides[code] = effect;
          } else {
            auditPermissionOverrides[code] = 'inherit';
          }
        }
      }

      await writeAudit(admin, {
        organizationId: actor.profile.organization_id,
        actorProfileId: actor.profile.id,
        action: 'USER_PERMISSIONS_EDITED',
        entityType: 'profiles',
        entityId: id,
        oldValues: oldOverrides,
        newValues: auditPermissionOverrides,
      });
    }

    if (Object.keys(updates).length > 0) {
      updates.updated_at = new Date().toISOString();
      const { error } = await admin.from('profiles').update(updates).eq('id', id);
      if (error) throw new Error(error.message);
    }

    await writeAudit(admin, {
      organizationId: actor.profile.organization_id,
      actorProfileId: actor.profile.id,
      action: 'USER_EDITED',
      entityType: 'profiles',
      entityId: id,
      oldValues: {
        status: existing.status,
        full_name: existing.full_name,
        default_branch_id: existing.default_branch_id,
      },
      newValues: {
        ...updates,
        role_id: body.role_id,
        branch_ids: body.branch_ids,
        ...(auditPermissionOverrides ? { permission_overrides: auditPermissionOverrides } : {}),
      },
    });

    const { data: refreshed } = await admin.from('profiles').select('*').eq('id', id).single();
    return NextResponse.json(refreshed);
  } catch (e: any) {
    console.error('[users] PATCH error:', e?.message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  try {
    const sb: any = await createServerSupabaseClient();
    const actor = await getActor(sb);
    if (!actor) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });

    const canDeactivate =
      (await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.deactivate')) ||
      (await hasPermission(sb, actor.profile.id, actor.profile.organization_id, 'users.manage'));
    if (!canDeactivate) return NextResponse.json({ error: 'Forbidden: users.deactivate required' }, { status: 403 });

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
    if (actor.profile.id === id) {
      return NextResponse.json({ error: 'Cannot deactivate your own account' }, { status: 403 });
    }

    const admin = createAdminSupabaseClient();
    const { data: target } = await admin
      .from('profiles')
      .select('id, status, is_active, organization_id')
      .eq('id', id)
      .eq('organization_id', actor.profile.organization_id)
      .single();
    if (!target) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    if (await isLastAdmin(admin, actor.profile.organization_id, id)) {
      return NextResponse.json({ error: 'Cannot deactivate the last administrator' }, { status: 403 });
    }

    const { data, error } = await admin
      .from('profiles')
      .update({
        status: 'inactive',
        is_active: false,
        deactivated_reason: 'Deactivated by administrator',
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('id, full_name, status, is_active')
      .single();
    if (error) throw new Error(error.message);

    await writeAudit(admin, {
      organizationId: actor.profile.organization_id,
      actorProfileId: actor.profile.id,
      action: 'USER_DEACTIVATED',
      entityType: 'profiles',
      entityId: id,
      oldValues: { status: target.status, is_active: target.is_active },
      newValues: { status: 'inactive', is_active: false },
    });

    return NextResponse.json(data);
  } catch (e: any) {
    console.error('[users] DELETE error:', e?.message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 400 });
  }
}
