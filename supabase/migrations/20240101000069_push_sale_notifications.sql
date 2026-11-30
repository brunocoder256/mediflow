-- Migration: 00069_push_sale_notifications.sql
-- Add deep links to push payloads, fix push RLS ownership checks, and make the
-- claim function return the link so sale alerts open the right screen.

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS link_url text;

DROP POLICY IF EXISTS push_subscriptions_select_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_select_own ON public.push_subscriptions
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = push_subscriptions.user_id AND p.auth_user_id = auth.uid()
  ));

DROP POLICY IF EXISTS push_subscriptions_insert_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_insert_own ON public.push_subscriptions
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = push_subscriptions.user_id AND p.auth_user_id = auth.uid()
  ));

DROP POLICY IF EXISTS push_subscriptions_delete_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_delete_own ON public.push_subscriptions
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = push_subscriptions.user_id AND p.auth_user_id = auth.uid()
  ));

DROP FUNCTION IF EXISTS public.claim_push_notifications(integer);
CREATE OR REPLACE FUNCTION public.claim_push_notifications(p_limit integer DEFAULT 50)
RETURNS TABLE(id uuid, user_id uuid, title text, message text, type text, link_url text, created_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT n.id
    FROM public.notifications n
    WHERE n.push_sent = false
    ORDER BY n.created_at
    LIMIT LEAST(GREATEST(p_limit, 1), 100)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.notifications n
     SET push_sent = true, push_sent_at = now()
    FROM picked
   WHERE n.id = picked.id
  RETURNING n.id, n.user_id, n.title, n.message, n.type, n.link_url, n.created_at;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_push_notifications(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_push_notifications(integer) TO service_role;
