-- =============================================================================
-- v1680 — One sign-in look-up for Platform and Simulator (v1360 F71, F45 part 5)
-- =============================================================================
-- A sign-in ran about 11 checks one after another (~0.27 s each on the current
-- database): the user's row, platform access (twice), subscription status, the
-- owned organisation (three times), accepted invitations and the account edition.
-- This function returns the same facts in one round trip.
--
-- Security:
--   * SECURITY INVOKER (the default): every table read below goes through the
--     caller's own row-level rules, exactly like the separate client reads it
--     replaces (rule 81). Platform access and edition come from the existing
--     functions get_user_platform_access / auth_user_account_edition, which the
--     client already calls today.
--   * Only the signed-in user's own facts: everything is keyed on auth.uid(),
--     there are no parameters.
--
-- Safe to run more than once. Client code falls back to the separate reads if
-- this function is not installed yet.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.auth_sign_in_context()
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH me AS (
    SELECT u.id
      FROM public.users u
     WHERE u.auth_user_id = auth.uid()
     LIMIT 1
  )
  SELECT jsonb_build_object(
    'auth_user_id', auth.uid(),
    'user_id', (SELECT id FROM me),
    -- Same rows the client read with rpc('get_user_platform_access').
    'platforms', COALESCE((
      SELECT jsonb_agg(to_jsonb(p))
        FROM public.get_user_platform_access(auth.uid()) p
    ), '[]'::jsonb),
    -- Every organisation the user owns, deleted ones flagged (callers filter as before).
    'owned_accounts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', a.id,
               'organisation_verified', COALESCE(a.organisation_verified, FALSE),
               'is_deleted', COALESCE(a.is_deleted, FALSE))
             ORDER BY COALESCE(a.is_deleted, FALSE), a.created_at)
        FROM public.accounts a
       WHERE a.owner_user_id = (SELECT id FROM me)
    ), '[]'::jsonb),
    -- Latest accepted organisation invitation (resolveAccountIdFromOrganisationInvitation).
    'invited_account_id', (
      SELECT i.organisation_id
        FROM public.organisation_invitations i
       WHERE i.invitation_status = 'accepted'
         AND COALESCE(i.is_deleted, FALSE) = FALSE
         AND (i.accepted_by_user_id = (SELECT id FROM me) OR i.invited_user_id = (SELECT id FROM me))
       ORDER BY i.accepted_at DESC NULLS LAST
       LIMIT 1
    ),
    -- v1239: 'planner' or 'platform' for the current workspace (NULL when none).
    'edition', public.auth_user_account_edition()
  );
$$;

REVOKE ALL ON FUNCTION public.auth_sign_in_context() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auth_sign_in_context() TO authenticated;

COMMENT ON FUNCTION public.auth_sign_in_context() IS
  'v1360 F71: the signed-in user''s sign-in facts (user row id, platform access, owned organisations, accepted invitation, edition) in one call. SECURITY INVOKER: row-level rules apply as for the separate reads it replaces.';

-- Check (run as a signed-in user from the app, not here): rpc('auth_sign_in_context')
-- returns user_id, platforms, owned_accounts, invited_account_id and edition.
SELECT 'v1680 auth_sign_in_context installed' AS status
 WHERE EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'auth_sign_in_context');
