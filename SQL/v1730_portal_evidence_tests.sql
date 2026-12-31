-- ============================================================================
-- v1730 tests: v1371 Client and donor portal with evidence (SQL v1724–v1729).
-- Everything runs in one transaction that ROLLS BACK at the end: nothing is kept.
-- Uses the first Platform organisation whose owner can sign in and that has a project. Inside the transaction
-- only: the module is switched on for that organisation (override), the owner is made the project manager, and a
-- test portal, milestones, guests and evidence are made.
--
-- Required columns checked before every insert (plan §1 lesson):
--   module_access_overrides: module_code, account_id, is_enabled, reason
--   client_portal_configs: project_id (sim: practice_project_id), portal_name, portal_slug (branding_config,
--                          is_active, is_deleted have defaults)
--   client_portal_sections: portal_id, section_key, section_label (is_visible, sort_order defaults)
--   milestones (public and sim): project_id, milestone_name, target_date, status, sequence_order
--
--   T1  module off → the team page says module_off (Step 0)
--   T2  team state: manager, client wording, catalogue sections (P3, P7, P10)
--   T3  invite: bad email, end date beyond the maximum, ok (emailed with a personal link), duplicate refused,
--       staff email flagged (P2, P8, P15)
--   T4  guest limit from the organisation's settings (P8)
--   T5  guest sign-in: wrong link, code sent once a minute, wrong code counts tries, right code opens a visit (P2)
--   T6  evidence: upload path outside the item folder refused; draft saved; publish needs a file (P6, P10)
--   T7  guest view: only visible sections, only published evidence (P3, P6)
--   T8  sign-off: not achieved refused; achieved + evidence + guests → waiting, guests emailed; no repeat (P4, P5, P9)
--   T9  guest decision: comment required; reject reopens the milestone and tells the PM; first decision wins (P5)
--   T10 file location: published evidence yes, draft no (P6)
--   T11 shared risks / issues: summary required; guest sees only what is shared (P3)
--   T12 reports: bad file path refused; a PDF report is published and emailed; removing hides it (P7, P9)
--   T13 reminders: one reminder after the working days, never twice (P9)
--   T14 revoke: the open visit stops at once (P8)
--   T15 another organisation: nothing found (rule 81)
--   T16 settings: above the system maximum refused; NULL goes back to defaults (P8)
--   T17 activity: sign-in and decision logged; clean-up keeps recent rows (P13)
--   T18 milestone badge (P5)
--   T19 Simulator practice client: rejects a planned milestone with a reason, accepts an achieved one with evidence;
--       nothing emailed (P11)
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_auth     UUID;
  v_acc      UUID;
  v_me       UUID;
  v_p        UUID;
  v_portal   UUID := gen_random_uuid();
  v_slug     TEXT := 'v1730-test-' || substr(md5(random()::TEXT), 1, 8);
  v_m1       UUID := gen_random_uuid();
  v_m2       UUID := gen_random_uuid();
  v_r        JSONB;
  v_guest    UUID;
  v_guest2   UUID;
  v_token    TEXT := repeat('a1', 20);
  v_visit    TEXT;
  v_item     UUID := gen_random_uuid();
  v_item2    UUID := gen_random_uuid();
  v_file     UUID;
  v_draft_file UUID;
  v_so       UUID;
  v_n        INTEGER;
  v_q        INTEGER;
  v_other    UUID;
  v_risk     UUID;
  v_report   UUID;
  v_sim_auth UUID;
  v_pp       UUID;
  v_sportal  UUID := gen_random_uuid();
  v_sm1      UUID := gen_random_uuid();
  v_sm2      UUID := gen_random_uuid();
  v_sitem    UUID := gen_random_uuid();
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
  DELETE FROM public.portal_settings WHERE account_id = v_acc;
  INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
  VALUES ('portal_evidence', v_acc, FALSE, 'v1730 test')
  ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = FALSE;
  INSERT INTO public.client_portal_configs (id, project_id, portal_name, portal_slug, created_by)
  VALUES (v_portal, v_p, 'v1730 test portal', v_slug, v_auth);
  INSERT INTO public.client_portal_sections (portal_id, section_key, section_label, is_visible, sort_order)
  VALUES (v_portal, 'overview', 'Overview', TRUE, 1), (v_portal, 'milestones', 'Milestones', TRUE, 2),
         (v_portal, 'evidence', 'Evidence', TRUE, 3), (v_portal, 'risks_issues', 'Risks & issues', TRUE, 4),
         (v_portal, 'reports', 'Reports', TRUE, 5), (v_portal, 'invoices', 'Invoices', FALSE, 6);
  INSERT INTO public.milestones (id, project_id, milestone_name, target_date, status, sequence_order)
  VALUES (v_m1, v_p, 'v1730 foundations complete', CURRENT_DATE - 3, 'achieved', 9001),
         (v_m2, v_p, 'v1730 roof complete', CURRENT_DATE + 30, 'planned', 9002);
  UPDATE public.milestones SET actual_date = CURRENT_DATE - 1 WHERE id = v_m1;
  RAISE NOTICE 'Setup: organisation %, project %, portal %', v_acc, v_p, v_slug;

  -- T1 ──────────────────────────────────────────────────────────────────────
  v_r := public.portal_team_state(v_portal);
  IF v_r ->> 'reason' IS DISTINCT FROM 'module_off' THEN RAISE EXCEPTION 'FAIL T1: expected module_off: %', v_r; END IF;
  UPDATE public.module_access_overrides SET is_enabled = TRUE WHERE module_code = 'portal_evidence' AND account_id = v_acc;
  RAISE NOTICE 'PASS T1 module off';

  -- T2 ──────────────────────────────────────────────────────────────────────
  v_r := public.portal_team_state(v_portal);
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T2: %', v_r; END IF;
  IF NOT COALESCE((v_r ->> 'can_manage')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T2: owner should manage'; END IF;
  IF v_r -> 'wording' ->> 'party' IS DISTINCT FROM 'Client' THEN RAISE EXCEPTION 'FAIL T2: client wording: %', v_r -> 'wording'; END IF;
  IF COALESCE(jsonb_array_length(v_r -> 'section_catalogue'), 0) < 6 THEN RAISE EXCEPTION 'FAIL T2: catalogue sections missing'; END IF;
  UPDATE public.client_portal_configs SET audience = 'donor' WHERE id = v_portal;
  IF public.portal_team_state(v_portal) -> 'wording' ->> 'party' IS DISTINCT FROM 'Donor' THEN RAISE EXCEPTION 'FAIL T2: donor wording'; END IF;
  UPDATE public.client_portal_configs SET audience = 'client' WHERE id = v_portal;
  RAISE NOTICE 'PASS T2 team state';

  -- T3 ──────────────────────────────────────────────────────────────────────
  IF public.portal_invite_guest(v_portal, 'not-an-email', NULL, NULL, NULL, NULL) ->> 'reason' IS DISTINCT FROM 'email_invalid' THEN RAISE EXCEPTION 'FAIL T3: bad email accepted'; END IF;
  IF public.portal_invite_guest(v_portal, 'head.of.finance@company.example', NULL, CURRENT_DATE + 400, NULL, NULL) ->> 'reason' IS DISTINCT FROM 'expiry_out_of_range' THEN
    RAISE EXCEPTION 'FAIL T3: end date beyond the maximum accepted';
  END IF;
  v_r := public.portal_invite_guest(v_portal, 'Head.Of.Finance@company.example', 'Head of Finance', NULL, NULL, NULL);
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T3: invite: %', v_r; END IF;
  v_guest := (v_r ->> 'id')::UUID;
  IF (v_r ->> 'expires_on')::DATE IS DISTINCT FROM CURRENT_DATE + 90 THEN RAISE EXCEPTION 'FAIL T3: default end date %', v_r ->> 'expires_on'; END IF;
  v_q := (SELECT count(*) FROM public.background_job_queue q WHERE q.job_code = 'portal.email' AND q.dedupe_key = 'portal-invite:' || v_guest::TEXT);
  IF v_q <> 1 THEN RAISE EXCEPTION 'FAIL T3: invitation not queued'; END IF;
  IF COALESCE((SELECT q.payload ->> 'path' FROM public.background_job_queue q WHERE q.dedupe_key = 'portal-invite:' || v_guest::TEXT), '') NOT LIKE '/portal/' || v_slug || '?t=%' THEN
    RAISE EXCEPTION 'FAIL T3: invitation link';
  END IF;
  IF (SELECT g.access_token_hash FROM public.client_portal_guests g WHERE g.id = v_guest) LIKE '%?t=%' THEN RAISE EXCEPTION 'FAIL T3: token kept in plain'; END IF;
  IF public.portal_invite_guest(v_portal, 'head.of.finance@company.example', NULL, NULL, NULL, NULL) ->> 'reason' IS DISTINCT FROM 'already_invited' THEN
    RAISE EXCEPTION 'FAIL T3: duplicate invitation accepted';
  END IF;
  v_r := public.portal_invite_guest(v_portal, (SELECT u.email FROM public.users u WHERE u.id = v_me), NULL, NULL, NULL, NULL);
  IF NOT COALESCE((v_r ->> 'is_staff')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T3: staff email not flagged: %', v_r; END IF;
  v_guest2 := (v_r ->> 'id')::UUID;
  RAISE NOTICE 'PASS T3 invitations';

  -- T4 ──────────────────────────────────────────────────────────────────────
  v_r := public.portal_settings_set(jsonb_build_object('max_guests', 2));
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T4: settings: %', v_r; END IF;
  v_r := public.portal_invite_guest(v_portal, 'project.sponsor@company.example', NULL, NULL, NULL, NULL);
  IF v_r ->> 'reason' IS DISTINCT FROM 'guest_limit' OR (v_r ->> 'max_guests')::INTEGER IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'FAIL T4: limit not applied: %', v_r; END IF;
  PERFORM public.portal_revoke_guest(v_guest2);
  PERFORM public.portal_settings_set(NULL);
  RAISE NOTICE 'PASS T4 guest limit';

  -- T5 ──────────────────────────────────────────────────────────────────────
  -- The real link is only emailed; the test sets a known one (same hash function).
  UPDATE public.client_portal_guests SET access_token_hash = public.pe_hash(v_token) WHERE id = v_guest;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'anon')::TEXT, true);
  IF public.portal_guest_branding(v_slug, repeat('b2', 20)) ->> 'reason' IS DISTINCT FROM 'link_invalid' THEN RAISE EXCEPTION 'FAIL T5: wrong link accepted'; END IF;
  v_r := public.portal_guest_branding(v_slug, v_token);
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) OR COALESCE(v_r ->> 'email_hint', '') NOT LIKE 'h***@%' THEN RAISE EXCEPTION 'FAIL T5: branding: %', v_r; END IF;
  v_r := public.portal_guest_start(v_slug, v_token);
  IF NOT COALESCE((v_r ->> 'sent')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T5: code not sent: %', v_r; END IF;
  IF COALESCE((public.portal_guest_start(v_slug, v_token) ->> 'sent')::BOOLEAN, TRUE) THEN RAISE EXCEPTION 'FAIL T5: second code within a minute'; END IF;
  -- The real code is only emailed; the test sets a known one.
  UPDATE public.portal_guest_codes SET code_hash = public.pe_hash(v_guest::TEXT || ':123456') WHERE guest_id = v_guest AND used_at IS NULL;
  v_r := public.portal_guest_verify(v_slug, v_token, '000000');
  IF v_r ->> 'reason' IS DISTINCT FROM 'code_wrong' OR (v_r ->> 'tries_left')::INTEGER IS DISTINCT FROM 4 THEN RAISE EXCEPTION 'FAIL T5: wrong code: %', v_r; END IF;
  v_r := public.portal_guest_verify(v_slug, v_token, '123 456');
  v_visit := v_r ->> 'visit_token';
  IF v_visit IS NULL OR length(v_visit) < 32 THEN RAISE EXCEPTION 'FAIL T5: no visit: %', v_r; END IF;
  IF (SELECT g.last_visit_at FROM public.client_portal_guests g WHERE g.id = v_guest) IS NULL THEN RAISE EXCEPTION 'FAIL T5: last visit not kept'; END IF;
  IF public.portal_guest_verify(v_slug, v_token, '123456') ->> 'reason' IS DISTINCT FROM 'code_expired' THEN RAISE EXCEPTION 'FAIL T5: code used twice'; END IF;
  RAISE NOTICE 'PASS T5 guest sign-in';
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);

  -- T6 ──────────────────────────────────────────────────────────────────────
  v_r := public.portal_evidence_save(v_portal, v_item, v_m1, 'v1730 site photos', 'Taken at handover.',
    jsonb_build_array(jsonb_build_object('source', 'upload', 'bucket', 'portal-evidence', 'path', 'platform/' || v_p || '/other/x.jpg', 'name', 'x.jpg')), NULL);
  IF v_r ->> 'reason' IS DISTINCT FROM 'file_invalid' THEN RAISE EXCEPTION 'FAIL T6: path outside the item folder accepted: %', v_r; END IF;
  v_r := public.portal_evidence_save(v_portal, v_item, v_m1, 'v1730 site photos', 'Taken at handover.',
    jsonb_build_array(jsonb_build_object('source', 'upload', 'bucket', 'portal-evidence', 'path', 'platform/' || v_p || '/' || v_item || '/a.jpg',
                                         'name', 'a.jpg', 'mime_type', 'image/jpeg', 'size', 1000)), NULL);
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) OR NOT COALESCE((v_r ->> 'created')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T6: save: %', v_r; END IF;
  v_file := (SELECT f.id FROM public.portal_evidence_files f WHERE f.item_id = v_item);
  PERFORM public.portal_evidence_save(v_portal, v_item2, v_m1, 'v1730 draft with no files', NULL, '[]'::jsonb, NULL);
  IF public.portal_evidence_action(v_item2, 'publish') ->> 'reason' IS DISTINCT FROM 'no_files' THEN RAISE EXCEPTION 'FAIL T6: published with no files'; END IF;
  PERFORM public.portal_evidence_save(v_portal, v_item2, v_m1, 'v1730 draft with no files', NULL,
    jsonb_build_array(jsonb_build_object('source', 'upload', 'bucket', 'portal-evidence', 'path', 'platform/' || v_p || '/' || v_item2 || '/b.pdf', 'name', 'b.pdf')), NULL);
  v_draft_file := (SELECT f.id FROM public.portal_evidence_files f WHERE f.item_id = v_item2);
  v_r := public.portal_evidence_action(v_item, 'publish');
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T6: publish: %', v_r; END IF;
  IF (public.portal_evidence_get(v_portal, v_item::TEXT) -> 'item' ->> 'status') IS DISTINCT FROM 'published' THEN RAISE EXCEPTION 'FAIL T6: not published'; END IF;
  RAISE NOTICE 'PASS T6 evidence';

  -- T7 ──────────────────────────────────────────────────────────────────────
  v_r := public.portal_guest_view(v_visit);
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T7: view: %', v_r; END IF;
  IF v_r ? 'invoices' THEN RAISE EXCEPTION 'FAIL T7: hidden invoices section shown'; END IF;
  IF COALESCE(jsonb_array_length(v_r -> 'evidence'), -1) <> 1 OR v_r -> 'evidence' -> 0 ->> 'title' IS DISTINCT FROM 'v1730 site photos' THEN
    RAISE EXCEPTION 'FAIL T7: draft evidence shown or published missing: %', v_r -> 'evidence';
  END IF;
  IF v_r -> 'manager' ->> 'name' IS NULL THEN RAISE EXCEPTION 'FAIL T7: project manager not shown'; END IF;
  RAISE NOTICE 'PASS T7 guest view';

  -- T8 ──────────────────────────────────────────────────────────────────────
  IF public.portal_send_for_signoff(v_portal, v_m2) ->> 'reason' IS DISTINCT FROM 'milestone_not_achieved' THEN RAISE EXCEPTION 'FAIL T8: planned milestone sent'; END IF;
  v_r := public.portal_send_for_signoff(v_portal, v_m1);
  IF v_r ->> 'status' IS DISTINCT FROM 'waiting' THEN RAISE EXCEPTION 'FAIL T8: send: %', v_r; END IF;
  v_so := (v_r ->> 'id')::UUID;
  IF COALESCE(jsonb_array_length((SELECT s.evidence_snapshot FROM public.portal_signoffs s WHERE s.id = v_so)), -1) <> 1 THEN RAISE EXCEPTION 'FAIL T8: evidence snapshot'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.background_job_queue q WHERE q.dedupe_key = 'portal-signoff:' || v_so::TEXT || ':' || v_guest::TEXT) THEN
    RAISE EXCEPTION 'FAIL T8: guest not emailed';
  END IF;
  IF EXISTS (SELECT 1 FROM public.background_job_queue q WHERE q.dedupe_key = 'portal-signoff:' || v_so::TEXT || ':' || v_guest2::TEXT) THEN
    RAISE EXCEPTION 'FAIL T8: revoked guest emailed';
  END IF;
  IF public.portal_send_for_signoff(v_portal, v_m1) ->> 'reason' IS DISTINCT FROM 'already_waiting' THEN RAISE EXCEPTION 'FAIL T8: sent twice'; END IF;
  -- The project may already have milestones: find the test milestone by id, not by position.
  IF (SELECT m -> 'signoff' ->> 'status' FROM jsonb_array_elements(public.portal_guest_view(v_visit) -> 'milestones') m
       WHERE m ->> 'id' = v_m1::TEXT) IS DISTINCT FROM 'waiting' THEN
    RAISE EXCEPTION 'FAIL T8: guest does not see the request';
  END IF;
  RAISE NOTICE 'PASS T8 sent for sign-off';

  -- T13 (before the decision: the sign-off must still be waiting) ───────────
  UPDATE public.portal_signoffs SET sent_at = NOW() - INTERVAL '14 days' WHERE id = v_so;
  PERFORM public.run_portal_reminders('{}'::jsonb);
  v_q := (SELECT count(*) FROM public.background_job_queue q WHERE q.dedupe_key = 'portal-reminder:' || v_so::TEXT || ':' || v_guest::TEXT);
  IF v_q <> 1 THEN RAISE EXCEPTION 'FAIL T13: reminder not queued (%)', v_q; END IF;
  PERFORM public.run_portal_reminders('{}'::jsonb);
  IF (SELECT count(*) FROM public.background_job_queue q WHERE q.dedupe_key LIKE 'portal-reminder:' || v_so::TEXT || ':%') <> 1 THEN
    RAISE EXCEPTION 'FAIL T13: reminded twice';
  END IF;
  RAISE NOTICE 'PASS T13 reminder once';

  -- T9 ──────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'anon')::TEXT, true);
  IF public.portal_guest_decide(v_visit, v_so, 'reject', '  ') ->> 'reason' IS DISTINCT FROM 'comment_required' THEN RAISE EXCEPTION 'FAIL T9: no comment accepted'; END IF;
  v_r := public.portal_guest_decide(v_visit, v_so, 'reject', 'The handover photos do not show the north wall.');
  IF v_r ->> 'status' IS DISTINCT FROM 'rejected' THEN RAISE EXCEPTION 'FAIL T9: reject: %', v_r; END IF;
  IF (SELECT m.status FROM public.milestones m WHERE m.id = v_m1) IS DISTINCT FROM 'planned' OR (SELECT m.actual_date FROM public.milestones m WHERE m.id = v_m1) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL T9: milestone not reopened';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = v_me AND n.notification_category = 'client_portal' AND n.related_entity_id = v_m1) THEN
    RAISE EXCEPTION 'FAIL T9: project manager not told in-app';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.background_job_queue q WHERE q.dedupe_key = 'portal-decision:' || v_so::TEXT || ':' || v_me::TEXT) THEN
    RAISE EXCEPTION 'FAIL T9: project manager not emailed';
  END IF;
  IF public.portal_guest_decide(v_visit, v_so, 'accept', 'Changed my mind.') ->> 'reason' IS DISTINCT FROM 'already_decided' THEN RAISE EXCEPTION 'FAIL T9: second decision accepted'; END IF;
  RAISE NOTICE 'PASS T9 guest decision';

  -- T10 ─────────────────────────────────────────────────────────────────────
  IF NOT COALESCE((public.portal_guest_file_location(v_visit, 'evidence', v_file) ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T10: published file refused'; END IF;
  IF COALESCE((public.portal_guest_file_location(v_visit, 'evidence', v_draft_file) ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T10: draft file given'; END IF;
  RAISE NOTICE 'PASS T10 file location';
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);

  -- T11 ─────────────────────────────────────────────────────────────────────
  v_risk := (SELECT r.id FROM public.risks r WHERE r.project_id = v_p AND NOT COALESCE(r.is_deleted, FALSE) ORDER BY r.created_at LIMIT 1);
  IF v_risk IS NULL THEN
    RAISE NOTICE 'SKIP T11 (project has no risk)';
  ELSE
    IF public.portal_share_item(v_portal, 'risk', v_risk, ' ') ->> 'reason' IS DISTINCT FROM 'summary_required' THEN RAISE EXCEPTION 'FAIL T11: empty summary accepted'; END IF;
    PERFORM public.portal_share_item(v_portal, 'risk', v_risk, 'Weather may delay the roof by a week.');
    v_r := public.portal_guest_view(v_visit) -> 'risks_issues';
    IF COALESCE(jsonb_array_length(v_r), -1) <> 1 OR v_r -> 0 ->> 'summary' IS DISTINCT FROM 'Weather may delay the roof by a week.' THEN RAISE EXCEPTION 'FAIL T11: guest view: %', v_r; END IF;
    RAISE NOTICE 'PASS T11 shared risk';
  END IF;

  -- T12 ─────────────────────────────────────────────────────────────────────
  IF public.portal_publish_report(v_portal, 'file', NULL, 'Monthly report',
       jsonb_build_object('bucket', 'portal-evidence', 'path', 'platform/' || v_p || '/' || v_item || '/r.pdf', 'name', 'r.pdf')) ->> 'reason' IS DISTINCT FROM 'file_invalid' THEN
    RAISE EXCEPTION 'FAIL T12: report outside the reports folder accepted';
  END IF;
  v_r := public.portal_publish_report(v_portal, 'file', NULL, 'v1730 monthly report',
         jsonb_build_object('bucket', 'portal-evidence', 'path', 'platform/' || v_p || '/reports/r.pdf', 'name', 'r.pdf'));
  v_report := (v_r ->> 'id')::UUID;
  IF v_report IS NULL THEN RAISE EXCEPTION 'FAIL T12: publish: %', v_r; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.background_job_queue q WHERE q.dedupe_key = 'portal-report:' || v_report::TEXT || ':' || v_guest::TEXT) THEN
    RAISE EXCEPTION 'FAIL T12: guest not emailed';
  END IF;
  IF COALESCE(jsonb_array_length(public.portal_guest_view(v_visit) -> 'reports'), -1) <> 1 THEN RAISE EXCEPTION 'FAIL T12: guest does not see the report'; END IF;
  PERFORM public.portal_unpublish_report(v_report);
  IF COALESCE(jsonb_array_length(public.portal_guest_view(v_visit) -> 'reports'), -1) <> 0 THEN RAISE EXCEPTION 'FAIL T12: removed report still shown'; END IF;
  RAISE NOTICE 'PASS T12 reports';

  -- T15 ─────────────────────────────────────────────────────────────────────
  v_other := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
               WHERE a.id <> v_acc AND u.auth_user_id IS NOT NULL AND u.auth_user_id <> v_auth
               ORDER BY a.created_at LIMIT 1);
  IF v_other IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::TEXT, true);
    -- Only a reader with no way to the project counts as "another organisation".
    IF v_p IN (SELECT public.auth_user_accessible_project_ids()) THEN v_other := NULL; END IF;
  END IF;
  IF v_other IS NULL THEN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
    RAISE NOTICE 'SKIP T15 (no second organisation outside the project)';
  ELSE
    IF public.portal_team_state(v_portal) ->> 'reason' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'FAIL T15: another organisation sees the portal'; END IF;
    IF public.portal_evidence_get(v_portal, v_item::TEXT) ->> 'reason' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'FAIL T15: another organisation reads evidence'; END IF;
    IF public.portal_milestone_signoff(v_m1) -> 'signoff' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'FAIL T15: badge leaks'; END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
    RAISE NOTICE 'PASS T15 other organisation';
  END IF;

  -- T16 ─────────────────────────────────────────────────────────────────────
  v_r := public.portal_settings_set(jsonb_build_object('max_guests', 1000));
  IF v_r ->> 'reason' IS DISTINCT FROM 'max_guests_out_of_range' THEN RAISE EXCEPTION 'FAIL T16: above the maximum accepted: %', v_r; END IF;
  PERFORM public.portal_settings_set(jsonb_build_object('visit_hours', 2));
  IF (public.portal_settings_get() -> 'organisation' ->> 'visit_hours')::INTEGER IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'FAIL T16: organisation value not kept'; END IF;
  PERFORM public.portal_settings_set(NULL);
  IF public.portal_settings_get() -> 'organisation' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'FAIL T16: reset'; END IF;
  RAISE NOTICE 'PASS T16 settings';

  -- T17 ─────────────────────────────────────────────────────────────────────
  v_n := (SELECT count(*) FROM public.portal_activity a WHERE a.portal_id = v_portal AND a.kind IN ('sign_in', 'decision', 'file'));
  IF v_n < 3 THEN RAISE EXCEPTION 'FAIL T17: activity not logged (%)', v_n; END IF;
  IF COALESCE(jsonb_array_length(public.portal_activity_list(v_portal) -> 'activity'), 0) < 3 THEN RAISE EXCEPTION 'FAIL T17: activity list'; END IF;
  PERFORM public.run_portal_activity_cleanup('{}'::jsonb);
  IF (SELECT count(*) FROM public.portal_activity a WHERE a.portal_id = v_portal) < 3 THEN RAISE EXCEPTION 'FAIL T17: recent activity removed'; END IF;
  RAISE NOTICE 'PASS T17 activity';

  -- T18 ─────────────────────────────────────────────────────────────────────
  v_r := public.portal_milestone_signoff(v_m1) -> 'signoff';
  IF v_r ->> 'status' IS DISTINCT FROM 'rejected' OR v_r ->> 'label' IS DISTINCT FROM 'Client rejected' THEN RAISE EXCEPTION 'FAIL T18: badge: %', v_r; END IF;
  RAISE NOTICE 'PASS T18 milestone badge';

  -- T14 ─────────────────────────────────────────────────────────────────────
  PERFORM public.portal_revoke_guest(v_guest);
  IF public.portal_guest_view(v_visit) ->> 'reason' IS DISTINCT FROM 'visit_ended' THEN RAISE EXCEPTION 'FAIL T14: revoked guest still in'; END IF;
  RAISE NOTICE 'PASS T14 revoke';

  -- T19 ─────────────────────────────────────────────────────────────────────
  v_pp := (SELECT pp.id FROM sim.practice_projects pp WHERE NOT COALESCE(pp.is_deleted, FALSE) ORDER BY pp.created_at LIMIT 1);
  IF v_pp IS NULL THEN
    RAISE NOTICE 'SKIP T19 (no practice project)';
  ELSE
    v_sim_auth := (SELECT pp.user_id FROM sim.practice_projects pp WHERE pp.id = v_pp);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_sim_auth, 'role', 'authenticated')::TEXT, true);
    INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
    SELECT 'portal_evidence', public.ma_project_account('sim', v_pp), TRUE, 'v1730 test'
     WHERE public.ma_project_account('sim', v_pp) IS NOT NULL
    ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = TRUE;
    INSERT INTO sim.client_portal_configs (id, practice_project_id, portal_name, portal_slug, created_by)
    VALUES (v_sportal, v_pp, 'v1730 practice portal', v_slug || '-sim', v_sim_auth);
    INSERT INTO sim.milestones (id, project_id, milestone_name, target_date, status, sequence_order)
    VALUES (v_sm1, v_pp, 'v1730 practice design signed', CURRENT_DATE, 'planned', 9001),
           (v_sm2, v_pp, 'v1730 practice build done', CURRENT_DATE, 'achieved', 9002);
    v_q := (SELECT count(*) FROM public.background_job_queue q WHERE q.job_code = 'portal.email');
    v_r := sim.portal_send_for_signoff(v_sportal, v_sm1);
    IF v_r ->> 'reason' = 'module_off' THEN
      RAISE NOTICE 'SKIP T19 (module not available to the practice user)';
    ELSE
      IF v_r ->> 'status' IS DISTINCT FROM 'rejected' OR COALESCE(v_r ->> 'comment', '') NOT LIKE '%not complete%' THEN RAISE EXCEPTION 'FAIL T19: planned milestone: %', v_r; END IF;
      PERFORM sim.portal_evidence_save(v_sportal, v_sitem, v_sm2, 'v1730 practice photo', NULL,
        jsonb_build_array(jsonb_build_object('source', 'upload', 'bucket', 'portal-evidence', 'path', 'simulator/' || v_pp || '/' || v_sitem || '/p.jpg', 'name', 'p.jpg')), NULL);
      PERFORM sim.portal_evidence_action(v_sitem, 'publish');
      v_r := sim.portal_send_for_signoff(v_sportal, v_sm2);
      IF v_r ->> 'status' IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'FAIL T19: achieved milestone with evidence: %', v_r; END IF;
      IF (SELECT count(*) FROM public.background_job_queue q WHERE q.job_code = 'portal.email') <> v_q THEN RAISE EXCEPTION 'FAIL T19: the Simulator sent an email'; END IF;
      IF NOT COALESCE((sim.portal_preview(v_sportal) ->> 'preview')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T19: preview'; END IF;
      RAISE NOTICE 'PASS T19 Simulator practice client';
    END IF;
  END IF;

  RAISE NOTICE 'v1730: all tests finished';
END $$;

ROLLBACK;
