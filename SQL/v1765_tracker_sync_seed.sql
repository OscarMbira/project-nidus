-- =============================================================================
-- v1765 — v1375 Tracker sync — demo data (rule 18.2)
--   Platform: the v1584 sample organisation (project SEED334-PRJ-08) gets one Jira Cloud connection in the
--   "Not connected yet" state, so Integrations & Security › Tracker sync shows a card with Sign in. No token is
--   stored and nothing is contacted until someone signs in.
--   Simulator: the first practice project's learner gets the practice tracker (sim.ts_ensure_practice), the project
--   is linked to it, up to six tasks are sent, and two cards are moved (one In progress, one Done) — so the practice
--   board, the plan and the Sync log show something straight away. This runs the real page functions as the learner,
--   so every rule (leaf tasks only, status map, actual dates) applies exactly as in use.
--   References are left blank so the Admin ID Generation trigger assigns them (rule 16.2).
--   Fixed id a1375000-…; idempotent. Skips quietly when the sample data is missing or the module is off.
--   Run after v1760–v1764.
-- =============================================================================

-- ── Platform ─────────────────────────────────────────────────────────────────
DO $do$
DECLARE
  v_account UUID;
  v_conn    UUID := 'a1375000-0000-4000-8000-000000000001';
BEGIN
  v_account := (SELECT p.account_id FROM public.projects p
                 WHERE p.project_code = 'SEED334-PRJ-08' AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1);
  IF v_account IS NULL THEN
    RAISE NOTICE 'SKIP v1765 platform — project SEED334-PRJ-08 was not found';
    RETURN;
  END IF;

  INSERT INTO public.tracker_connections (id, scope_id, connection_reference, name, provider, status)
  SELECT v_conn, v_account, '', 'Example delivery Jira', 'jira_cloud', 'pending'
   WHERE NOT EXISTS (SELECT 1 FROM public.tracker_connections c WHERE c.scope_id = v_account AND c.status <> 'removed'
                       AND lower(btrim(c.name)) = 'example delivery jira')
  ON CONFLICT (id) DO NOTHING;

  RAISE NOTICE 'v1765 platform sample tracker connection is in place (sign in to finish connecting)';
END $do$;

-- ── Simulator ────────────────────────────────────────────────────────────────
DO $do$
DECLARE
  v_project UUID;
  v_user    UUID;
  v_conn    UUID;
  v_answer  JSONB;
  v_tasks   UUID[];
  v_item    UUID;
BEGIN
  v_project := (SELECT pp.id FROM sim.practice_projects pp ORDER BY pp.created_at LIMIT 1);
  v_user := (SELECT pp.user_id FROM sim.practice_projects pp WHERE pp.id = v_project);
  IF v_project IS NULL OR v_user IS NULL THEN
    RAISE NOTICE 'SKIP v1765 simulator — no practice project';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM sim.tracker_project_links l WHERE l.project_id = v_project) THEN
    RAISE NOTICE 'SKIP v1765 simulator — the practice project is already linked';
    RETURN;
  END IF;

  -- Act as the learner for the rest of this block (transaction-local).
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::TEXT, true);
  v_conn := sim.ts_ensure_practice(v_user);

  v_answer := sim.ts_link_project(v_project, v_conn, 'practice', 'Task', NULL, TRUE);
  IF NOT COALESCE((v_answer ->> 'ok')::BOOLEAN, FALSE) THEN
    RAISE NOTICE 'SKIP v1765 simulator — link refused: %', v_answer ->> 'reason';
    RETURN;
  END IF;

  v_answer := sim.ts_send_candidates(v_project);
  v_tasks := ARRAY(SELECT (t ->> 'id')::UUID
                     FROM jsonb_array_elements(COALESCE(v_answer -> 'tasks', '[]'::jsonb)) t
                    WHERE t ->> 'not_sendable' IS NULL AND t ->> 'link_state' IS NULL
                    LIMIT 6);
  IF cardinality(v_tasks) = 0 THEN
    RAISE NOTICE 'v1765 simulator — linked; the practice project has no tasks to send';
    RETURN;
  END IF;
  v_answer := sim.ts_send_tasks(v_project, v_tasks);
  RAISE NOTICE 'v1765 simulator — sent % task(s)', v_answer ->> 'sent';

  -- Move two cards so progress comes back to the plan.
  v_item := (SELECT i.id FROM sim.tracker_practice_items i WHERE i.project_id = v_project AND NOT i.is_deleted ORDER BY i.item_no LIMIT 1);
  IF v_item IS NOT NULL THEN PERFORM sim.ts_practice_change(v_item, jsonb_build_object('column', 'done')); END IF;
  v_item := (SELECT i.id FROM sim.tracker_practice_items i WHERE i.project_id = v_project AND NOT i.is_deleted ORDER BY i.item_no OFFSET 1 LIMIT 1);
  IF v_item IS NOT NULL THEN PERFORM sim.ts_practice_change(v_item, jsonb_build_object('column', 'doing')); END IF;

  RAISE NOTICE 'v1765 simulator practice tracker is in place';
END $do$;

SELECT count(*) AS platform_connections FROM public.tracker_connections WHERE id = 'a1375000-0000-4000-8000-000000000001';
SELECT count(*) AS practice_links FROM sim.tracker_project_links;
SELECT count(*) AS practice_cards FROM sim.tracker_practice_items WHERE NOT is_deleted;

DO $$ BEGIN RAISE NOTICE 'v1765_tracker_sync_seed.sql completed'; END $$;
