CREATE OR REPLACE FUNCTION mediflow_current_billing_date(p_from timestamptz DEFAULT now())
RETURNS timestamptz
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT GREATEST(
    '2027-01-01 00:00:00+00'::timestamptz,
    (date_trunc('month', p_from AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
  );
$$;

CREATE OR REPLACE FUNCTION mediflow_next_billing_date(p_from timestamptz DEFAULT now())
RETURNS timestamptz
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_from < '2027-01-01 00:00:00+00'::timestamptz THEN '2027-01-01 00:00:00+00'::timestamptz
    ELSE mediflow_current_billing_date(p_from) + interval '1 month'
  END;
$$;

CREATE OR REPLACE FUNCTION mediflow_paid_access_end(p_months integer, p_from timestamptz DEFAULT now())
RETURNS timestamptz
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT mediflow_current_billing_date(p_from) + (GREATEST(1, p_months) || ' months')::interval;
$$;

CREATE OR REPLACE FUNCTION mediflow_billing_days_left(p_end timestamptz, p_from timestamptz DEFAULT now())
RETURNS integer
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_end IS NULL THEN 0
    ELSE GREATEST(0, CEIL(EXTRACT(EPOCH FROM (p_end - p_from)) / 86400))::integer
  END;
$$;

GRANT EXECUTE ON FUNCTION mediflow_current_billing_date(timestamptz) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION mediflow_next_billing_date(timestamptz) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION mediflow_paid_access_end(integer, timestamptz) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION mediflow_billing_days_left(timestamptz, timestamptz) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION credit_paid_cycles(
  p_organization_id uuid,
  p_months integer,
  p_plan_tier text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org organizations%ROWTYPE;
  v_base timestamptz;
  v_new_end timestamptz;
  v_tier text;
BEGIN
  IF p_months IS NULL OR p_months < 1 THEN
    RAISE EXCEPTION 'months must be >= 1';
  END IF;

  IF p_plan_tier IS NOT NULL AND p_plan_tier NOT IN ('starter', 'pro', 'enterprise', 'drugshop', 'pharmacy') THEN
    RAISE EXCEPTION 'invalid plan tier: %', p_plan_tier;
  END IF;

  SELECT * INTO v_org FROM organizations WHERE id = p_organization_id FOR UPDATE;
  IF v_org.id IS NULL THEN
    RAISE EXCEPTION 'organization not found';
  END IF;

  v_tier := COALESCE(p_plan_tier, v_org.plan_tier, 'starter');
  v_base := GREATEST(
    mediflow_current_billing_date(now()),
    COALESCE(v_org.access_ends_at, mediflow_current_billing_date(now()))
  );
  v_new_end := mediflow_paid_access_end(p_months, v_base);

  UPDATE organizations
     SET paid_cycles = COALESCE(v_org.paid_cycles, 0) + p_months,
         access_ends_at = v_new_end,
         plan = 'full',
         plan_tier = CASE WHEN v_tier IN ('drugshop', 'pharmacy') THEN 'pro' ELSE v_tier END,
         status = 'active',
         trial_ends_at = NULL,
         updated_at = now()
   WHERE id = p_organization_id;

  RETURN jsonb_build_object(
    'paid_cycles', COALESCE(v_org.paid_cycles, 0) + p_months,
    'access_ends_at', v_new_end,
    'plan_tier', CASE WHEN v_tier IN ('drugshop', 'pharmacy') THEN 'pro' ELSE v_tier END
  );
END;
$$;

GRANT EXECUTE ON FUNCTION credit_paid_cycles(uuid, integer, text) TO service_role;

CREATE OR REPLACE FUNCTION get_my_access_status()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org organizations%ROWTYPE;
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
    'plan_tier', COALESCE(v_org.plan_tier, 'starter'),
    'blocked', v_blocked,
    'reason', v_reason,
    'trial_ends_at', v_org.trial_ends_at,
    'billing_cycle', to_char(mediflow_next_billing_date(now()) AT TIME ZONE 'UTC', 'DD/MM/YYYY'),
    'trial_days', CASE
      WHEN v_org.plan = 'trial' THEN mediflow_billing_days_left(v_org.trial_ends_at, now())
      ELSE 0
    END,
    'paid_cycles', COALESCE(v_org.paid_cycles, 0),
    'access_ends_at', v_org.access_ends_at,
    'contact_phone_1', COALESCE((SELECT contact_phone_1 FROM platform_settings WHERE id = 1), '0768082948'),
    'contact_phone_2', COALESCE((SELECT contact_phone_2 FROM platform_settings WHERE id = 1), '0746047086'),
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
BEGIN
  SELECT o.* INTO v_org
    FROM profiles p
    JOIN organizations o ON o.id = p.organization_id
   WHERE p.auth_user_id = auth.uid()
   LIMIT 1;

  IF v_org.id IS NULL THEN
    RETURN jsonb_build_object('status', 'none');
  END IF;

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
    'plan_tier', COALESCE(v_org.plan_tier, 'starter'),
    'trial_ends_at', v_org.trial_ends_at,
    'billing_cycle', to_char(mediflow_next_billing_date(now()) AT TIME ZONE 'UTC', 'DD/MM/YYYY'),
    'trial_days', CASE
      WHEN v_org.plan = 'trial' THEN mediflow_billing_days_left(v_org.trial_ends_at, now())
      ELSE 0
    END,
    'contact_phone_1', COALESCE((SELECT contact_phone_1 FROM platform_settings WHERE id = 1), '0768082948'),
    'contact_phone_2', COALESCE((SELECT contact_phone_2 FROM platform_settings WHERE id = 1), '0746047086')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION get_my_trial_status() TO authenticated, service_role;
