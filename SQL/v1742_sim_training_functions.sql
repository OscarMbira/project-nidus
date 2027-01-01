-- =============================================================================
-- v1742 — v1373 Simulator for training buyers (module 8 of v1363): functions
-- Plan: projectplan/v1373_simulator_training_buyers_plan.md · Requires v1741, v1684 (module access), v1726 (pe_fail),
--       v1718 (ma_user), v1286 (AI Assessor), v742 (team seats).
--
-- Every client function is sim.tb_* (SECURITY DEFINER, row security off) and answers { ok: false, reason } instead
-- of raising. Who may do what:
--   team owner          everything on the team: name, instructors, seats, cohorts, assignments, certificates, payments
--   instructor          the cohorts they teach: cohorts, assignments, learners' results, confirm / revoke certificates
--   learner (seat)      their own assignments, competence and certificates
--   anyone (no sign-in) sim.tb_verify_certificate(number)
-- A learner's work is visible to the team only between the seat's claimed_at and revoked_at / team end (T4, T14).
-- The module switch is Admin's 'module.sim_training_buyers' flag (a buyer may hold no plan, so plan keys are not used).
-- Idempotent.
-- =============================================================================

-- ═════════════════════════════════════════════════════════════════════════════
-- Part A — internal helpers (no client grant)
-- ═════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION sim.tb_on()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$ SELECT public.module_flag_enabled('sim_training_buyers'); $$;

CREATE OR REPLACE FUNCTION sim.tb_settings()
RETURNS sim.training_settings
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$ SELECT s FROM sim.training_settings s WHERE s.team_id IS NULL LIMIT 1; $$;

-- 'owner' | 'instructor' | NULL for the signed-in person on a team.
CREATE OR REPLACE FUNCTION sim.tb_role(p_team UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN NULL
    WHEN EXISTS (SELECT 1 FROM sim.team_subscriptions t WHERE t.id = p_team AND t.owner_user_id = auth.uid()) THEN 'owner'
    WHEN EXISTS (SELECT 1 FROM sim.training_instructors i WHERE i.team_id = p_team AND i.user_id = auth.uid() AND i.status = 'active') THEN 'instructor'
  END;
$$;

-- Team can take new work (invites, cohorts, assignments): active and not past its end date.
CREATE OR REPLACE FUNCTION sim.tb_team_writable(p_team UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
  SELECT EXISTS (SELECT 1 FROM sim.team_subscriptions t
                  WHERE t.id = p_team AND t.status = 'active' AND (t.expires_at IS NULL OR t.expires_at > NOW()));
$$;

-- Team can still be read: not ended, or ended and inside its history period.
CREATE OR REPLACE FUNCTION sim.tb_team_readable(p_team UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
  SELECT EXISTS (SELECT 1 FROM sim.team_subscriptions t
                  WHERE t.id = p_team AND (t.status IN ('active', 'grace', 'past_due')
                                           OR (t.status = 'ended' AND COALESCE(t.history_until, NOW()) >= NOW())));
$$;

-- Cohorts the signed-in person may see on a team: all for the owner, the ones they teach for an instructor.
CREATE OR REPLACE FUNCTION sim.tb_my_cohort_ids(p_team UUID)
RETURNS SETOF UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
  SELECT c.id FROM sim.training_cohorts c
   WHERE c.team_id = p_team AND NOT c.is_deleted
     AND (sim.tb_role(p_team) = 'owner'
          OR EXISTS (SELECT 1 FROM sim.training_cohort_instructors ci
                       JOIN sim.training_instructors i ON i.id = ci.instructor_id
                      WHERE ci.cohort_id = c.id AND i.user_id = auth.uid() AND i.status = 'active'));
$$;

-- Seats the signed-in person may see: all for the owner, seats in the cohorts they teach for an instructor.
CREATE OR REPLACE FUNCTION sim.tb_my_seat_ids(p_team UUID)
RETURNS SETOF UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
  SELECT s.id FROM sim.team_subscription_seats s
   WHERE s.team_subscription_id = p_team
     AND (sim.tb_role(p_team) = 'owner'
          OR EXISTS (SELECT 1 FROM sim.training_cohort_members m
                      WHERE m.seat_id = s.id AND m.cohort_id IN (SELECT sim.tb_my_cohort_ids(p_team))));
$$;

-- Is a moment inside one of the learner's seat windows on the team (T4, T14)?
CREATE OR REPLACE FUNCTION sim.tb_in_window(p_team UUID, p_user UUID, p_at TIMESTAMPTZ)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
  SELECT p_at IS NOT NULL AND EXISTS (
    SELECT 1 FROM sim.team_subscription_seats s
      JOIN sim.team_subscriptions t ON t.id = s.team_subscription_id
     WHERE s.team_subscription_id = p_team AND s.user_id = p_user AND s.claimed_at IS NOT NULL
       AND p_at >= s.claimed_at
       AND p_at <= COALESCE(s.revoked_at, t.ended_at, 'infinity'::timestamptz));
$$;

-- Display name of a person (auth id): profile name, else the name on their seat, else their email.
CREATE OR REPLACE FUNCTION sim.tb_name(p_auth UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim, auth SET row_security = off
AS $$
  SELECT COALESCE(
    (SELECT NULLIF(btrim(u.full_name), '') FROM public.users u WHERE u.auth_user_id = p_auth LIMIT 1),
    (SELECT NULLIF(btrim(s.invited_name), '') FROM sim.team_subscription_seats s WHERE s.user_id = p_auth AND s.invited_name IS NOT NULL ORDER BY s.claimed_at DESC NULLS LAST LIMIT 1),
    (SELECT NULLIF(btrim(i.display_name), '') FROM sim.training_instructors i WHERE i.user_id = p_auth AND i.display_name IS NOT NULL LIMIT 1),
    (SELECT au.email::TEXT FROM auth.users au WHERE au.id = p_auth));
$$;

CREATE OR REPLACE FUNCTION sim.tb_email(p_auth UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = auth, public SET row_security = off
AS $$ SELECT lower(NULLIF(btrim(au.email::TEXT), '')) FROM auth.users au WHERE au.id = p_auth; $$;

CREATE OR REPLACE FUNCTION sim.tb_email_ok(p TEXT)
RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE
AS $$ SELECT p IS NOT NULL AND char_length(p) <= 254 AND p ~ '^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$'; $$;

-- Score of a finished run in percent (AI Assessor blend where the scenario counts it, v1286).
CREATE OR REPLACE FUNCTION sim.tb_run_score(p_run UUID)
RETURNS NUMERIC
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$ SELECT NULLIF(sim.ai_run_score(p_run) ->> 'score', '')::NUMERIC; $$;

-- In-app notice (when the person has a profile) + email through the sim_training.email job (v1743).
-- Wording from public.background_job_messages; p_path is a Simulator address ('/simulator/...').
CREATE OR REPLACE FUNCTION sim.tb_notify(p_auth UUID, p_message_key TEXT, p_vars JSONB, p_path TEXT, p_email BOOLEAN, p_dedupe TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_msg   public.background_job_messages;
  v_title TEXT;
  v_body  TEXT;
  v_user  UUID;
  v_email TEXT;
BEGIN
  IF p_auth IS NULL THEN RETURN; END IF;
  v_msg := (SELECT m FROM public.background_job_messages m WHERE m.message_key = p_message_key);
  IF v_msg.message_key IS NULL THEN RETURN; END IF;
  v_title := public.bj_render(v_msg.title, p_vars);
  v_body := public.bj_render(v_msg.body, p_vars);
  v_user := public.ma_user(p_auth);
  IF v_user IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, notification_type, notification_category, title, message,
                                      related_entity_type, delivery_method, action_url, action_label, notification_data)
    VALUES (v_user, 'info', 'sim_training', left(v_title, 200), v_body, 'sim_training', 'in_app', p_path, 'Open',
            jsonb_build_object('schema', 'sim', 'message_key', p_message_key, 'source', 'sim_training'));
  END IF;
  IF p_email THEN
    v_email := sim.tb_email(p_auth);
    IF v_email IS NOT NULL THEN
      PERFORM sim.tb_email_to(v_email, v_title, v_body, p_path, p_dedupe);
    END IF;
  END IF;
END;
$$;

-- Email to an address (also people with no account yet: invites).
CREATE OR REPLACE FUNCTION sim.tb_email_to(p_email TEXT, p_subject TEXT, p_body TEXT, p_path TEXT, p_dedupe TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF NOT sim.tb_email_ok(lower(btrim(p_email))) THEN RETURN; END IF;
  PERFORM public.enqueue_background_job('sim_training.email',
    jsonb_strip_nulls(jsonb_build_object('to', lower(btrim(p_email)), 'subject', left(p_subject, 300), 'body', p_body, 'path', p_path)),
    NULL, CASE WHEN p_dedupe IS NOT NULL THEN 'tb:' || p_dedupe END, NULL);
END;
$$;

-- Message text with variables, for an email to someone without an account.
CREATE OR REPLACE FUNCTION sim.tb_message(p_message_key TEXT, p_vars JSONB)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT jsonb_build_object('title', public.bj_render(m.title, p_vars), 'body', public.bj_render(m.body, p_vars))
    FROM public.background_job_messages m WHERE m.message_key = p_message_key;
$$;

-- ── Competence (T6, T6a) ─────────────────────────────────────────────────────
-- Level per competency of a role from the AI Assessor levels (1–4) of rubric criteria mapped to that competency
-- (scenario_rubrics.competency_key), over the person's latest three run-end assessments that rate it, between p_from
-- and p_to. "Competent overall": every rated competency at Competent or above. When no criterion is rated at all,
-- the best finished run score decides (score_fallback_pct). One rule for the instructor view, the learner view,
-- certificates and verification.
CREATE OR REPLACE FUNCTION sim.tb_competence(p_user UUID, p_role TEXT, p_from TIMESTAMPTZ DEFAULT NULL, p_to TIMESTAMPTZ DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_set   sim.training_settings := sim.tb_settings();
  v_from  TIMESTAMPTZ := COALESCE(p_from, '-infinity'::timestamptz);
  v_to    TIMESTAMPTZ := COALESCE(p_to, 'infinity'::timestamptz);
  v_items JSONB;
  v_rated INTEGER;
  v_below INTEGER;
  v_best  NUMERIC;
BEGIN
  WITH ratings AS (
    SELECT rb.competency_key, (c ->> 'level')::NUMERIC AS lvl, a.created_at,
           row_number() OVER (PARTITION BY rb.competency_key ORDER BY a.created_at DESC) AS rn
      FROM sim.ai_assessments a
      JOIN sim.simulation_runs r ON r.id = a.run_id AND r.status = 'completed'
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(a.criteria) = 'array' THEN a.criteria ELSE '[]'::jsonb END) c
      JOIN sim.scenario_rubrics rb ON rb.scenario_id = a.scenario_id AND rb.criterion_key = c ->> 'criterion_key'
                                  AND rb.competency_key IS NOT NULL
     WHERE a.user_id = p_user AND a.assessment_point = 'run_end'
       AND a.created_at BETWEEN v_from AND v_to
       AND (c ->> 'level') ~ '^[0-9]+(\.[0-9]+)?$'
  ), agg AS (
    SELECT competency_key, ROUND(AVG(lvl), 1) AS avg_level, COUNT(*) AS n, MAX(created_at) AS last_at
      FROM ratings WHERE rn <= 3 GROUP BY competency_key
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'key', rc.competency_key, 'label', rc.competency_label, 'level_avg', g.avg_level, 'ratings', COALESCE(g.n, 0),
           'last_at', g.last_at,
           'level', CASE WHEN g.avg_level IS NULL THEN 'not_rated'
                         WHEN g.avg_level >= v_set.level_advanced THEN 'advanced'
                         WHEN g.avg_level >= v_set.level_competent THEN 'competent'
                         WHEN g.avg_level >= v_set.level_developing THEN 'developing'
                         ELSE 'beginning' END)
           ORDER BY rc.sort_order, rc.competency_label), '[]'::jsonb),
         COUNT(g.avg_level), COUNT(*) FILTER (WHERE g.avg_level < v_set.level_competent)
    INTO v_items, v_rated, v_below
    FROM sim.role_competencies rc
    LEFT JOIN agg g ON g.competency_key = rc.competency_key
   WHERE rc.role_id = p_role AND rc.is_active;

  v_best := (SELECT MAX(sim.tb_run_score(r.id)) FROM sim.simulation_runs r
              WHERE r.user_id = p_user AND r.status = 'completed' AND r.completed_at BETWEEN v_from AND v_to);

  RETURN jsonb_build_object(
    'role', p_role,
    'method', CASE WHEN v_rated > 0 THEN 'assessor' WHEN v_best IS NOT NULL THEN 'score' ELSE 'none' END,
    'competent', CASE WHEN v_rated > 0 THEN v_below = 0
                      WHEN v_best IS NOT NULL THEN v_best >= v_set.score_fallback_pct
                      ELSE FALSE END,
    'best_score', v_best,
    'score_fallback_pct', v_set.score_fallback_pct,
    'competencies', v_items);
END;
$$;

-- ── Assignment done? (T5) ────────────────────────────────────────────────────
-- path: every module of the learning path completed. scenario: a finished run of the scenario, after the
-- assignment was set, scoring at least its pass mark (else the system fallback).
CREATE OR REPLACE FUNCTION sim.tb_assignment_done(p_assignment UUID, p_user UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_a     sim.training_assignments;
  v_total INTEGER;
  v_done  INTEGER;
  v_at    TIMESTAMPTZ;
  v_best  NUMERIC;
BEGIN
  v_a := (SELECT a FROM sim.training_assignments a WHERE a.id = p_assignment);
  IF v_a.id IS NULL OR p_user IS NULL THEN RETURN jsonb_build_object('done', FALSE); END IF;
  IF v_a.kind = 'path' THEN
    v_total := (SELECT jsonb_array_length(COALESCE(p.modules, '[]'::jsonb)) FROM sim.learning_paths p WHERE p.id = v_a.path_id);
    SELECT COUNT(DISTINCT lp.module_id), MAX(lp.completed_at) INTO v_done, v_at
      FROM sim.learning_path_progress lp
     WHERE lp.user_id = p_user AND lp.path_id = v_a.path_id AND lp.status = 'completed';
    RETURN jsonb_build_object('done', COALESCE(v_total, 0) > 0 AND v_done >= v_total, 'progress', v_done, 'total', COALESCE(v_total, 0),
                              'done_at', CASE WHEN COALESCE(v_total, 0) > 0 AND v_done >= v_total THEN v_at END);
  END IF;
  SELECT MAX(sim.tb_run_score(r.id)), MIN(r.completed_at) FILTER (WHERE sim.tb_run_score(r.id) >= COALESCE(v_a.pass_mark, (sim.tb_settings()).score_fallback_pct))
    INTO v_best, v_at
    FROM sim.simulation_runs r
   WHERE r.user_id = p_user AND r.scenario_id = v_a.scenario_id AND r.status = 'completed' AND r.completed_at >= v_a.created_at;
  RETURN jsonb_build_object('done', v_at IS NOT NULL, 'best_score', v_best, 'done_at', v_at,
                            'pass_mark', COALESCE(v_a.pass_mark, (sim.tb_settings()).score_fallback_pct));
END;
$$;

-- Status word for a learner and an assignment: done | overdue | due_soon | open.
CREATE OR REPLACE FUNCTION sim.tb_assignment_state(p_assignment UUID, p_user UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
  SELECT d || jsonb_build_object('status',
           CASE WHEN (d ->> 'done')::BOOLEAN THEN 'done'
                WHEN a.due_date IS NOT NULL AND a.due_date < CURRENT_DATE THEN 'overdue'
                WHEN a.due_date IS NOT NULL AND a.due_date <= CURRENT_DATE + (sim.tb_settings()).remind_days_before THEN 'due_soon'
                ELSE 'open' END)
    FROM sim.training_assignments a
    CROSS JOIN LATERAL (SELECT sim.tb_assignment_done(a.id, p_user) AS d) x
   WHERE a.id = p_assignment;
$$;

-- Assignment row for the client.
CREATE OR REPLACE FUNCTION sim.tb_assignment_json(p_a sim.training_assignments)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
  SELECT jsonb_build_object(
    'id', p_a.id, 'reference', NULLIF(p_a.assignment_reference, ''), 'cohort_id', p_a.cohort_id,
    'cohort_name', (SELECT c.name FROM sim.training_cohorts c WHERE c.id = p_a.cohort_id),
    'cohort_reference', (SELECT NULLIF(c.cohort_reference, '') FROM sim.training_cohorts c WHERE c.id = p_a.cohort_id),
    'title', p_a.title, 'instructions', p_a.instructions, 'kind', p_a.kind,
    'path_id', p_a.path_id, 'path_title', (SELECT p.title FROM sim.learning_paths p WHERE p.id = p_a.path_id),
    'scenario_id', p_a.scenario_id, 'scenario_name', (SELECT s.name FROM sim.scenarios s WHERE s.id = p_a.scenario_id),
    'role_id', p_a.role_id, 'due_date', p_a.due_date, 'pass_mark', p_a.pass_mark,
    'created_at', p_a.created_at, 'updated_at', p_a.updated_at,
    'created_by_name', sim.tb_name(p_a.created_by), 'updated_by_name', sim.tb_name(p_a.updated_by));
$$;

-- ── Certificates (T7, T12) ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION sim.tb_new_certificate_number(p_template TEXT)
RETURNS TEXT
LANGUAGE sql VOLATILE
AS $$
  SELECT 'SIM-' || upper(left(regexp_replace(COALESCE(p_template, 'CERT'), '[^A-Za-z0-9]', '', 'g'), 16)) || '-'
         || to_char(NOW() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' || upper(left(replace(gen_random_uuid()::TEXT, '-', ''), 8));
$$;

-- Issue one certificate (server only). Returns the new id.
CREATE OR REPLACE FUNCTION sim.tb_issue_certificate(p_user UUID, p_template sim.certificate_templates, p_team UUID,
                                                    p_levels JSONB, p_score NUMERIC, p_extra JSONB)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_id     UUID;
  v_number TEXT := sim.tb_new_certificate_number(p_template.template_code);
BEGIN
  INSERT INTO sim.certificates (user_id, certificate_type, certificate_name, issue_date, certificate_number, verification_code,
                                score, metadata, is_verified, verification_date, status, competency_levels, team_id, template_code)
  VALUES (p_user, COALESCE(p_template.certificate_type, 'role_mastery'), p_template.certificate_name, NOW(), v_number,
          replace(gen_random_uuid()::TEXT, '-', '') || replace(gen_random_uuid()::TEXT, '-', ''),
          ROUND(p_score)::INTEGER,
          jsonb_build_object('template_code', p_template.template_code, 'role_id', p_template.role_id, 'issued_by', 'server') || COALESCE(p_extra, '{}'::jsonb),
          TRUE, NOW(), 'valid', COALESCE(p_levels, '[]'::jsonb), p_team, p_template.template_code)
  RETURNING id INTO v_id;
  PERFORM sim.tb_notify(p_user, 'sim_training_certificate_issued',
                        jsonb_build_object('certificate', p_template.certificate_name, 'number', v_number),
                        '/simulator/exams/certificates', TRUE, 'cert:' || v_id::TEXT);
  RETURN v_id;
END;
$$;

-- Apply the certificate rules for one learner (called by the sim_training.certificate_check job, v1743).
--   role templates: first learning path of the role 100% + required modules, then either the template's scenario
--     pass mark (criteria.scenario_template) or "competent overall" for the role (tb_competence);
--   collaborative template ('pmo_collaborative_practice'): a finished session the learner joined with a
--     coordination score at or above the template's minimum — one certificate per session.
-- When the learner holds a seat in a cohort that requires confirmation, a waiting request is made instead (T7).
-- Returns { issued, requested }.
CREATE OR REPLACE FUNCTION sim.tb_certificate_check(p_user UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_t        sim.certificate_templates;
  v_path     sim.learning_paths;
  v_total    INTEGER;
  v_done     INTEGER;
  v_req      JSONB;
  v_ok       BOOLEAN;
  v_comp     JSONB;
  v_score    NUMERIC;
  v_team     UUID;
  v_cohort   UUID;
  v_last     TIMESTAMPTZ;
  v_issued   INTEGER := 0;
  v_requested INTEGER := 0;
  v_min      NUMERIC;
  r          RECORD;
BEGIN
  IF p_user IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users au WHERE au.id = p_user) THEN
    RETURN jsonb_build_object('issued', 0, 'requested', 0);
  END IF;

  -- Team context: the learner's claimed seat on a team that is not ended.
  v_team := (SELECT s.team_subscription_id FROM sim.team_subscription_seats s
               JOIN sim.team_subscriptions t ON t.id = s.team_subscription_id
              WHERE s.user_id = p_user AND s.status = 'claimed' AND t.status IN ('active', 'grace')
              ORDER BY s.claimed_at DESC NULLS LAST LIMIT 1);
  v_cohort := (SELECT c.id FROM sim.training_cohort_members m
                 JOIN sim.team_subscription_seats s ON s.id = m.seat_id
                 JOIN sim.training_cohorts c ON c.id = m.cohort_id AND NOT c.is_deleted
                WHERE s.user_id = p_user AND s.status = 'claimed' AND s.team_subscription_id = v_team AND c.requires_confirmation
                ORDER BY c.start_date DESC NULLS LAST, c.created_at DESC LIMIT 1);
  v_last := GREATEST((SELECT MAX(r2.completed_at) FROM sim.simulation_runs r2 WHERE r2.user_id = p_user AND r2.status = 'completed'),
                     (SELECT MAX(lp.completed_at) FROM sim.learning_path_progress lp WHERE lp.user_id = p_user AND lp.status = 'completed'));

  FOR v_t IN SELECT * FROM sim.certificate_templates t WHERE t.is_active AND t.template_code <> 'pmo_collaborative_practice' LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM sim.certificates c WHERE c.user_id = p_user
                            AND (c.template_code = v_t.template_code OR c.metadata ->> 'template_code' = v_t.template_code));
    CONTINUE WHEN EXISTS (SELECT 1 FROM sim.certificate_requests q WHERE q.user_id = p_user AND q.template_code = v_t.template_code
                            AND (q.status = 'waiting' OR (q.status = 'returned' AND q.decided_at >= COALESCE(v_last, '-infinity'::timestamptz))));
    v_path := (SELECT p FROM sim.learning_paths p WHERE p.role_id = v_t.role_id AND p.is_active ORDER BY p.sequence, p.created_at LIMIT 1);
    CONTINUE WHEN v_path.id IS NULL;
    v_total := jsonb_array_length(COALESCE(v_path.modules, '[]'::jsonb));
    v_done := (SELECT COUNT(DISTINCT lp.module_id) FROM sim.learning_path_progress lp
                WHERE lp.user_id = p_user AND lp.path_id = v_path.id AND lp.status = 'completed');
    CONTINUE WHEN v_total = 0 OR v_done < v_total;
    v_req := CASE WHEN jsonb_typeof(v_t.required_modules) = 'array' THEN v_t.required_modules ELSE '[]'::jsonb END;
    CONTINUE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_req) m(module_id)
                           WHERE NOT EXISTS (SELECT 1 FROM sim.learning_path_progress lp WHERE lp.user_id = p_user
                                               AND lp.module_id = m.module_id AND lp.status = 'completed'));
    v_comp := sim.tb_competence(p_user, v_t.role_id, NULL, NULL);
    IF NULLIF(v_t.criteria ->> 'scenario_template', '') IS NOT NULL THEN
      v_score := (SELECT MAX(sim.tb_run_score(r2.id)) FROM sim.simulation_runs r2
                    JOIN sim.scenarios s ON s.id = r2.scenario_id AND s.scenario_data ->> 'template_code' = v_t.criteria ->> 'scenario_template'
                   WHERE r2.user_id = p_user AND r2.status = 'completed');
      v_ok := v_score IS NOT NULL AND v_score >= COALESCE(v_t.min_score, 75);
    ELSE
      v_score := NULLIF(v_comp ->> 'best_score', '')::NUMERIC;
      v_ok := COALESCE((v_comp ->> 'competent')::BOOLEAN, FALSE);
    END IF;
    CONTINUE WHEN NOT v_ok;

    IF v_cohort IS NOT NULL THEN
      INSERT INTO sim.certificate_requests (user_id, template_code, team_id, cohort_id, evidence)
      VALUES (p_user, v_t.template_code, v_team, v_cohort,
              jsonb_build_object('score', v_score, 'competence', v_comp, 'path_id', v_path.id))
      ON CONFLICT DO NOTHING;
      IF FOUND THEN
        v_requested := v_requested + 1;
        -- Tell the cohort's instructors (and the owner).
        FOR r IN SELECT DISTINCT x.uid FROM (
                   SELECT i.user_id AS uid FROM sim.training_cohort_instructors ci JOIN sim.training_instructors i ON i.id = ci.instructor_id
                    WHERE ci.cohort_id = v_cohort AND i.status = 'active' AND i.user_id IS NOT NULL
                   UNION SELECT t.owner_user_id FROM sim.team_subscriptions t WHERE t.id = v_team) x LOOP
          PERFORM sim.tb_notify(r.uid, 'sim_training_certificate_waiting',
                                jsonb_build_object('learner', sim.tb_name(p_user), 'certificate', v_t.certificate_name),
                                '/simulator/practice-training-team?tab=confirm', TRUE, 'certreq:' || p_user::TEXT || ':' || v_t.template_code || ':' || r.uid::TEXT);
        END LOOP;
      END IF;
    ELSE
      PERFORM sim.tb_issue_certificate(p_user, v_t, v_team, COALESCE(v_comp -> 'competencies', '[]'::jsonb), v_score, NULL);
      v_issued := v_issued + 1;
    END IF;
  END LOOP;

  -- Collaborative sessions (rule unchanged from v736, now issued by the server).
  v_t := (SELECT t FROM sim.certificate_templates t WHERE t.template_code = 'pmo_collaborative_practice' AND t.is_active);
  IF v_t.id IS NOT NULL AND to_regclass('sim.collaborative_session_scores') IS NOT NULL THEN
    v_min := COALESCE(NULLIF(v_t.criteria ->> 'min_coordination_score', '')::NUMERIC, v_t.min_score, 70);
    FOR r IN EXECUTE
      'SELECT cs.id AS session_id, sc.coordination_score
         FROM sim.collaborative_sessions cs
         JOIN sim.collaborative_session_participants p ON p.session_id = cs.id AND p.user_id = $1 AND p.status = ''joined''
         JOIN sim.collaborative_session_scores sc ON sc.session_id = cs.id
        WHERE cs.status = ''completed'' AND sc.coordination_score IS NOT NULL AND sc.coordination_score >= $2'
      USING p_user, v_min LOOP
      CONTINUE WHEN EXISTS (SELECT 1 FROM sim.certificates c WHERE c.user_id = p_user
                              AND c.metadata ->> 'template_code' = 'pmo_collaborative_practice'
                              AND c.metadata ->> 'session_id' = r.session_id::TEXT);
      PERFORM sim.tb_issue_certificate(p_user, v_t, v_team, '[]'::jsonb, r.coordination_score,
                                       jsonb_build_object('session_id', r.session_id, 'coordination_score', r.coordination_score));
      v_issued := v_issued + 1;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('issued', v_issued, 'requested', v_requested);
END;
$$;

-- Seat row for the client (owner / instructor views).
CREATE OR REPLACE FUNCTION sim.tb_seat_json(p_s sim.team_subscription_seats)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
  SELECT jsonb_build_object(
    'id', p_s.id, 'email', p_s.invited_email, 'name', COALESCE(sim.tb_name(p_s.user_id), NULLIF(p_s.invited_name, ''), p_s.invited_email),
    'invited_name', p_s.invited_name, 'status', p_s.status, 'user_id', p_s.user_id,
    'invited_at', p_s.invited_at, 'claimed_at', p_s.claimed_at, 'revoked_at', p_s.revoked_at,
    'invitation_expires_at', p_s.invitation_expires_at,
    'cohorts', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) ORDER BY lower(c.name))
                           FROM sim.training_cohort_members m JOIN sim.training_cohorts c ON c.id = m.cohort_id AND NOT c.is_deleted
                          WHERE m.seat_id = p_s.id), '[]'::jsonb));
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Part B — client functions (signed-in)
-- ═════════════════════════════════════════════════════════════════════════════

-- Everything the Training team page needs to start: my teams with my role, prices, settings (rule 66: one call).
CREATE OR REPLACE FUNCTION sim.tb_my_teams()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_set sim.training_settings := sim.tb_settings();
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  RETURN jsonb_build_object('ok', TRUE,
    'teams', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', t.id, 'name', COALESCE(NULLIF(t.team_name, ''), 'Training team'), 'role', sim.tb_role(t.id),
               'status', t.status, 'seat_limit', t.seat_limit, 'billing_cycle', t.billing_cycle,
               'started_at', t.started_at, 'expires_at', t.expires_at, 'grace_until', t.grace_until, 'history_until', t.history_until,
               'seats_used', (SELECT COUNT(*) FROM sim.team_subscription_seats s WHERE s.team_subscription_id = t.id AND s.status <> 'revoked'),
               'writable', sim.tb_team_writable(t.id))
             ORDER BY lower(COALESCE(t.team_name, '')), t.created_at)
        FROM sim.team_subscriptions t
       WHERE sim.tb_role(t.id) IS NOT NULL AND sim.tb_team_readable(t.id)), '[]'::jsonb),
    'my_seats', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('seat_id', s.id, 'team_id', t.id, 'team_name', COALESCE(NULLIF(t.team_name, ''), 'Training team'),
                                          'status', t.status, 'claimed_at', s.claimed_at))
        FROM sim.team_subscription_seats s JOIN sim.team_subscriptions t ON t.id = s.team_subscription_id
       WHERE s.user_id = auth.uid() AND s.status = 'claimed'), '[]'::jsonb),
    'settings', jsonb_build_object('min_seats', v_set.min_seats, 'grace_days', v_set.grace_days, 'history_months', v_set.history_months,
                                   'remind_days_before', v_set.remind_days_before),
    'prices', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('billing_cycle', p.billing_cycle, 'price_per_seat', p.price, 'currency', p.currency)
                       ORDER BY p.display_order)
        FROM public.subscription_plans p WHERE p.plan_type = 'sim_team' AND p.is_active AND p.price > 0), '[]'::jsonb));
END;
$$;

-- One team: summary, instructors, seats, cohorts, waiting certificate requests, payments (owner).
CREATE OR REPLACE FUNCTION sim.tb_team_get(p_team UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_role TEXT := sim.tb_role(p_team);
  v_t    sim.team_subscriptions;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF v_role IS NULL OR NOT sim.tb_team_readable(p_team) THEN RETURN public.pe_fail('not_found'); END IF;
  v_t := (SELECT t FROM sim.team_subscriptions t WHERE t.id = p_team);
  RETURN jsonb_build_object('ok', TRUE, 'role', v_role,
    'team', jsonb_build_object('id', v_t.id, 'name', COALESCE(NULLIF(v_t.team_name, ''), 'Training team'), 'status', v_t.status,
                               'seat_limit', v_t.seat_limit, 'billing_cycle', v_t.billing_cycle, 'started_at', v_t.started_at,
                               'expires_at', v_t.expires_at, 'grace_until', v_t.grace_until, 'history_until', v_t.history_until,
                               'owner_name', sim.tb_name(v_t.owner_user_id), 'writable', sim.tb_team_writable(p_team),
                               'seats_used', (SELECT COUNT(*) FROM sim.team_subscription_seats s WHERE s.team_subscription_id = p_team AND s.status <> 'revoked')),
    'instructors', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'name', COALESCE(sim.tb_name(i.user_id), i.display_name, i.email),
                                          'status', i.status, 'invited_at', i.invited_at, 'accepted_at', i.accepted_at,
                                          'cohorts', (SELECT COALESCE(jsonb_agg(c.name ORDER BY lower(c.name)), '[]'::jsonb)
                                                        FROM sim.training_cohort_instructors ci JOIN sim.training_cohorts c ON c.id = ci.cohort_id AND NOT c.is_deleted
                                                       WHERE ci.instructor_id = i.id))
                       ORDER BY lower(COALESCE(i.display_name, i.email)), i.created_at)
        FROM sim.training_instructors i WHERE i.team_id = p_team AND i.status <> 'removed'), '[]'::jsonb),
    'seats', COALESCE((SELECT jsonb_agg(sim.tb_seat_json(s) ORDER BY lower(COALESCE(s.invited_name, s.invited_email)), s.created_at)
                         FROM sim.team_subscription_seats s WHERE s.id IN (SELECT sim.tb_my_seat_ids(p_team))), '[]'::jsonb),
    'cohorts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'reference', NULLIF(c.cohort_reference, ''), 'name', c.name,
                                          'start_date', c.start_date, 'end_date', c.end_date, 'requires_confirmation', c.requires_confirmation,
                                          'members', (SELECT COUNT(*) FROM sim.training_cohort_members m WHERE m.cohort_id = c.id),
                                          'assignments', (SELECT COUNT(*) FROM sim.training_assignments a WHERE a.cohort_id = c.id AND NOT a.is_deleted),
                                          'created_at', c.created_at)
                       ORDER BY lower(c.name), c.created_at)
        FROM sim.training_cohorts c WHERE c.id IN (SELECT sim.tb_my_cohort_ids(p_team))), '[]'::jsonb),
    'assignments', COALESCE((
      SELECT jsonb_agg(sim.tb_assignment_json(a) ORDER BY lower(a.title), a.created_at)
        FROM sim.training_assignments a WHERE NOT a.is_deleted AND a.cohort_id IN (SELECT sim.tb_my_cohort_ids(p_team))), '[]'::jsonb),
    'requests', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', q.id, 'learner_name', sim.tb_name(q.user_id), 'template_code', q.template_code,
                                          'certificate', (SELECT t.certificate_name FROM sim.certificate_templates t WHERE t.template_code = q.template_code),
                                          'cohort_name', (SELECT c.name FROM sim.training_cohorts c WHERE c.id = q.cohort_id),
                                          'score', q.evidence -> 'score', 'competence', q.evidence -> 'competence', 'created_at', q.created_at)
                       ORDER BY q.created_at)
        FROM sim.certificate_requests q
       WHERE q.team_id = p_team AND q.status = 'waiting'
         AND (v_role = 'owner' OR q.cohort_id IN (SELECT sim.tb_my_cohort_ids(p_team)))), '[]'::jsonb),
    'payments', CASE WHEN v_role = 'owner' THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', p.id, 'action', p.action, 'seats', p.seats, 'billing_cycle', p.billing_cycle,
                                          'amount', p.amount, 'currency', p.currency, 'period_start', p.period_start,
                                          'period_end', p.period_end, 'created_at', p.created_at, 'reference', p.reference)
                       ORDER BY p.created_at DESC)
        FROM sim.team_payments p WHERE p.team_id = p_team), '[]'::jsonb) ELSE '[]'::jsonb END,
    'instructor_candidates', CASE WHEN v_role = 'owner' THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', i.id, 'name', COALESCE(sim.tb_name(i.user_id), i.display_name, i.email)) ORDER BY lower(COALESCE(i.display_name, i.email)))
        FROM sim.training_instructors i WHERE i.team_id = p_team AND i.status <> 'removed'), '[]'::jsonb) ELSE '[]'::jsonb END);
END;
$$;

CREATE OR REPLACE FUNCTION sim.tb_team_rename(p_team UUID, p_name TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF sim.tb_role(p_team) IS DISTINCT FROM 'owner' THEN RETURN public.pe_fail('not_allowed'); END IF;
  IF char_length(btrim(COALESCE(p_name, ''))) NOT BETWEEN 1 AND 120 THEN RETURN public.pe_fail('name_invalid'); END IF;
  UPDATE sim.team_subscriptions SET team_name = btrim(p_name) WHERE id = p_team;
  RETURN jsonb_build_object('ok', TRUE, 'id', p_team);
END;
$$;

-- ── Instructors (T2) ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION sim.tb_instructor_invite(p_team UUID, p_email TEXT, p_name TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_email TEXT := lower(btrim(COALESCE(p_email, '')));
  v_row   sim.training_instructors;
  v_msg   JSONB;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF sim.tb_role(p_team) IS DISTINCT FROM 'owner' THEN RETURN public.pe_fail('not_allowed'); END IF;
  IF NOT sim.tb_team_writable(p_team) THEN RETURN public.pe_fail('team_not_active'); END IF;
  IF NOT sim.tb_email_ok(v_email) THEN RETURN public.pe_fail('email_invalid'); END IF;
  IF char_length(COALESCE(p_name, '')) > 120 THEN RETURN public.pe_fail('name_invalid'); END IF;
  IF v_email = sim.tb_email(auth.uid()) THEN RETURN public.pe_fail('owner_is_instructor'); END IF;
  IF EXISTS (SELECT 1 FROM sim.training_instructors i WHERE i.team_id = p_team AND lower(i.email) = v_email AND i.status <> 'removed') THEN
    RETURN public.pe_fail('already_instructor');
  END IF;
  INSERT INTO sim.training_instructors (team_id, email, display_name, invited_by)
  VALUES (p_team, v_email, NULLIF(btrim(COALESCE(p_name, '')), ''), auth.uid())
  RETURNING * INTO v_row;
  v_msg := sim.tb_message('sim_training_instructor_invite',
             jsonb_build_object('owner', sim.tb_name(auth.uid()),
                                'team', (SELECT COALESCE(NULLIF(t.team_name, ''), 'a training team') FROM sim.team_subscriptions t WHERE t.id = p_team)));
  IF v_msg IS NOT NULL THEN
    PERFORM sim.tb_email_to(v_email, v_msg ->> 'title', v_msg ->> 'body',
                            '/simulator/practice-training-team/instructor?token=' || v_row.invite_token, 'instr:' || v_row.id::TEXT);
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'id', v_row.id);
END;
$$;

CREATE OR REPLACE FUNCTION sim.tb_instructor_invite_info(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_row sim.training_instructors;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  v_row := (SELECT i FROM sim.training_instructors i WHERE i.invite_token = p_token);
  IF v_row.id IS NULL OR v_row.status = 'removed' THEN RETURN public.pe_fail('invite_invalid'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'status', v_row.status, 'email', v_row.email,
    'team_name', (SELECT COALESCE(NULLIF(t.team_name, ''), 'Training team') FROM sim.team_subscriptions t WHERE t.id = v_row.team_id),
    'owner_name', (SELECT sim.tb_name(t.owner_user_id) FROM sim.team_subscriptions t WHERE t.id = v_row.team_id),
    'already_mine', v_row.user_id = auth.uid());
END;
$$;

-- Accept with any signed-in account (T2: any email).
CREATE OR REPLACE FUNCTION sim.tb_instructor_accept(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_row sim.training_instructors;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  v_row := (SELECT i FROM sim.training_instructors i WHERE i.invite_token = p_token FOR UPDATE);
  IF v_row.id IS NULL OR v_row.status = 'removed' THEN RETURN public.pe_fail('invite_invalid'); END IF;
  IF v_row.status = 'active' THEN
    IF v_row.user_id = auth.uid() THEN RETURN jsonb_build_object('ok', TRUE, 'team_id', v_row.team_id); END IF;
    RETURN public.pe_fail('invite_used');
  END IF;
  IF EXISTS (SELECT 1 FROM sim.team_subscriptions t WHERE t.id = v_row.team_id AND t.owner_user_id = auth.uid()) THEN
    RETURN public.pe_fail('owner_is_instructor');
  END IF;
  IF EXISTS (SELECT 1 FROM sim.training_instructors i WHERE i.team_id = v_row.team_id AND i.user_id = auth.uid()
                AND i.status = 'active' AND i.id <> v_row.id) THEN
    RETURN public.pe_fail('already_instructor');
  END IF;
  UPDATE sim.training_instructors SET user_id = auth.uid(), status = 'active', accepted_at = NOW(), updated_at = NOW()
   WHERE id = v_row.id;
  RETURN jsonb_build_object('ok', TRUE, 'team_id', v_row.team_id);
END;
$$;

CREATE OR REPLACE FUNCTION sim.tb_instructor_remove(p_instructor UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_team UUID := (SELECT i.team_id FROM sim.training_instructors i WHERE i.id = p_instructor);
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF v_team IS NULL OR sim.tb_role(v_team) IS DISTINCT FROM 'owner' THEN RETURN public.pe_fail('not_found'); END IF;
  UPDATE sim.training_instructors SET status = 'removed', removed_at = NOW(), updated_at = NOW() WHERE id = p_instructor;
  DELETE FROM sim.training_cohort_instructors WHERE instructor_id = p_instructor;
  RETURN jsonb_build_object('ok', TRUE, 'id', p_instructor);
END;
$$;

-- ── Seats: invite, bulk invite, revoke (T15) ─────────────────────────────────
-- p_rows: [{ email, name?, cohorts?: [cohort name or reference] }]. With p_apply FALSE only checks and answers
-- per-row problems; with TRUE nothing is saved unless every row passes.
CREATE OR REPLACE FUNCTION sim.tb_invite_bulk(p_team UUID, p_rows JSONB, p_apply BOOLEAN DEFAULT FALSE)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_t        sim.team_subscriptions;
  v_free     INTEGER;
  v_rows     JSONB := '[]'::jsonb;
  v_bad      INTEGER := 0;
  v_seen     TEXT[] := ARRAY[]::TEXT[];
  v_email    TEXT;
  v_name     TEXT;
  v_cohorts  UUID[];
  v_unknown  TEXT[];
  v_problem  TEXT;
  v_seat     sim.team_subscription_seats;
  v_msg      JSONB;
  v_team_name TEXT;
  e          JSONB;
  c          TEXT;
  v_cid      UUID;
  i          INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF sim.tb_role(p_team) IS DISTINCT FROM 'owner' THEN RETURN public.pe_fail('not_allowed'); END IF;
  IF NOT sim.tb_team_writable(p_team) THEN RETURN public.pe_fail('team_not_active'); END IF;
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) = 0 THEN RETURN public.pe_fail('rows_empty'); END IF;
  IF jsonb_array_length(p_rows) > 500 THEN RETURN public.pe_fail('too_many_rows'); END IF;
  v_t := (SELECT t FROM sim.team_subscriptions t WHERE t.id = p_team FOR UPDATE);
  v_team_name := COALESCE(NULLIF(v_t.team_name, ''), 'a training team');
  v_free := v_t.seat_limit - (SELECT COUNT(*) FROM sim.team_subscription_seats s WHERE s.team_subscription_id = p_team AND s.status <> 'revoked');

  FOR e IN SELECT x FROM jsonb_array_elements(p_rows) x LOOP
    i := i + 1;
    v_email := lower(btrim(COALESCE(e ->> 'email', '')));
    v_name := NULLIF(btrim(COALESCE(e ->> 'name', '')), '');
    v_cohorts := ARRAY[]::UUID[];
    v_unknown := ARRAY[]::TEXT[];
    v_problem := NULL;
    IF jsonb_typeof(e -> 'cohorts') = 'array' THEN
      FOR c IN SELECT btrim(y) FROM jsonb_array_elements_text(e -> 'cohorts') y WHERE btrim(y) <> '' LOOP
        v_cid := (SELECT co.id FROM sim.training_cohorts co WHERE co.team_id = p_team AND NOT co.is_deleted
                     AND (lower(co.name) = lower(c) OR upper(co.cohort_reference) = upper(c)) ORDER BY co.created_at LIMIT 1);
        IF v_cid IS NULL THEN v_unknown := array_append(v_unknown, c); ELSE v_cohorts := array_append(v_cohorts, v_cid); END IF;
      END LOOP;
    END IF;
    IF NOT sim.tb_email_ok(v_email) THEN v_problem := 'email_invalid';
    ELSIF v_email = ANY (v_seen) THEN v_problem := 'duplicate_in_file';
    ELSIF EXISTS (SELECT 1 FROM sim.team_subscription_seats s WHERE s.team_subscription_id = p_team AND s.status <> 'revoked'
                     AND lower(s.invited_email) = v_email) THEN v_problem := 'already_on_team';
    ELSIF char_length(COALESCE(v_name, '')) > 120 THEN v_problem := 'name_invalid';
    ELSIF cardinality(v_unknown) > 0 THEN v_problem := 'cohort_unknown';
    ELSIF v_free <= 0 THEN v_problem := 'no_seats_left';
    END IF;
    IF v_problem IS NULL THEN
      v_free := v_free - 1;
    ELSE
      v_bad := v_bad + 1;
    END IF;
    v_seen := array_append(v_seen, v_email);
    v_rows := v_rows || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('row', i, 'email', v_email, 'name', v_name,
                                          'problem', v_problem, 'unknown_cohorts', CASE WHEN cardinality(v_unknown) > 0 THEN to_jsonb(v_unknown) END,
                                          'cohort_ids', to_jsonb(v_cohorts))));
  END LOOP;

  IF NOT p_apply OR v_bad > 0 THEN
    RETURN jsonb_build_object('ok', v_bad = 0, 'reason', CASE WHEN v_bad > 0 THEN 'rows_invalid' END, 'applied', FALSE,
                              'rows', v_rows, 'problems', v_bad, 'seats_left_after', GREATEST(v_free, 0));
  END IF;

  v_msg := sim.tb_message('sim_training_seat_invite', jsonb_build_object('owner', sim.tb_name(auth.uid()), 'team', v_team_name));
  FOR e IN SELECT x FROM jsonb_array_elements(v_rows) x LOOP
    INSERT INTO sim.team_subscription_seats (team_subscription_id, invited_email, invited_by, status, invited_name, invite_sent_at)
    VALUES (p_team, e ->> 'email', auth.uid(), 'invited', e ->> 'name', NOW())
    RETURNING * INTO v_seat;
    INSERT INTO sim.training_cohort_members (cohort_id, seat_id, added_by)
    SELECT y::UUID, v_seat.id, auth.uid() FROM jsonb_array_elements_text(COALESCE(e -> 'cohort_ids', '[]'::jsonb)) y
    ON CONFLICT DO NOTHING;
    IF v_msg IS NOT NULL THEN
      PERFORM sim.tb_email_to(v_seat.invited_email, v_msg ->> 'title', v_msg ->> 'body',
                              '/simulator/team/claim?token=' || v_seat.invitation_token, 'seat:' || v_seat.id::TEXT);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('ok', TRUE, 'applied', TRUE, 'rows', v_rows, 'invited', jsonb_array_length(v_rows));
END;
$$;

CREATE OR REPLACE FUNCTION sim.tb_invite(p_team UUID, p_email TEXT, p_name TEXT DEFAULT NULL, p_cohort_ids UUID[] DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_res JSONB;
  v_refs JSONB;
BEGIN
  v_refs := COALESCE((SELECT jsonb_agg(c.id::TEXT) FROM sim.training_cohorts c
                       WHERE c.id = ANY (COALESCE(p_cohort_ids, ARRAY[]::UUID[])) AND c.team_id = p_team AND NOT c.is_deleted), '[]'::jsonb);
  IF cardinality(COALESCE(p_cohort_ids, ARRAY[]::UUID[])) <> jsonb_array_length(v_refs) THEN RETURN public.pe_fail('cohort_unknown'); END IF;
  -- Cohort ids are matched by reference/name in tb_invite_bulk, so pass their references.
  v_refs := COALESCE((SELECT jsonb_agg(COALESCE(NULLIF(c.cohort_reference, ''), c.name)) FROM sim.training_cohorts c
                       WHERE c.id = ANY (COALESCE(p_cohort_ids, ARRAY[]::UUID[]))), '[]'::jsonb);
  v_res := sim.tb_invite_bulk(p_team, jsonb_build_array(jsonb_build_object('email', p_email, 'name', p_name, 'cohorts', v_refs)), TRUE);
  IF (v_res ->> 'ok')::BOOLEAN IS NOT TRUE THEN
    IF v_res ->> 'reason' = 'rows_invalid' THEN RETURN public.pe_fail(v_res -> 'rows' -> 0 ->> 'problem'); END IF;
    RETURN v_res;
  END IF;
  RETURN jsonb_build_object('ok', TRUE,
    'id', (SELECT s.id FROM sim.team_subscription_seats s WHERE s.team_subscription_id = p_team AND s.status = 'invited'
             AND lower(s.invited_email) = lower(btrim(p_email)) ORDER BY s.created_at DESC LIMIT 1));
END;
$$;

-- Re-send an invite that has not been claimed (new 14-day expiry).
CREATE OR REPLACE FUNCTION sim.tb_invite_resend(p_seat UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_s   sim.team_subscription_seats := (SELECT s FROM sim.team_subscription_seats s WHERE s.id = p_seat);
  v_msg JSONB;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF v_s.id IS NULL OR sim.tb_role(v_s.team_subscription_id) IS DISTINCT FROM 'owner' THEN RETURN public.pe_fail('not_found'); END IF;
  IF v_s.status <> 'invited' THEN RETURN public.pe_fail('seat_not_invited'); END IF;
  IF NOT sim.tb_team_writable(v_s.team_subscription_id) THEN RETURN public.pe_fail('team_not_active'); END IF;
  UPDATE sim.team_subscription_seats SET invitation_expires_at = NOW() + INTERVAL '14 days', invite_sent_at = NOW() WHERE id = p_seat;
  v_msg := sim.tb_message('sim_training_seat_invite',
             jsonb_build_object('owner', sim.tb_name(auth.uid()),
                                'team', (SELECT COALESCE(NULLIF(t.team_name, ''), 'a training team') FROM sim.team_subscriptions t WHERE t.id = v_s.team_subscription_id)));
  IF v_msg IS NOT NULL THEN
    PERFORM sim.tb_email_to(v_s.invited_email, v_msg ->> 'title', v_msg ->> 'body',
                            '/simulator/team/claim?token=' || v_s.invitation_token, 'seat:' || v_s.id::TEXT || ':' || extract(epoch FROM NOW())::BIGINT);
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'id', p_seat);
END;
$$;

-- Revoke a seat: the seat is free again at once; the learner's past work stays visible to the team only up to now.
CREATE OR REPLACE FUNCTION sim.tb_seat_revoke(p_seat UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_s sim.team_subscription_seats := (SELECT s FROM sim.team_subscription_seats s WHERE s.id = p_seat);
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF v_s.id IS NULL OR sim.tb_role(v_s.team_subscription_id) IS DISTINCT FROM 'owner' THEN RETURN public.pe_fail('not_found'); END IF;
  IF v_s.status = 'revoked' THEN RETURN jsonb_build_object('ok', TRUE, 'id', p_seat); END IF;
  UPDATE sim.team_subscription_seats SET status = 'revoked', revoked_at = NOW() WHERE id = p_seat;
  UPDATE sim.simulator_subscriptions SET status = 'cancelled', cancelled_at = NOW()
   WHERE team_subscription_seat_id = p_seat AND status = 'active';
  RETURN jsonb_build_object('ok', TRUE, 'id', p_seat);
END;
$$;

-- The older revoke_team_seat (v742) does not set revoked_at: stamp it on any change to 'revoked'.
CREATE OR REPLACE FUNCTION sim.trg_team_seat_revoked_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'revoked' AND NEW.revoked_at IS NULL THEN NEW.revoked_at := NOW(); END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_team_seat_revoked_at ON sim.team_subscription_seats;
CREATE TRIGGER trg_team_seat_revoked_at BEFORE UPDATE OF status ON sim.team_subscription_seats
  FOR EACH ROW EXECUTE FUNCTION sim.trg_team_seat_revoked_at();

-- ── Cohorts (T3) ─────────────────────────────────────────────────────────────
-- p_payload: { name, description, start_date, end_date, requires_confirmation, instructor_ids[], seat_ids[] }
-- Instructors may edit cohorts they teach (not who teaches them); only the owner creates and deletes cohorts.
CREATE OR REPLACE FUNCTION sim.tb_cohort_save(p_team UUID, p_cohort UUID, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_role  TEXT := sim.tb_role(p_team);
  v_id    UUID := p_cohort;
  v_name  TEXT := btrim(COALESCE(p_payload ->> 'name', ''));
  v_desc  TEXT := NULLIF(btrim(COALESCE(p_payload ->> 'description', '')), '');
  v_start DATE;
  v_end   DATE;
  v_ids   UUID[];
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF v_role IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  IF NOT sim.tb_team_writable(p_team) THEN RETURN public.pe_fail('team_not_active'); END IF;
  IF p_cohort IS NULL AND v_role <> 'owner' THEN RETURN public.pe_fail('not_allowed'); END IF;
  IF p_cohort IS NOT NULL AND p_cohort NOT IN (SELECT sim.tb_my_cohort_ids(p_team)) THEN RETURN public.pe_fail('not_found'); END IF;
  IF char_length(v_name) NOT BETWEEN 1 AND 120 THEN RETURN public.pe_fail('name_invalid'); END IF;
  IF char_length(COALESCE(v_desc, '')) > 1000 THEN RETURN public.pe_fail('description_too_long'); END IF;
  BEGIN
    v_start := NULLIF(p_payload ->> 'start_date', '')::DATE;
    v_end := NULLIF(p_payload ->> 'end_date', '')::DATE;
  EXCEPTION WHEN OTHERS THEN RETURN public.pe_fail('dates_invalid');
  END;
  IF v_start IS NOT NULL AND v_end IS NOT NULL AND v_end < v_start THEN RETURN public.pe_fail('dates_invalid'); END IF;
  IF EXISTS (SELECT 1 FROM sim.training_cohorts c WHERE c.team_id = p_team AND NOT c.is_deleted AND lower(c.name) = lower(v_name)
               AND c.id IS DISTINCT FROM p_cohort) THEN
    RETURN public.pe_fail('name_taken');
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO sim.training_cohorts (team_id, name, description, start_date, end_date, requires_confirmation, created_by, updated_by)
    VALUES (p_team, v_name, v_desc, v_start, v_end, COALESCE((p_payload ->> 'requires_confirmation')::BOOLEAN, FALSE), auth.uid(), auth.uid())
    RETURNING id INTO v_id;
  ELSE
    UPDATE sim.training_cohorts SET name = v_name, description = v_desc, start_date = v_start, end_date = v_end,
           requires_confirmation = COALESCE((p_payload ->> 'requires_confirmation')::BOOLEAN, requires_confirmation),
           updated_by = auth.uid(), updated_at = NOW()
     WHERE id = v_id;
  END IF;

  -- Members: seats of this team that the caller may see.
  IF jsonb_typeof(p_payload -> 'seat_ids') = 'array' THEN
    v_ids := ARRAY(SELECT y::UUID FROM jsonb_array_elements_text(p_payload -> 'seat_ids') y);
    IF EXISTS (SELECT 1 FROM unnest(v_ids) x(id) WHERE x.id NOT IN (SELECT s.id FROM sim.team_subscription_seats s
                                                                     WHERE s.team_subscription_id = p_team AND s.status <> 'revoked')) THEN
      RETURN public.pe_fail('seat_unknown');
    END IF;
    DELETE FROM sim.training_cohort_members m WHERE m.cohort_id = v_id AND NOT (m.seat_id = ANY (v_ids))
       AND m.seat_id IN (SELECT s.id FROM sim.team_subscription_seats s WHERE s.status <> 'revoked');
    INSERT INTO sim.training_cohort_members (cohort_id, seat_id, added_by)
    SELECT v_id, x.id, auth.uid() FROM unnest(v_ids) x(id) ON CONFLICT DO NOTHING;
  END IF;

  -- Instructors: owner only.
  IF v_role = 'owner' AND jsonb_typeof(p_payload -> 'instructor_ids') = 'array' THEN
    v_ids := ARRAY(SELECT y::UUID FROM jsonb_array_elements_text(p_payload -> 'instructor_ids') y);
    IF EXISTS (SELECT 1 FROM unnest(v_ids) x(id) WHERE x.id NOT IN (SELECT i.id FROM sim.training_instructors i
                                                                     WHERE i.team_id = p_team AND i.status <> 'removed')) THEN
      RETURN public.pe_fail('instructor_unknown');
    END IF;
    DELETE FROM sim.training_cohort_instructors ci WHERE ci.cohort_id = v_id AND NOT (ci.instructor_id = ANY (v_ids));
    INSERT INTO sim.training_cohort_instructors (cohort_id, instructor_id)
    SELECT v_id, x.id FROM unnest(v_ids) x(id) ON CONFLICT DO NOTHING;
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'id', v_id,
                            'reference', (SELECT NULLIF(c.cohort_reference, '') FROM sim.training_cohorts c WHERE c.id = v_id));
END;
$$;

-- One cohort by reference or id: details, members with progress, instructors, assignments, audit (rule 63.1).
CREATE OR REPLACE FUNCTION sim.tb_cohort_get(p_ref TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_c sim.training_cohorts;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  v_c := (SELECT c FROM sim.training_cohorts c
           WHERE NOT c.is_deleted
             AND (c.cohort_reference = p_ref OR (p_ref ~* '^[0-9a-f-]{36}$' AND c.id::TEXT = lower(p_ref)))
           LIMIT 1);
  IF v_c.id IS NULL OR v_c.id NOT IN (SELECT sim.tb_my_cohort_ids(v_c.team_id)) OR NOT sim.tb_team_readable(v_c.team_id) THEN
    RETURN public.pe_fail('not_found');
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'role', sim.tb_role(v_c.team_id), 'writable', sim.tb_team_writable(v_c.team_id),
    'cohort', jsonb_build_object('id', v_c.id, 'team_id', v_c.team_id, 'reference', NULLIF(v_c.cohort_reference, ''), 'name', v_c.name,
                                 'description', v_c.description, 'start_date', v_c.start_date, 'end_date', v_c.end_date,
                                 'requires_confirmation', v_c.requires_confirmation, 'created_at', v_c.created_at, 'updated_at', v_c.updated_at,
                                 'created_by_name', sim.tb_name(v_c.created_by), 'updated_by_name', sim.tb_name(v_c.updated_by)),
    'members', COALESCE((
      SELECT jsonb_agg(sim.tb_seat_json(s) || jsonb_build_object(
               'assignments_done', (SELECT COUNT(*) FROM sim.training_assignments a
                                     WHERE a.cohort_id = v_c.id AND NOT a.is_deleted AND s.user_id IS NOT NULL
                                       AND (sim.tb_assignment_done(a.id, s.user_id) ->> 'done')::BOOLEAN))
             ORDER BY lower(COALESCE(s.invited_name, s.invited_email)), s.created_at)
        FROM sim.training_cohort_members m JOIN sim.team_subscription_seats s ON s.id = m.seat_id
       WHERE m.cohort_id = v_c.id), '[]'::jsonb),
    'instructor_ids', COALESCE((SELECT jsonb_agg(ci.instructor_id) FROM sim.training_cohort_instructors ci WHERE ci.cohort_id = v_c.id), '[]'::jsonb),
    'instructors', COALESCE((SELECT jsonb_agg(COALESCE(sim.tb_name(i.user_id), i.display_name, i.email) ORDER BY lower(COALESCE(i.display_name, i.email)))
                               FROM sim.training_cohort_instructors ci JOIN sim.training_instructors i ON i.id = ci.instructor_id
                              WHERE ci.cohort_id = v_c.id AND i.status <> 'removed'), '[]'::jsonb),
    'assignments', COALESCE((SELECT jsonb_agg(sim.tb_assignment_json(a) ORDER BY a.due_date NULLS LAST, lower(a.title))
                               FROM sim.training_assignments a WHERE a.cohort_id = v_c.id AND NOT a.is_deleted), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION sim.tb_cohort_delete(p_cohort UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_team UUID := (SELECT c.team_id FROM sim.training_cohorts c WHERE c.id = p_cohort AND NOT c.is_deleted);
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF v_team IS NULL OR sim.tb_role(v_team) IS DISTINCT FROM 'owner' THEN RETURN public.pe_fail('not_found'); END IF;
  UPDATE sim.training_cohorts SET is_deleted = TRUE, deleted_at = NOW(), updated_by = auth.uid(), updated_at = NOW() WHERE id = p_cohort;
  UPDATE sim.training_assignments SET is_deleted = TRUE, deleted_at = NOW() WHERE cohort_id = p_cohort AND NOT is_deleted;
  RETURN jsonb_build_object('ok', TRUE, 'id', p_cohort);
END;
$$;

-- ── Learners and their results (T4, T6) ──────────────────────────────────────
-- Learners the caller may see, optionally one cohort; results only from inside each seat's window.
CREATE OR REPLACE FUNCTION sim.tb_learners(p_team UUID, p_cohort UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF sim.tb_role(p_team) IS NULL OR NOT sim.tb_team_readable(p_team) THEN RETURN public.pe_fail('not_found'); END IF;
  IF p_cohort IS NOT NULL AND p_cohort NOT IN (SELECT sim.tb_my_cohort_ids(p_team)) THEN RETURN public.pe_fail('not_found'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'learners', COALESCE((
    SELECT jsonb_agg(sim.tb_seat_json(s) || jsonb_build_object(
             'runs_completed', x.runs, 'best_score', x.best, 'last_activity', x.last_at,
             'certificates', (SELECT COUNT(*) FROM sim.certificates ce WHERE ce.user_id = s.user_id AND ce.status = 'valid'
                                AND sim.tb_in_window(p_team, s.user_id, ce.issue_date)))
           ORDER BY lower(COALESCE(s.invited_name, s.invited_email)), s.created_at)
      FROM sim.team_subscription_seats s
      CROSS JOIN LATERAL (
        SELECT COUNT(*) AS runs, MAX(sim.tb_run_score(r.id)) AS best, MAX(r.completed_at) AS last_at
          FROM sim.simulation_runs r
         WHERE s.user_id IS NOT NULL AND r.user_id = s.user_id AND r.status = 'completed'
           AND sim.tb_in_window(p_team, s.user_id, r.completed_at)) x
     WHERE s.id IN (SELECT sim.tb_my_seat_ids(p_team))
       AND (p_cohort IS NULL OR EXISTS (SELECT 1 FROM sim.training_cohort_members m WHERE m.seat_id = s.id AND m.cohort_id = p_cohort))
  ), '[]'::jsonb));
END;
$$;

-- One learner (seat) for an instructor: runs, competence per role played, AI Assessor reasons, path progress,
-- assignments, certificates — all inside the seat's window.
CREATE OR REPLACE FUNCTION sim.tb_learner_detail(p_seat UUID, p_role TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_s    sim.team_subscription_seats := (SELECT s FROM sim.team_subscription_seats s WHERE s.id = p_seat);
  v_team UUID := v_s.team_subscription_id;
  v_from TIMESTAMPTZ;
  v_to   TIMESTAMPTZ;
  v_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF v_s.id IS NULL OR sim.tb_role(v_team) IS NULL OR NOT sim.tb_team_readable(v_team)
     OR p_seat NOT IN (SELECT sim.tb_my_seat_ids(v_team)) THEN
    RETURN public.pe_fail('not_found');
  END IF;
  v_from := v_s.claimed_at;
  v_to := COALESCE(v_s.revoked_at, (SELECT t.ended_at FROM sim.team_subscriptions t WHERE t.id = v_team), 'infinity'::timestamptz);
  v_role := COALESCE(NULLIF(p_role, ''),
                     (SELECT r.selected_role FROM sim.simulation_runs r
                       WHERE r.user_id = v_s.user_id AND r.status = 'completed' AND r.completed_at BETWEEN v_from AND v_to
                         AND r.selected_role IS NOT NULL
                       GROUP BY r.selected_role ORDER BY COUNT(*) DESC LIMIT 1),
                     'project_manager');
  RETURN jsonb_build_object('ok', TRUE, 'role', sim.tb_role(v_team),
    'seat', sim.tb_seat_json(v_s), 'team_id', v_team,
    'window', jsonb_build_object('from', v_from, 'to', CASE WHEN v_to = 'infinity'::timestamptz THEN NULL ELSE v_to END),
    'competence_role', v_role,
    'roles', COALESCE((SELECT jsonb_agg(DISTINCT rc.role_id) FROM sim.role_competencies rc WHERE rc.is_active), '[]'::jsonb),
    'competence', CASE WHEN v_s.user_id IS NULL OR v_from IS NULL THEN NULL ELSE sim.tb_competence(v_s.user_id, v_role, v_from, v_to) END,
    'runs', CASE WHEN v_s.user_id IS NULL OR v_from IS NULL THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', r.id, 'scenario', s.name, 'role', r.selected_role, 'completed_at', r.completed_at,
                                          'score', sim.tb_run_score(r.id),
                                          'assessment', (SELECT jsonb_build_object('overall', a.overall_score, 'summary', a.summary,
                                                                'criteria', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                                                                     'key', c ->> 'criterion_key',
                                                                     'title', COALESCE(rb.title, c ->> 'criterion_key'),
                                                                     'competency', rb.competency_key,
                                                                     'level', c -> 'level', 'reason', c ->> 'reason', 'evidence', c -> 'evidence')), '[]'::jsonb)
                                                                   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(a.criteria) = 'array' THEN a.criteria ELSE '[]'::jsonb END) c
                                                                   LEFT JOIN sim.scenario_rubrics rb ON rb.scenario_id = a.scenario_id AND rb.criterion_key = c ->> 'criterion_key'))
                                                           FROM sim.ai_assessments a WHERE a.run_id = r.id AND a.assessment_point = 'run_end'))
                       ORDER BY r.completed_at DESC)
        FROM (SELECT * FROM sim.simulation_runs r0
               WHERE r0.user_id = v_s.user_id AND r0.status = 'completed' AND r0.completed_at BETWEEN v_from AND v_to
               ORDER BY r0.completed_at DESC LIMIT 50) r
        JOIN sim.scenarios s ON s.id = r.scenario_id), '[]'::jsonb) END,
    'paths', CASE WHEN v_s.user_id IS NULL THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'role', p.role_id,
                                          'total', jsonb_array_length(COALESCE(p.modules, '[]'::jsonb)), 'done', x.done)
                       ORDER BY p.role_id, p.sequence)
        FROM sim.learning_paths p
        CROSS JOIN LATERAL (SELECT COUNT(DISTINCT lp.module_id) AS done FROM sim.learning_path_progress lp
                             WHERE lp.user_id = v_s.user_id AND lp.path_id = p.id AND lp.status = 'completed'
                               AND COALESCE(lp.completed_at, lp.updated_at) BETWEEN v_from AND v_to) x
       WHERE p.is_active AND x.done > 0), '[]'::jsonb) END,
    'assignments', COALESCE((
      SELECT jsonb_agg(sim.tb_assignment_json(a) || COALESCE(sim.tb_assignment_state(a.id, v_s.user_id), '{}'::jsonb)
                       ORDER BY a.due_date NULLS LAST, lower(a.title))
        FROM sim.training_assignments a
       WHERE NOT a.is_deleted AND a.cohort_id IN (SELECT m.cohort_id FROM sim.training_cohort_members m WHERE m.seat_id = v_s.id)
         AND a.cohort_id IN (SELECT sim.tb_my_cohort_ids(v_team))), '[]'::jsonb),
    'certificates', CASE WHEN v_s.user_id IS NULL THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.certificate_name, 'number', c.certificate_number, 'issue_date', c.issue_date,
                                          'status', c.status, 'revoked_at', c.revoked_at, 'revoke_reason', c.revoke_reason,
                                          'can_revoke', c.status = 'valid' AND c.team_id = v_team)
                       ORDER BY c.issue_date DESC)
        FROM sim.certificates c WHERE c.user_id = v_s.user_id AND c.issue_date BETWEEN v_from AND v_to), '[]'::jsonb) END);
END;
$$;

-- ── Assignments (T5) ─────────────────────────────────────────────────────────
-- p_payload: { cohort_id, title, instructions, kind 'path'|'scenario', path_id, scenario_id, role_id, due_date, pass_mark }
CREATE OR REPLACE FUNCTION sim.tb_assignment_save(p_assignment UUID, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_old    sim.training_assignments;
  v_cohort UUID;
  v_team   UUID;
  v_title  TEXT := btrim(COALESCE(p_payload ->> 'title', ''));
  v_instr  TEXT := NULLIF(btrim(COALESCE(p_payload ->> 'instructions', '')), '');
  v_kind   TEXT := COALESCE(p_payload ->> 'kind', '');
  v_path   UUID;
  v_scen   UUID;
  v_due    DATE;
  v_pass   INTEGER;
  v_id     UUID;
  r        RECORD;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF p_assignment IS NOT NULL THEN
    v_old := (SELECT a FROM sim.training_assignments a WHERE a.id = p_assignment AND NOT a.is_deleted);
    IF v_old.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
    v_cohort := v_old.cohort_id;
  ELSE
    BEGIN v_cohort := NULLIF(p_payload ->> 'cohort_id', '')::UUID; EXCEPTION WHEN OTHERS THEN RETURN public.pe_fail('cohort_unknown'); END;
  END IF;
  v_team := (SELECT c.team_id FROM sim.training_cohorts c WHERE c.id = v_cohort AND NOT c.is_deleted);
  IF v_team IS NULL OR v_cohort NOT IN (SELECT sim.tb_my_cohort_ids(v_team)) THEN RETURN public.pe_fail('cohort_unknown'); END IF;
  IF NOT sim.tb_team_writable(v_team) THEN RETURN public.pe_fail('team_not_active'); END IF;
  IF char_length(v_title) NOT BETWEEN 1 AND 160 THEN RETURN public.pe_fail('title_invalid'); END IF;
  IF char_length(COALESCE(v_instr, '')) > 2000 THEN RETURN public.pe_fail('instructions_too_long'); END IF;
  IF v_kind NOT IN ('path', 'scenario') THEN RETURN public.pe_fail('kind_invalid'); END IF;
  BEGIN
    v_path := NULLIF(p_payload ->> 'path_id', '')::UUID;
    v_scen := NULLIF(p_payload ->> 'scenario_id', '')::UUID;
    v_due := NULLIF(p_payload ->> 'due_date', '')::DATE;
    v_pass := NULLIF(p_payload ->> 'pass_mark', '')::INTEGER;
  EXCEPTION WHEN OTHERS THEN RETURN public.pe_fail('value_invalid');
  END;
  IF v_kind = 'path' AND NOT EXISTS (SELECT 1 FROM sim.learning_paths p WHERE p.id = v_path AND p.is_active) THEN RETURN public.pe_fail('path_unknown'); END IF;
  IF v_kind = 'scenario' AND NOT EXISTS (SELECT 1 FROM sim.scenarios s WHERE s.id = v_scen AND COALESCE(s.is_active, TRUE)) THEN RETURN public.pe_fail('scenario_unknown'); END IF;
  IF v_pass IS NOT NULL AND v_pass NOT BETWEEN 1 AND 100 THEN RETURN public.pe_fail('pass_mark_invalid'); END IF;
  IF v_due IS NOT NULL AND v_due < CURRENT_DATE AND (v_old.id IS NULL OR v_due IS DISTINCT FROM v_old.due_date) THEN
    RETURN public.pe_fail('due_in_past');
  END IF;

  IF v_old.id IS NULL THEN
    INSERT INTO sim.training_assignments (cohort_id, title, instructions, kind, path_id, scenario_id, role_id, due_date, pass_mark, created_by, updated_by)
    VALUES (v_cohort, v_title, v_instr, v_kind, CASE WHEN v_kind = 'path' THEN v_path END, CASE WHEN v_kind = 'scenario' THEN v_scen END,
            NULLIF(btrim(COALESCE(p_payload ->> 'role_id', '')), ''), v_due, CASE WHEN v_kind = 'scenario' THEN v_pass END, auth.uid(), auth.uid())
    RETURNING id INTO v_id;
    -- Tell the cohort's learners.
    FOR r IN SELECT s.user_id FROM sim.training_cohort_members m JOIN sim.team_subscription_seats s ON s.id = m.seat_id
              WHERE m.cohort_id = v_cohort AND s.status = 'claimed' AND s.user_id IS NOT NULL LOOP
      PERFORM sim.tb_notify(r.user_id, 'sim_training_assignment_set',
                            jsonb_build_object('title', v_title, 'due', COALESCE(to_char(v_due, 'YYYY-MM-DD'), 'no due date')),
                            '/simulator/practice-training-team/my', TRUE, 'asg:' || v_id::TEXT || ':' || r.user_id::TEXT);
    END LOOP;
  ELSE
    v_id := v_old.id;
    UPDATE sim.training_assignments SET title = v_title, instructions = v_instr, kind = v_kind,
           path_id = CASE WHEN v_kind = 'path' THEN v_path END, scenario_id = CASE WHEN v_kind = 'scenario' THEN v_scen END,
           role_id = NULLIF(btrim(COALESCE(p_payload ->> 'role_id', '')), ''), due_date = v_due,
           pass_mark = CASE WHEN v_kind = 'scenario' THEN v_pass END, updated_by = auth.uid(), updated_at = NOW()
     WHERE id = v_id;
    IF v_due IS DISTINCT FROM v_old.due_date THEN
      DELETE FROM sim.training_assignment_reminders WHERE assignment_id = v_id;   -- new date, new reminders
    END IF;
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'id', v_id,
                            'reference', (SELECT NULLIF(a.assignment_reference, '') FROM sim.training_assignments a WHERE a.id = v_id));
END;
$$;

CREATE OR REPLACE FUNCTION sim.tb_assignment_get(p_ref TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_a    sim.training_assignments;
  v_team UUID;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  v_a := (SELECT a FROM sim.training_assignments a
           WHERE NOT a.is_deleted AND (a.assignment_reference = p_ref OR (p_ref ~* '^[0-9a-f-]{36}$' AND a.id::TEXT = lower(p_ref))) LIMIT 1);
  v_team := (SELECT c.team_id FROM sim.training_cohorts c WHERE c.id = v_a.cohort_id);
  IF v_a.id IS NULL OR v_a.cohort_id NOT IN (SELECT sim.tb_my_cohort_ids(v_team)) THEN RETURN public.pe_fail('not_found'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'writable', sim.tb_team_writable(v_team), 'team_id', v_team,
    'assignment', sim.tb_assignment_json(v_a),
    'learners', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('seat_id', s.id, 'name', COALESCE(sim.tb_name(s.user_id), s.invited_name, s.invited_email), 'seat_status', s.status)
                       || CASE WHEN s.user_id IS NULL THEN jsonb_build_object('status', 'not_joined')
                               ELSE COALESCE(sim.tb_assignment_state(v_a.id, s.user_id), '{}'::jsonb) END
             ORDER BY lower(COALESCE(s.invited_name, s.invited_email)))
        FROM sim.training_cohort_members m JOIN sim.team_subscription_seats s ON s.id = m.seat_id
       WHERE m.cohort_id = v_a.cohort_id AND s.status <> 'revoked'), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION sim.tb_assignment_delete(p_assignment UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_cohort UUID := (SELECT a.cohort_id FROM sim.training_assignments a WHERE a.id = p_assignment AND NOT a.is_deleted);
  v_team   UUID := (SELECT c.team_id FROM sim.training_cohorts c WHERE c.id = v_cohort);
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF v_cohort IS NULL OR v_cohort NOT IN (SELECT sim.tb_my_cohort_ids(v_team)) THEN RETURN public.pe_fail('not_found'); END IF;
  UPDATE sim.training_assignments SET is_deleted = TRUE, deleted_at = NOW(), updated_by = auth.uid(), updated_at = NOW() WHERE id = p_assignment;
  RETURN jsonb_build_object('ok', TRUE, 'id', p_assignment);
END;
$$;

-- Learning paths and scenarios to choose from (assignment form).
CREATE OR REPLACE FUNCTION sim.tb_assignment_options()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  RETURN jsonb_build_object('ok', TRUE,
    'paths', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'role', p.role_id) ORDER BY lower(p.title), p.created_at)
                         FROM sim.learning_paths p WHERE p.is_active), '[]'::jsonb),
    'scenarios', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'difficulty', s.difficulty_level) ORDER BY lower(s.name), s.created_at)
                             FROM sim.scenarios s WHERE COALESCE(s.is_active, TRUE)), '[]'::jsonb),
    'roles', COALESCE((SELECT jsonb_agg(DISTINCT rc.role_id) FROM sim.role_competencies rc WHERE rc.is_active), '[]'::jsonb));
END;
$$;

-- ── The learner's own view (T4, T5, T7) ──────────────────────────────────────
CREATE OR REPLACE FUNCTION sim.tb_my_training(p_role TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  v_role := COALESCE(NULLIF(p_role, ''),
                     (SELECT r.selected_role FROM sim.simulation_runs r WHERE r.user_id = auth.uid() AND r.status = 'completed' AND r.selected_role IS NOT NULL
                       GROUP BY r.selected_role ORDER BY COUNT(*) DESC LIMIT 1),
                     'project_manager');
  RETURN jsonb_build_object('ok', TRUE,
    'on_team', EXISTS (SELECT 1 FROM sim.team_subscription_seats s WHERE s.user_id = auth.uid() AND s.status = 'claimed'),
    'teams', COALESCE((SELECT jsonb_agg(jsonb_build_object('team_name', COALESCE(NULLIF(t.team_name, ''), 'Training team'),
                                                           'owner_name', sim.tb_name(t.owner_user_id), 'status', t.status, 'claimed_at', s.claimed_at))
                         FROM sim.team_subscription_seats s JOIN sim.team_subscriptions t ON t.id = s.team_subscription_id
                        WHERE s.user_id = auth.uid() AND s.status = 'claimed'), '[]'::jsonb),
    'assignments', COALESCE((
      SELECT jsonb_agg(sim.tb_assignment_json(a) || COALESCE(sim.tb_assignment_state(a.id, auth.uid()), '{}'::jsonb)
                       ORDER BY a.due_date NULLS LAST, lower(a.title))
        FROM sim.training_assignments a
       WHERE NOT a.is_deleted
         AND a.cohort_id IN (SELECT m.cohort_id FROM sim.training_cohort_members m JOIN sim.team_subscription_seats s ON s.id = m.seat_id
                              WHERE s.user_id = auth.uid() AND s.status = 'claimed')), '[]'::jsonb),
    'competence_role', v_role,
    'competence', sim.tb_competence(auth.uid(), v_role, NULL, NULL),
    'requests', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', q.id, 'status', q.status, 'comment', q.comment, 'created_at', q.created_at,
                                                             'decided_at', q.decided_at,
                                                             'certificate', (SELECT t.certificate_name FROM sim.certificate_templates t WHERE t.template_code = q.template_code))
                                           ORDER BY q.created_at DESC)
                            FROM sim.certificate_requests q WHERE q.user_id = auth.uid() AND q.status IN ('waiting', 'returned')), '[]'::jsonb),
    'certificates', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.certificate_name, 'number', c.certificate_number,
                                                                 'issue_date', c.issue_date, 'status', c.status, 'score', c.score,
                                                                 'competency_levels', c.competency_levels, 'revoke_reason', c.revoke_reason)
                                               ORDER BY c.issue_date DESC)
                                FROM sim.certificates c WHERE c.user_id = auth.uid()), '[]'::jsonb));
END;
$$;

-- ── Certificate decisions (T7, rule 53) and revoke ───────────────────────────
CREATE OR REPLACE FUNCTION sim.tb_certificate_decide(p_request UUID, p_approve BOOLEAN, p_comment TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_q    sim.certificate_requests := (SELECT q FROM sim.certificate_requests q WHERE q.id = p_request FOR UPDATE);
  v_t    sim.certificate_templates;
  v_cert UUID;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF v_q.id IS NULL OR v_q.team_id IS NULL OR sim.tb_role(v_q.team_id) IS NULL
     OR (sim.tb_role(v_q.team_id) <> 'owner' AND v_q.cohort_id NOT IN (SELECT sim.tb_my_cohort_ids(v_q.team_id))) THEN
    RETURN public.pe_fail('not_found');
  END IF;
  IF v_q.status <> 'waiting' THEN RETURN public.pe_fail('already_decided'); END IF;
  IF char_length(btrim(COALESCE(p_comment, ''))) = 0 THEN RETURN public.pe_fail('comment_required'); END IF;
  IF char_length(p_comment) > 2000 THEN RETURN public.pe_fail('comment_too_long'); END IF;
  IF v_q.user_id = auth.uid() THEN RETURN public.pe_fail('own_request'); END IF;
  IF p_approve IS NULL THEN RETURN public.pe_fail('decision_required'); END IF;
  IF p_approve THEN
    v_t := (SELECT t FROM sim.certificate_templates t WHERE t.template_code = v_q.template_code);
    IF v_t.id IS NULL THEN RETURN public.pe_fail('template_unknown'); END IF;
    v_cert := sim.tb_issue_certificate(v_q.user_id, v_t, v_q.team_id, COALESCE(v_q.evidence -> 'competence' -> 'competencies', '[]'::jsonb),
                                       NULLIF(v_q.evidence ->> 'score', '')::NUMERIC,
                                       jsonb_build_object('confirmed_by', sim.tb_name(auth.uid()), 'request_id', v_q.id));
  ELSE
    PERFORM sim.tb_notify(v_q.user_id, 'sim_training_certificate_returned',
                          jsonb_build_object('certificate', (SELECT t.certificate_name FROM sim.certificate_templates t WHERE t.template_code = v_q.template_code),
                                             'comment', btrim(p_comment)),
                          '/simulator/practice-training-team/my', TRUE, 'certret:' || v_q.id::TEXT);
  END IF;
  UPDATE sim.certificate_requests SET status = CASE WHEN p_approve THEN 'approved' ELSE 'returned' END, decided_by = auth.uid(),
         decided_at = NOW(), comment = btrim(p_comment), certificate_id = v_cert, updated_at = NOW()
   WHERE id = v_q.id;
  RETURN jsonb_build_object('ok', TRUE, 'id', v_q.id, 'certificate_id', v_cert);
END;
$$;

-- Revoke a certificate issued while the learner was on this team (owner, or an instructor of a cohort the learner is in).
CREATE OR REPLACE FUNCTION sim.tb_certificate_revoke(p_certificate UUID, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_c sim.certificates := (SELECT c FROM sim.certificates c WHERE c.id = p_certificate FOR UPDATE);
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF v_c.id IS NULL OR v_c.team_id IS NULL OR sim.tb_role(v_c.team_id) IS NULL
     OR NOT EXISTS (SELECT 1 FROM sim.team_subscription_seats s WHERE s.team_subscription_id = v_c.team_id AND s.user_id = v_c.user_id
                      AND s.id IN (SELECT sim.tb_my_seat_ids(v_c.team_id))) THEN
    RETURN public.pe_fail('not_found');
  END IF;
  IF v_c.status = 'revoked' THEN RETURN public.pe_fail('already_revoked'); END IF;
  IF char_length(btrim(COALESCE(p_reason, ''))) = 0 THEN RETURN public.pe_fail('reason_required'); END IF;
  IF char_length(p_reason) > 2000 THEN RETURN public.pe_fail('reason_too_long'); END IF;
  UPDATE sim.certificates SET status = 'revoked', revoked_at = NOW(), revoked_by = auth.uid(), revoke_reason = btrim(p_reason)
   WHERE id = v_c.id;
  PERFORM sim.tb_notify(v_c.user_id, 'sim_training_certificate_revoked',
                        jsonb_build_object('certificate', v_c.certificate_name, 'number', v_c.certificate_number, 'reason', btrim(p_reason)),
                        '/simulator/exams/certificates', TRUE, 'certrev:' || v_c.id::TEXT);
  RETURN jsonb_build_object('ok', TRUE, 'id', v_c.id);
END;
$$;

-- The learner's own certificate for the PDF (number, verification address data).
CREATE OR REPLACE FUNCTION sim.tb_my_certificate(p_number TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_c sim.certificates := (SELECT c FROM sim.certificates c WHERE c.certificate_number = p_number AND c.user_id = auth.uid());
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF v_c.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'certificate', jsonb_build_object(
    'number', v_c.certificate_number, 'name', v_c.certificate_name, 'learner_name', sim.tb_name(v_c.user_id),
    'issue_date', v_c.issue_date, 'status', v_c.status, 'score', v_c.score, 'competency_levels', v_c.competency_levels,
    'team_name', (SELECT NULLIF(t.team_name, '') FROM sim.team_subscriptions t WHERE t.id = v_c.team_id)));
END;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Part C — public verification (T8): no sign-in, granted to anon
-- ═════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION sim.tb_verify_certificate(p_number TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_c sim.certificates;
BEGIN
  IF p_number IS NULL OR char_length(p_number) NOT BETWEEN 4 AND 60 OR p_number !~ '^[A-Za-z0-9-]+$' THEN
    RETURN public.pe_fail('not_found');
  END IF;
  v_c := (SELECT c FROM sim.certificates c WHERE upper(c.certificate_number) = upper(btrim(p_number)) LIMIT 1);
  IF v_c.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'certificate', jsonb_build_object(
    'number', v_c.certificate_number, 'title', v_c.certificate_name, 'learner_name', sim.tb_name(v_c.user_id),
    'issue_date', v_c.issue_date, 'status', COALESCE(v_c.status, 'valid'), 'revoked_at', v_c.revoked_at,
    'competencies', COALESCE((SELECT jsonb_agg(jsonb_build_object('label', e ->> 'label', 'level', e ->> 'level'))
                                FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_c.competency_levels) = 'array' THEN v_c.competency_levels ELSE '[]'::jsonb END) e
                               WHERE COALESCE(e ->> 'level', 'not_rated') <> 'not_rated'), '[]'::jsonb)));
END;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Part D — buying, renewing, adding seats (T9, T9a, T14)
-- ═════════════════════════════════════════════════════════════════════════════
-- Price of an action. add_seats is pro rata for the days left until the team's end date (per-seat price per
-- period × days left / period days). Used by the buy page (quote)
-- and by public.sim_team_apply_payment (check), so both use the same sum.
CREATE OR REPLACE FUNCTION sim.tb_price(p_action TEXT, p_seats INTEGER, p_cycle TEXT, p_team UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_t      sim.team_subscriptions;
  v_cycle  TEXT := p_cycle;
  v_seats  INTEGER := p_seats;
  v_price  NUMERIC;
  v_cur    TEXT;
  v_days   INTEGER;
  v_left   INTEGER;
  v_amount NUMERIC;
BEGIN
  IF p_action NOT IN ('buy', 'renew', 'add_seats') THEN RETURN public.pe_fail('action_invalid'); END IF;
  IF p_action <> 'buy' THEN
    v_t := (SELECT t FROM sim.team_subscriptions t WHERE t.id = p_team);
    IF v_t.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
    v_cycle := COALESCE(v_t.billing_cycle, 'monthly');
    IF p_action = 'renew' THEN v_seats := v_t.seat_limit; END IF;
  END IF;
  IF v_cycle NOT IN ('monthly', 'yearly') THEN RETURN public.pe_fail('cycle_invalid'); END IF;
  IF v_seats IS NULL OR v_seats < 1 OR v_seats > 5000 THEN RETURN public.pe_fail('seats_invalid'); END IF;
  IF p_action = 'buy' AND v_seats < (sim.tb_settings()).min_seats THEN
    RETURN public.pe_fail('below_minimum', jsonb_build_object('min_seats', (sim.tb_settings()).min_seats));
  END IF;
  SELECT p.price, p.currency INTO v_price, v_cur
    FROM public.subscription_plans p WHERE p.plan_type = 'sim_team' AND p.billing_cycle = v_cycle AND p.is_active
   ORDER BY p.display_order LIMIT 1;
  IF v_price IS NULL OR v_price <= 0 THEN RETURN public.pe_fail('price_not_set'); END IF;
  v_days := CASE WHEN v_cycle = 'yearly' THEN 365 ELSE 30 END;
  IF p_action = 'add_seats' THEN
    IF v_t.status <> 'active' OR v_t.expires_at IS NULL OR v_t.expires_at <= NOW() THEN RETURN public.pe_fail('team_not_active'); END IF;
    v_left := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_t.expires_at - NOW())) / 86400)::INTEGER);
    v_amount := ROUND(v_price * v_seats * v_left / v_days, 2);
  ELSE
    IF p_action = 'renew' AND v_t.status NOT IN ('active', 'grace') THEN RETURN public.pe_fail('team_ended'); END IF;
    v_amount := ROUND(v_price * v_seats, 2);
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'action', p_action, 'seats', v_seats, 'billing_cycle', v_cycle, 'price_per_seat', v_price,
                            'currency', v_cur, 'days_left', v_left, 'period_days', v_days, 'amount', v_amount);
END;
$$;

-- Quote for the signed-in person (buy page, renew / add seats on the Seats tab).
CREATE OR REPLACE FUNCTION sim.tb_price_quote(p_action TEXT, p_seats INTEGER, p_cycle TEXT, p_team UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF NOT sim.tb_on() THEN RETURN public.pe_fail('module_off'); END IF;
  IF p_action <> 'buy' AND sim.tb_role(p_team) IS DISTINCT FROM 'owner' THEN RETURN public.pe_fail('not_allowed'); END IF;
  RETURN sim.tb_price(p_action, p_seats, p_cycle, p_team);
END;
$$;

-- Paynow webhook (service role) for a paid 'sim_team' transaction. Reads the transaction's metadata
-- { product: 'sim_team', action, seats, billing_cycle, team_id, team_name, initiated_by_auth_user_id }, re-checks the
-- price and applies it once per Paynow reference. Answers { ok, reason } — never raises.
CREATE OR REPLACE FUNCTION public.sim_team_apply_payment(p_reference TEXT, p_amount NUMERIC, p_paynow_reference TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_meta   JSONB;
  v_payer  UUID;
  v_action TEXT;
  v_team   UUID;
  v_t      sim.team_subscriptions;
  v_quote  JSONB;
  v_from   TIMESTAMPTZ;
  v_to     TIMESTAMPTZ;
  v_step   INTERVAL;
  v_seats  INTEGER;
BEGIN
  IF COALESCE(p_paynow_reference, '') = '' OR COALESCE(p_reference, '') = '' THEN RETURN public.pe_fail('reference_missing'); END IF;
  IF EXISTS (SELECT 1 FROM sim.team_payments p WHERE p.paynow_reference = p_paynow_reference) THEN
    RETURN jsonb_build_object('ok', TRUE, 'already_applied', TRUE);
  END IF;
  v_meta := (SELECT pt.metadata FROM public.payment_transactions pt WHERE pt.reference = p_reference LIMIT 1);
  IF v_meta IS NULL OR v_meta ->> 'product' IS DISTINCT FROM 'sim_team' THEN RETURN public.pe_fail('transaction_unknown'); END IF;
  BEGIN
    v_payer := NULLIF(v_meta ->> 'initiated_by_auth_user_id', '')::UUID;
    v_team := NULLIF(v_meta ->> 'team_id', '')::UUID;
    v_seats := NULLIF(v_meta ->> 'seats', '')::INTEGER;
  EXCEPTION WHEN OTHERS THEN RETURN public.pe_fail('metadata_invalid');
  END;
  v_action := v_meta ->> 'action';
  IF v_payer IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users au WHERE au.id = v_payer) THEN RETURN public.pe_fail('payer_unknown'); END IF;
  IF v_action IN ('renew', 'add_seats') THEN
    v_t := (SELECT t FROM sim.team_subscriptions t WHERE t.id = v_team FOR UPDATE);
    IF v_t.id IS NULL OR v_t.owner_user_id <> v_payer THEN RETURN public.pe_fail('not_owner'); END IF;
  ELSIF v_action <> 'buy' THEN
    RETURN public.pe_fail('action_invalid');
  END IF;
  v_quote := sim.tb_price(v_action, v_seats, v_meta ->> 'billing_cycle', v_team);
  IF (v_quote ->> 'ok')::BOOLEAN IS NOT TRUE THEN RETURN v_quote; END IF;
  IF p_amount IS NULL OR p_amount + 0.01 < (v_quote ->> 'amount')::NUMERIC THEN
    RETURN public.pe_fail('amount_too_low', jsonb_build_object('expected', v_quote -> 'amount'));
  END IF;
  v_step := CASE WHEN v_quote ->> 'billing_cycle' = 'yearly' THEN INTERVAL '1 year' ELSE INTERVAL '1 month' END;

  IF v_action = 'buy' THEN
    v_from := NOW();
    v_to := NOW() + v_step;
    INSERT INTO sim.team_subscriptions (owner_user_id, plan_id, seat_limit, status, started_at, expires_at, billing_cycle, amount_paid, currency, team_name)
    VALUES (v_payer, (SELECT p.id FROM public.subscription_plans p WHERE p.plan_type = 'sim_team' AND p.billing_cycle = v_quote ->> 'billing_cycle' AND p.is_active ORDER BY p.display_order LIMIT 1),
            (v_quote ->> 'seats')::INTEGER, 'active', v_from, v_to, v_quote ->> 'billing_cycle', p_amount, v_quote ->> 'currency',
            NULLIF(left(btrim(COALESCE(v_meta ->> 'team_name', '')), 120), ''))
    RETURNING id INTO v_team;
  ELSIF v_action = 'renew' THEN
    v_from := GREATEST(COALESCE(v_t.expires_at, NOW()), NOW());
    v_to := v_from + v_step;
    UPDATE sim.team_subscriptions SET status = 'active', expires_at = v_to, grace_until = NULL, amount_paid = p_amount WHERE id = v_team;
  ELSE
    v_from := NOW();
    v_to := v_t.expires_at;
    UPDATE sim.team_subscriptions SET seat_limit = seat_limit + (v_quote ->> 'seats')::INTEGER WHERE id = v_team;
  END IF;

  INSERT INTO sim.team_payments (team_id, payer_user_id, reference, paynow_reference, action, seats, billing_cycle, amount, currency, period_start, period_end)
  VALUES (v_team, v_payer, p_reference, p_paynow_reference, v_action, (v_quote ->> 'seats')::INTEGER, v_quote ->> 'billing_cycle',
          p_amount, v_quote ->> 'currency', v_from, v_to);
  PERFORM sim.tb_notify(v_payer, 'sim_training_payment_received',
                        jsonb_build_object('amount', to_char(p_amount, 'FM999G999G990D00'), 'currency', v_quote ->> 'currency',
                                           'until', to_char(v_to, 'YYYY-MM-DD')),
                        '/simulator/practice-training-team', TRUE, 'pay:' || p_paynow_reference);
  RETURN jsonb_build_object('ok', TRUE, 'team_id', v_team, 'action', v_action, 'expires_at', v_to);
END;
$$;

-- Daily (sim_training.remind, v1743): active past its end → grace (read-only); grace past grace_until → ended
-- (team seats end, history kept history_months). Returns counts.
CREATE OR REPLACE FUNCTION sim.tb_run_expiry()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_set   sim.training_settings := sim.tb_settings();
  v_grace INTEGER := 0;
  v_ended INTEGER := 0;
  r       RECORD;
BEGIN
  FOR r IN UPDATE sim.team_subscriptions t SET status = 'grace', grace_until = t.expires_at + make_interval(days => v_set.grace_days)
            WHERE t.status = 'active' AND t.expires_at IS NOT NULL AND t.expires_at <= NOW()
              AND (t.plan_id IS NULL OR EXISTS (SELECT 1 FROM public.subscription_plans p WHERE p.id = t.plan_id AND p.plan_type = 'sim_team'))
            RETURNING t.id, t.owner_user_id, t.grace_until LOOP
    v_grace := v_grace + 1;
    PERFORM sim.tb_notify(r.owner_user_id, 'sim_training_team_grace', jsonb_build_object('until', to_char(r.grace_until, 'YYYY-MM-DD')),
                          '/simulator/practice-training-team', TRUE, 'grace:' || r.id::TEXT || ':' || to_char(r.grace_until, 'YYYYMMDD'));
  END LOOP;
  FOR r IN UPDATE sim.team_subscriptions t SET status = 'ended', ended_at = NOW(),
                  history_until = NOW() + make_interval(months => v_set.history_months)
            WHERE t.status = 'grace' AND t.grace_until IS NOT NULL AND t.grace_until <= NOW()
            RETURNING t.id, t.owner_user_id LOOP
    v_ended := v_ended + 1;
    UPDATE sim.simulator_subscriptions ss SET status = 'cancelled', cancelled_at = NOW()
     WHERE ss.status = 'active' AND ss.team_subscription_seat_id IN (SELECT s.id FROM sim.team_subscription_seats s WHERE s.team_subscription_id = r.id);
    PERFORM sim.tb_notify(r.owner_user_id, 'sim_training_team_ended', jsonb_build_object('months', v_set.history_months),
                          '/simulator/practice-training-team', TRUE, 'ended:' || r.id::TEXT);
  END LOOP;
  RETURN jsonb_build_object('grace', v_grace, 'ended', v_ended);
END;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Part E — grants
-- ═════════════════════════════════════════════════════════════════════════════
DO $do$
DECLARE
  f TEXT;
BEGIN
  -- Internal helpers: no client access.
  FOREACH f IN ARRAY ARRAY[
    'sim.tb_on()', 'sim.tb_settings()', 'sim.tb_role(uuid)', 'sim.tb_team_writable(uuid)', 'sim.tb_team_readable(uuid)',
    'sim.tb_my_cohort_ids(uuid)', 'sim.tb_my_seat_ids(uuid)', 'sim.tb_in_window(uuid,uuid,timestamptz)', 'sim.tb_name(uuid)',
    'sim.tb_email(uuid)', 'sim.tb_run_score(uuid)', 'sim.tb_notify(uuid,text,jsonb,text,boolean,text)',
    'sim.tb_email_to(text,text,text,text,text)', 'sim.tb_message(text,jsonb)', 'sim.tb_competence(uuid,text,timestamptz,timestamptz)',
    'sim.tb_assignment_done(uuid,uuid)', 'sim.tb_assignment_state(uuid,uuid)', 'sim.tb_assignment_json(sim.training_assignments)',
    'sim.tb_new_certificate_number(text)',
    'sim.tb_issue_certificate(uuid,sim.certificate_templates,uuid,jsonb,numeric,jsonb)', 'sim.tb_certificate_check(uuid)',
    'sim.tb_seat_json(sim.team_subscription_seats)', 'sim.tb_price(text,integer,text,uuid)', 'sim.tb_run_expiry()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  -- Client functions (signed in).
  FOREACH f IN ARRAY ARRAY[
    'sim.tb_my_teams()', 'sim.tb_team_get(uuid)', 'sim.tb_team_rename(uuid,text)',
    'sim.tb_instructor_invite(uuid,text,text)', 'sim.tb_instructor_invite_info(text)', 'sim.tb_instructor_accept(text)',
    'sim.tb_instructor_remove(uuid)', 'sim.tb_invite_bulk(uuid,jsonb,boolean)', 'sim.tb_invite(uuid,text,text,uuid[])',
    'sim.tb_invite_resend(uuid)', 'sim.tb_seat_revoke(uuid)', 'sim.tb_cohort_save(uuid,uuid,jsonb)', 'sim.tb_cohort_get(text)',
    'sim.tb_cohort_delete(uuid)', 'sim.tb_learners(uuid,uuid)', 'sim.tb_learner_detail(uuid,text)',
    'sim.tb_assignment_save(uuid,jsonb)', 'sim.tb_assignment_get(text)', 'sim.tb_assignment_delete(uuid)',
    'sim.tb_assignment_options()', 'sim.tb_my_training(text)', 'sim.tb_certificate_decide(uuid,boolean,text)',
    'sim.tb_certificate_revoke(uuid,text)', 'sim.tb_my_certificate(text)', 'sim.tb_price_quote(text,integer,text,uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $do$;

-- Public verification page (no sign-in).
REVOKE ALL ON FUNCTION sim.tb_verify_certificate(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sim.tb_verify_certificate(TEXT) TO anon, authenticated, service_role;

-- Paynow webhook only.
REVOKE ALL ON FUNCTION public.sim_team_apply_payment(TEXT, NUMERIC, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sim_team_apply_payment(TEXT, NUMERIC, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';

-- Check: client functions present, verify open to anon.
SELECT (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'sim' AND p.proname LIKE 'tb\_%') AS tb_functions,
       has_function_privilege('anon', 'sim.tb_verify_certificate(text)', 'EXECUTE') AS verify_open_to_anon,
       has_function_privilege('anon', 'sim.tb_my_teams()', 'EXECUTE') AS my_teams_open_to_anon;
