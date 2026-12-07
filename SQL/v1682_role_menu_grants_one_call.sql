-- =============================================================================
-- v1682 — The sidebar's role menu grants in one call, with a cheaper read rule
--         (v1360 F76, F45 part 6)
-- =============================================================================
-- Found with v1681 (CSV Files/Role_Menu_Items_Results.csv), e2e Project Manager:
--   * the role has 1,021 visible grants, just over the API's 1,000-row cap, so the
--     sidebar asked for them in 4 pages of 500 (4 requests, 2–2.5 s each at sign-in);
--   * the read rules on role_menu_items are combined with OR, and the row-independent
--     checks in them (is_role_menu_management_user(), and Admin's
--     admin.can_view_content_menus()) were run once for every row: 8,770 buffer reads
--     for 1,300 rows.
--
-- This file:
--   1. rewrites the management read rule so its check runs once per query
--      (`(SELECT …)`), with exactly the same meaning;
--   2. adds public.role_menu_item_grants(role ids): the visible grants of those roles
--      as ONE value (a JSON array), so one request returns them all, whatever the
--      API's row cap. SECURITY INVOKER: the caller's own read rules apply, exactly as
--      for the paged reads it replaces (rule 81).
-- Admin's rules on the same tables are rewritten the same way in Admin SQL
-- E:\project-nidus-admin\SQL\v279_menu_admin_console_rules_once_per_query.sql.
--
-- Safe to run more than once. The app falls back to the paged reads until this runs.
-- =============================================================================

-- 1. Management read rule: same meaning, the check runs once per query.
DROP POLICY IF EXISTS policy_role_menu_items_select_management_full ON public.role_menu_items;
CREATE POLICY policy_role_menu_items_select_management_full
  ON public.role_menu_items
  FOR SELECT
  TO authenticated
  USING (
    is_deleted = FALSE
    AND (SELECT public.is_role_menu_management_user())
  );

-- 2. One call for the sidebar: visible grants of the given roles, ordered by id.
CREATE OR REPLACE FUNCTION public.role_menu_item_grants(p_role_ids UUID[])
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(
    jsonb_agg(jsonb_build_object('menu_item_id', rmi.menu_item_id, 'can_use', rmi.can_use) ORDER BY rmi.id),
    '[]'::jsonb)
  FROM public.role_menu_items rmi
  WHERE rmi.role_id = ANY (p_role_ids)
    AND rmi.can_view = TRUE
    AND rmi.is_active = TRUE
    AND rmi.is_deleted = FALSE;
$$;

REVOKE ALL ON FUNCTION public.role_menu_item_grants(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.role_menu_item_grants(UUID[]) TO authenticated;

COMMENT ON FUNCTION public.role_menu_item_grants(UUID[]) IS
  'v1360 F76: visible role_menu_items grants (menu_item_id, can_use) of the given roles as one JSON array, so the sidebar needs one request instead of pages. SECURITY INVOKER: the caller''s read rules apply.';

-- Check: the rule now wraps its check in a sub-select, and the function exists.
SELECT 'v1682 installed' AS status,
       (SELECT qual FROM pg_policies
         WHERE schemaname = 'public' AND tablename = 'role_menu_items'
           AND policyname = 'policy_role_menu_items_select_management_full') AS management_rule,
       EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'role_menu_item_grants') AS grants_function;
