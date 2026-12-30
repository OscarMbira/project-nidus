-- =============================================================================
-- v1695 — v1365 gate fix: the current organisation of an invited member
-- PRD projectprd/v1365_early_warning_project_health_PRD.md · Plan projectplan/v1365_early_warning_project_health_plan.md §7.
--
-- Found by gate test EW-01 (2026-12-30): public.auth_user_current_account_id() (v1247) only knew a person's
-- organisation if they had switched organisation once (users.last_active_account_id) or owned it. An invited
-- member who had done neither got NULL, so every add-on module showed as off for them (module_access_for_me,
-- module_available, v1363 Step 0) and the early-warning overview / organisation thresholds found no organisation.
--
-- Fix: a third fallback, the earliest organisation the person belongs to (public.auth_user_account_ids(), v1633),
-- the same fallback v1654 already uses when it fills an organisation column. Owners and people who switched
-- organisation get the same answer as before.
--
-- Run after v1689–v1694. Then re-run v1693 (tests). Idempotent.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.auth_user_current_account_id()
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT COALESCE(
    (SELECT u.last_active_account_id FROM public.users u WHERE u.auth_user_id = auth.uid() LIMIT 1),
    (SELECT a.id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
      WHERE u.auth_user_id = auth.uid() AND COALESCE(a.is_deleted, FALSE) = FALSE
      ORDER BY a.created_at LIMIT 1),
    (SELECT a.id FROM public.accounts a
      WHERE a.id IN (SELECT public.auth_user_account_ids())
        AND COALESCE(a.is_deleted, FALSE) = FALSE
      ORDER BY a.created_at, a.id LIMIT 1)
  );
$$;

GRANT EXECUTE ON FUNCTION public.auth_user_current_account_id() TO authenticated;

COMMENT ON FUNCTION public.auth_user_current_account_id() IS
  'v1247 + v1695: the signed-in person''s current organisation — last switched-to, else the earliest they own, else the earliest they belong to (invited member).';

DO $$ BEGIN RAISE NOTICE 'v1695_current_account_member_fallback.sql completed'; END $$;
