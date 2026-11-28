ALTER TABLE public.plan_upgrade_requests
  DROP CONSTRAINT IF EXISTS plan_upgrade_requests_from_tier_check;

ALTER TABLE public.plan_upgrade_requests
  ADD CONSTRAINT plan_upgrade_requests_from_tier_check
  CHECK (from_tier IN ('starter', 'pro', 'enterprise', 'drugshop', 'pharmacy'));

ALTER TABLE public.plan_upgrade_requests
  DROP CONSTRAINT IF EXISTS plan_upgrade_requests_to_tier_check;

ALTER TABLE public.plan_upgrade_requests
  ADD CONSTRAINT plan_upgrade_requests_to_tier_check
  CHECK (to_tier IN ('starter', 'pro', 'enterprise', 'drugshop', 'pharmacy'));
