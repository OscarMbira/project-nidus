-- ============================================================================
-- v1723 tests: v1370 Approvals and updates on the move (SQL v1717–v1722).
-- Everything runs in one transaction that ROLLS BACK at the end: nothing is kept.
-- Uses the first Platform organisation whose owner can sign in and that has a project. Inside the transaction
-- only: the module is switched on for that organisation (override), a change request is made waiting for the owner,
-- and a top-up gives the organisation a few WhatsApp / SMS messages.
--
-- Required columns checked before every insert (plan §1 lesson):
--   module_access_overrides: module_code, account_id, is_enabled, reason
--   change_requests: id, project_id, change_title, change_description, submission_date, reason_for_change,
--                    proposed_solution
--   mobile_approvals_ledger: account_id, month, kind, delta (+ reason for a top-up)
--
--   T1  module off → inbox empty with module_on false; item says module_off (Step 0)
--   T2  a change request starts waiting → the approver is told (bell, phone notification, email queued) (M3)
--   T3  inbox lists it; item page shows the summary and key facts (M14)
--   T4  another person is told it is not for them, with no record data (M12)
--   T5  justification required; approve decides the change request (rule 53, plan §1)
--   T6  the requester is told the outcome by bell / push / email only, never WhatsApp / SMS (M15)
--   T7  organisation settings: only a PMO admin; WhatsApp / SMS needs the notice; reminder days 1–20 (M5, M10)
--   T8  contact: WhatsApp needs a confirmed number and consent; code confirm (wrong, right); remove withdraws (M5)
--   T9  allowance: a message counts one; none left → paused and PMO warned; top-up adds (M7)
--   T10 WhatsApp failure → SMS fallback once; delivery status from the provider (M3)
--   T11 reminders: after N working days one reminder; after 2N the requester is told (M10)
--   T12 no approver (mandate-style) → project manager told once (M16) — via a change request with no approver
--   T13 status update: create, list newest first, delete own; another organisation refused (M9, rule 81)
--   T14 quick risk → hold queue draft (M8, rule 37)
--   T15 working days helper (Mon–Fri)
--   T16 Simulator: practice contact, the code is returned on screen and nothing is queued (M13)
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_auth     UUID;
  v_acc      UUID;
  v_me       UUID;
  v_p        UUID;
  v_cr       UUID := gen_random_uuid();
  v_cr2      UUID := gen_random_uuid();
  v_ref      TEXT;
  v_r        JSONB;
  v_n        INTEGER;
  v_failed   BOOLEAN;
  v_other    UUID;
  v_other_me UUID;
  v_msg      UUID;
  v_su       UUID;
  v_sim_auth UUID;
BEGIN
  -- Setup ───────────────────────────────────────────────────────────────────
  v_auth := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
              WHERE u.auth_user_id IS NOT NULL AND COALESCE(a.is_deleted, FALSE) = FALSE
                AND COALESCE(a.product_edition, 'platform') <> 'planner'
                AND EXISTS (SELECT 1 FROM public.projects p WHERE p.account_id = a.id AND NOT COALESCE(p.is_deleted, FALSE))
              ORDER BY a.created_at LIMIT 1);
  IF v_auth IS NULL THEN RAISE NOTICE 'SKIP all (no organisation owner with a project)'; RETURN; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  v_acc := public.auth_user_current_account_id();
  v_me := public.ma_me();
  v_p := (SELECT p.id FROM public.projects p WHERE p.account_id = v_acc AND NOT COALESCE(p.is_deleted, FALSE)
           ORDER BY p.created_at LIMIT 1);
  IF v_p IS NULL THEN RAISE NOTICE 'SKIP all (current organisation has no project)'; RETURN; END IF;
  UPDATE public.projects SET project_manager_user_id = v_me WHERE id = v_p;
  DELETE FROM public.mobile_approvals_settings WHERE account_id = v_acc;
  DELETE FROM public.mobile_approvals_contacts WHERE user_id = v_me;
  INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
  VALUES ('mobile_approvals', v_acc, FALSE, 'v1723 test')
  ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = FALSE;
  RAISE NOTICE 'Setup: organisation %, project %', v_acc, v_p;

  -- T1 ──────────────────────────────────────────────────────────────────────
  v_r := public.mobile_approvals_inbox();
  IF COALESCE((v_r ->> 'module_on')::BOOLEAN, TRUE) THEN RAISE EXCEPTION 'FAIL T1: module should be off: %', v_r; END IF;
  IF public.mobile_approvals_item('change_request', 'x') ->> 'status' <> 'module_off' THEN RAISE EXCEPTION 'FAIL T1: item not module_off'; END IF;
  UPDATE public.module_access_overrides SET is_enabled = TRUE WHERE module_code = 'mobile_approvals' AND account_id = v_acc;
  RAISE NOTICE 'PASS T1 module off';

  -- T2 ──────────────────────────────────────────────────────────────────────
  INSERT INTO public.change_requests (id, project_id, change_title, change_description, submission_date, reason_for_change,
                                      proposed_solution, status, current_approver_user_id, submitted_by, created_by)
  VALUES (v_cr, v_p, 'MA test: move go-live', 'Two weeks later', CURRENT_DATE, 'Supplier late', 'Re-plan the cutover',
          'pending-approval', v_me, v_me, v_me);
  v_ref := (SELECT COALESCE(NULLIF(change_reference, ''), id::TEXT) FROM public.change_requests WHERE id = v_cr);
  IF NOT EXISTS (SELECT 1 FROM public.background_job_markers WHERE job_code = 'mobile_approvals.remind'
                  AND marker_key LIKE 'notified:change_request:' || v_cr::TEXT || ':%') THEN
    RAISE EXCEPTION 'FAIL T2: approver not marked as told';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE user_id = v_me AND notification_category = 'mobile_approvals'
                  AND related_entity_id = v_cr) THEN
    RAISE EXCEPTION 'FAIL T2: no bell notification';
  END IF;
  v_n := (SELECT COUNT(*) FROM public.background_job_queue q
           WHERE q.job_code IN ('mobile_approvals.push', 'mobile_approvals.email') AND q.dedupe_key LIKE '%:' || v_cr::TEXT || ':%');
  IF v_n < 1 THEN RAISE EXCEPTION 'FAIL T2: no phone notification / email queued'; END IF;
  -- WhatsApp / SMS never queued: the person has not chosen them.
  IF EXISTS (SELECT 1 FROM public.mobile_approvals_messages WHERE item_id = v_cr) THEN RAISE EXCEPTION 'FAIL T2: message sent without consent'; END IF;
  RAISE NOTICE 'PASS T2 approver told (% queued)', v_n;

  -- T3 ──────────────────────────────────────────────────────────────────────
  v_r := public.mobile_approvals_inbox();
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'items') e WHERE e ->> 'item_id' = v_cr::TEXT) THEN
    RAISE EXCEPTION 'FAIL T3: not in the inbox: %', v_r;
  END IF;
  v_r := public.mobile_approvals_item('change_request', v_ref);
  IF v_r ->> 'status' <> 'waiting' OR v_r ->> 'title' <> 'MA test: move go-live' OR jsonb_typeof(v_r -> 'facts') <> 'array' THEN
    RAISE EXCEPTION 'FAIL T3: item summary: %', v_r;
  END IF;
  RAISE NOTICE 'PASS T3 inbox and summary';

  -- T4 ──────────────────────────────────────────────────────────────────────
  -- The owner of another organisation.
  v_other := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
               WHERE a.id <> v_acc AND u.auth_user_id IS NOT NULL AND u.auth_user_id <> v_auth
                 AND COALESCE(a.is_deleted, FALSE) = FALSE
               ORDER BY a.created_at LIMIT 1);
  IF v_other IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::TEXT, true);
    v_r := public.mobile_approvals_item('change_request', v_ref);
    IF v_r ->> 'status' NOT IN ('not_for_you', 'module_off') OR v_r ? 'title' OR v_r ? 'facts' THEN
      RAISE EXCEPTION 'FAIL T4: another person saw the record: %', v_r;
    END IF;
    v_failed := FALSE;
    BEGIN PERFORM public.mobile_approvals_decide('change_request', v_ref, 'approve', 'Not mine');
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T4: another person decided'; END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
    RAISE NOTICE 'PASS T4 not for you';
  ELSE
    RAISE NOTICE 'SKIP T4 (no user outside this organisation)';
  END IF;

  -- T5 ──────────────────────────────────────────────────────────────────────
  v_failed := FALSE;
  BEGIN PERFORM public.mobile_approvals_decide('change_request', v_ref, 'approve', '   ');
  EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T5: decided without a justification'; END IF;
  v_r := public.mobile_approvals_decide('change_request', v_ref, 'approve', 'Within tolerance');
  IF v_r ->> 'decision' <> 'approved' THEN RAISE EXCEPTION 'FAIL T5: decision %', v_r; END IF;
  IF (SELECT status FROM public.change_requests WHERE id = v_cr) <> 'approved' THEN RAISE EXCEPTION 'FAIL T5: change request not approved'; END IF;
  RAISE NOTICE 'PASS T5 decide';

  -- T6 ──────────────────────────────────────────────────────────────────────
  IF NOT EXISTS (SELECT 1 FROM public.background_job_markers WHERE job_code = 'mobile_approvals.remind'
                  AND marker_key LIKE 'outcome:change_request:' || v_cr::TEXT || ':%') THEN
    RAISE EXCEPTION 'FAIL T6: outcome not told';
  END IF;
  IF EXISTS (SELECT 1 FROM public.background_job_markers WHERE job_code = 'mobile_approvals.remind'
              AND marker_key = 'open:public:change_request:' || v_cr::TEXT) THEN
    RAISE EXCEPTION 'FAIL T6: still open after the decision';
  END IF;
  IF EXISTS (SELECT 1 FROM public.mobile_approvals_messages WHERE item_id = v_cr) THEN RAISE EXCEPTION 'FAIL T6: outcome sent by WhatsApp / SMS'; END IF;
  RAISE NOTICE 'PASS T6 outcome by bell / push / email only';

  -- T7 ──────────────────────────────────────────────────────────────────────
  v_failed := FALSE;
  BEGIN PERFORM public.mobile_approvals_settings_set(jsonb_build_object('messaging_enabled', TRUE, 'reminder_working_days', 2));
  EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T7: switched on without the notice'; END IF;
  v_failed := FALSE;
  BEGIN PERFORM public.mobile_approvals_settings_set(jsonb_build_object('messaging_enabled', FALSE, 'reminder_working_days', 30));
  EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T7: 30 reminder days accepted'; END IF;
  v_r := public.mobile_approvals_settings_set(jsonb_build_object('messaging_enabled', TRUE, 'reminder_working_days', 3, 'notice_accepted', TRUE));
  IF NOT COALESCE((v_r -> 'effective' ->> 'messaging_enabled')::BOOLEAN, FALSE) OR (v_r -> 'effective' ->> 'reminder_working_days')::INT <> 3 THEN
    RAISE EXCEPTION 'FAIL T7: settings not saved: %', v_r;
  END IF;
  RAISE NOTICE 'PASS T7 settings';

  -- T8 ──────────────────────────────────────────────────────────────────────
  v_failed := FALSE;
  BEGIN PERFORM public.mobile_approvals_contact_set(jsonb_build_object('whatsapp_on', TRUE, 'consent', TRUE));
  EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T8: WhatsApp on without a confirmed number'; END IF;
  -- A known code, as the sender would have made it.
  INSERT INTO public.mobile_approvals_codes (user_id, phone_e164, code_hash, expires_at)
  VALUES (v_me, '+442079460123', public.ma_code_hash(v_me, '481516'), NOW() + INTERVAL '10 minutes');
  v_failed := FALSE;
  BEGIN PERFORM public.mobile_approvals_number_confirm('000000');
  EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T8: wrong code accepted'; END IF;
  v_r := public.mobile_approvals_number_confirm('481516');
  IF NOT COALESCE((v_r ->> 'phone_verified')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T8: number not confirmed: %', v_r; END IF;
  v_failed := FALSE;
  BEGIN PERFORM public.mobile_approvals_contact_set(jsonb_build_object('whatsapp_on', TRUE, 'sms_on', TRUE, 'consent', FALSE));
  EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T8: WhatsApp on without consent'; END IF;
  v_r := public.mobile_approvals_contact_set(jsonb_build_object('push_on', TRUE, 'email_on', TRUE, 'whatsapp_on', TRUE, 'sms_on', TRUE, 'consent', TRUE));
  IF NOT COALESCE((v_r ->> 'whatsapp_consent')::BOOLEAN, FALSE) OR NOT COALESCE((v_r ->> 'sms_consent')::BOOLEAN, FALSE) THEN
    RAISE EXCEPTION 'FAIL T8: consent not stored: %', v_r;
  END IF;
  RAISE NOTICE 'PASS T8 number and consent';

  -- T9 ──────────────────────────────────────────────────────────────────────
  v_n := (public.ma_allowance(v_acc) ->> 'left')::INT;
  IF v_n > 0 THEN
    INSERT INTO public.mobile_approvals_ledger (account_id, month, kind, delta, message_id)
    SELECT v_acc, date_trunc('month', NOW())::DATE, 'message', -1, NULL FROM generate_series(1, v_n);
  END IF;
  IF public.ma_queue_message(v_acc, v_me, 'sms', 'waiting', 'change_request', v_cr, '+442079460123', 'x {link}', '{}'::jsonb) THEN
    RAISE EXCEPTION 'FAIL T9: sent with no allowance left';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.background_job_markers WHERE job_code = 'mobile_approvals.remind'
                  AND marker_key LIKE 'allowance:100:' || v_acc::TEXT || ':%') THEN
    RAISE EXCEPTION 'FAIL T9: PMO admins not warned at 100%%';
  END IF;
  INSERT INTO public.mobile_approvals_ledger (account_id, month, kind, delta, reason)
  VALUES (v_acc, date_trunc('month', NOW())::DATE, 'topup', 5, 'v1723 test');
  IF NOT public.ma_queue_message(v_acc, v_me, 'whatsapp', 'waiting', 'change_request', v_cr, '+442079460123', 'x {link}', '{}'::jsonb) THEN
    RAISE EXCEPTION 'FAIL T9: not sent after a top-up';
  END IF;
  IF (public.ma_allowance(v_acc) ->> 'left')::INT <> 4 THEN RAISE EXCEPTION 'FAIL T9: allowance not reduced by one: %', public.ma_allowance(v_acc); END IF;
  RAISE NOTICE 'PASS T9 allowance';

  -- T10 ─────────────────────────────────────────────────────────────────────
  v_msg := (SELECT id FROM public.mobile_approvals_messages WHERE account_id = v_acc AND channel = 'whatsapp' AND item_id = v_cr
             ORDER BY created_at DESC LIMIT 1);
  v_r := public.ma_message_result(v_msg, 'failed', NULL, '63016 test');
  IF NOT COALESCE((v_r ->> 'fallback_queued')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T10: no SMS fallback: %', v_r; END IF;
  v_r := public.ma_message_result(v_msg, 'failed', NULL, 'again');
  IF (SELECT COUNT(*) FROM public.mobile_approvals_messages WHERE fallback_of = v_msg) <> 1 THEN RAISE EXCEPTION 'FAIL T10: fallback not once'; END IF;
  UPDATE public.mobile_approvals_messages SET provider_message_id = 'SMTEST1' WHERE fallback_of = v_msg;
  PERFORM public.ma_message_status('SMTEST1', 'delivered', NULL);
  IF (SELECT status FROM public.mobile_approvals_messages WHERE provider_message_id = 'SMTEST1') <> 'delivered' THEN
    RAISE EXCEPTION 'FAIL T10: delivery status not recorded';
  END IF;
  PERFORM public.ma_message_status('SMTEST1', 'sent', NULL);
  IF (SELECT status FROM public.mobile_approvals_messages WHERE provider_message_id = 'SMTEST1') <> 'delivered' THEN
    RAISE EXCEPTION 'FAIL T10: delivered stepped back';
  END IF;
  RAISE NOTICE 'PASS T10 fallback and delivery status';

  -- T11 ─────────────────────────────────────────────────────────────────────
  INSERT INTO public.change_requests (id, project_id, change_title, change_description, submission_date, reason_for_change,
                                      proposed_solution, status, current_approver_user_id, submitted_by, created_by)
  VALUES (v_cr2, v_p, 'MA test: reminder', 'Waits', CURRENT_DATE, 'Test', 'Test', 'pending-approval', v_me, v_me, v_me);
  UPDATE public.background_job_markers SET created_at = NOW() - INTERVAL '21 days'
   WHERE job_code = 'mobile_approvals.remind' AND marker_key = 'open:public:change_request:' || v_cr2::TEXT;
  v_r := public.run_mobile_approvals_reminders('{}'::jsonb);
  IF NOT EXISTS (SELECT 1 FROM public.background_job_markers WHERE job_code = 'mobile_approvals.remind'
                  AND marker_key LIKE 'reminder:change_request:' || v_cr2::TEXT || ':%')
     OR NOT EXISTS (SELECT 1 FROM public.background_job_markers WHERE job_code = 'mobile_approvals.remind'
                  AND marker_key LIKE 'still_waiting:change_request:' || v_cr2::TEXT || ':%') THEN
    RAISE EXCEPTION 'FAIL T11: reminder / still waiting not sent: %', v_r;
  END IF;
  v_n := (SELECT COUNT(*) FROM public.background_job_markers WHERE job_code = 'mobile_approvals.remind'
           AND marker_key LIKE 'reminder:change_request:' || v_cr2::TEXT || ':%');
  PERFORM public.run_mobile_approvals_reminders('{}'::jsonb);
  IF (SELECT COUNT(*) FROM public.background_job_markers WHERE job_code = 'mobile_approvals.remind'
       AND marker_key LIKE 'reminder:change_request:' || v_cr2::TEXT || ':%') <> v_n THEN
    RAISE EXCEPTION 'FAIL T11: reminded twice';
  END IF;
  RAISE NOTICE 'PASS T11 reminders';

  -- T12 ─────────────────────────────────────────────────────────────────────
  -- Sent back, then resubmitted with no approver: the project manager (set to the owner in Setup) is told once.
  UPDATE public.change_requests SET status = 'submitted' WHERE id = v_cr2;
  IF EXISTS (SELECT 1 FROM public.background_job_markers WHERE job_code = 'mobile_approvals.remind'
              AND marker_key = 'open:public:change_request:' || v_cr2::TEXT) THEN
    RAISE EXCEPTION 'FAIL T12: still open after it stopped waiting';
  END IF;
  UPDATE public.change_requests SET current_approver_user_id = NULL, status = 'pending_review' WHERE id = v_cr2;
  UPDATE public.change_requests SET status = 'pending-approval' WHERE id = v_cr2;
  IF (SELECT COUNT(*) FROM public.background_job_markers WHERE job_code = 'mobile_approvals.remind'
       AND marker_key LIKE 'no_approver:change_request:' || v_cr2::TEXT || ':%') <> 1 THEN
    RAISE EXCEPTION 'FAIL T12: project manager not told exactly once';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE user_id = v_me AND notification_category = 'mobile_approvals'
                  AND related_entity_id = v_cr2 AND notification_data ->> 'kind' = 'no_approver') THEN
    RAISE EXCEPTION 'FAIL T12: no notice to the project manager';
  END IF;
  RAISE NOTICE 'PASS T12 no approver → project manager told once';

  -- T13 ─────────────────────────────────────────────────────────────────────
  v_failed := FALSE;
  BEGIN PERFORM public.project_status_update_create(v_p, 'purple', 'x');
  EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T13: purple accepted'; END IF;
  v_r := public.project_status_update_create(v_p, 'amber', 'Supplier late on steel');
  v_su := (v_r ->> 'id')::UUID;
  -- NOW() is fixed within the transaction: age the first so "newest first" is visible.
  UPDATE public.project_status_updates SET created_at = NOW() - INTERVAL '1 minute' WHERE id = v_su;
  PERFORM public.project_status_update_create(v_p, 'green', 'Back on track');
  v_r := public.project_status_update_list(v_p);
  IF v_r -> 0 ->> 'note' <> 'Back on track' THEN RAISE EXCEPTION 'FAIL T13: not newest first: %', v_r; END IF;
  PERFORM public.project_status_update_delete(v_su);
  IF EXISTS (SELECT 1 FROM public.project_status_updates WHERE id = v_su AND NOT is_deleted) THEN RAISE EXCEPTION 'FAIL T13: not deleted'; END IF;
  IF v_other IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::TEXT, true);
    v_failed := FALSE;
    BEGIN PERFORM public.project_status_update_list(v_p);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T13: another organisation read the status updates'; END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  END IF;
  RAISE NOTICE 'PASS T13 status updates';

  -- T14 ─────────────────────────────────────────────────────────────────────
  v_r := public.mobile_approvals_quick_draft(v_p, 'risk', 'Rain may stop the pour', 'Heavy rain forecast');
  IF NOT EXISTS (SELECT 1 FROM public.draft_queue WHERE id = (v_r ->> 'id')::UUID AND entity_type = 'risk' AND hold_status = 'active'
                  AND form_data ->> 'risk_title' = 'Rain may stop the pour') THEN
    RAISE EXCEPTION 'FAIL T14: no hold-queue draft: %', v_r;
  END IF;
  RAISE NOTICE 'PASS T14 quick risk on hold';

  -- T15 ─────────────────────────────────────────────────────────────────────
  IF public.ma_working_days(DATE '2026-12-25', DATE '2026-12-28') <> 1 THEN RAISE EXCEPTION 'FAIL T15: Fri→Mon should be 1'; END IF;
  IF public.ma_working_days(DATE '2026-12-21', DATE '2026-12-25') <> 4 THEN RAISE EXCEPTION 'FAIL T15: Mon→Fri should be 4'; END IF;
  IF public.ma_working_days(DATE '2026-12-28', DATE '2026-12-28') <> 0 THEN RAISE EXCEPTION 'FAIL T15: same day should be 0'; END IF;
  RAISE NOTICE 'PASS T15 working days';

  -- T16 ─────────────────────────────────────────────────────────────────────
  v_sim_auth := (SELECT pp.user_id FROM sim.practice_projects pp ORDER BY pp.created_at LIMIT 1);
  IF v_sim_auth IS NULL THEN
    RAISE NOTICE 'SKIP T16 (no practice project)';
  ELSE
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_sim_auth, 'role', 'authenticated')::TEXT, true);
    INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
    SELECT 'mobile_approvals', public.fc_reader_account('sim'), TRUE, 'v1723 test'
     WHERE public.fc_reader_account('sim') IS NOT NULL
    ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = TRUE;
    IF NOT public.ma_module_on_for('sim', public.fc_reader_account('sim'), v_sim_auth) THEN
      RAISE NOTICE 'SKIP T16 (module not available to the practice user)';
      RAISE NOTICE 'v1723: all tests finished';
      RETURN;
    END IF;
    v_n := (SELECT COUNT(*) FROM public.mobile_approvals_messages);
    v_r := sim.mobile_approvals_number_start('+44 20 7946 0123', 'sms');
    IF NOT COALESCE((v_r ->> 'practice')::BOOLEAN, FALSE) OR length(COALESCE(v_r ->> 'code', '')) <> 6 THEN
      RAISE EXCEPTION 'FAIL T16: practice code not on screen: %', v_r;
    END IF;
    IF (SELECT COUNT(*) FROM public.mobile_approvals_messages) <> v_n THEN RAISE EXCEPTION 'FAIL T16: a practice message left Nidus'; END IF;
    v_r := sim.mobile_approvals_number_confirm(v_r ->> 'code');
    IF NOT COALESCE((v_r ->> 'phone_verified')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T16: practice number not confirmed: %', v_r; END IF;
    RAISE NOTICE 'PASS T16 Simulator practice code';
  END IF;

  RAISE NOTICE 'v1723: all tests finished';
END $$;

ROLLBACK;
