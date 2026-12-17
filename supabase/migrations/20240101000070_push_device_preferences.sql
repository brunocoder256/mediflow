-- Migration: 00070_push_device_preferences.sql
-- Per-device push notification preferences.
--
-- A push subscription is already scoped to one browser/device (unique endpoint),
-- so these columns let each device choose which alert categories it receives.
-- Enabling notifications on one phone, tablet or computer never changes the
-- preferences of any other device signed in to the same account.

ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS notify_sales boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notify_low_stock boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notify_expiry boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notify_purchases boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notify_other boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_prefs
  ON public.push_subscriptions(user_id);
