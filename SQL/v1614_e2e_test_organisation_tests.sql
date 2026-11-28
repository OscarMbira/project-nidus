-- ============================================================================
-- v1614 tests: v1360 Slice 1 — test organisation flag, reset, email suppression (SQL v1613).
-- Everything runs in one transaction that ROLLS BACK at the end: nothing is kept. The reset runs on throwaway
-- organisations made here; one real organisation is only counted before and after.
--
--   T1  test addresses
--   T2  flagging: refused for an organisation whose owner is not a test user; allowed for a test owner
--   T3  the flag is guarded against signed-in users (trigger present); service-key functions have no client grant
--   T4  reset refused: unflagged organisation; flagged organisation whose owner is not a test user
--   T5  reset: the test organisation's projects and project rows go; the organisation, its people, an
--       organisation-level row and the other organisation stay
--   T6  email suppression: test address; person in test organisations only; person also in a real one; unknown
-- ============================================================================

BEGIN;

-- Setup ──────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_owner   UUID := gen_random_uuid();
  v_real    UUID := gen_random_uuid();
  v_mem     UUID := gen_random_uuid();
  v_acc     UUID := gen_random_uuid();
  v_acc2    UUID := gen_random_uuid();
  v_proj    UUID := gen_random_uuid();
  v_proj2   UUID := gen_random_uuid();
  v_status  UUID;
  v_role    UUID;
  v_other   UUID;
BEGIN
  v_status := (SELECT s.id FROM public.project_statuses s WHERE s.is_active ORDER BY s.created_at LIMIT 1);
  v_role := (SELECT r.id FROM public.roles r ORDER BY r.created_at LIMIT 1);
  IF v_status IS NULL OR v_role IS NULL THEN
    PERFORM set_config('e2etest.account', '', true);
    RETURN;
  END IF;

  -- A test owner, a non-test owner, and a member with a real-looking address.
  INSERT INTO public.users (id, email, full_name) VALUES (v_owner, 'v1614-owner-' || v_owner::TEXT || '@company.example', 'Account Owner');
  INSERT INTO public.users (id, email, full_name) VALUES (v_real, 'v1614-owner-' || v_real::TEXT || '@nidus-v1614-check.com', 'Head of Finance');
  INSERT INTO public.users (id, email, full_name) VALUES (v_mem, 'v1614-member-' || v_mem::TEXT || '@nidus-v1614-check.com', 'Team Member');

  -- The test organisation (flagged in T2) and an organisation owned by the non-test owner.
  INSERT INTO public.accounts (id, owner_user_id, account_name, account_code, account_type, is_active, organisation_verified, created_by)
  VALUES (v_acc, v_owner, 'v1614 Example Freight Ltd', 'V1614A' || (1000 + floor(random() * 9000))::INT, 'company', TRUE, TRUE, v_owner);
  INSERT INTO public.accounts (id, owner_user_id, account_name, account_code, account_type, is_active, organisation_verified, created_by)
  VALUES (v_acc2, v_real, 'v1614 Example Roads Authority', 'V1614B' || (1000 + floor(random() * 9000))::INT, 'company', TRUE, TRUE, v_real);

  INSERT INTO public.projects (id, project_name, project_code, account_id, owner_user_id, status_id, created_by)
  VALUES (v_proj, 'v1614 project', 'V1614-' || (floor(random() * 99999))::INT, v_acc, v_owner, v_status, v_owner);
  INSERT INTO public.projects (id, project_name, project_code, account_id, owner_user_id, status_id, created_by)
  VALUES (v_proj2, 'v1614 other project', 'V1614-' || (floor(random() * 99999))::INT, v_acc2, v_real, v_status, v_real);
  INSERT INTO public.user_roles (user_id, role_id, project_id, is_active) VALUES (v_mem, v_role, v_proj, TRUE);
  INSERT INTO public.user_roles (user_id, role_id, project_id, is_active) VALUES (v_owner, v_role, v_proj, TRUE);
  -- An organisation-level row that only points at the organisation: must stay.
  UPDATE public.users SET last_active_account_id = v_acc WHERE id = v_mem;

  v_other := (SELECT a.id FROM public.accounts a WHERE a.id NOT IN (v_acc, v_acc2) AND NOT COALESCE(a.is_deleted, FALSE)
                 AND EXISTS (SELECT 1 FROM public.projects p WHERE p.account_id = a.id) ORDER BY a.created_at LIMIT 1);

  PERFORM set_config('e2etest.account', v_acc::TEXT, true);
  PERFORM set_config('e2etest.account2', v_acc2::TEXT, true);
  PERFORM set_config('e2etest.owner', v_owner::TEXT, true);
  PERFORM set_config('e2etest.member', v_mem::TEXT, true);
  PERFORM set_config('e2etest.member_email', (SELECT email FROM public.users WHERE id = v_mem), true);
  PERFORM set_config('e2etest.project', v_proj::TEXT, true);
  PERFORM set_config('e2etest.project2', v_proj2::TEXT, true);
  PERFORM set_config('e2etest.role', v_role::TEXT, true);
  PERFORM set_config('e2etest.other', COALESCE(v_other::TEXT, ''), true);
  PERFORM set_config('e2etest.other_projects', (SELECT count(*)::TEXT FROM public.projects p WHERE p.account_id = v_other), true);
END $$;

-- T1 ─────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  ASSERT public.e2e_is_test_address('e2e.owner@company.example'), 'T1 .example';
  ASSERT public.e2e_is_test_address(' Head.Of.IT@Sub.Company.TEST '), 'T1 .test, case and spaces';
  ASSERT public.e2e_is_test_address('a@example.com') AND public.e2e_is_test_address('a@mail.example.org'), 'T1 example.com / .org';
  ASSERT NOT public.e2e_is_test_address('a@company.com'), 'T1 real domain';
  ASSERT NOT public.e2e_is_test_address('a@example.company.com'), 'T1 example only as a sub-domain of a real domain';
  ASSERT NOT public.e2e_is_test_address(NULL), 'T1 null';
  RAISE NOTICE 'PASS T1 test addresses';
END $$;

-- T2 ─────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_acc  UUID := NULLIF(current_setting('e2etest.account'), '')::UUID;
  v_acc2 UUID := NULLIF(current_setting('e2etest.account2', true), '')::UUID;
  v_msg  TEXT;
BEGIN
  IF v_acc IS NULL THEN RAISE NOTICE 'SKIP T2–T6 (needs a project status and a role)'; RETURN; END IF;
  BEGIN PERFORM public.e2e_flag_test_organisation(v_acc2);
  EXCEPTION WHEN OTHERS THEN v_msg := SQLERRM; END;
  ASSERT v_msg LIKE 'Refused: only an organisation owned by a test user%', 'T2 non-test owner refused';
  ASSERT NOT (SELECT is_e2e_test FROM public.accounts WHERE id = v_acc2), 'T2 not flagged';
  ASSERT (public.e2e_flag_test_organisation(v_acc) ->> 'is_e2e_test')::BOOLEAN, 'T2 flagged';
  ASSERT (SELECT is_e2e_test FROM public.accounts WHERE id = v_acc), 'T2 stored';
  RAISE NOTICE 'PASS T2 flagging';
END $$;

-- T3 ─────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  ASSERT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_accounts_guard_e2e_flag' AND tgrelid = 'public.accounts'::regclass), 'T3 guard trigger';
  ASSERT NOT has_function_privilege('authenticated', 'public.e2e_reset_test_organisation(uuid, integer)', 'EXECUTE'), 'T3 reset: no client grant';
  ASSERT NOT has_function_privilege('authenticated', 'public.e2e_flag_test_organisation(uuid, boolean)', 'EXECUTE'), 'T3 flag: no client grant';
  ASSERT NOT has_function_privilege('anon', 'public.email_send_suppressed(text)', 'EXECUTE'), 'T3 suppression: no client grant';
  ASSERT has_function_privilege('service_role', 'public.e2e_reset_test_organisation(uuid, integer)', 'EXECUTE'), 'T3 service key may reset';
  RAISE NOTICE 'PASS T3 guard and grants';
END $$;

-- T4 ─────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_acc2 UUID := NULLIF(current_setting('e2etest.account2', true), '')::UUID;
  v_msg  TEXT;
BEGIN
  IF v_acc2 IS NULL THEN RETURN; END IF;
  BEGIN PERFORM public.e2e_reset_test_organisation(v_acc2);
  EXCEPTION WHEN OTHERS THEN v_msg := SQLERRM; END;
  ASSERT v_msg LIKE 'Refused:%is not a flagged test organisation', 'T4 unflagged refused';
  -- Flagged directly (bypassing the flag function) but owned by a non-test user: still refused.
  UPDATE public.accounts SET is_e2e_test = TRUE WHERE id = v_acc2;
  v_msg := NULL;
  BEGIN PERFORM public.e2e_reset_test_organisation(v_acc2);
  EXCEPTION WHEN OTHERS THEN v_msg := SQLERRM; END;
  ASSERT v_msg LIKE 'Refused: the owner of%is not a test user', 'T4 non-test owner refused';
  UPDATE public.accounts SET is_e2e_test = FALSE WHERE id = v_acc2;
  ASSERT EXISTS (SELECT 1 FROM public.projects WHERE account_id = v_acc2), 'T4 nothing deleted';
  RAISE NOTICE 'PASS T4 reset refusals';
END $$;

-- T5 ─────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_acc   UUID := NULLIF(current_setting('e2etest.account'), '')::UUID;
  v_acc2  UUID := NULLIF(current_setting('e2etest.account2', true), '')::UUID;
  v_mem   UUID := NULLIF(current_setting('e2etest.member', true), '')::UUID;
  v_proj  UUID := NULLIF(current_setting('e2etest.project', true), '')::UUID;
  v_other UUID := NULLIF(current_setting('e2etest.other', true), '')::UUID;
  v_scope JSONB;
  v_out   JSONB;
  v_i     INTEGER := 0;
BEGIN
  IF v_acc IS NULL THEN RETURN; END IF;
  v_scope := public.e2e_reset_scope(v_acc);
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(v_scope) e WHERE e ->> 'table' = 'user_roles'), 'T5 user_roles in scope';
  ASSERT (v_scope -> (jsonb_array_length(v_scope) - 1) ->> 'table') = 'projects', 'T5 projects last';
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_scope) e
                      WHERE e ->> 'table' IN ('accounts', 'users', 'audit_log', 'background_job_queue', 'platform_subscriptions')), 'T5 nothing kept in scope';

  LOOP
    v_out := public.e2e_reset_test_organisation(v_acc, 20000);
    v_i := v_i + 1;
    EXIT WHEN (v_out ->> 'done')::BOOLEAN OR (v_out ->> 'stalled')::BOOLEAN OR v_i >= 10;
  END LOOP;
  ASSERT (v_out ->> 'done')::BOOLEAN, format('T5 reset finished: %s', v_out);
  ASSERT (v_out ->> 'projects_left')::INTEGER = 0, 'T5 no projects left';
  ASSERT NOT EXISTS (SELECT 1 FROM public.projects WHERE id = v_proj), 'T5 project gone';
  ASSERT NOT EXISTS (SELECT 1 FROM public.user_roles WHERE project_id = v_proj), 'T5 project roles gone';
  ASSERT EXISTS (SELECT 1 FROM public.accounts WHERE id = v_acc AND is_e2e_test), 'T5 organisation stays, still flagged';
  ASSERT EXISTS (SELECT 1 FROM public.users WHERE id = v_mem AND last_active_account_id = v_acc), 'T5 person and organisation link stay';
  ASSERT EXISTS (SELECT 1 FROM public.projects WHERE account_id = v_acc2), 'T5 other organisation untouched';
  IF v_other IS NOT NULL THEN
    ASSERT (SELECT count(*) FROM public.projects WHERE account_id = v_other)::TEXT = current_setting('e2etest.other_projects'), 'T5 real organisation untouched';
  END IF;
  -- Idempotent: a second reset finds nothing to delete.
  v_out := public.e2e_reset_test_organisation(v_acc);
  ASSERT (v_out ->> 'done')::BOOLEAN AND (v_out ->> 'deleted')::BIGINT = 0, 'T5 second reset deletes nothing';
  RAISE NOTICE 'PASS T5 reset (% table(s) in scope)', jsonb_array_length(v_scope);
END $$;

-- T6 ─────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_acc   UUID := NULLIF(current_setting('e2etest.account'), '')::UUID;
  v_mem   UUID := NULLIF(current_setting('e2etest.member', true), '')::UUID;
  v_email TEXT := current_setting('e2etest.member_email', true);
  v_proj2 UUID := NULLIF(current_setting('e2etest.project2', true), '')::UUID;
  v_role  UUID := NULLIF(current_setting('e2etest.role', true), '')::UUID;
BEGIN
  IF v_acc IS NULL THEN RETURN; END IF;
  ASSERT public.email_send_suppressed('someone@company.example'), 'T6 test address';
  -- The member now belongs only to the (flagged) test organisation, through last_active_account_id.
  ASSERT public.email_send_suppressed(upper(v_email)), 'T6 member of test organisations only';
  INSERT INTO public.user_roles (user_id, role_id, project_id, is_active) VALUES (v_mem, v_role, v_proj2, TRUE);
  ASSERT NOT public.email_send_suppressed(v_email), 'T6 member of a real organisation too';
  ASSERT NOT public.email_send_suppressed('nobody-v1614@nidus-v1614-check.com'), 'T6 unknown address';
  RAISE NOTICE 'PASS T6 email suppression';
END $$;

DO $$ BEGIN RAISE NOTICE 'v1614: all test organisation (v1360 S1) tests passed (rolling back)'; END $$;

ROLLBACK;
