-- =============================================================================
-- v1743 — v1373 Simulator for training buyers (module 8 of v1363): background jobs and message texts (rule 80)
-- Plan: projectplan/v1373_simulator_training_buyers_plan.md · Requires v1741, v1742.
--
--   sim_training.certificate_check  SQL, every 10 minutes UTC: learners whose run finished, run-end assessment arrived
--                                   or learning-path module was completed (queued by triggers below into
--                                   sim.training_certificate_pending) get the certificate rules applied (T7).
--   sim_training.remind             SQL, daily 08:00 UTC: team expiry (grace, ended), renewal reminders 14 / 3 days
--                                   before the end, assignment reminders N days before the due date and once overdue.
--   sim_training.digest             SQL, Mondays 07:00 UTC: one weekly digest per instructor and owner.
--   sim_training.email              handler: one email with a link <SIMULATOR_SITE_URL><path> (invites, notices).
-- Every job is idempotent: markers in training_assignment_reminders / training_team_notices / the pending table.
-- Idempotent.
-- =============================================================================

-- ── 1. Message texts (rule 25.1; {placeholders} filled by bj_render) ─────────
INSERT INTO public.background_job_messages (message_key, title, body, description) VALUES
  ('sim_training_instructor_invite', 'You are invited to teach on {team}',
   E'{owner} has asked you to be an instructor on {team} in the Project Nidus Simulator.\n\nOpen the link to accept. You can sign in with any account.',
   'v1373: the team owner named an instructor (email to the invited address).'),
  ('sim_training_seat_invite', 'You have a Simulator seat on {team}',
   E'{owner} has given you a seat on {team} in the Project Nidus Simulator.\n\nOpen the link to claim it. While you hold the seat, the team''s instructors can see your practice results.',
   'v1373: a learner was given a seat (email to the invited address).'),
  ('sim_training_assignment_set', 'New training task: {title}',
   E'Your instructor set "{title}" (due {due}).\n\nOpen My training to start.',
   'v1373: an instructor set an assignment for a cohort (each learner).'),
  ('sim_training_assignment_due', 'Training task due on {due}: {title}',
   E'"{title}" is due on {due} and is not finished yet.',
   'v1373: the set number of days before an assignment is due (each learner who has not finished it).'),
  ('sim_training_assignment_overdue', 'Training task overdue: {title}',
   E'"{title}" was due on {due} and is not finished yet.',
   'v1373: the day after an assignment''s due date (each learner who has not finished it).'),
  ('sim_training_certificate_issued', 'Certificate issued: {certificate}',
   E'Well done. Your certificate "{certificate}" ({number}) is ready on your Certificates page. Anyone can check it on the public verification page.',
   'v1373: the server issued a certificate (to the learner).'),
  ('sim_training_certificate_waiting', '{learner} is ready for a certificate',
   E'{learner} meets the rules for "{certificate}". Please confirm or return it with a comment on the Training team page.',
   'v1373: a learner in a cohort that requires confirmation met the certificate rules (cohort instructors and owner).'),
  ('sim_training_certificate_returned', 'Certificate not confirmed yet: {certificate}',
   E'Your instructor did not confirm "{certificate}" yet.\n\nComment: {comment}',
   'v1373: an instructor returned a certificate request (to the learner).'),
  ('sim_training_certificate_revoked', 'Certificate revoked: {certificate}',
   E'Certificate "{certificate}" ({number}) was revoked.\n\nReason: {reason}',
   'v1373: a certificate was revoked (to the learner).'),
  ('sim_training_payment_received', 'Payment received: {currency} {amount}',
   E'Thank you. Your training team is paid up to {until}.',
   'v1373: a team payment was applied (to the payer).'),
  ('sim_training_renewal_due', 'Your training team ends on {until}',
   E'Your training team''s paid period ends on {until}. Renew on the Training team page to keep your learners'' seats.',
   'v1373: 14 and 3 days before a team''s paid period ends (to the owner).'),
  ('sim_training_team_grace', 'Your training team has ended its paid period',
   E'Your training team is read-only until {until}. Renew before then to keep your learners'' seats.',
   'v1373: a team''s paid period ended; grace period started (to the owner).'),
  ('sim_training_team_ended', 'Your training team has ended',
   E'Your learners'' team seats have ended. You can still read the team''s results for {months} months.',
   'v1373: the grace period ended (to the owner).'),
  ('sim_training_digest', 'Weekly training summary: {team}',
   E'This week on {team}:\n- Learners with overdue tasks: {overdue}\n- Certificates waiting for you: {waiting}\n- Certificates issued in the last 7 days: {issued}',
   'v1373: weekly digest (each instructor and the owner).')
ON CONFLICT (message_key) DO UPDATE SET
  title = EXCLUDED.title, body = EXCLUDED.body, description = EXCLUDED.description, updated_at = NOW();

-- ── 2. Learners waiting for a certificate check ──────────────────────────────
CREATE TABLE IF NOT EXISTS sim.training_certificate_pending (
  user_id    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  queued_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE sim.training_certificate_pending ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sim.training_certificate_pending FROM anon, authenticated;

CREATE OR REPLACE FUNCTION sim.tb_queue_certificate_check(p_user UUID)
RETURNS VOID
LANGUAGE sql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
  INSERT INTO sim.training_certificate_pending (user_id) SELECT p_user WHERE p_user IS NOT NULL
  ON CONFLICT (user_id) DO NOTHING;
$$;
REVOKE ALL ON FUNCTION sim.tb_queue_certificate_check(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION sim.trg_tb_queue_from_run()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
BEGIN
  IF NEW.status = 'completed' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'completed') THEN
    PERFORM sim.tb_queue_certificate_check(NEW.user_id);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_tb_queue_from_run ON sim.simulation_runs;
CREATE TRIGGER trg_tb_queue_from_run AFTER INSERT OR UPDATE OF status ON sim.simulation_runs
  FOR EACH ROW EXECUTE FUNCTION sim.trg_tb_queue_from_run();

CREATE OR REPLACE FUNCTION sim.trg_tb_queue_from_assessment()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
BEGIN
  IF NEW.assessment_point = 'run_end' THEN PERFORM sim.tb_queue_certificate_check(NEW.user_id); END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_tb_queue_from_assessment ON sim.ai_assessments;
CREATE TRIGGER trg_tb_queue_from_assessment AFTER INSERT ON sim.ai_assessments
  FOR EACH ROW EXECUTE FUNCTION sim.trg_tb_queue_from_assessment();

CREATE OR REPLACE FUNCTION sim.trg_tb_queue_from_path()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
BEGIN
  IF NEW.status = 'completed' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'completed') THEN
    PERFORM sim.tb_queue_certificate_check(NEW.user_id);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_tb_queue_from_path ON sim.learning_path_progress;
CREATE TRIGGER trg_tb_queue_from_path AFTER INSERT OR UPDATE OF status ON sim.learning_path_progress
  FOR EACH ROW EXECUTE FUNCTION sim.trg_tb_queue_from_path();

-- Collaborative session scored → its participants.
DO $do$
BEGIN
  IF to_regclass('sim.collaborative_session_scores') IS NOT NULL THEN
    EXECUTE $f$
      CREATE OR REPLACE FUNCTION sim.trg_tb_queue_from_collab()
      RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
      SET search_path = sim, public SET row_security = off
      AS $b$
      BEGIN
        INSERT INTO sim.training_certificate_pending (user_id)
        SELECT DISTINCT p.user_id FROM sim.collaborative_session_participants p
         WHERE p.session_id = NEW.session_id AND p.user_id IS NOT NULL AND p.status = 'joined'
        ON CONFLICT (user_id) DO NOTHING;
        RETURN NEW;
      END;
      $b$;
    $f$;
    EXECUTE 'DROP TRIGGER IF EXISTS trg_tb_queue_from_collab ON sim.collaborative_session_scores';
    EXECUTE 'CREATE TRIGGER trg_tb_queue_from_collab AFTER INSERT OR UPDATE OF coordination_score ON sim.collaborative_session_scores
               FOR EACH ROW EXECUTE FUNCTION sim.trg_tb_queue_from_collab()';
  END IF;
END $do$;

-- ── 3. Job functions ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION sim.run_training_certificate_checks(p_context JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_dry     BOOLEAN := COALESCE((p_context ->> 'dry_run')::BOOLEAN, FALSE);
  v_users   UUID[];
  u         UUID;
  v_res     JSONB;
  v_issued  INTEGER := 0;
  v_req     INTEGER := 0;
  v_errors  JSONB := '[]'::jsonb;
BEGIN
  IF NOT sim.tb_on() THEN RETURN jsonb_build_object('skipped', 'module_off'); END IF;
  v_users := ARRAY(SELECT p.user_id FROM sim.training_certificate_pending p ORDER BY p.queued_at LIMIT 200);
  IF v_dry THEN RETURN jsonb_build_object('waiting', cardinality(v_users), 'dry_run', TRUE); END IF;
  FOREACH u IN ARRAY v_users LOOP
    BEGIN
      DELETE FROM sim.training_certificate_pending WHERE user_id = u;
      v_res := sim.tb_certificate_check(u);
      v_issued := v_issued + COALESCE((v_res ->> 'issued')::INTEGER, 0);
      v_req := v_req + COALESCE((v_res ->> 'requested')::INTEGER, 0);
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors || jsonb_build_object('user', u, 'error', SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('checked', cardinality(v_users), 'issued', v_issued, 'requested', v_req, 'errors', v_errors);
END;
$$;

CREATE OR REPLACE FUNCTION sim.run_training_reminders(p_context JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_dry     BOOLEAN := COALESCE((p_context ->> 'dry_run')::BOOLEAN, FALSE);
  v_set     sim.training_settings := sim.tb_settings();
  v_expiry  JSONB := '{}'::jsonb;
  v_renew   INTEGER := 0;
  v_asg     INTEGER := 0;
  v_errors  JSONB := '[]'::jsonb;
  v_kind    TEXT;
  r         RECORD;
  d         INTEGER;
BEGIN
  IF NOT sim.tb_on() THEN RETURN jsonb_build_object('skipped', 'module_off'); END IF;
  IF v_dry THEN RETURN jsonb_build_object('dry_run', TRUE); END IF;

  BEGIN
    v_expiry := sim.tb_run_expiry();
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || jsonb_build_object('step', 'expiry', 'error', SQLERRM);
  END;

  -- Renewal reminders: each day count in renewal_remind_days, once per team and end date.
  FOREACH d IN ARRAY v_set.renewal_remind_days LOOP
    FOR r IN SELECT t.id, t.owner_user_id, t.expires_at FROM sim.team_subscriptions t
              WHERE t.status = 'active' AND t.expires_at IS NOT NULL
                AND (t.expires_at AT TIME ZONE 'UTC')::DATE = (NOW() AT TIME ZONE 'UTC')::DATE + d LOOP
      BEGIN
        INSERT INTO sim.training_team_notices (team_id, kind, period)
        VALUES (r.id, 'renewal_' || d, to_char(r.expires_at AT TIME ZONE 'UTC', 'YYYYMMDD'))
        ON CONFLICT DO NOTHING;
        IF FOUND THEN
          PERFORM sim.tb_notify(r.owner_user_id, 'sim_training_renewal_due', jsonb_build_object('until', to_char(r.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')),
                                '/simulator/practice-training-team', TRUE, 'renew:' || r.id::TEXT || ':' || d);
          v_renew := v_renew + 1;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        v_errors := v_errors || jsonb_build_object('team', r.id, 'error', SQLERRM);
      END;
    END LOOP;
  END LOOP;

  -- Assignment reminders: learners holding a claimed seat on an active team, not finished.
  FOR r IN SELECT a.id AS assignment_id, a.title, a.due_date, s.id AS seat_id, s.user_id
             FROM sim.training_assignments a
             JOIN sim.training_cohorts c ON c.id = a.cohort_id AND NOT c.is_deleted
             JOIN sim.team_subscriptions t ON t.id = c.team_id AND t.status = 'active'
             JOIN sim.training_cohort_members m ON m.cohort_id = a.cohort_id
             JOIN sim.team_subscription_seats s ON s.id = m.seat_id AND s.status = 'claimed' AND s.user_id IS NOT NULL
            WHERE NOT a.is_deleted AND a.due_date IS NOT NULL
              AND a.due_date <= CURRENT_DATE + v_set.remind_days_before
              AND a.due_date >= CURRENT_DATE - 30 LOOP
    BEGIN
      v_kind := CASE WHEN r.due_date < CURRENT_DATE THEN 'overdue' ELSE 'before' END;
      CONTINUE WHEN COALESCE((sim.tb_assignment_done(r.assignment_id, r.user_id) ->> 'done')::BOOLEAN, FALSE);
      INSERT INTO sim.training_assignment_reminders (assignment_id, seat_id, kind) VALUES (r.assignment_id, r.seat_id, v_kind)
      ON CONFLICT DO NOTHING;
      CONTINUE WHEN NOT FOUND;
      PERFORM sim.tb_notify(r.user_id, CASE WHEN v_kind = 'overdue' THEN 'sim_training_assignment_overdue' ELSE 'sim_training_assignment_due' END,
                            jsonb_build_object('title', r.title, 'due', to_char(r.due_date, 'YYYY-MM-DD')),
                            '/simulator/practice-training-team/my', TRUE, 'asgrem:' || r.assignment_id::TEXT || ':' || r.seat_id::TEXT || ':' || v_kind);
      v_asg := v_asg + 1;
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors || jsonb_build_object('assignment', r.assignment_id, 'error', SQLERRM);
    END;
  END LOOP;

  RETURN jsonb_build_object('expiry', v_expiry, 'renewal_reminders', v_renew, 'assignment_reminders', v_asg, 'errors', v_errors);
END;
$$;

CREATE OR REPLACE FUNCTION sim.run_training_digest(p_context JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = sim, public SET row_security = off
AS $$
DECLARE
  v_dry    BOOLEAN := COALESCE((p_context ->> 'dry_run')::BOOLEAN, FALSE);
  v_week   TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'IYYY-IW');
  v_sent   INTEGER := 0;
  v_errors JSONB := '[]'::jsonb;
  v_cohorts UUID[];
  v_overdue INTEGER;
  v_waiting INTEGER;
  v_issued  INTEGER;
  r        RECORD;
BEGIN
  IF NOT sim.tb_on() THEN RETURN jsonb_build_object('skipped', 'module_off'); END IF;
  IF v_dry THEN RETURN jsonb_build_object('dry_run', TRUE); END IF;
  FOR r IN SELECT t.id AS team_id, COALESCE(NULLIF(t.team_name, ''), 'your training team') AS team_name, x.uid, x.is_owner
             FROM sim.team_subscriptions t
             CROSS JOIN LATERAL (
               SELECT t.owner_user_id AS uid, TRUE AS is_owner
               UNION
               SELECT i.user_id, FALSE FROM sim.training_instructors i WHERE i.team_id = t.id AND i.status = 'active' AND i.user_id IS NOT NULL) x
            WHERE t.status IN ('active', 'grace') LOOP
    BEGIN
      v_cohorts := CASE WHEN r.is_owner
                        THEN ARRAY(SELECT c.id FROM sim.training_cohorts c WHERE c.team_id = r.team_id AND NOT c.is_deleted)
                        ELSE ARRAY(SELECT ci.cohort_id FROM sim.training_cohort_instructors ci
                                     JOIN sim.training_instructors i ON i.id = ci.instructor_id
                                     JOIN sim.training_cohorts c ON c.id = ci.cohort_id AND NOT c.is_deleted
                                    WHERE i.user_id = r.uid AND i.team_id = r.team_id AND i.status = 'active') END;
      CONTINUE WHEN cardinality(v_cohorts) = 0;
      v_overdue := (SELECT COUNT(DISTINCT s.id) FROM sim.training_assignments a
                      JOIN sim.training_cohort_members m ON m.cohort_id = a.cohort_id
                      JOIN sim.team_subscription_seats s ON s.id = m.seat_id AND s.status = 'claimed' AND s.user_id IS NOT NULL
                     WHERE a.cohort_id = ANY (v_cohorts) AND NOT a.is_deleted AND a.due_date < CURRENT_DATE
                       AND NOT COALESCE((sim.tb_assignment_done(a.id, s.user_id) ->> 'done')::BOOLEAN, FALSE));
      v_waiting := (SELECT COUNT(*) FROM sim.certificate_requests q WHERE q.team_id = r.team_id AND q.status = 'waiting'
                       AND (r.is_owner OR q.cohort_id = ANY (v_cohorts)));
      v_issued := (SELECT COUNT(*) FROM sim.certificates ce WHERE ce.team_id = r.team_id AND ce.issue_date >= NOW() - INTERVAL '7 days');
      CONTINUE WHEN v_overdue = 0 AND v_waiting = 0 AND v_issued = 0;
      INSERT INTO sim.training_team_notices (team_id, kind, period) VALUES (r.team_id, 'digest:' || r.uid::TEXT, v_week)
      ON CONFLICT DO NOTHING;
      CONTINUE WHEN NOT FOUND;
      PERFORM sim.tb_notify(r.uid, 'sim_training_digest',
                            jsonb_build_object('team', r.team_name, 'overdue', v_overdue, 'waiting', v_waiting, 'issued', v_issued),
                            '/simulator/practice-training-team', TRUE, 'digest:' || r.team_id::TEXT || ':' || r.uid::TEXT || ':' || v_week);
      v_sent := v_sent + 1;
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors || jsonb_build_object('team', r.team_id, 'error', SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('sent', v_sent, 'errors', v_errors);
END;
$$;

REVOKE ALL ON FUNCTION sim.run_training_certificate_checks(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION sim.run_training_reminders(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION sim.run_training_digest(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sim.run_training_certificate_checks(JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION sim.run_training_reminders(JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION sim.run_training_digest(JSONB) TO service_role;

-- ── 4. Job catalogue (rule 80) ───────────────────────────────────────────────
SELECT public.background_job_register(
  p_code => 'sim_training.certificate_check',
  p_name => 'Simulator training certificates',
  p_kind => 'sql',
  p_description => 'Every 10 minutes: applies the certificate rules for learners whose run finished, run-end assessment arrived or learning-path module was completed; issues certificates or asks the cohort''s instructors to confirm (v1373 T7).',
  p_owner_system => 'simulator',
  p_sql_function => 'sim.run_training_certificate_checks',
  p_cron => '*/10 * * * *',
  p_time_basis => 'utc',
  p_timeout_seconds => 300
);

SELECT public.background_job_register(
  p_code => 'sim_training.remind',
  p_name => 'Simulator training reminders',
  p_kind => 'sql',
  p_description => 'Daily: moves teams past their end date to grace and then ended, reminds owners 14 and 3 days before the end, and reminds learners before an assignment is due and once when it is overdue (v1373 T5, T9a, T14).',
  p_owner_system => 'simulator',
  p_sql_function => 'sim.run_training_reminders',
  p_cron => '0 8 * * *',
  p_time_basis => 'utc',
  p_timeout_seconds => 600
);

SELECT public.background_job_register(
  p_code => 'sim_training.digest',
  p_name => 'Simulator training weekly digest',
  p_kind => 'sql',
  p_description => 'Mondays: one summary per instructor and team owner — learners with overdue tasks, certificates waiting, certificates issued (v1373 T5).',
  p_owner_system => 'simulator',
  p_sql_function => 'sim.run_training_digest',
  p_cron => '0 7 * * 1',
  p_time_basis => 'utc',
  p_timeout_seconds => 300
);

SELECT public.background_job_register(
  p_code => 'sim_training.email',
  p_name => 'Simulator training emails',
  p_kind => 'handler',
  p_description => 'Sends one Simulator training email (instructor and seat invitations, assignment and certificate notices, renewal reminders); the link is built from SIMULATOR_SITE_URL (v1373).',
  p_owner_system => 'simulator',
  p_timeout_seconds => 60,
  p_max_attempts => 5,
  p_batch_size => 50
);

INSERT INTO database_tables (table_name, table_description, is_system_table, is_active)
VALUES ('training_certificate_pending', 'Simulator training teams: learners waiting for the next certificate check — v1373', true, true)
ON CONFLICT (table_name) DO UPDATE SET table_description = EXCLUDED.table_description, is_system_table = EXCLUDED.is_system_table, updated_at = NOW();

DO $$ BEGIN RAISE NOTICE 'v1743_sim_training_jobs.sql completed'; END $$;
