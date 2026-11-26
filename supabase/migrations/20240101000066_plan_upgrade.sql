-- Migration: 00066_plan_upgrade.sql

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS plan_tier text NOT NULL DEFAULT 'drugshop'
    CHECK (plan_tier IN ('drugshop', 'pharmacy'));

CREATE TABLE IF NOT EXISTS plan_upgrade_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  requested_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  from_tier text NOT NULL CHECK (from_tier IN ('starter', 'pro', 'enterprise', 'drugshop', 'pharmacy')),
  to_tier text NOT NULL CHECK (to_tier IN ('starter', 'pro', 'enterprise', 'drugshop', 'pharmacy')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  note text,
  decided_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_plan_upgrade_requests_org_status
  ON plan_upgrade_requests(organization_id, status);

CREATE UNIQUE INDEX IF NOT EXISTS idx_plan_upgrade_requests_pending
  ON plan_upgrade_requests(organization_id) WHERE status = 'pending';

ALTER TABLE plan_upgrade_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON plan_upgrade_requests FROM anon, authenticated;
GRANT SELECT ON plan_upgrade_requests TO service_role;

ALTER TABLE platform_settings
  ALTER COLUMN trial_days SET DEFAULT 30,
  ALTER COLUMN contact_phone_1 SET DEFAULT '0768082948',
  ALTER COLUMN contact_phone_2 SET DEFAULT '0746047086';

UPDATE platform_settings
   SET trial_days = 30,
       contact_phone_1 = '0768082948',
       contact_phone_2 = '0746047086',
       updated_at = now()
 WHERE id = 1;

CREATE OR REPLACE FUNCTION guard_organization_plan_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND (
       NEW.plan IS DISTINCT FROM OLD.plan
       OR NEW.plan_tier IS DISTINCT FROM OLD.plan_tier
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.trial_ends_at IS DISTINCT FROM OLD.trial_ends_at
       OR NEW.paid_cycles IS DISTINCT FROM OLD.paid_cycles
       OR NEW.access_ends_at IS DISTINCT FROM OLD.access_ends_at
     ) THEN
    RAISE EXCEPTION 'Plan and billing fields cannot be changed directly';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_organization_plan_columns ON organizations;
CREATE TRIGGER trg_guard_organization_plan_columns
  BEFORE UPDATE ON organizations
  FOR EACH ROW
  EXECUTE FUNCTION guard_organization_plan_columns();

REVOKE ALL ON FUNCTION guard_organization_plan_columns() FROM public;

CREATE OR REPLACE FUNCTION request_plan_upgrade(p_to_tier text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org organizations%ROWTYPE;
  v_profile profiles%ROWTYPE;
  v_request plan_upgrade_requests%ROWTYPE;
  v_admin record;
  v_target text;
BEGIN
  IF p_to_tier NOT IN ('pharmacy', 'pro') THEN
    RAISE EXCEPTION 'Only pharmacy upgrades can be requested';
  END IF;
  v_target := 'pro';

  SELECT o.* INTO v_org
    FROM profiles p
    JOIN organizations o ON o.id = p.organization_id
   WHERE p.auth_user_id = auth.uid()
   LIMIT 1;

  IF v_org.id IS NULL THEN
    RAISE EXCEPTION 'No organization found for this user';
  END IF;

  IF v_org.plan_tier IN ('pro', 'pharmacy', 'enterprise') THEN
    RAISE EXCEPTION 'This account is already on the pharmacy plan';
  END IF;

  IF v_org.status NOT IN ('active', 'trial_expired') THEN
    RAISE EXCEPTION 'An upgrade cannot be requested while the account is %', v_org.status;
  END IF;

  IF EXISTS (
    SELECT 1 FROM plan_upgrade_requests
     WHERE organization_id = v_org.id AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'An upgrade request is already pending';
  END IF;

  SELECT p.* INTO v_profile
    FROM profiles p
   WHERE p.auth_user_id = auth.uid()
   LIMIT 1;

  INSERT INTO plan_upgrade_requests (
    organization_id, requested_by, from_tier, to_tier, status, note
  ) VALUES (
    v_org.id, v_profile.id, v_org.plan_tier, v_target, 'pending', NULLIF(TRIM(p_note), '')
  )
  RETURNING * INTO v_request;

  FOR v_admin IN
    SELECT pa.user_id
      FROM platform_admins pa
      JOIN profiles p ON p.id = pa.user_id
     WHERE pa.is_active = true AND p.is_active = true
  LOOP
    INSERT INTO notifications (organization_id, user_id, type, title, message)
    VALUES (
      'f0eebc99-9c0b-4ef8-bb6d-6bb9bd380a00',
      v_admin.user_id,
      'plan_upgrade_requested',
      'Plan upgrade request: ' || COALESCE(v_org.name, 'An organization'),
      COALESCE(v_org.name, 'An organization') || ' requested an upgrade from ' || v_org.plan_tier ||
      ' to ' || v_target || '. Confirm payment and approve the request from Account Management.'
    );
  END LOOP;

  RETURN jsonb_build_object(
    'id', v_request.id,
    'organization_id', v_request.organization_id,
    'from_tier', v_request.from_tier,
    'to_tier', v_request.to_tier,
    'status', v_request.status,
    'created_at', v_request.created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION request_plan_upgrade(text, text) FROM public;
GRANT EXECUTE ON FUNCTION request_plan_upgrade(text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION approve_plan_upgrade(
  p_request_id uuid,
  p_actor_profile_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request plan_upgrade_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_request
    FROM plan_upgrade_requests
   WHERE id = p_request_id
   FOR UPDATE;

  IF v_request.id IS NULL THEN
    RAISE EXCEPTION 'Upgrade request not found';
  END IF;

  IF v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'Upgrade request is already %', v_request.status;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM organizations WHERE id = v_request.organization_id) THEN
    RAISE EXCEPTION 'Organization not found';
  END IF;

  UPDATE organizations
     SET plan_tier = CASE
       WHEN v_request.to_tier IN ('pharmacy', 'drugshop') THEN 'pro'
       ELSE v_request.to_tier
     END,
         updated_at = now()
   WHERE id = v_request.organization_id;

  UPDATE plan_upgrade_requests
     SET status = 'approved',
         decided_by = p_actor_profile_id,
         decided_at = now()
   WHERE id = v_request.id;

  RETURN jsonb_build_object(
    'id', v_request.id,
    'organization_id', v_request.organization_id,
    'from_tier', v_request.from_tier,
    'to_tier', v_request.to_tier,
    'status', 'approved'
  );
END;
$$;

REVOKE ALL ON FUNCTION approve_plan_upgrade(uuid, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION approve_plan_upgrade(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION decline_plan_upgrade(
  p_request_id uuid,
  p_note text DEFAULT NULL,
  p_actor_profile_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request plan_upgrade_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_request
    FROM plan_upgrade_requests
   WHERE id = p_request_id
   FOR UPDATE;

  IF v_request.id IS NULL THEN
    RAISE EXCEPTION 'Upgrade request not found';
  END IF;

  IF v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'Upgrade request is already %', v_request.status;
  END IF;

  UPDATE plan_upgrade_requests
     SET status = 'declined',
         note = COALESCE(NULLIF(TRIM(p_note), ''), note),
         decided_by = p_actor_profile_id,
         decided_at = now()
   WHERE id = v_request.id;

  RETURN jsonb_build_object(
    'id', v_request.id,
    'organization_id', v_request.organization_id,
    'to_tier', v_request.to_tier,
    'status', 'declined'
  );
END;
$$;

REVOKE ALL ON FUNCTION decline_plan_upgrade(uuid, text, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION decline_plan_upgrade(uuid, text, uuid) TO service_role;

CREATE OR REPLACE FUNCTION get_my_access_status()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org organizations%ROWTYPE;
  v_ps platform_settings%ROWTYPE;
  v_pending jsonb;
  v_blocked boolean := false;
  v_reason text := NULL;
BEGIN
  SELECT o.* INTO v_org
    FROM profiles p
    JOIN organizations o ON o.id = p.organization_id
   WHERE p.auth_user_id = auth.uid()
   LIMIT 1;

  IF v_org.id IS NULL THEN
    RETURN jsonb_build_object('status', 'none', 'blocked', false);
  END IF;

  SELECT * INTO v_ps FROM platform_settings WHERE id = 1;

  IF v_org.status = 'active' AND v_org.plan = 'trial'
     AND v_org.trial_ends_at IS NOT NULL AND v_org.trial_ends_at < now() THEN
    UPDATE organizations SET status = 'trial_expired', updated_at = now() WHERE id = v_org.id;
    v_org.status := 'trial_expired';
  END IF;

  IF v_org.plan = 'full' AND v_org.status = 'active'
     AND v_org.access_ends_at IS NOT NULL AND v_org.access_ends_at < now() THEN
    UPDATE organizations SET status = 'trial_expired', updated_at = now() WHERE id = v_org.id;
    v_org.status := 'trial_expired';
  END IF;

  IF v_org.status = 'trial_expired' THEN
    v_blocked := true;
    v_reason := 'subscription_over';
  ELSIF v_org.status IN ('suspended', 'inactive') THEN
    v_blocked := true;
    v_reason := 'suspended';
  END IF;

  SELECT jsonb_build_object(
    'id', r.id,
    'from_tier', r.from_tier,
    'to_tier', r.to_tier,
    'status', r.status,
    'created_at', r.created_at
  ) INTO v_pending
    FROM plan_upgrade_requests r
   WHERE r.organization_id = v_org.id AND r.status = 'pending'
   LIMIT 1;

  RETURN jsonb_build_object(
    'organization_id', v_org.id,
    'organization_name', v_org.name,
    'status', v_org.status,
    'plan', v_org.plan,
    'plan_tier', v_org.plan_tier,
    'blocked', v_blocked,
    'reason', v_reason,
    'trial_ends_at', v_org.trial_ends_at,
    'paid_cycles', COALESCE(v_org.paid_cycles, 0),
    'access_ends_at', v_org.access_ends_at,
    'trial_days', COALESCE(v_ps.trial_days, 30),
    'contact_phone_1', COALESCE(v_ps.contact_phone_1, '0768082948'),
    'contact_phone_2', COALESCE(v_ps.contact_phone_2, '0746047086'),
    'pending_upgrade', v_pending
  );
END;
$$;

GRANT EXECUTE ON FUNCTION get_my_access_status() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION get_my_trial_status()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org organizations%ROWTYPE;
  v_ps platform_settings%ROWTYPE;
BEGIN
  SELECT o.* INTO v_org
    FROM profiles p
    JOIN organizations o ON o.id = p.organization_id
   WHERE p.auth_user_id = auth.uid()
   LIMIT 1;

  IF v_org.id IS NULL THEN
    RETURN jsonb_build_object('status', 'none');
  END IF;

  SELECT * INTO v_ps FROM platform_settings WHERE id = 1;

  IF v_org.status = 'active' AND v_org.plan = 'trial'
     AND v_org.trial_ends_at IS NOT NULL AND v_org.trial_ends_at < now() THEN
    UPDATE organizations SET status = 'trial_expired', updated_at = now() WHERE id = v_org.id;
    v_org.status := 'trial_expired';
  END IF;

  RETURN jsonb_build_object(
    'organization_id', v_org.id,
    'organization_name', v_org.name,
    'status', v_org.status,
    'plan', v_org.plan,
    'plan_tier', v_org.plan_tier,
    'trial_ends_at', v_org.trial_ends_at,
    'trial_days', COALESCE(v_ps.trial_days, 30),
    'contact_phone_1', COALESCE(v_ps.contact_phone_1, '0768082948'),
    'contact_phone_2', COALESCE(v_ps.contact_phone_2, '0746047086')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION get_my_trial_status() TO authenticated, service_role;
