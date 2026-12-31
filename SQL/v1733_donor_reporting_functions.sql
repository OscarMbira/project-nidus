-- =============================================================================
-- v1733 — v1372 Donor and grant reporting pack — functions (Platform public + Simulator sim)
-- PRD: projectprd/v1372_donor_grant_reporting_pack_PRD.md · Plan: projectplan/v1372_donor_grant_reporting_pack_plan.md
--
-- Part A  public.dr_* helpers that take p_schema ('public' | 'sim'): module check, roles, register records, risks,
--         exchange rates, people, numbers, notifications.
-- Part B  the donor_* functions. Each is written once and created in both schemas (public.donor_* for Platform,
--         sim.donor_* for the Simulator) from the same text, so both apps run the same logic on their own tables.
-- Part C  Platform only: publish an approved report to a client / donor portal (R10), organisation settings (R15).
--
-- Who may do what (R12):
--   read reports, start and write drafts, attach annexes     any member of the project
--   set up a grant, move due dates, submit                   the project manager or a PMO admin of the organisation
--   results sign-off                                         the project manager or a PMO admin
--   finance sign-off                                         the grant's finance approver or a PMO admin
--   (Platform: one person cannot give both sign-offs of the same submission)
--   open a correction version, templates, oversight          PMO admin
-- Simulator (R14): the learner owns the practice project and may do everything; submitting runs the practice donor
-- check at once (approve and update the registers, or return with reasons); no emails, no portal.
-- Every function answers { ok: false, reason } instead of raising.
-- Requires v1732 and modules 5 / 6 helpers (v1718 ma_*, v1725 pe_*). Idempotent.
-- =============================================================================

-- ═════════════════════════════════════════════════════════════════════════════
-- Part A — helpers
-- ═════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.dr_module_on(p_schema TEXT, p_account UUID, p_auth UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT p_account IS NOT NULL
     AND public.ma_app(p_schema, p_account) IN ('platform', 'simulator')
     AND public.module_available_for('donor_reporting', public.ma_app(p_schema, p_account), p_auth, p_account);
$$;

-- Effective settings of an organisation: its own row, else the system row (R15).
CREATE OR REPLACE FUNCTION public.dr_settings(p_account UUID)
RETURNS public.donor_reporting_settings
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT s FROM public.donor_reporting_settings s
   WHERE s.account_id = p_account OR s.account_id IS NULL
   ORDER BY (s.account_id IS NULL), s.created_at
   LIMIT 1;
$$;

-- Number from register text ("4,050,000", "31", "12.5 %"): grouping and other marks dropped; NULL when not a number.
CREATE OR REPLACE FUNCTION public.dr_num(p_text TEXT)
RETURNS NUMERIC
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN regexp_replace(COALESCE(p_text, ''), '[^0-9.-]', '', 'g') ~ '^-?[0-9]+(\.[0-9]+)?$'
              THEN regexp_replace(p_text, '[^0-9.-]', '', 'g')::NUMERIC END;
$$;

-- Number written back to a register table cell, in the registers' style: "4,050,000" or "4,050,000.50".
CREATE OR REPLACE FUNCTION public.dr_fmt(p NUMERIC)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN p IS NULL THEN ''
              WHEN round(p, 2) = trunc(p) THEN to_char(trunc(p), 'FM999,999,999,999,990')
              ELSE to_char(round(p, 2), 'FM999,999,999,999,990.00') END;
$$;

-- Rows of a register table field (one row per line, tab between cells): line name, budget, spent, all cells.
CREATE OR REPLACE FUNCTION public.dr_budget_lines(p_text TEXT)
RETURNS TABLE (ord INTEGER, line TEXT, budget NUMERIC, spent NUMERIC)
LANGUAGE sql IMMUTABLE
AS $$
  SELECT t.o::INTEGER, btrim(x.c[1]), public.dr_num(x.c[2]), public.dr_num(x.c[3])
    FROM regexp_split_to_table(COALESCE(p_text, ''), E'\n') WITH ORDINALITY AS t(row_text, o)
    CROSS JOIN LATERAL (SELECT string_to_array(t.row_text, E'\t') AS c) x
   WHERE btrim(COALESCE(x.c[1], '')) <> '';
$$;

-- The same text with the Spent cell (third) of some lines replaced. p_spent: { "<line name, lower case>": number }.
-- Other rows and cells are kept as they were.
CREATE OR REPLACE FUNCTION public.dr_budget_lines_write(p_text TEXT, p_spent JSONB)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT string_agg(
           CASE WHEN p_spent ? lower(btrim(COALESCE(x.c[1], '')))
                THEN array_to_string(ARRAY[x.c[1], COALESCE(x.c[2], ''),
                                           public.dr_fmt((p_spent ->> lower(btrim(x.c[1])))::NUMERIC)]
                                     || COALESCE(x.c[4:], '{}'::TEXT[]), E'\t')
                ELSE t.row_text END,
           E'\n' ORDER BY t.o)
    FROM regexp_split_to_table(COALESCE(p_text, ''), E'\n') WITH ORDINALITY AS t(row_text, o)
    CROSS JOIN LATERAL (SELECT string_to_array(t.row_text, E'\t') AS c) x;
$$;

-- Register ids of a register key (system registers are in public.local_registers; Simulator custom ones in sim).
CREATE OR REPLACE FUNCTION public.dr_register_ids(p_key TEXT)
RETURNS SETOF UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT r.id FROM public.local_registers r WHERE r.register_key = p_key AND NOT COALESCE(r.is_deleted, FALSE)
  UNION
  SELECT r.id FROM sim.local_registers r WHERE r.register_key = p_key AND NOT COALESCE(r.is_deleted, FALSE);
$$;

-- Current records of one register in a project (Grant Register, Results Framework).
CREATE OR REPLACE FUNCTION public.dr_records(p_schema TEXT, p_project UUID, p_key TEXT)
RETURNS TABLE (id UUID, display_id TEXT, title TEXT, field_values JSONB, created_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT r.id, r.display_id, r.title::TEXT, COALESCE(r.field_values, '{}'::jsonb), r.created_at::TIMESTAMPTZ
    FROM public.local_register_records r
   WHERE p_schema = 'public' AND COALESCE(r.record_project_id, r.project_id) = p_project
     AND r.register_id IN (SELECT public.dr_register_ids(p_key))
     AND NOT r.is_deleted AND r.moved_to_history_at IS NULL
  UNION ALL
  SELECT r.id, r.display_id, r.title::TEXT, COALESCE(r.field_values, '{}'::jsonb), r.created_at::TIMESTAMPTZ
    FROM sim.local_register_records r
   WHERE p_schema = 'sim' AND r.record_project_id = p_project
     AND r.register_id IN (SELECT public.dr_register_ids(p_key))
     AND NOT r.is_deleted;
$$;

-- One register record (any register) as JSON, with its project.
CREATE OR REPLACE FUNCTION public.dr_record(p_schema TEXT, p_id UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN p_schema = 'sim' THEN
      (SELECT jsonb_build_object('id', r.id, 'display_id', r.display_id, 'title', r.title, 'field_values', COALESCE(r.field_values, '{}'::jsonb),
                                 'project_id', r.record_project_id, 'register_id', r.register_id)
         FROM sim.local_register_records r WHERE r.id = p_id AND NOT r.is_deleted)
    ELSE
      (SELECT jsonb_build_object('id', r.id, 'display_id', r.display_id, 'title', r.title, 'field_values', COALESCE(r.field_values, '{}'::jsonb),
                                 'project_id', COALESCE(r.record_project_id, r.project_id), 'register_id', r.register_id)
         FROM public.local_register_records r WHERE r.id = p_id AND NOT r.is_deleted) END;
$$;

-- Is a record in a given register of a given project?
CREATE OR REPLACE FUNCTION public.dr_record_in(p_schema TEXT, p_id UUID, p_project UUID, p_key TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT EXISTS (SELECT 1 FROM public.dr_records(p_schema, p_project, p_key) x WHERE x.id = p_id);
$$;

-- Merge values in a register record (approval write-back, R2 / R3). The register page shows them on its next load.
CREATE OR REPLACE FUNCTION public.dr_record_patch(p_schema TEXT, p_id UUID, p_patch JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF p_schema = 'sim' THEN
    UPDATE sim.local_register_records SET field_values = COALESCE(field_values, '{}'::jsonb) || p_patch, updated_at = NOW()
     WHERE id = p_id;
  ELSE
    UPDATE public.local_register_records SET field_values = COALESCE(field_values, '{}'::jsonb) || p_patch, updated_at = NOW()
     WHERE id = p_id;
  END IF;
END;
$$;

-- Roles (R12). Simulator: the learner who owns the practice project is everyone.
CREATE OR REPLACE FUNCTION public.dr_is_pm(p_schema TEXT, p_project UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN p_project IS NULL OR auth.uid() IS NULL THEN FALSE
              WHEN p_schema = 'sim' THEN public.pe_is_manager('sim', p_project)
              ELSE EXISTS (SELECT 1 FROM public.projects p WHERE p.id = p_project AND p.project_manager_user_id IS NOT NULL
                              AND p.project_manager_user_id = public.ma_me())
                   OR p_project IN (SELECT public.auth_user_pmo_admin_project_ids()) END;
$$;

CREATE OR REPLACE FUNCTION public.dr_is_pmo(p_schema TEXT, p_project UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN p_project IS NULL OR auth.uid() IS NULL THEN FALSE
              WHEN p_schema = 'sim' THEN public.pe_is_manager('sim', p_project)
              ELSE p_project IN (SELECT public.auth_user_pmo_admin_project_ids()) END;
$$;

-- Access check for a project. Returns NULL when allowed, else a failure JSON.
CREATE OR REPLACE FUNCTION public.dr_check(p_schema TEXT, p_project UUID, p_need TEXT DEFAULT 'member')
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF p_project IS NULL OR NOT public.pe_is_member(p_schema, p_project) THEN RETURN public.pe_fail('not_found'); END IF;
  IF NOT public.dr_module_on(p_schema, public.ma_project_account(p_schema, p_project), auth.uid()) THEN
    RETURN public.pe_fail('module_off');
  END IF;
  IF p_need = 'manager' AND NOT public.dr_is_pm(p_schema, p_project) THEN RETURN public.pe_fail('not_allowed'); END IF;
  IF p_need = 'pmo' AND NOT public.dr_is_pmo(p_schema, p_project) THEN RETURN public.pe_fail('not_allowed_pmo'); END IF;
  RETURN NULL;
END;
$$;

-- Projects I can report on (module on).
CREATE OR REPLACE FUNCTION public.dr_my_projects(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF p_schema = 'sim' THEN
    RETURN jsonb_build_object('ok', TRUE, 'projects', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', pp.id, 'code', public.ma_project_code('sim', pp.id), 'name', pp.project_name)
                       ORDER BY lower(pp.project_name), pp.created_at)
        FROM sim.practice_projects pp
       WHERE pp.id IN (SELECT sim.auth_user_visible_practice_project_ids())
         AND NOT COALESCE(pp.is_deleted, FALSE)
         AND public.dr_module_on('sim', public.ma_project_account('sim', pp.id), auth.uid())), '[]'::jsonb));
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'projects', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', p.id, 'code', public.ma_project_code('public', p.id), 'name', p.project_name)
                     ORDER BY lower(p.project_name), p.created_at)
      FROM public.projects p
     WHERE p.id IN (SELECT public.auth_user_accessible_project_ids())
       AND NOT COALESCE(p.is_deleted, FALSE)
       AND public.dr_module_on('public', p.account_id, auth.uid())), '[]'::jsonb));
END;
$$;

-- People of a project who can be chosen as finance approver or grant manager (users.id + name).
CREATE OR REPLACE FUNCTION public.dr_people(p_schema TEXT, p_project UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', u.id, 'name', public.bac_user_name(u.id))
                            ORDER BY lower(public.bac_user_name(u.id)), u.created_at), '[]'::jsonb)
    FROM public.users u
   WHERE NOT COALESCE(u.is_deleted, FALSE)
     AND u.id IN (
       SELECT public.ma_user(pp.user_id) FROM sim.practice_projects pp WHERE p_schema = 'sim' AND pp.id = p_project
       UNION SELECT p.project_manager_user_id FROM public.projects p WHERE p_schema = 'public' AND p.id = p_project
       UNION SELECT m.user_id FROM public.project_memberships m WHERE p_schema = 'public' AND m.project_id = p_project
       UNION SELECT up.user_id FROM public.user_projects up WHERE p_schema = 'public' AND up.project_id = p_project
       UNION SELECT ur.user_id FROM public.user_roles ur WHERE p_schema = 'public' AND ur.project_id = p_project);
$$;

-- Open risks rated High or above (R13 risks section). Nothing in the risk register changes.
CREATE OR REPLACE FUNCTION public.dr_open_risks(p_schema TEXT, p_project UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'code', x.code, 'title', x.title, 'level', x.lvl, 'score', x.score)
                            ORDER BY x.score DESC NULLS LAST, lower(x.title)), '[]'::jsonb)
    FROM (SELECT r.id, COALESCE(NULLIF(r.risk_identifier, ''), r.risk_code) AS code, r.risk_title::TEXT AS title,
                 r.risk_level::TEXT AS lvl, r.risk_score AS score, r.status::TEXT AS st
            FROM public.risks r
           WHERE p_schema = 'public' AND r.project_id = p_project AND NOT COALESCE(r.is_deleted, FALSE)
          UNION ALL
          SELECT r.id, r.risk_code, r.risk_title::TEXT, r.risk_level::TEXT, r.risk_score, r.status::TEXT
            FROM sim.practice_risks r
           WHERE p_schema = 'sim' AND r.practice_project_id = p_project AND NOT COALESCE(r.is_deleted, FALSE)) x
   WHERE lower(COALESCE(x.st, 'open')) NOT IN ('closed', 'retired', 'expired', 'occurred', 'cancelled')
     AND (COALESCE(x.score, 0) >= 15 OR lower(COALESCE(x.lvl, '')) IN ('high', 'very high', 'very_high', 'critical', 'extreme'));
$$;

-- Stored exchange rate (R6): spending-currency units for one grant-currency unit on or before a date. The
-- organisation's own rows first (Simulator: the learner's), then shared rows; the reverse pair is used as 1 / rate.
CREATE OR REPLACE FUNCTION public.dr_stored_rate(p_schema TEXT, p_account UUID, p_from TEXT, p_to TEXT, p_on DATE)
RETURNS NUMERIC
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN upper(p_from) = upper(p_to) THEN 1::NUMERIC ELSE (
    SELECT x.r FROM (
      SELECT c.rate AS r, c.effective_date AS d, (c.account_id IS NULL) AS shared, 0 AS rev
        FROM public.currency_exchange_rates c
       WHERE p_schema = 'public' AND (c.account_id = p_account OR c.account_id IS NULL)
         AND upper(c.from_currency) = upper(p_from) AND upper(c.to_currency) = upper(p_to) AND c.effective_date <= p_on
      UNION ALL
      SELECT round(1 / c.rate, 6), c.effective_date, (c.account_id IS NULL), 1
        FROM public.currency_exchange_rates c
       WHERE p_schema = 'public' AND (c.account_id = p_account OR c.account_id IS NULL)
         AND upper(c.from_currency) = upper(p_to) AND upper(c.to_currency) = upper(p_from) AND c.effective_date <= p_on
      UNION ALL
      SELECT c.rate, c.effective_date, (c.user_id IS NULL), 0
        FROM sim.currency_exchange_rates c
       WHERE p_schema = 'sim' AND (c.user_id = auth.uid() OR c.user_id IS NULL)
         AND upper(c.from_currency) = upper(p_from) AND upper(c.to_currency) = upper(p_to) AND c.effective_date <= p_on
      UNION ALL
      SELECT round(1 / c.rate, 6), c.effective_date, (c.user_id IS NULL), 1
        FROM sim.currency_exchange_rates c
       WHERE p_schema = 'sim' AND (c.user_id = auth.uid() OR c.user_id IS NULL)
         AND upper(c.from_currency) = upper(p_to) AND upper(c.to_currency) = upper(p_from) AND c.effective_date <= p_on) x
     ORDER BY x.d DESC, x.shared, x.rev
     LIMIT 1) END;
$$;

-- Address of a report page (notifications and emails).
CREATE OR REPLACE FUNCTION public.dr_report_url(p_schema TEXT, p_ref TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN p_schema = 'sim' THEN '/simulator/practice-donor-reports/' ELSE '/pm/reporting/donor-reports/' END
         || p_ref;
$$;

-- In-app notice (+ email on Platform) to one person (users.id). Wording from public.background_job_messages (v1735).
CREATE OR REPLACE FUNCTION public.dr_notify(p_schema TEXT, p_user UUID, p_project UUID, p_message_key TEXT, p_vars JSONB,
                                            p_action_url TEXT, p_entity UUID, p_email BOOLEAN, p_dedupe_key TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_msg   public.background_job_messages;
  v_title TEXT;
  v_body  TEXT;
  v_email TEXT;
BEGIN
  IF p_user IS NULL THEN RETURN; END IF;
  v_msg := (SELECT m FROM public.background_job_messages m WHERE m.message_key = p_message_key);
  IF v_msg.message_key IS NULL THEN RETURN; END IF;
  v_title := public.bj_render(v_msg.title, p_vars);
  v_body := public.bj_render(v_msg.body, p_vars);
  INSERT INTO public.notifications (user_id, notification_type, notification_category, title, message,
                                    related_entity_type, related_entity_id, delivery_method, action_url, action_label,
                                    notification_data, project_id)
  VALUES (p_user, 'info', 'donor_reporting', left(v_title, 200), v_body, 'donor_report', p_entity, 'in_app',
          p_action_url, 'Open', jsonb_build_object('schema', p_schema, 'message_key', p_message_key, 'source', 'donor_reporting'),
          CASE WHEN p_schema = 'public' THEN p_project END);
  IF p_email AND p_schema = 'public' THEN
    v_email := (SELECT NULLIF(btrim(u.email), '') FROM public.users u WHERE u.id = p_user AND NOT COALESCE(u.is_deleted, FALSE));
    IF v_email IS NOT NULL THEN
      PERFORM public.enqueue_background_job('portal.email',
        jsonb_strip_nulls(jsonb_build_object('to', lower(v_email), 'subject', left(v_title, 300), 'body', v_body, 'path', p_action_url)),
        NULL, CASE WHEN p_dedupe_key IS NOT NULL THEN 'donor:' || p_dedupe_key || ':' || p_user::TEXT END,
        public.ma_project_account(p_schema, p_project));
    END IF;
  END IF;
END;
$$;

-- Organisation of the signed-in person for templates: the one they are PMO admin of (Platform), their learner
-- workspace (Simulator).
CREATE OR REPLACE FUNCTION public.dr_my_account(p_schema TEXT)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL
              WHEN p_schema = 'sim' THEN public.bj_user_account(public.bj_user_from_auth(auth.uid()))
              ELSE (SELECT x FROM public.auth_user_pmo_admin_account_ids() x LIMIT 1) END;
$$;

-- Organisations whose templates the signed-in person can read.
CREATE OR REPLACE FUNCTION public.dr_read_accounts(p_schema TEXT)
RETURNS SETOF UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT public.bj_user_account(public.bj_user_from_auth(auth.uid())) WHERE p_schema = 'sim' AND auth.uid() IS NOT NULL
  UNION
  SELECT x FROM public.auth_user_account_ids() x WHERE p_schema = 'public';
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Part B — donor_* functions, created in public (Platform) and sim (Simulator) from the same text.
-- In the text: %1$I = the schema, %2$L = the schema as a value for the public.dr_* helpers.
-- ═════════════════════════════════════════════════════════════════════════════
DO $do$
DECLARE
  s TEXT;
BEGIN
  FOREACH s IN ARRAY ARRAY['public', 'sim'] LOOP

    -- ── Reporting periods of a grant (R9): from the first period start to the grant end, every template frequency
    -- months; due = period end + the template's days, else the organisation's (default 30). Periods that already
    -- have a report are kept as they are.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.dr_generate_periods(p_setup UUID) RETURNS INTEGER
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_set    %1$I.donor_grant_setups;
        v_months INTEGER;
        v_due    INTEGER;
        v_start  DATE;
        v_end    DATE;
        v_n      INTEGER := 0;
      BEGIN
        v_set := (SELECT x FROM %1$I.donor_grant_setups x WHERE x.id = p_setup);
        IF v_set.id IS NULL THEN RETURN 0; END IF;
        v_months := COALESCE((SELECT t.frequency_months FROM %1$I.donor_report_templates t WHERE t.id = v_set.template_id), 6);
        v_due := COALESCE((SELECT t.due_days FROM %1$I.donor_report_templates t WHERE t.id = v_set.template_id),
                          (public.dr_settings(v_set.account_id)).due_days_after_period, 30);
        DELETE FROM %1$I.donor_report_periods p
         WHERE p.setup_id = p_setup AND NOT EXISTS (SELECT 1 FROM %1$I.donor_reports r WHERE r.period_id = p.id);
        v_start := v_set.first_period_start;
        WHILE v_start <= v_set.end_date AND v_n < 120 LOOP
          v_n := v_n + 1;
          v_end := LEAST((v_start + make_interval(months => v_months))::DATE - 1, v_set.end_date);
          IF NOT EXISTS (SELECT 1 FROM %1$I.donor_report_periods p WHERE p.setup_id = p_setup AND p.period_number = v_n) THEN
            INSERT INTO %1$I.donor_report_periods (setup_id, period_number, period_start, period_end, due_date)
            VALUES (p_setup, v_n, v_start, v_end, v_end + v_due);
          END IF;
          v_start := v_end + 1;
        END LOOP;
        RETURN v_n;
      END;
      $b$$f$, s, s);

    -- ── Grant Register reporting fields (R9): Next Report Due and Reports Overdue.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.dr_refresh_grant(p_setup UUID) RETURNS VOID
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_set  %1$I.donor_grant_setups;
        v_next DATE;
        v_over INTEGER;
      BEGIN
        v_set := (SELECT x FROM %1$I.donor_grant_setups x WHERE x.id = p_setup);
        IF v_set.id IS NULL OR v_set.is_deleted THEN RETURN; END IF;
        v_next := (SELECT min(p.due_date) FROM %1$I.donor_report_periods p WHERE p.setup_id = p_setup AND p.status = 'open');
        v_over := (SELECT count(*) FROM %1$I.donor_report_periods p
                    WHERE p.setup_id = p_setup AND p.status = 'open' AND p.due_date < CURRENT_DATE)::INTEGER;
        PERFORM public.dr_record_patch(%2$L, v_set.grant_record_id,
          jsonb_strip_nulls(jsonb_build_object('next_report_due', v_next)) || jsonb_build_object('reports_overdue', v_over));
      END;
      $b$$f$, s, s);

    -- ── A report with its figures worked out (R2, R3, R6): totals to date = opening value + earlier approved
    -- periods + this period ('sum'), or the latest value ('latest'); spend in the grant currency = spend / rate;
    -- a note is needed when a line's spend to date, as part of its budget, is more than the threshold above the
    -- part of the grant time gone by the period end.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.dr_report_model(p_report UUID) RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_r       %1$I.donor_reports;
        v_set     %1$I.donor_grant_setups;
        v_per     %1$I.donor_report_periods;
        v_grant   JSONB;
        v_thr     NUMERIC;
        v_elapsed NUMERIC;
        v_ind     JSONB;
        v_spend   JSONB;
        v_risks   JSONB;
      BEGIN
        v_r := (SELECT x FROM %1$I.donor_reports x WHERE x.id = p_report);
        IF v_r.id IS NULL THEN RETURN NULL; END IF;
        v_set := (SELECT x FROM %1$I.donor_grant_setups x WHERE x.id = v_r.setup_id);
        v_per := (SELECT x FROM %1$I.donor_report_periods x WHERE x.id = v_r.period_id);
        v_grant := COALESCE(public.dr_record(%2$L, v_set.grant_record_id), '{}'::jsonb);
        v_thr := COALESCE((public.dr_settings(v_set.account_id)).variance_threshold_pct, 10);
        v_elapsed := round(100.0 * GREATEST(LEAST(v_per.period_end, v_set.end_date) - v_set.start_date + 1, 0)
                           / GREATEST(v_set.end_date - v_set.start_date + 1, 1), 2);

        v_ind := (
          SELECT COALESCE(jsonb_agg(jsonb_build_object(
                   'indicator_record_id', i.indicator_record_id, 'name', i.name, 'code', i.code, 'unit', i.unit,
                   'baseline', i.baseline, 'target', i.target, 'rollup', i.rollup, 'period_value', i.period_value,
                   'comment', i.comment, 'previous', pv.prev, 'to_date', td.v,
                   'achieved_pct', CASE WHEN i.target IS NOT NULL AND i.target <> 0 AND td.v IS NOT NULL
                                        THEN round(100 * td.v / i.target, 2) END)
                 ORDER BY i.sort_order, lower(i.name)), '[]'::jsonb)
            FROM %1$I.donor_report_indicator_values i
            CROSS JOIN LATERAL (
              SELECT CASE WHEN i.rollup = 'latest' THEN
                       COALESCE((SELECT pi.period_value
                                   FROM %1$I.donor_report_indicator_values pi
                                   JOIN %1$I.donor_reports pr ON pr.id = pi.report_id
                                   JOIN %1$I.donor_report_periods pp ON pp.id = pr.period_id
                                  WHERE pr.setup_id = v_r.setup_id AND pr.status = 'approved' AND NOT pr.is_deleted
                                    AND pp.period_number < v_per.period_number
                                    AND pi.indicator_record_id = i.indicator_record_id AND pi.period_value IS NOT NULL
                                  ORDER BY pp.period_number DESC LIMIT 1),
                                public.dr_num(v_set.opening_values ->> i.indicator_record_id::TEXT))
                     ELSE COALESCE(public.dr_num(v_set.opening_values ->> i.indicator_record_id::TEXT), 0)
                        + COALESCE((SELECT sum(pi.period_value)
                                      FROM %1$I.donor_report_indicator_values pi
                                      JOIN %1$I.donor_reports pr ON pr.id = pi.report_id
                                      JOIN %1$I.donor_report_periods pp ON pp.id = pr.period_id
                                     WHERE pr.setup_id = v_r.setup_id AND pr.status = 'approved' AND NOT pr.is_deleted
                                       AND pp.period_number < v_per.period_number
                                       AND pi.indicator_record_id = i.indicator_record_id), 0) END AS prev) pv
            CROSS JOIN LATERAL (SELECT CASE WHEN i.rollup = 'latest' THEN COALESCE(i.period_value, pv.prev)
                                            ELSE pv.prev + COALESCE(i.period_value, 0) END AS v) td
           WHERE i.report_id = p_report);

        v_spend := (
          SELECT COALESCE(jsonb_agg(jsonb_build_object(
                   'line_name', l.line_name, 'budget', l.budget, 'period_spend', l.period_spend,
                   'period_spend_grant', g.this_g, 'previous', pv.prev, 'to_date', td.v, 'pct_spent', pc.pct,
                   'needs_note', COALESCE(pc.pct - v_elapsed > v_thr, FALSE), 'variance_note', l.variance_note)
                 ORDER BY l.sort_order, lower(l.line_name)), '[]'::jsonb)
            FROM %1$I.donor_report_spend_lines l
            CROSS JOIN LATERAL (SELECT CASE WHEN v_r.rate IS NOT NULL AND l.period_spend IS NOT NULL
                                            THEN round(l.period_spend / v_r.rate, 2) END AS this_g) g
            CROSS JOIN LATERAL (
              SELECT COALESCE(public.dr_num(v_set.opening_spend ->> lower(l.line_name)), 0)
                   + COALESCE((SELECT sum(round(pl.period_spend / pr.rate, 2))
                                 FROM %1$I.donor_report_spend_lines pl
                                 JOIN %1$I.donor_reports pr ON pr.id = pl.report_id
                                 JOIN %1$I.donor_report_periods pp ON pp.id = pr.period_id
                                WHERE pr.setup_id = v_r.setup_id AND pr.status = 'approved' AND NOT pr.is_deleted
                                  AND pp.period_number < v_per.period_number AND pr.rate IS NOT NULL
                                  AND pl.period_spend IS NOT NULL AND lower(pl.line_name) = lower(l.line_name)), 0) AS prev) pv
            CROSS JOIN LATERAL (SELECT pv.prev + COALESCE(g.this_g, 0) AS v) td
            CROSS JOIN LATERAL (SELECT CASE WHEN l.budget > 0 THEN round(100 * td.v / l.budget, 2) END AS pct) pc
           WHERE l.report_id = p_report);

        v_risks := (SELECT COALESCE(jsonb_agg(t.x || jsonb_build_object('note', v_r.risk_notes ->> (t.x ->> 'id')) ORDER BY t.o), '[]'::jsonb)
                      FROM jsonb_array_elements(public.dr_open_risks(%2$L, v_r.project_id)) WITH ORDINALITY AS t(x, o));

        RETURN jsonb_build_object(
          'id', v_r.id, 'reference', NULLIF(v_r.report_reference, ''), 'version', v_r.version, 'status', v_r.status,
          'submission', v_r.submission, 'correction_of', v_r.correction_of,
          'correction_of_reference', (SELECT NULLIF(o.report_reference, '') FROM %1$I.donor_reports o WHERE o.id = v_r.correction_of),
          'correction_reason', v_r.correction_reason,
          'project', jsonb_build_object('id', v_r.project_id, 'code', public.ma_project_code(%2$L, v_r.project_id),
                                        'name', public.ma_project_name(%2$L, v_r.project_id)),
          'grant', jsonb_build_object('record_id', v_set.grant_record_id, 'display_id', v_grant ->> 'display_id',
                                      'title', v_grant ->> 'title', 'donor', v_grant -> 'field_values' ->> 'donor',
                                      'grant_reference', v_grant -> 'field_values' ->> 'grant_reference',
                                      'amount_awarded', public.dr_num(v_grant -> 'field_values' ->> 'amount_awarded')),
          'setup', jsonb_build_object('id', v_set.id, 'template_id', v_set.template_id,
                                      'template_name', (SELECT t.name FROM %1$I.donor_report_templates t WHERE t.id = v_set.template_id),
                                      'grant_currency', v_set.grant_currency, 'spending_currency', v_set.spending_currency,
                                      'finance_approver', jsonb_build_object('id', v_set.finance_approver, 'name', public.bac_user_name(v_set.finance_approver)),
                                      'grant_manager', jsonb_build_object('id', v_set.grant_manager, 'name', public.bac_user_name(v_set.grant_manager)),
                                      'start_date', v_set.start_date, 'end_date', v_set.end_date),
          'period', jsonb_build_object('id', v_per.id, 'number', v_per.period_number, 'start', v_per.period_start,
                                       'end', v_per.period_end, 'due', v_per.due_date, 'status', v_per.status),
          'rate', v_r.rate, 'rate_source', v_r.rate_source, 'stored_rate', v_r.stored_rate, 'rate_reason', v_r.rate_reason,
          'sections', v_r.sections,
          'indicators', v_ind,
          'spend', v_spend,
          'spend_totals', (SELECT jsonb_build_object('budget', sum((e ->> 'budget')::NUMERIC),
                                                     'period_spend', sum((e ->> 'period_spend')::NUMERIC),
                                                     'period_spend_grant', sum((e ->> 'period_spend_grant')::NUMERIC),
                                                     'to_date', sum((e ->> 'to_date')::NUMERIC))
                             FROM jsonb_array_elements(v_spend) e),
          'elapsed_pct', v_elapsed, 'threshold_pct', v_thr,
          'beneficiaries', jsonb_build_object('women', v_r.beneficiaries_women, 'men', v_r.beneficiaries_men,
                                              'girls', v_r.beneficiaries_girls, 'boys', v_r.beneficiaries_boys,
                                              'disability', v_r.beneficiaries_disability,
                                              'total', CASE WHEN COALESCE(v_r.beneficiaries_women, v_r.beneficiaries_men, v_r.beneficiaries_girls, v_r.beneficiaries_boys) IS NULL THEN NULL
                                                            ELSE COALESCE(v_r.beneficiaries_women, 0) + COALESCE(v_r.beneficiaries_men, 0)
                                                               + COALESCE(v_r.beneficiaries_girls, 0) + COALESCE(v_r.beneficiaries_boys, 0) END),
          'narratives', v_r.narratives,
          'risks', v_risks,
          'annexes', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.file_name, 'size', a.file_size,
                                                                   'mime_type', a.mime_type, 'bucket', a.storage_bucket, 'path', a.storage_path,
                                                                   'uploaded_at', a.uploaded_at) ORDER BY a.uploaded_at), '[]'::jsonb)
                        FROM %1$I.donor_report_annexes a WHERE a.report_id = v_r.id AND NOT a.is_deleted),
          'approvals', (SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', a.kind, 'decision', a.decision, 'justification', a.justification,
                                                                     'by', public.bac_user_name(a.decided_by), 'by_id', a.decided_by,
                                                                     'at', a.decided_at, 'submission', a.submission,
                                                                     'current', a.submission = v_r.submission) ORDER BY a.decided_at), '[]'::jsonb)
                          FROM %1$I.donor_report_approvals a WHERE a.report_id = v_r.id),
          'returned_comment', v_r.returned_comment, 'returned_at', v_r.returned_at, 'returned_by', public.bac_user_name(v_r.returned_by),
          'practice_feedback', v_r.practice_feedback,
          'submitted_by', public.bac_user_name(v_r.submitted_by), 'submitted_at', v_r.submitted_at, 'approved_at', v_r.approved_at,
          'created_by', public.bac_user_name(v_r.created_by), 'created_at', v_r.created_at,
          'updated_by', public.bac_user_name(v_r.updated_by), 'updated_at', v_r.updated_at);
      END;
      $b$$f$, s, s);

    -- ── What still stops a report being submitted (plain sentences). p_practice adds the practice donor's
    -- checks (each written section at least 50 characters).
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.dr_report_problems(p_report UUID, p_practice BOOLEAN DEFAULT FALSE) RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        m   JSONB := %1$I.dr_report_model(p_report);
        v_out JSONB := '[]'::jsonb;
        v_lines TEXT;
        sec JSONB;
        v_text TEXT;
      BEGIN
        IF m IS NULL THEN RETURN jsonb_build_array('The report could not be found.'); END IF;
        IF EXISTS (SELECT 1 FROM jsonb_array_elements(m -> 'indicators') e WHERE e ->> 'period_value' IS NULL) THEN
          v_out := v_out || to_jsonb('Enter this period''s value for every indicator (0 when nothing changed).'::TEXT);
        END IF;
        IF EXISTS (SELECT 1 FROM jsonb_array_elements(m -> 'spend') e WHERE e ->> 'period_spend' IS NULL) THEN
          v_out := v_out || to_jsonb('Enter this period''s spending for every budget line (0 when nothing was spent).'::TEXT);
        END IF;
        IF m ->> 'rate' IS NULL THEN
          v_out := v_out || to_jsonb('Enter the exchange rate for the period.'::TEXT);
        ELSIF m ->> 'rate_source' = 'entered' AND COALESCE(btrim(m ->> 'rate_reason'), '') = '' THEN
          v_out := v_out || to_jsonb('Give a reason for the exchange rate you entered.'::TEXT);
        END IF;
        v_lines := (SELECT string_agg(e ->> 'line_name', ', ') FROM jsonb_array_elements(m -> 'spend') e
                     WHERE (e ->> 'needs_note')::BOOLEAN AND COALESCE(btrim(e ->> 'variance_note'), '') = '');
        IF v_lines IS NOT NULL THEN
          v_out := v_out || to_jsonb('Explain the spending on ' || v_lines || ': it is ahead of the time gone by.');
        END IF;
        FOR sec IN SELECT x FROM jsonb_array_elements(m -> 'sections') x WHERE x ->> 'kind' IN ('summary', 'narrative') LOOP
          v_text := btrim(COALESCE(m -> 'narratives' ->> (sec ->> 'key'), ''));
          IF v_text = '' THEN
            v_out := v_out || to_jsonb('Write the ' || (sec ->> 'label') || ' section.');
          ELSIF p_practice AND char_length(v_text) < 50 THEN
            v_out := v_out || to_jsonb('The practice donor asks for more detail in ' || (sec ->> 'label') || ' (at least 50 characters).');
          END IF;
        END LOOP;
        IF p_practice AND jsonb_array_length(m -> 'indicators') = 0 THEN
          v_out := v_out || to_jsonb('The practice donor expects results against at least one indicator. Pick indicators in Grant set-up.'::TEXT);
        END IF;
        RETURN v_out;
      END;
      $b$$f$, s, s);

    -- ── Approval write-back (R2, R3, R8): Results Framework current value / achievement / last updated, Grant
    -- Register budget-line Spent, total Spent, Spent (% of award), Reports Submitted; a correction adds only the
    -- difference from the version it replaces. Then the snapshot is kept and the period marked reported.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.dr_apply(p_report UUID) RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_r         %1$I.donor_reports;
        v_old       %1$I.donor_reports;
        v_set       %1$I.donor_grant_setups;
        v_per       %1$I.donor_report_periods;
        v_latest    BOOLEAN;
        v_rec       JSONB;
        v_fv        JSONB;
        v_cur       NUMERIC;
        v_tgt       NUMERIC;
        v_val       NUMERIC;
        v_total     NUMERIC := 0;
        v_new_spent JSONB := '{}'::jsonb;
        v_unmatched JSONB := '[]'::jsonb;
        i           RECORD;
        l           RECORD;
      BEGIN
        v_r := (SELECT x FROM %1$I.donor_reports x WHERE x.id = p_report);
        v_old := (SELECT x FROM %1$I.donor_reports x WHERE x.id = v_r.correction_of);
        v_set := (SELECT x FROM %1$I.donor_grant_setups x WHERE x.id = v_r.setup_id);
        v_per := (SELECT x FROM %1$I.donor_report_periods x WHERE x.id = v_r.period_id);
        v_latest := NOT EXISTS (SELECT 1 FROM %1$I.donor_reports pr JOIN %1$I.donor_report_periods pp ON pp.id = pr.period_id
                                 WHERE pr.setup_id = v_r.setup_id AND pr.status = 'approved' AND NOT pr.is_deleted
                                   AND pp.period_number > v_per.period_number);

        FOR i IN SELECT x.indicator_record_id, x.rollup, x.period_value,
                        (SELECT o.period_value FROM %1$I.donor_report_indicator_values o
                          WHERE o.report_id = v_old.id AND o.indicator_record_id = x.indicator_record_id) AS old_value
                   FROM %1$I.donor_report_indicator_values x WHERE x.report_id = v_r.id LOOP
          CONTINUE WHEN i.period_value IS NULL;
          v_rec := public.dr_record(%2$L, i.indicator_record_id);
          CONTINUE WHEN v_rec IS NULL;
          v_cur := public.dr_num(v_rec -> 'field_values' ->> 'current_value');
          v_tgt := public.dr_num(v_rec -> 'field_values' ->> 'target_value');
          IF i.rollup = 'latest' THEN
            CONTINUE WHEN NOT v_latest;
            v_val := i.period_value;
          ELSE
            v_val := COALESCE(v_cur, 0) + i.period_value - COALESCE(i.old_value, 0);
          END IF;
          PERFORM public.dr_record_patch(%2$L, i.indicator_record_id, jsonb_strip_nulls(jsonb_build_object(
            'current_value', v_val,
            'achievement', CASE WHEN v_tgt IS NOT NULL AND v_tgt <> 0 THEN round(100 * v_val / v_tgt, 2) END,
            'last_updated', CASE WHEN v_latest THEN to_char(v_per.period_end, 'YYYY-MM-DD') END)));
        END LOOP;

        v_rec := COALESCE(public.dr_record(%2$L, v_set.grant_record_id), '{}'::jsonb);
        v_fv := COALESCE(v_rec -> 'field_values', '{}'::jsonb);
        FOR l IN SELECT n.line_name, n.period_spend, o.period_spend AS old_spend
                   FROM %1$I.donor_report_spend_lines n
                   LEFT JOIN %1$I.donor_report_spend_lines o ON o.report_id = v_old.id AND lower(o.line_name) = lower(n.line_name)
                  WHERE n.report_id = v_r.id LOOP
          v_val := round(COALESCE(l.period_spend, 0) / v_r.rate, 2)
                 - CASE WHEN l.old_spend IS NOT NULL AND v_old.rate IS NOT NULL THEN round(l.old_spend / v_old.rate, 2) ELSE 0 END;
          v_total := v_total + v_val;
          IF EXISTS (SELECT 1 FROM public.dr_budget_lines(v_fv ->> 'budget_lines') b WHERE lower(b.line) = lower(l.line_name)) THEN
            v_cur := (SELECT b.spent FROM public.dr_budget_lines(v_fv ->> 'budget_lines') b WHERE lower(b.line) = lower(l.line_name) LIMIT 1);
            v_new_spent := v_new_spent || jsonb_build_object(lower(l.line_name), COALESCE(v_cur, 0) + v_val);
          ELSE
            v_unmatched := v_unmatched || to_jsonb(l.line_name);
          END IF;
        END LOOP;
        v_cur := COALESCE(public.dr_num(v_fv ->> 'spent'), 0) + v_total;
        v_tgt := public.dr_num(v_fv ->> 'amount_awarded');
        IF v_rec ? 'id' THEN
          PERFORM public.dr_record_patch(%2$L, v_set.grant_record_id, jsonb_strip_nulls(jsonb_build_object(
            'budget_lines', CASE WHEN v_new_spent <> '{}'::jsonb THEN public.dr_budget_lines_write(v_fv ->> 'budget_lines', v_new_spent) END,
            'spent', round(v_cur, 2),
            'burn_rate', CASE WHEN v_tgt IS NOT NULL AND v_tgt <> 0 THEN round(100 * v_cur / v_tgt, 2) END,
            'reports_submitted', CASE WHEN v_old.id IS NULL THEN COALESCE(public.dr_num(v_fv ->> 'reports_submitted'), 0) + 1 END)));
        END IF;

        UPDATE %1$I.donor_reports SET status = 'superseded', updated_at = NOW() WHERE id = v_old.id;
        UPDATE %1$I.donor_report_periods SET status = 'reported' WHERE id = v_r.period_id;
        UPDATE %1$I.donor_reports SET status = 'approved', approved_at = NOW(), updated_at = NOW() WHERE id = v_r.id;
        UPDATE %1$I.donor_reports SET snapshot = %1$I.dr_report_model(v_r.id) || jsonb_build_object('unmatched_lines', v_unmatched)
         WHERE id = v_r.id;
        PERFORM %1$I.dr_refresh_grant(v_set.id);
        RETURN jsonb_build_object('unmatched_lines', v_unmatched);
      END;
      $b$$f$, s, s);

    -- ── Projects I can report on
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_my_projects() RETURNS JSONB
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.dr_my_projects(%2$L)$b$$f$, s, s);

    -- ── The Donor Reports page of a project: grants set up, grants not set up yet, periods with their report.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_project_state(p_project UUID) RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_fail JSONB := public.dr_check(%2$L, p_project);
      BEGIN
        IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
        RETURN jsonb_build_object('ok', TRUE, 'schema', %2$L,
          'can_manage', public.dr_is_pm(%2$L, p_project), 'can_pmo', public.dr_is_pmo(%2$L, p_project),
          'project', jsonb_build_object('id', p_project, 'code', public.ma_project_code(%2$L, p_project), 'name', public.ma_project_name(%2$L, p_project)),
          'grants', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                        'setup_id', x.id, 'grant_record_id', x.grant_record_id, 'display_id', x.g ->> 'display_id',
                        'title', COALESCE(x.g ->> 'title', 'Grant no longer in the register'), 'donor', x.g -> 'field_values' ->> 'donor',
                        'template_name', x.template_name, 'grant_currency', x.grant_currency, 'spending_currency', x.spending_currency,
                        'status', x.status, 'start_date', x.start_date, 'end_date', x.end_date,
                        'finance_approver', public.bac_user_name(x.finance_approver), 'grant_manager', public.bac_user_name(x.grant_manager),
                        'next_due', (SELECT min(p.due_date) FROM %1$I.donor_report_periods p WHERE p.setup_id = x.id AND p.status = 'open'),
                        'overdue', (SELECT count(*) FROM %1$I.donor_report_periods p WHERE p.setup_id = x.id AND p.status = 'open' AND p.due_date < CURRENT_DATE))
                      ORDER BY lower(COALESCE(x.g ->> 'title', '')), x.created_at), '[]'::jsonb)
                       FROM (SELECT su.*, public.dr_record(%2$L, su.grant_record_id) AS g,
                                    (SELECT t.name FROM %1$I.donor_report_templates t WHERE t.id = su.template_id) AS template_name
                               FROM %1$I.donor_grant_setups su WHERE su.project_id = p_project AND NOT su.is_deleted) x),
          'unset_grants', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'display_id', r.display_id, 'title', r.title,
                                                                        'donor', r.field_values ->> 'donor')
                                                     ORDER BY lower(r.title), r.created_at), '[]'::jsonb)
                             FROM public.dr_records(%2$L, p_project, 'ngo_grant_register') r
                            WHERE NOT EXISTS (SELECT 1 FROM %1$I.donor_grant_setups su WHERE su.grant_record_id = r.id AND NOT su.is_deleted)),
          'periods', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                         'period_id', p.id, 'setup_id', su.id, 'grant_title', COALESCE(g.title, ''), 'grant_display_id', g.display_id,
                         'number', p.period_number, 'start', p.period_start, 'end', p.period_end, 'due', p.due_date,
                         'period_status', p.status, 'overdue', p.status = 'open' AND p.due_date < CURRENT_DATE,
                         'report', (SELECT jsonb_build_object('id', r.id, 'reference', NULLIF(r.report_reference, ''), 'version', r.version,
                                                              'status', r.status, 'returned', r.status = 'draft' AND r.returned_at IS NOT NULL,
                                                              'updated_at', r.updated_at)
                                      FROM %1$I.donor_reports r
                                     WHERE r.period_id = p.id AND NOT r.is_deleted AND r.status <> 'superseded'
                                     ORDER BY r.version DESC LIMIT 1))
                       ORDER BY p.period_end DESC, lower(COALESCE(g.title, ''))), '[]'::jsonb)
                        FROM %1$I.donor_report_periods p
                        JOIN %1$I.donor_grant_setups su ON su.id = p.setup_id AND su.project_id = p_project AND NOT su.is_deleted
                        LEFT JOIN LATERAL (SELECT x ->> 'title' AS title, x ->> 'display_id' AS display_id
                                             FROM (SELECT public.dr_record(%2$L, su.grant_record_id) AS x) y) g ON TRUE));
      END;
      $b$$f$, s, s);

    -- ── Grant set-up page (R1, R4, R6): p_key = set-up id, or the grant record (id or display ID) for a new one.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_setup_get(p_project UUID, p_key TEXT DEFAULT NULL) RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_fail  JSONB := public.dr_check(%2$L, p_project);
        v_set   %1$I.donor_grant_setups;
        v_grant UUID;
        v_key   TEXT := lower(btrim(COALESCE(p_key, '')));
        v_acct  UUID := public.ma_project_account(%2$L, p_project);
        v_g     JSONB;
      BEGIN
        IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
        IF v_key <> '' THEN
          v_set := (SELECT x FROM %1$I.donor_grant_setups x
                     WHERE x.project_id = p_project AND NOT x.is_deleted
                       AND (x.id::TEXT = v_key OR x.grant_record_id::TEXT = v_key
                            OR x.grant_record_id IN (SELECT r.id FROM public.dr_records(%2$L, p_project, 'ngo_grant_register') r
                                                      WHERE lower(COALESCE(r.display_id, '')) = v_key))
                     LIMIT 1);
          IF v_set.id IS NULL THEN
            v_grant := (SELECT r.id FROM public.dr_records(%2$L, p_project, 'ngo_grant_register') r
                         WHERE r.id::TEXT = v_key OR lower(COALESCE(r.display_id, '')) = v_key LIMIT 1);
            IF v_grant IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
          ELSE
            v_grant := v_set.grant_record_id;
          END IF;
        END IF;
        v_g := CASE WHEN v_grant IS NOT NULL THEN public.dr_record(%2$L, v_grant) END;
        RETURN jsonb_build_object('ok', TRUE,
          'can_manage', public.dr_is_pm(%2$L, p_project),
          'project', jsonb_build_object('id', p_project, 'code', public.ma_project_code(%2$L, p_project), 'name', public.ma_project_name(%2$L, p_project)),
          'setup', CASE WHEN v_set.id IS NULL THEN NULL ELSE jsonb_build_object(
                     'id', v_set.id, 'grant_record_id', v_set.grant_record_id, 'template_id', v_set.template_id,
                     'grant_currency', v_set.grant_currency, 'spending_currency', v_set.spending_currency,
                     'finance_approver', v_set.finance_approver, 'grant_manager', v_set.grant_manager,
                     'finance_approver_name', public.bac_user_name(v_set.finance_approver), 'grant_manager_name', public.bac_user_name(v_set.grant_manager),
                     'start_date', v_set.start_date, 'end_date', v_set.end_date, 'first_period_start', v_set.first_period_start,
                     'status', v_set.status, 'created_by', public.bac_user_name(v_set.created_by), 'created_at', v_set.created_at,
                     'updated_by', public.bac_user_name(v_set.updated_by), 'updated_at', v_set.updated_at,
                     'template_name', (SELECT t.name FROM %1$I.donor_report_templates t WHERE t.id = v_set.template_id),
                     'has_reports', EXISTS (SELECT 1 FROM %1$I.donor_reports r WHERE r.setup_id = v_set.id AND NOT r.is_deleted)) END,
          'grant', CASE WHEN v_g IS NULL THEN NULL ELSE jsonb_build_object(
                     'id', v_g ->> 'id', 'display_id', v_g ->> 'display_id', 'title', v_g ->> 'title',
                     'donor', v_g -> 'field_values' ->> 'donor', 'grant_reference', v_g -> 'field_values' ->> 'grant_reference',
                     'start_date', v_g -> 'field_values' ->> 'start_date', 'end_date', v_g -> 'field_values' ->> 'end_date',
                     'amount_awarded', public.dr_num(v_g -> 'field_values' ->> 'amount_awarded'),
                     'budget_lines', (SELECT COALESCE(jsonb_agg(jsonb_build_object('line', b.line, 'budget', b.budget, 'spent', b.spent) ORDER BY b.ord), '[]'::jsonb)
                                        FROM public.dr_budget_lines(v_g -> 'field_values' ->> 'budget_lines') b)) END,
          'grant_options', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'display_id', r.display_id, 'title', r.title,
                                                                         'donor', r.field_values ->> 'donor',
                                                                         'start_date', r.field_values ->> 'start_date', 'end_date', r.field_values ->> 'end_date')
                                                      ORDER BY lower(r.title), r.created_at), '[]'::jsonb)
                              FROM public.dr_records(%2$L, p_project, 'ngo_grant_register') r
                             WHERE r.id = v_grant
                                OR NOT EXISTS (SELECT 1 FROM %1$I.donor_grant_setups su WHERE su.grant_record_id = r.id AND NOT su.is_deleted)),
          'indicators', (SELECT COALESCE(jsonb_agg(jsonb_build_object('indicator_record_id', gi.indicator_record_id, 'rollup', gi.rollup,
                                                                      'sort_order', gi.sort_order) ORDER BY gi.sort_order), '[]'::jsonb)
                           FROM %1$I.donor_grant_indicators gi WHERE gi.setup_id = v_set.id AND gi.is_active),
          'indicator_options', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                                   'id', r.id, 'display_id', r.display_id, 'title', r.title,
                                   'code', r.field_values ->> 'indicator_code', 'level', r.field_values ->> 'result_level',
                                   'unit', r.field_values ->> 'unit', 'baseline', public.dr_num(r.field_values ->> 'baseline_value'),
                                   'target', public.dr_num(r.field_values ->> 'target_value'),
                                   'current', public.dr_num(r.field_values ->> 'current_value'))
                                 ORDER BY lower(COALESCE(r.field_values ->> 'indicator_code', r.title)), r.created_at), '[]'::jsonb)
                                  FROM public.dr_records(%2$L, p_project, 'ngo_results_framework') r),
          'templates', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'frequency_months', t.frequency_months,
                                                                     'is_system', t.is_system) ORDER BY lower(t.name), t.created_at), '[]'::jsonb)
                          FROM %1$I.donor_report_templates t
                         WHERE NOT t.is_deleted AND (t.account_id IS NULL OR t.account_id = v_acct)),
          'people', public.dr_people(%2$L, p_project),
          'periods', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'number', p.period_number, 'start', p.period_start,
                                                                   'end', p.period_end, 'due', p.due_date, 'status', p.status,
                                                                   'has_report', EXISTS (SELECT 1 FROM %1$I.donor_reports r WHERE r.period_id = p.id AND NOT r.is_deleted))
                                                ORDER BY p.period_number), '[]'::jsonb)
                        FROM %1$I.donor_report_periods p WHERE p.setup_id = v_set.id),
          'due_days', (public.dr_settings(v_acct)).due_days_after_period);
      END;
      $b$$f$, s, s);

    -- ── Save a grant set-up (create when p_setup is NULL). Opening values are taken from the registers for the
    -- grant's budget lines (at creation) and for each indicator when it is first added.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_setup_save(p_project UUID, p_setup UUID, p_payload JSONB) RETURNS JSONB
      LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_fail     JSONB := public.dr_check(%2$L, p_project, 'manager');
        v_set      %1$I.donor_grant_setups;
        v_id       UUID;
        v_acct     UUID := public.ma_project_account(%2$L, p_project);
        v_grant    UUID;
        v_template UUID;
        v_gcur     TEXT := upper(btrim(COALESCE(p_payload ->> 'grant_currency', '')));
        v_scur     TEXT := upper(btrim(COALESCE(p_payload ->> 'spending_currency', '')));
        v_fin      UUID;
        v_mgr      UUID;
        v_start    DATE;
        v_end      DATE;
        v_first    DATE;
        v_g        JSONB;
        v_people   JSONB := public.dr_people(%2$L, p_project);
        e          JSONB;
        v_ind      UUID;
        v_n        INTEGER := 0;
        v_ids      UUID[] := '{}';
        v_rec      JSONB;
      BEGIN
        IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
        IF p_setup IS NOT NULL THEN
          v_set := (SELECT x FROM %1$I.donor_grant_setups x WHERE x.id = p_setup AND x.project_id = p_project AND NOT x.is_deleted);
          IF v_set.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
          v_grant := v_set.grant_record_id;
        ELSE
          v_grant := NULLIF(p_payload ->> 'grant_record_id', '')::UUID;
          IF v_grant IS NULL OR NOT public.dr_record_in(%2$L, v_grant, p_project, 'ngo_grant_register') THEN
            RETURN public.pe_fail('grant_invalid');
          END IF;
          IF EXISTS (SELECT 1 FROM %1$I.donor_grant_setups x WHERE x.grant_record_id = v_grant AND NOT x.is_deleted) THEN
            RETURN public.pe_fail('already_set_up');
          END IF;
        END IF;
        v_template := NULLIF(p_payload ->> 'template_id', '')::UUID;
        IF v_template IS NULL OR NOT EXISTS (SELECT 1 FROM %1$I.donor_report_templates t WHERE t.id = v_template AND NOT t.is_deleted
                                               AND (t.account_id IS NULL OR t.account_id = v_acct)) THEN
          RETURN public.pe_fail('template_invalid');
        END IF;
        IF v_gcur !~ '^[A-Z]{3}$' OR v_scur !~ '^[A-Z]{3}$' THEN RETURN public.pe_fail('currency_invalid'); END IF;
        v_fin := NULLIF(p_payload ->> 'finance_approver', '')::UUID;
        v_mgr := NULLIF(p_payload ->> 'grant_manager', '')::UUID;
        IF v_fin IS NOT NULL AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_people) x WHERE x ->> 'id' = v_fin::TEXT) THEN
          RETURN public.pe_fail('person_invalid');
        END IF;
        IF v_mgr IS NOT NULL AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_people) x WHERE x ->> 'id' = v_mgr::TEXT) THEN
          RETURN public.pe_fail('person_invalid');
        END IF;
        BEGIN
          v_start := NULLIF(p_payload ->> 'start_date', '')::DATE;
          v_end := NULLIF(p_payload ->> 'end_date', '')::DATE;
          v_first := COALESCE(NULLIF(p_payload ->> 'first_period_start', '')::DATE, v_start);
        EXCEPTION WHEN OTHERS THEN
          RETURN public.pe_fail('dates_invalid');
        END;
        IF v_start IS NULL OR v_end IS NULL OR v_end < v_start THEN RETURN public.pe_fail('dates_invalid'); END IF;
        IF v_first < v_start OR v_first > v_end THEN RETURN public.pe_fail('first_period_invalid'); END IF;
        IF (v_end - v_start) > 3660 THEN RETURN public.pe_fail('dates_invalid'); END IF;
        FOR e IN SELECT x FROM jsonb_array_elements(COALESCE(p_payload -> 'indicators', '[]'::jsonb)) x LOOP
          v_ind := NULLIF(e ->> 'id', '')::UUID;
          IF v_ind IS NULL OR NOT public.dr_record_in(%2$L, v_ind, p_project, 'ngo_results_framework') THEN
            RETURN public.pe_fail('indicator_invalid');
          END IF;
          IF COALESCE(e ->> 'rollup', 'sum') NOT IN ('sum', 'latest') THEN RETURN public.pe_fail('indicator_invalid'); END IF;
        END LOOP;

        IF v_set.id IS NULL THEN
          v_id := gen_random_uuid();
          v_g := public.dr_record(%2$L, v_grant);
          INSERT INTO %1$I.donor_grant_setups (id, project_id, account_id, grant_record_id, template_id, grant_currency,
                                               spending_currency, finance_approver, grant_manager, start_date, end_date,
                                               first_period_start, opening_spend, created_by, updated_by)
          VALUES (v_id, p_project, v_acct, v_grant, v_template, v_gcur, v_scur, v_fin, v_mgr, v_start, v_end, v_first,
                  COALESCE((SELECT jsonb_object_agg(lower(b.line), COALESCE(b.spent, 0))
                              FROM public.dr_budget_lines(v_g -> 'field_values' ->> 'budget_lines') b), '{}'::jsonb),
                  public.ma_me(), public.ma_me());
        ELSE
          v_id := v_set.id;
          UPDATE %1$I.donor_grant_setups
             SET template_id = v_template, grant_currency = v_gcur, spending_currency = v_scur, finance_approver = v_fin,
                 grant_manager = v_mgr, start_date = v_start, end_date = v_end, first_period_start = v_first,
                 updated_by = public.ma_me(), updated_at = NOW()
           WHERE id = v_id;
        END IF;

        FOR e IN SELECT x FROM jsonb_array_elements(COALESCE(p_payload -> 'indicators', '[]'::jsonb)) x LOOP
          v_ind := (e ->> 'id')::UUID;
          v_n := v_n + 1;
          v_ids := v_ids || v_ind;
          IF NOT EXISTS (SELECT 1 FROM %1$I.donor_grant_indicators gi WHERE gi.setup_id = v_id AND gi.indicator_record_id = v_ind) THEN
            v_rec := public.dr_record(%2$L, v_ind);
            UPDATE %1$I.donor_grant_setups
               SET opening_values = opening_values || jsonb_build_object(v_ind::TEXT, COALESCE(public.dr_num(v_rec -> 'field_values' ->> 'current_value'), 0))
             WHERE id = v_id AND NOT (opening_values ? v_ind::TEXT);
          END IF;
          INSERT INTO %1$I.donor_grant_indicators (setup_id, indicator_record_id, rollup, sort_order, is_active)
          VALUES (v_id, v_ind, COALESCE(e ->> 'rollup', 'sum'), v_n * 10, TRUE)
          ON CONFLICT (setup_id, indicator_record_id) DO UPDATE SET rollup = EXCLUDED.rollup, sort_order = EXCLUDED.sort_order, is_active = TRUE;
        END LOOP;
        UPDATE %1$I.donor_grant_indicators SET is_active = FALSE WHERE setup_id = v_id AND NOT (indicator_record_id = ANY (v_ids));

        PERFORM %1$I.dr_generate_periods(v_id);
        PERFORM %1$I.dr_refresh_grant(v_id);
        v_g := public.dr_record(%2$L, v_grant);
        RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'grant_display_id', NULLIF(v_g ->> 'display_id', ''), 'grant_title', v_g ->> 'title',
                                  'periods', (SELECT count(*) FROM %1$I.donor_report_periods p WHERE p.setup_id = v_id));
      END;
      $b$$f$, s, s);

    -- ── Move a due date (R9).
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_period_move_due(p_period UUID, p_due DATE) RETURNS JSONB
      LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_per  %1$I.donor_report_periods := (SELECT x FROM %1$I.donor_report_periods x WHERE x.id = p_period);
        v_set  %1$I.donor_grant_setups;
        v_fail JSONB;
      BEGIN
        IF v_per.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        v_set := (SELECT x FROM %1$I.donor_grant_setups x WHERE x.id = v_per.setup_id AND NOT x.is_deleted);
        v_fail := public.dr_check(%2$L, v_set.project_id, 'manager');
        IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
        IF v_per.status <> 'open' THEN RETURN public.pe_fail('period_reported'); END IF;
        IF p_due IS NULL OR p_due < v_per.period_end THEN RETURN public.pe_fail('due_invalid'); END IF;
        UPDATE %1$I.donor_report_periods SET due_date = p_due WHERE id = p_period;
        PERFORM %1$I.dr_refresh_grant(v_set.id);
        RETURN jsonb_build_object('ok', TRUE);
      END;
      $b$$f$, s, s);

    -- ── Start the report of a period: version 1 as a draft, pre-filled from the registers and the stored rate.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_report_start(p_period UUID) RETURNS JSONB
      LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_per    %1$I.donor_report_periods := (SELECT x FROM %1$I.donor_report_periods x WHERE x.id = p_period);
        v_set    %1$I.donor_grant_setups;
        v_fail   JSONB;
        v_id     UUID;
        v_rate   NUMERIC;
        v_g      JSONB;
      BEGIN
        IF v_per.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        v_set := (SELECT x FROM %1$I.donor_grant_setups x WHERE x.id = v_per.setup_id AND NOT x.is_deleted);
        IF v_set.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        v_fail := public.dr_check(%2$L, v_set.project_id);
        IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
        v_id := (SELECT r.id FROM %1$I.donor_reports r WHERE r.period_id = p_period AND NOT r.is_deleted ORDER BY r.version DESC LIMIT 1);
        IF v_id IS NOT NULL THEN
          RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'existing', TRUE,
                                    'reference', (SELECT NULLIF(r.report_reference, '') FROM %1$I.donor_reports r WHERE r.id = v_id));
        END IF;
        v_id := gen_random_uuid();
        v_rate := public.dr_stored_rate(%2$L, v_set.account_id, v_set.grant_currency, v_set.spending_currency, v_per.period_end);
        INSERT INTO %1$I.donor_reports (id, setup_id, period_id, project_id, version, status, rate, rate_source, stored_rate,
                                        sections, created_by, updated_by)
        VALUES (v_id, v_set.id, p_period, v_set.project_id, 1, 'draft', CASE WHEN v_set.grant_currency = v_set.spending_currency THEN 1 ELSE v_rate END,
                CASE WHEN v_set.grant_currency = v_set.spending_currency THEN 'same' WHEN v_rate IS NOT NULL THEN 'stored' END,
                v_rate,
                COALESCE((SELECT jsonb_agg(jsonb_build_object('key', ts.section_key, 'kind', ts.kind, 'label', ts.label) ORDER BY ts.sort_order, ts.section_key)
                            FROM %1$I.donor_report_template_sections ts WHERE ts.template_id = v_set.template_id AND ts.enabled), '[]'::jsonb),
                public.ma_me(), public.ma_me());
        INSERT INTO %1$I.donor_report_indicator_values (report_id, indicator_record_id, name, code, unit, baseline, target, rollup, sort_order)
        SELECT v_id, gi.indicator_record_id, COALESCE(r.title, 'Indicator'), r.field_values ->> 'indicator_code', r.field_values ->> 'unit',
               public.dr_num(r.field_values ->> 'baseline_value'), public.dr_num(r.field_values ->> 'target_value'), gi.rollup, gi.sort_order
          FROM %1$I.donor_grant_indicators gi
          JOIN public.dr_records(%2$L, v_set.project_id, 'ngo_results_framework') r ON r.id = gi.indicator_record_id
         WHERE gi.setup_id = v_set.id AND gi.is_active;
        v_g := public.dr_record(%2$L, v_set.grant_record_id);
        INSERT INTO %1$I.donor_report_spend_lines (report_id, line_name, budget, sort_order)
        SELECT DISTINCT ON (lower(b.line)) v_id, left(b.line, 200), b.budget, b.ord
          FROM public.dr_budget_lines(v_g -> 'field_values' ->> 'budget_lines') b
         ORDER BY lower(b.line), b.ord;
        RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'existing', FALSE,
                                  'reference', (SELECT NULLIF(r.report_reference, '') FROM %1$I.donor_reports r WHERE r.id = v_id));
      END;
      $b$$f$, s, s);

    -- ── One report for its page (p_ref = report reference or id), with what the signed-in person may do.
    -- An approved or superseded report shows the snapshot kept at approval.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_report_get(p_ref TEXT) RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_key     TEXT := btrim(COALESCE(p_ref, ''));
        v_id      UUID;
        v_r       %1$I.donor_reports;
        v_set     %1$I.donor_grant_setups;
        v_fail    JSONB;
        v_me      UUID := public.ma_me();
        v_pm      BOOLEAN;
        v_pmo     BOOLEAN;
        v_res_by  UUID;
        v_fin_by  UUID;
        v_sim     BOOLEAN := %2$L = 'sim';
        v_model   JSONB;
        v_newer   BOOLEAN;
      BEGIN
        IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
        v_id := (SELECT r.id FROM %1$I.donor_reports r
                  WHERE NOT r.is_deleted AND (NULLIF(r.report_reference, '') = v_key OR r.id::TEXT = lower(v_key))
                    AND public.pe_is_member(%2$L, r.project_id)
                  ORDER BY r.created_at LIMIT 1);
        IF v_id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        v_r := (SELECT x FROM %1$I.donor_reports x WHERE x.id = v_id);
        v_fail := public.dr_check(%2$L, v_r.project_id);
        IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
        v_set := (SELECT x FROM %1$I.donor_grant_setups x WHERE x.id = v_r.setup_id);
        v_pm := public.dr_is_pm(%2$L, v_r.project_id);
        v_pmo := public.dr_is_pmo(%2$L, v_r.project_id);
        v_res_by := (SELECT a.decided_by FROM %1$I.donor_report_approvals a WHERE a.report_id = v_id AND a.submission = v_r.submission
                        AND a.kind = 'results' AND a.decision = 'approved' LIMIT 1);
        v_fin_by := (SELECT a.decided_by FROM %1$I.donor_report_approvals a WHERE a.report_id = v_id AND a.submission = v_r.submission
                        AND a.kind = 'finance' AND a.decision = 'approved' LIMIT 1);
        v_newer := EXISTS (SELECT 1 FROM %1$I.donor_reports n WHERE n.period_id = v_r.period_id AND n.version > v_r.version AND NOT n.is_deleted);
        v_model := CASE WHEN v_r.status IN ('approved', 'superseded') AND v_r.snapshot IS NOT NULL THEN v_r.snapshot
                        ELSE %1$I.dr_report_model(v_id) END;
        RETURN jsonb_build_object('ok', TRUE, 'schema', %2$L) || v_model || jsonb_build_object(
          'status', v_r.status,
          'superseded_by', (SELECT NULLIF(n.report_reference, '') FROM %1$I.donor_reports n
                             WHERE n.correction_of = v_r.id AND NOT n.is_deleted ORDER BY n.version DESC LIMIT 1),
          'problems', CASE WHEN v_r.status = 'draft' THEN %1$I.dr_report_problems(v_id, v_sim) ELSE '[]'::jsonb END,
          'versions', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', o.id, 'reference', NULLIF(o.report_reference, ''),
                                                                    'version', o.version, 'status', o.status) ORDER BY o.version), '[]'::jsonb)
                         FROM %1$I.donor_reports o WHERE o.period_id = v_r.period_id AND NOT o.is_deleted),
          'permissions', jsonb_build_object(
            'can_edit', v_r.status = 'draft',
            'can_submit', v_r.status = 'draft' AND v_pm,
            'can_approve_results', NOT v_sim AND v_r.status = 'submitted' AND v_pm AND v_res_by IS NULL AND v_fin_by IS DISTINCT FROM v_me,
            'can_approve_finance', NOT v_sim AND v_r.status = 'submitted' AND (v_set.finance_approver = v_me OR v_pmo)
                                   AND v_fin_by IS NULL AND v_res_by IS DISTINCT FROM v_me,
            'can_return', NOT v_sim AND v_r.status = 'submitted' AND (v_pm OR v_set.finance_approver = v_me OR v_pmo),
            'can_correct', v_r.status = 'approved' AND v_pmo AND NOT v_newer,
            'can_publish', NOT v_sim AND v_r.status = 'approved' AND v_pm
                           AND public.pe_module_on('public', public.ma_project_account('public', v_r.project_id), auth.uid()),
            'is_practice', v_sim),
          'portals', CASE WHEN v_sim THEN '[]'::jsonb ELSE (
                       SELECT COALESCE(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.portal_name, 'audience', c.audience,
                                                 'published', EXISTS (SELECT 1 FROM public.portal_reports pr WHERE pr.portal_id = c.id
                                                                         AND pr.kind = 'donor' AND pr.source_id = v_r.id AND pr.unpublished_at IS NULL))
                                                 ORDER BY lower(c.portal_name), c.created_at), '[]'::jsonb)
                         FROM public.client_portal_configs c
                        WHERE c.project_id = v_r.project_id AND NOT c.is_deleted AND COALESCE(c.is_active, TRUE)) END);
      END;
      $b$$f$, s, s);

    -- ── Save a draft (R2, R3, R6, R16). Only the parts present in the payload change.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_report_save(p_report UUID, p_payload JSONB) RETURNS JSONB
      LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_r      %1$I.donor_reports := (SELECT x FROM %1$I.donor_reports x WHERE x.id = p_report AND NOT x.is_deleted);
        v_set    %1$I.donor_grant_setups;
        v_fail   JSONB;
        e        JSONB;
        v_num    NUMERIC;
        v_txt    TEXT;
        v_rate   NUMERIC;
        v_keys   TEXT[];
        k        TEXT;
        v_narr   JSONB;
        v_notes  JSONB;
        v_b      JSONB;
        v_bn     INTEGER[] := ARRAY[NULL, NULL, NULL, NULL, NULL]::INTEGER[];
        v_bk     TEXT[] := ARRAY['women', 'men', 'girls', 'boys', 'disability'];
        n        INTEGER;
      BEGIN
        IF v_r.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        v_fail := public.dr_check(%2$L, v_r.project_id);
        IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
        IF v_r.status <> 'draft' THEN RETURN public.pe_fail('not_draft'); END IF;
        v_set := (SELECT x FROM %1$I.donor_grant_setups x WHERE x.id = v_r.setup_id);

        IF p_payload ? 'indicators' THEN
          FOR e IN SELECT x FROM jsonb_array_elements(COALESCE(p_payload -> 'indicators', '[]'::jsonb)) x LOOP
            v_txt := btrim(COALESCE(e ->> 'period_value', ''));
            v_num := public.dr_num(v_txt);
            IF v_txt <> '' AND v_num IS NULL THEN RETURN public.pe_fail('value_invalid'); END IF;
            IF char_length(COALESCE(e ->> 'comment', '')) > 1000 THEN RETURN public.pe_fail('comment_too_long'); END IF;
            UPDATE %1$I.donor_report_indicator_values
               SET period_value = v_num, comment = NULLIF(btrim(COALESCE(e ->> 'comment', '')), '')
             WHERE report_id = p_report AND indicator_record_id::TEXT = (e ->> 'indicator_record_id');
          END LOOP;
        END IF;

        IF p_payload ? 'spend' THEN
          FOR e IN SELECT x FROM jsonb_array_elements(COALESCE(p_payload -> 'spend', '[]'::jsonb)) x LOOP
            v_txt := btrim(COALESCE(e ->> 'period_spend', ''));
            v_num := public.dr_num(v_txt);
            IF (v_txt <> '' AND v_num IS NULL) OR v_num < 0 THEN RETURN public.pe_fail('amount_invalid'); END IF;
            IF char_length(COALESCE(e ->> 'variance_note', '')) > 1000 THEN RETURN public.pe_fail('note_too_long'); END IF;
            UPDATE %1$I.donor_report_spend_lines
               SET period_spend = v_num, variance_note = NULLIF(btrim(COALESCE(e ->> 'variance_note', '')), '')
             WHERE report_id = p_report AND lower(line_name) = lower(btrim(COALESCE(e ->> 'line_name', '')));
          END LOOP;
        END IF;

        IF p_payload ? 'beneficiaries' THEN
          v_b := COALESCE(p_payload -> 'beneficiaries', '{}'::jsonb);
          FOR n IN 1 .. 5 LOOP
            v_txt := btrim(COALESCE(v_b ->> v_bk[n], ''));
            IF v_txt <> '' THEN
              IF v_txt !~ '^[0-9]{1,9}$' THEN RETURN public.pe_fail('people_invalid'); END IF;
              v_bn[n] := v_txt::INTEGER;
            END IF;
          END LOOP;
          UPDATE %1$I.donor_reports
             SET beneficiaries_women = v_bn[1], beneficiaries_men = v_bn[2], beneficiaries_girls = v_bn[3],
                 beneficiaries_boys = v_bn[4], beneficiaries_disability = v_bn[5]
           WHERE id = p_report;
        END IF;

        IF p_payload ? 'narratives' THEN
          v_keys := ARRAY(SELECT x ->> 'key' FROM jsonb_array_elements(v_r.sections) x WHERE x ->> 'kind' IN ('summary', 'narrative'));
          v_narr := v_r.narratives;
          FOR k IN SELECT jsonb_object_keys(COALESCE(p_payload -> 'narratives', '{}'::jsonb)) LOOP
            CONTINUE WHEN NOT (k = ANY (v_keys));
            v_txt := btrim(COALESCE(p_payload -> 'narratives' ->> k, ''));
            IF char_length(v_txt) > 10000 THEN RETURN public.pe_fail('text_too_long'); END IF;
            v_narr := CASE WHEN v_txt = '' THEN v_narr - k ELSE v_narr || jsonb_build_object(k, v_txt) END;
          END LOOP;
          UPDATE %1$I.donor_reports SET narratives = v_narr WHERE id = p_report;
        END IF;

        IF p_payload ? 'risk_notes' THEN
          v_notes := '{}'::jsonb;
          FOR k IN SELECT jsonb_object_keys(COALESCE(p_payload -> 'risk_notes', '{}'::jsonb)) LOOP
            v_txt := btrim(COALESCE(p_payload -> 'risk_notes' ->> k, ''));
            IF char_length(v_txt) > 1000 THEN RETURN public.pe_fail('note_too_long'); END IF;
            IF v_txt <> '' THEN v_notes := v_notes || jsonb_build_object(k, v_txt); END IF;
          END LOOP;
          UPDATE %1$I.donor_reports SET risk_notes = v_notes WHERE id = p_report;
        END IF;

        IF p_payload ? 'rate' THEN
          IF v_set.grant_currency = v_set.spending_currency THEN
            UPDATE %1$I.donor_reports SET rate = 1, rate_source = 'same', rate_reason = NULL WHERE id = p_report;
          ELSE
            v_txt := btrim(COALESCE(p_payload ->> 'rate', ''));
            v_rate := public.dr_num(v_txt);
            IF (v_txt <> '' AND v_rate IS NULL) OR v_rate <= 0 OR v_rate > 1000000000 THEN RETURN public.pe_fail('rate_invalid'); END IF;
            IF char_length(COALESCE(p_payload ->> 'rate_reason', '')) > 1000 THEN RETURN public.pe_fail('note_too_long'); END IF;
            UPDATE %1$I.donor_reports
               SET rate = round(v_rate, 6),
                   rate_source = CASE WHEN v_rate IS NULL THEN NULL
                                      WHEN v_r.stored_rate IS NOT NULL AND round(v_rate, 6) = round(v_r.stored_rate, 6) THEN 'stored'
                                      ELSE 'entered' END,
                   rate_reason = CASE WHEN v_r.stored_rate IS NOT NULL AND round(v_rate, 6) = round(v_r.stored_rate, 6) THEN NULL
                                      ELSE NULLIF(btrim(COALESCE(p_payload ->> 'rate_reason', '')), '') END
             WHERE id = p_report;
          END IF;
        END IF;

        UPDATE %1$I.donor_reports SET updated_by = public.ma_me(), updated_at = NOW() WHERE id = p_report;
        RETURN jsonb_build_object('ok', TRUE, 'id', p_report, 'reference', NULLIF(v_r.report_reference, ''),
                                  'problems', %1$I.dr_report_problems(p_report, %2$L = 'sim'));
      END;
      $b$$f$, s, s);

    -- ── Annexes (files in donor-report-annexes; the page uploads, these keep the list).
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_report_annex_add(p_report UUID, p_file JSONB) RETURNS JSONB
      LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_r      %1$I.donor_reports := (SELECT x FROM %1$I.donor_reports x WHERE x.id = p_report AND NOT x.is_deleted);
        v_fail   JSONB;
        v_prefix TEXT;
        v_path   TEXT := COALESCE(p_file ->> 'path', '');
        v_id     UUID := gen_random_uuid();
      BEGIN
        IF v_r.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        v_fail := public.dr_check(%2$L, v_r.project_id);
        IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
        IF v_r.status <> 'draft' THEN RETURN public.pe_fail('not_draft'); END IF;
        v_prefix := CASE WHEN %2$L = 'sim' THEN 'simulator/' ELSE 'platform/' END || v_r.project_id::TEXT || '/' || v_r.id::TEXT || '/';
        IF COALESCE(p_file ->> 'bucket', '') <> 'donor-report-annexes' OR left(v_path, length(v_prefix)) <> v_prefix
           OR position('..' IN v_path) > 0 OR COALESCE(btrim(p_file ->> 'name'), '') = '' THEN
          RETURN public.pe_fail('file_invalid');
        END IF;
        IF (SELECT count(*) FROM %1$I.donor_report_annexes a WHERE a.report_id = p_report AND NOT a.is_deleted) >= 20 THEN
          RETURN public.pe_fail('too_many_files');
        END IF;
        INSERT INTO %1$I.donor_report_annexes (id, report_id, storage_bucket, storage_path, file_name, mime_type, file_size, uploaded_by)
        VALUES (v_id, p_report, 'donor-report-annexes', v_path, left(btrim(p_file ->> 'name'), 255), p_file ->> 'mime_type',
                NULLIF(p_file ->> 'size', '')::BIGINT, public.ma_me());
        RETURN jsonb_build_object('ok', TRUE, 'id', v_id);
      END;
      $b$$f$, s, s);

    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_report_annex_remove(p_annex UUID) RETURNS JSONB
      LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_a    %1$I.donor_report_annexes := (SELECT x FROM %1$I.donor_report_annexes x WHERE x.id = p_annex AND NOT x.is_deleted);
        v_r    %1$I.donor_reports;
        v_fail JSONB;
      BEGIN
        IF v_a.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        v_r := (SELECT x FROM %1$I.donor_reports x WHERE x.id = v_a.report_id);
        v_fail := public.dr_check(%2$L, v_r.project_id);
        IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
        IF v_r.status <> 'draft' THEN RETURN public.pe_fail('not_draft'); END IF;
        UPDATE %1$I.donor_report_annexes SET is_deleted = TRUE WHERE id = p_annex;
        RETURN jsonb_build_object('ok', TRUE, 'bucket', v_a.storage_bucket, 'path', v_a.storage_path);
      END;
      $b$$f$, s, s);

    -- ── Submit (R7). Platform: read-only and waiting for the two sign-offs; the project manager and the finance
    -- approver are told. Simulator (R14): the practice donor checks the report at once.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_report_submit(p_report UUID) RETURNS JSONB
      LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_r        %1$I.donor_reports := (SELECT x FROM %1$I.donor_reports x WHERE x.id = p_report AND NOT x.is_deleted);
        v_set      %1$I.donor_grant_setups;
        v_fail     JSONB;
        v_problems JSONB;
        v_me       UUID := public.ma_me();
        v_ref      TEXT;
        v_res      JSONB;
        v_pm       UUID;
        v_vars     JSONB;
      BEGIN
        IF v_r.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        v_fail := public.dr_check(%2$L, v_r.project_id, 'manager');
        IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
        IF v_r.status <> 'draft' THEN RETURN public.pe_fail('not_draft'); END IF;
        v_problems := %1$I.dr_report_problems(p_report, FALSE);
        IF jsonb_array_length(v_problems) > 0 THEN RETURN public.pe_fail('incomplete', jsonb_build_object('problems', v_problems)); END IF;
        v_set := (SELECT x FROM %1$I.donor_grant_setups x WHERE x.id = v_r.setup_id);
        v_ref := COALESCE(NULLIF(v_r.report_reference, ''), v_r.id::TEXT);
        UPDATE %1$I.donor_reports
           SET status = 'submitted', submission = submission + 1, submitted_by = v_me, submitted_at = NOW(),
               returned_comment = NULL, returned_at = NULL, returned_by = NULL, practice_feedback = NULL,
               updated_by = v_me, updated_at = NOW()
         WHERE id = p_report;
        v_r := (SELECT x FROM %1$I.donor_reports x WHERE x.id = p_report);

        IF %2$L = 'sim' THEN
          v_problems := %1$I.dr_report_problems(p_report, TRUE);
          IF jsonb_array_length(v_problems) = 0 THEN
            INSERT INTO %1$I.donor_report_approvals (report_id, submission, kind, decision, justification, decided_by)
            VALUES (p_report, v_r.submission, 'results', 'approved', 'Accepted by the practice donor: results and narrative are complete.', v_me),
                   (p_report, v_r.submission, 'finance', 'approved', 'Accepted by the practice donor: figures, rate and notes are complete.', v_me);
            v_res := %1$I.dr_apply(p_report);
            UPDATE %1$I.donor_reports SET practice_feedback = jsonb_build_object('accepted', TRUE, 'reasons', '[]'::jsonb) WHERE id = p_report;
            RETURN jsonb_build_object('ok', TRUE, 'status', 'approved', 'reference', v_ref,
                                      'practice', jsonb_build_object('accepted', TRUE, 'reasons', '[]'::jsonb)) || v_res;
          END IF;
          INSERT INTO %1$I.donor_report_approvals (report_id, submission, kind, decision, justification, decided_by)
          VALUES (p_report, v_r.submission, 'results', 'returned',
                  left('Returned by the practice donor: ' || (SELECT string_agg(x #>> '{}', ' ') FROM jsonb_array_elements(v_problems) x), 2000), v_me);
          UPDATE %1$I.donor_reports
             SET status = 'draft', returned_at = NOW(), returned_by = NULL,
                 returned_comment = (SELECT string_agg(x #>> '{}', E'\n') FROM jsonb_array_elements(v_problems) x),
                 practice_feedback = jsonb_build_object('accepted', FALSE, 'reasons', v_problems)
           WHERE id = p_report;
          RETURN jsonb_build_object('ok', TRUE, 'status', 'draft', 'reference', v_ref,
                                    'practice', jsonb_build_object('accepted', FALSE, 'reasons', v_problems));
        END IF;

        v_pm := (SELECT p.project_manager_user_id FROM public.projects p WHERE p.id = v_r.project_id);
        v_vars := jsonb_build_object('report', v_ref, 'project', public.ma_project_name(%2$L, v_r.project_id),
                                     'grant', COALESCE(public.dr_record(%2$L, v_set.grant_record_id) ->> 'title', 'the grant'),
                                     'person', COALESCE(public.bac_user_name(v_me), 'A team member'));
        IF v_pm IS DISTINCT FROM v_me THEN
          PERFORM public.dr_notify(%2$L, v_pm, v_r.project_id, 'donor_report_submitted', v_vars || jsonb_build_object('signoff', 'results and narrative'),
                                   public.dr_report_url(%2$L, v_ref), p_report, TRUE, 'submitted:' || p_report::TEXT || ':' || v_r.submission::TEXT || ':results');
        END IF;
        IF v_set.finance_approver IS NOT NULL AND v_set.finance_approver IS DISTINCT FROM v_me THEN
          PERFORM public.dr_notify(%2$L, v_set.finance_approver, v_r.project_id, 'donor_report_submitted', v_vars || jsonb_build_object('signoff', 'figures and exchange rate'),
                                   public.dr_report_url(%2$L, v_ref), p_report, TRUE, 'submitted:' || p_report::TEXT || ':' || v_r.submission::TEXT || ':finance');
        END IF;
        RETURN jsonb_build_object('ok', TRUE, 'status', 'submitted', 'reference', v_ref);
      END;
      $b$$f$, s, s);

    -- ── A sign-off (R7): approve or return, justification required (rule 53). One person cannot give both
    -- sign-offs of the same submission. The second approval updates the registers.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_report_decide(p_report UUID, p_kind TEXT, p_decision TEXT, p_justification TEXT) RETURNS JSONB
      LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_r      %1$I.donor_reports := (SELECT x FROM %1$I.donor_reports x WHERE x.id = p_report AND NOT x.is_deleted);
        v_set    %1$I.donor_grant_setups;
        v_fail   JSONB;
        v_me     UUID := public.ma_me();
        v_kind   TEXT := lower(btrim(COALESCE(p_kind, '')));
        v_dec    TEXT := CASE lower(btrim(COALESCE(p_decision, ''))) WHEN 'approve' THEN 'approved' WHEN 'approved' THEN 'approved'
                                                                     WHEN 'return' THEN 'returned' WHEN 'returned' THEN 'returned' END;
        v_note   TEXT := btrim(COALESCE(p_justification, ''));
        v_ref    TEXT;
        v_res    JSONB := '{}'::jsonb;
        v_vars   JSONB;
      BEGIN
        IF v_r.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        v_fail := public.dr_check(%2$L, v_r.project_id);
        IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
        IF %2$L = 'sim' THEN RETURN public.pe_fail('practice_auto'); END IF;
        IF v_kind NOT IN ('results', 'finance') OR v_dec IS NULL THEN RETURN public.pe_fail('decision_invalid'); END IF;
        IF v_note = '' THEN RETURN public.pe_fail('justification_required'); END IF;
        IF char_length(v_note) > 2000 THEN RETURN public.pe_fail('comment_too_long'); END IF;
        IF v_r.status <> 'submitted' THEN RETURN public.pe_fail('not_submitted'); END IF;
        v_set := (SELECT x FROM %1$I.donor_grant_setups x WHERE x.id = v_r.setup_id);
        IF v_kind = 'results' AND NOT public.dr_is_pm(%2$L, v_r.project_id) THEN RETURN public.pe_fail('not_allowed'); END IF;
        IF v_kind = 'finance' AND v_set.finance_approver IS DISTINCT FROM v_me AND NOT public.dr_is_pmo(%2$L, v_r.project_id) THEN
          RETURN public.pe_fail('not_finance_approver');
        END IF;
        IF EXISTS (SELECT 1 FROM %1$I.donor_report_approvals a WHERE a.report_id = p_report AND a.submission = v_r.submission
                      AND a.kind = v_kind AND a.decision = 'approved') THEN
          RETURN public.pe_fail('already_decided');
        END IF;
        IF v_dec = 'approved' AND EXISTS (SELECT 1 FROM %1$I.donor_report_approvals a WHERE a.report_id = p_report AND a.submission = v_r.submission
                                             AND a.kind <> v_kind AND a.decision = 'approved' AND a.decided_by = v_me) THEN
          RETURN public.pe_fail('same_person');
        END IF;
        INSERT INTO %1$I.donor_report_approvals (report_id, submission, kind, decision, justification, decided_by)
        VALUES (p_report, v_r.submission, v_kind, v_dec, v_note, v_me);
        v_ref := COALESCE(NULLIF(v_r.report_reference, ''), v_r.id::TEXT);
        v_vars := jsonb_build_object('report', v_ref, 'project', public.ma_project_name(%2$L, v_r.project_id),
                                     'grant', COALESCE(public.dr_record(%2$L, v_set.grant_record_id) ->> 'title', 'the grant'),
                                     'person', COALESCE(public.bac_user_name(v_me), 'An approver'), 'comment', v_note);

        IF v_dec = 'returned' THEN
          UPDATE %1$I.donor_reports SET status = 'draft', returned_comment = v_note, returned_at = NOW(), returned_by = v_me,
                                        updated_at = NOW() WHERE id = p_report;
          PERFORM public.dr_notify(%2$L, v_r.submitted_by, v_r.project_id, 'donor_report_returned', v_vars,
                                   public.dr_report_url(%2$L, v_ref), p_report, TRUE, 'returned:' || p_report::TEXT || ':' || v_r.submission::TEXT);
          RETURN jsonb_build_object('ok', TRUE, 'status', 'draft', 'reference', v_ref);
        END IF;

        IF (SELECT count(DISTINCT a.kind) FROM %1$I.donor_report_approvals a
             WHERE a.report_id = p_report AND a.submission = v_r.submission AND a.decision = 'approved') = 2 THEN
          v_res := %1$I.dr_apply(p_report);
          PERFORM public.dr_notify(%2$L, v_r.submitted_by, v_r.project_id, 'donor_report_approved', v_vars,
                                   public.dr_report_url(%2$L, v_ref), p_report, TRUE, 'approved:' || p_report::TEXT);
          IF v_set.grant_manager IS DISTINCT FROM v_r.submitted_by THEN
            PERFORM public.dr_notify(%2$L, v_set.grant_manager, v_r.project_id, 'donor_report_approved', v_vars,
                                     public.dr_report_url(%2$L, v_ref), p_report, TRUE, 'approved:' || p_report::TEXT);
          END IF;
          RETURN jsonb_build_object('ok', TRUE, 'status', 'approved', 'reference', v_ref) || v_res;
        END IF;
        RETURN jsonb_build_object('ok', TRUE, 'status', 'submitted', 'reference', v_ref);
      END;
      $b$$f$, s, s);

    -- ── Correction (R8): a PMO admin opens the next version of an approved report, with a reason. Values are
    -- copied; it needs both sign-offs again; on approval the registers change by the difference.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_report_open_correction(p_report UUID, p_reason TEXT) RETURNS JSONB
      LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_r      %1$I.donor_reports := (SELECT x FROM %1$I.donor_reports x WHERE x.id = p_report AND NOT x.is_deleted);
        v_fail   JSONB;
        v_reason TEXT := btrim(COALESCE(p_reason, ''));
        v_id     UUID := gen_random_uuid();
      BEGIN
        IF v_r.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        v_fail := public.dr_check(%2$L, v_r.project_id, 'pmo');
        IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
        IF v_r.status <> 'approved' THEN RETURN public.pe_fail('not_approved'); END IF;
        IF v_reason = '' THEN RETURN public.pe_fail('reason_required'); END IF;
        IF char_length(v_reason) > 2000 THEN RETURN public.pe_fail('comment_too_long'); END IF;
        IF EXISTS (SELECT 1 FROM %1$I.donor_reports n WHERE n.period_id = v_r.period_id AND n.version > v_r.version AND NOT n.is_deleted) THEN
          RETURN public.pe_fail('correction_open');
        END IF;
        INSERT INTO %1$I.donor_reports (id, setup_id, period_id, project_id, version, status, correction_of, correction_reason,
                                        rate, rate_source, stored_rate, rate_reason, beneficiaries_women, beneficiaries_men,
                                        beneficiaries_girls, beneficiaries_boys, beneficiaries_disability, narratives, risk_notes,
                                        sections, created_by, updated_by)
        VALUES (v_id, v_r.setup_id, v_r.period_id, v_r.project_id, v_r.version + 1, 'draft', v_r.id, v_reason,
                v_r.rate, v_r.rate_source, v_r.stored_rate, v_r.rate_reason, v_r.beneficiaries_women, v_r.beneficiaries_men,
                v_r.beneficiaries_girls, v_r.beneficiaries_boys, v_r.beneficiaries_disability, v_r.narratives, v_r.risk_notes,
                v_r.sections, public.ma_me(), public.ma_me());
        INSERT INTO %1$I.donor_report_indicator_values (report_id, indicator_record_id, name, code, unit, baseline, target, rollup,
                                                        period_value, comment, sort_order)
        SELECT v_id, i.indicator_record_id, i.name, i.code, i.unit, i.baseline, i.target, i.rollup, i.period_value, i.comment, i.sort_order
          FROM %1$I.donor_report_indicator_values i WHERE i.report_id = v_r.id;
        INSERT INTO %1$I.donor_report_spend_lines (report_id, line_name, budget, period_spend, variance_note, sort_order)
        SELECT v_id, l.line_name, l.budget, l.period_spend, l.variance_note, l.sort_order
          FROM %1$I.donor_report_spend_lines l WHERE l.report_id = v_r.id;
        RETURN jsonb_build_object('ok', TRUE, 'id', v_id,
                                  'reference', (SELECT NULLIF(r.report_reference, '') FROM %1$I.donor_reports r WHERE r.id = v_id));
      END;
      $b$$f$, s, s);

    -- ── Templates (R5): the system "Standard donor report" (copy only) and the organisation's own.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_template_list() RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_acct UUID := public.dr_my_account(%2$L);
        v_on   BOOLEAN;
      BEGIN
        IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
        v_on := EXISTS (SELECT 1 FROM public.dr_read_accounts(%2$L) a WHERE public.dr_module_on(%2$L, a, auth.uid()));
        IF NOT v_on THEN RETURN public.pe_fail('module_off'); END IF;
        RETURN jsonb_build_object('ok', TRUE,
          'can_edit', v_acct IS NOT NULL AND public.dr_module_on(%2$L, v_acct, auth.uid()),
          'templates', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                           'id', t.id, 'name', t.name, 'description', t.description, 'frequency_months', t.frequency_months,
                           'due_days', t.due_days, 'is_system', t.is_system,
                           'sections', (SELECT count(*) FROM %1$I.donor_report_template_sections ts WHERE ts.template_id = t.id AND ts.enabled),
                           'used_by', (SELECT count(*) FROM %1$I.donor_grant_setups su WHERE su.template_id = t.id AND NOT su.is_deleted),
                           'can_edit', NOT t.is_system AND t.account_id IS NOT DISTINCT FROM v_acct AND v_acct IS NOT NULL,
                           'updated_at', t.updated_at, 'created_at', t.created_at)
                         ORDER BY lower(t.name), t.created_at), '[]'::jsonb)
                          FROM %1$I.donor_report_templates t
                         WHERE NOT t.is_deleted AND (t.account_id IS NULL OR t.account_id IN (SELECT public.dr_read_accounts(%2$L)))));
      END;
      $b$$f$, s, s);

    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_template_get(p_id UUID) RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_t    %1$I.donor_report_templates := (SELECT x FROM %1$I.donor_report_templates x WHERE x.id = p_id AND NOT x.is_deleted);
        v_acct UUID := public.dr_my_account(%2$L);
      BEGIN
        IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
        IF v_t.id IS NULL OR NOT (v_t.account_id IS NULL OR v_t.account_id IN (SELECT public.dr_read_accounts(%2$L))) THEN
          RETURN public.pe_fail('not_found');
        END IF;
        RETURN jsonb_build_object('ok', TRUE,
          'template', jsonb_build_object('id', v_t.id, 'name', v_t.name, 'description', v_t.description,
                                         'frequency_months', v_t.frequency_months, 'due_days', v_t.due_days, 'is_system', v_t.is_system,
                                         'copied_from', (SELECT c.name FROM %1$I.donor_report_templates c WHERE c.id = v_t.copied_from),
                                         'created_by', public.bac_user_name(v_t.created_by), 'created_at', v_t.created_at,
                                         'updated_by', public.bac_user_name(v_t.updated_by), 'updated_at', v_t.updated_at,
                                         'used_by', (SELECT count(*) FROM %1$I.donor_grant_setups su WHERE su.template_id = v_t.id AND NOT su.is_deleted)),
          'sections', (SELECT COALESCE(jsonb_agg(jsonb_build_object('key', ts.section_key, 'kind', ts.kind, 'label', ts.label,
                                                                    'enabled', ts.enabled) ORDER BY ts.sort_order, ts.section_key), '[]'::jsonb)
                         FROM %1$I.donor_report_template_sections ts WHERE ts.template_id = v_t.id),
          'can_edit', NOT v_t.is_system AND v_acct IS NOT NULL AND v_t.account_id = v_acct AND public.dr_module_on(%2$L, v_acct, auth.uid()),
          'can_copy', v_acct IS NOT NULL AND public.dr_module_on(%2$L, v_acct, auth.uid()));
      END;
      $b$$f$, s, s);

    -- Create (p_id NULL) or change an organisation template. Sections replace the old list in the given order;
    -- results, financial, beneficiaries, risks, summary and annexes appear at most once, written sections any number.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_template_save(p_id UUID, p_payload JSONB) RETURNS JSONB
      LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_acct  UUID := public.dr_my_account(%2$L);
        v_t     %1$I.donor_report_templates;
        v_id    UUID;
        v_name  TEXT := btrim(COALESCE(p_payload ->> 'name', ''));
        v_desc  TEXT := NULLIF(btrim(COALESCE(p_payload ->> 'description', '')), '');
        v_freq  INTEGER;
        v_due   INTEGER;
        v_secs  JSONB := COALESCE(p_payload -> 'sections', '[]'::jsonb);
        e       JSONB;
        n       INTEGER := 0;
      BEGIN
        IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
        IF v_acct IS NULL THEN RETURN public.pe_fail('not_allowed_pmo'); END IF;
        IF NOT public.dr_module_on(%2$L, v_acct, auth.uid()) THEN RETURN public.pe_fail('module_off'); END IF;
        IF p_id IS NOT NULL THEN
          v_t := (SELECT x FROM %1$I.donor_report_templates x WHERE x.id = p_id AND NOT x.is_deleted);
          IF v_t.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
          IF v_t.is_system OR v_t.account_id IS DISTINCT FROM v_acct THEN RETURN public.pe_fail('template_locked'); END IF;
        END IF;
        IF v_name = '' THEN RETURN public.pe_fail('name_required'); END IF;
        IF char_length(v_name) > 120 THEN RETURN public.pe_fail('name_too_long'); END IF;
        IF char_length(COALESCE(v_desc, '')) > 500 THEN RETURN public.pe_fail('note_too_long'); END IF;
        BEGIN
          v_freq := COALESCE(NULLIF(p_payload ->> 'frequency_months', '')::INTEGER, 6);
          v_due := NULLIF(p_payload ->> 'due_days', '')::INTEGER;
        EXCEPTION WHEN OTHERS THEN
          RETURN public.pe_fail('frequency_invalid');
        END;
        IF v_freq < 1 OR v_freq > 12 THEN RETURN public.pe_fail('frequency_invalid'); END IF;
        IF v_due IS NOT NULL AND (v_due < 1 OR v_due > 120) THEN RETURN public.pe_fail('due_days_invalid'); END IF;
        IF jsonb_typeof(v_secs) <> 'array' OR jsonb_array_length(v_secs) = 0 OR jsonb_array_length(v_secs) > 30 THEN
          RETURN public.pe_fail('sections_invalid');
        END IF;
        IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_secs) x
                    WHERE COALESCE(x ->> 'key', '') !~ '^[a-z][a-z0-9_]{0,39}$'
                       OR COALESCE(x ->> 'kind', '') NOT IN ('summary', 'results', 'financial', 'beneficiaries', 'risks', 'narrative', 'annexes')
                       OR char_length(btrim(COALESCE(x ->> 'label', ''))) NOT BETWEEN 1 AND 120)
           OR (SELECT count(DISTINCT x ->> 'key') FROM jsonb_array_elements(v_secs) x) <> jsonb_array_length(v_secs)
           OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_secs) x WHERE x ->> 'kind' <> 'narrative'
                       GROUP BY x ->> 'kind' HAVING count(*) > 1) THEN
          RETURN public.pe_fail('sections_invalid');
        END IF;
        IF p_id IS NULL THEN
          v_id := gen_random_uuid();
          INSERT INTO %1$I.donor_report_templates (id, account_id, name, description, frequency_months, due_days, is_system,
                                                   copied_from, created_by, updated_by)
          VALUES (v_id, v_acct, v_name, v_desc, v_freq, v_due, FALSE, NULLIF(p_payload ->> 'copied_from', '')::UUID, public.ma_me(), public.ma_me());
        ELSE
          v_id := p_id;
          UPDATE %1$I.donor_report_templates
             SET name = v_name, description = v_desc, frequency_months = v_freq, due_days = v_due,
                 updated_by = public.ma_me(), updated_at = NOW()
           WHERE id = v_id;
          DELETE FROM %1$I.donor_report_template_sections WHERE template_id = v_id;
        END IF;
        FOR e IN SELECT x FROM jsonb_array_elements(v_secs) x LOOP
          n := n + 1;
          INSERT INTO %1$I.donor_report_template_sections (template_id, section_key, kind, label, sort_order, enabled)
          VALUES (v_id, e ->> 'key', e ->> 'kind', btrim(e ->> 'label'), n * 10, COALESCE((e ->> 'enabled')::BOOLEAN, TRUE));
        END LOOP;
        RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'name', v_name);
      END;
      $b$$f$, s, s);

    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_template_copy(p_id UUID, p_name TEXT) RETURNS JSONB
      LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_src JSONB := %1$I.donor_template_get(p_id);
      BEGIN
        IF NOT COALESCE((v_src ->> 'ok')::BOOLEAN, FALSE) THEN RETURN v_src; END IF;
        RETURN %1$I.donor_template_save(NULL, jsonb_build_object(
          'name', COALESCE(NULLIF(btrim(COALESCE(p_name, '')), ''), left('Copy of ' || (v_src -> 'template' ->> 'name'), 120)),
          'description', v_src -> 'template' ->> 'description',
          'frequency_months', v_src -> 'template' ->> 'frequency_months',
          'due_days', v_src -> 'template' ->> 'due_days',
          'copied_from', p_id,
          'sections', v_src -> 'sections'));
      END;
      $b$$f$, s, s);

    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_template_delete(p_id UUID) RETURNS JSONB
      LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_acct UUID := public.dr_my_account(%2$L);
        v_t    %1$I.donor_report_templates := (SELECT x FROM %1$I.donor_report_templates x WHERE x.id = p_id AND NOT x.is_deleted);
      BEGIN
        IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
        IF v_t.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        IF v_t.is_system OR v_acct IS NULL OR v_t.account_id IS DISTINCT FROM v_acct THEN RETURN public.pe_fail('template_locked'); END IF;
        IF EXISTS (SELECT 1 FROM %1$I.donor_grant_setups su WHERE su.template_id = p_id AND NOT su.is_deleted) THEN
          RETURN public.pe_fail('template_in_use');
        END IF;
        UPDATE %1$I.donor_report_templates SET is_deleted = TRUE, deleted_at = NOW(), deleted_by = public.ma_me() WHERE id = p_id;
        RETURN jsonb_build_object('ok', TRUE, 'name', v_t.name);
      END;
      $b$$f$, s, s);

    -- ── Oversight (R13): every grant set up in the projects the person can see, with counts.
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_overview() RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_rows JSONB;
      BEGIN
        IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
        v_rows := (
          SELECT COALESCE(jsonb_agg(r ORDER BY lower(r ->> 'grant_title'), r ->> 'project_code'), '[]'::jsonb)
            FROM (SELECT jsonb_build_object(
                    'setup_id', su.id, 'project_id', su.project_id,
                    'project_code', public.ma_project_code(%2$L, su.project_id), 'project_name', public.ma_project_name(%2$L, su.project_id),
                    'grant_title', COALESCE(g.x ->> 'title', ''), 'grant_display_id', g.x ->> 'display_id',
                    'donor', g.x -> 'field_values' ->> 'donor',
                    'next_due', (SELECT min(p.due_date) FROM %1$I.donor_report_periods p WHERE p.setup_id = su.id AND p.status = 'open'),
                    'due_soon', (SELECT count(*) FROM %1$I.donor_report_periods p
                                  WHERE p.setup_id = su.id AND p.status = 'open' AND p.due_date >= CURRENT_DATE
                                    AND p.due_date <= CURRENT_DATE + COALESCE((public.dr_settings(su.account_id)).reminder_days_before, 14)
                                    AND NOT EXISTS (SELECT 1 FROM %1$I.donor_reports r WHERE r.period_id = p.id AND NOT r.is_deleted AND r.status = 'submitted')),
                    'overdue', (SELECT count(*) FROM %1$I.donor_report_periods p
                                 WHERE p.setup_id = su.id AND p.status = 'open' AND p.due_date < CURRENT_DATE),
                    'waiting', (SELECT count(*) FROM %1$I.donor_reports r WHERE r.setup_id = su.id AND NOT r.is_deleted AND r.status = 'submitted'),
                    'approved_quarter', (SELECT count(*) FROM %1$I.donor_reports r WHERE r.setup_id = su.id AND NOT r.is_deleted
                                           AND r.status = 'approved' AND r.approved_at >= date_trunc('quarter', NOW())),
                    'last_approved_at', (SELECT max(r.approved_at) FROM %1$I.donor_reports r WHERE r.setup_id = su.id AND NOT r.is_deleted)) AS r
                    FROM %1$I.donor_grant_setups su
                    CROSS JOIN LATERAL (SELECT public.dr_record(%2$L, su.grant_record_id) AS x) g
                   WHERE NOT su.is_deleted AND su.status = 'active'
                     AND public.pe_is_member(%2$L, su.project_id)
                     AND public.dr_module_on(%2$L, public.ma_project_account(%2$L, su.project_id), auth.uid())) q);
        RETURN jsonb_build_object('ok', TRUE, 'rows', v_rows,
          'totals', jsonb_build_object(
            'grants', jsonb_array_length(v_rows),
            'due_soon', (SELECT COALESCE(sum((e ->> 'due_soon')::INTEGER), 0) FROM jsonb_array_elements(v_rows) e),
            'overdue', (SELECT COALESCE(sum((e ->> 'overdue')::INTEGER), 0) FROM jsonb_array_elements(v_rows) e),
            'waiting', (SELECT COALESCE(sum((e ->> 'waiting')::INTEGER), 0) FROM jsonb_array_elements(v_rows) e),
            'approved_quarter', (SELECT COALESCE(sum((e ->> 'approved_quarter')::INTEGER), 0) FROM jsonb_array_elements(v_rows) e)));
      END;
      $b$$f$, s, s);

  END LOOP;
END $do$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Part C — Platform only
-- ═════════════════════════════════════════════════════════════════════════════

-- Publish an approved report to one of the project's client / donor portals (R10). Needs the portal module too.
-- Guests read the report kept at approval; internal names (who signed off) are left out.
CREATE OR REPLACE FUNCTION public.donor_publish_to_portal(p_report UUID, p_portal UUID)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_r       public.donor_reports := (SELECT x FROM public.donor_reports x WHERE x.id = p_report AND NOT x.is_deleted);
  v_fail    JSONB;
  v_cfg     public.client_portal_configs;
  v_account UUID;
  v_title   TEXT;
  v_snap    JSONB;
  v_id      UUID := gen_random_uuid();
  g         RECORD;
BEGIN
  IF v_r.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  v_fail := public.dr_check('public', v_r.project_id, 'manager');
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  IF v_r.status <> 'approved' OR v_r.snapshot IS NULL THEN RETURN public.pe_fail('not_approved'); END IF;
  v_account := public.ma_project_account('public', v_r.project_id);
  IF NOT public.pe_module_on('public', v_account, auth.uid()) THEN RETURN public.pe_fail('portal_module_off'); END IF;
  v_cfg := (SELECT c FROM public.client_portal_configs c
             WHERE c.id = p_portal AND c.project_id = v_r.project_id AND NOT c.is_deleted AND c.is_active);
  IF v_cfg.id IS NULL THEN RETURN public.pe_fail('portal_invalid'); END IF;
  IF EXISTS (SELECT 1 FROM public.portal_reports pr WHERE pr.portal_id = p_portal AND pr.kind = 'donor'
                AND pr.source_id = p_report AND pr.unpublished_at IS NULL) THEN
    RETURN public.pe_fail('already_published');
  END IF;
  v_snap := v_r.snapshot - 'approvals' - 'created_by' - 'updated_by' - 'submitted_by' - 'returned_by' - 'returned_comment'
            - 'returned_at' - 'practice_feedback' - 'unmatched_lines' - 'annexes' - 'setup' - 'id' - 'correction_of'
            || jsonb_build_object('kind', 'donor',
                                  'grant_currency', v_r.snapshot -> 'setup' ->> 'grant_currency',
                                  'spending_currency', v_r.snapshot -> 'setup' ->> 'spending_currency');
  v_title := left(COALESCE(v_r.snapshot -> 'grant' ->> 'title', 'Grant') || ' — report ' || COALESCE(v_r.snapshot -> 'period' ->> 'number', '')
                  || ' (' || COALESCE(v_r.snapshot -> 'period' ->> 'start', '') || ' to ' || COALESCE(v_r.snapshot -> 'period' ->> 'end', '') || ')', 200);
  INSERT INTO public.portal_reports (id, portal_id, kind, source_id, title, snapshot, published_by)
  VALUES (v_id, p_portal, 'donor', p_report, v_title, v_snap, public.ma_me());
  FOR g IN SELECT x.id, x.guest_email FROM public.client_portal_guests x
            WHERE x.portal_id = p_portal AND x.status = 'active' AND NOT x.is_deleted AND (x.expires_at IS NULL OR x.expires_at > NOW()) LOOP
    PERFORM public.pe_guest_email(g.guest_email, 'portal_report_published',
      jsonb_build_object('report', v_title, 'project', public.ma_project_name('public', v_r.project_id),
                         'manager', public.bac_user_name(public.ma_me()), 'portal', v_cfg.portal_name),
      '/portal/' || v_cfg.portal_slug, 'portal-report:' || v_id::TEXT || ':' || g.id::TEXT, v_account);
  END LOOP;
  RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'portal', v_cfg.portal_name);
END;
$$;

-- Organisation settings (R15): PMO admin of the current organisation; system row from Admin (v290).
CREATE OR REPLACE FUNCTION public.donor_reporting_settings_get()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_account UUID := public.auth_user_current_account_id();
  v_sys     public.donor_reporting_settings;
  v_org     public.donor_reporting_settings;
BEGIN
  IF v_account IS NULL OR v_account NOT IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN RETURN public.pe_fail('not_allowed'); END IF;
  v_sys := (SELECT s FROM public.donor_reporting_settings s WHERE s.account_id IS NULL LIMIT 1);
  v_org := (SELECT s FROM public.donor_reporting_settings s WHERE s.account_id = v_account);
  RETURN jsonb_build_object('ok', TRUE,
    'system', to_jsonb(v_sys) - 'updated_by_admin' - 'updated_by' - 'id' - 'account_id',
    'organisation', CASE WHEN v_org.id IS NULL THEN NULL ELSE to_jsonb(v_org) - 'updated_by_admin' - 'id' - 'account_id'
                         || jsonb_build_object('updated_by_name', public.bac_user_name(v_org.updated_by)) END);
END;
$$;

-- p_values NULL = back to the system defaults.
CREATE OR REPLACE FUNCTION public.donor_reporting_settings_set(p_values JSONB)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_account UUID := public.auth_user_current_account_id();
  v_sys     public.donor_reporting_settings;
  v_rem     INTEGER;
  v_thr     NUMERIC;
  v_due     INTEGER;
BEGIN
  IF v_account IS NULL OR v_account NOT IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN RETURN public.pe_fail('not_allowed'); END IF;
  IF p_values IS NULL THEN
    DELETE FROM public.donor_reporting_settings WHERE account_id = v_account;
    RETURN jsonb_build_object('ok', TRUE, 'reset', TRUE);
  END IF;
  v_sys := (SELECT s FROM public.donor_reporting_settings s WHERE s.account_id IS NULL LIMIT 1);
  BEGIN
    v_rem := COALESCE(NULLIF(p_values ->> 'reminder_days_before', '')::INTEGER, v_sys.reminder_days_before);
    v_thr := COALESCE(NULLIF(p_values ->> 'variance_threshold_pct', '')::NUMERIC, v_sys.variance_threshold_pct);
    v_due := COALESCE(NULLIF(p_values ->> 'due_days_after_period', '')::INTEGER, v_sys.due_days_after_period);
  EXCEPTION WHEN OTHERS THEN
    RETURN public.pe_fail('value_invalid');
  END;
  IF v_rem < 1 OR v_rem > 60 THEN RETURN public.pe_fail('reminder_days_out_of_range', jsonb_build_object('max', 60)); END IF;
  IF v_thr < 1 OR v_thr > 100 THEN RETURN public.pe_fail('threshold_out_of_range', jsonb_build_object('max', 100)); END IF;
  IF v_due < 1 OR v_due > 120 THEN RETURN public.pe_fail('due_days_out_of_range', jsonb_build_object('max', 120)); END IF;
  INSERT INTO public.donor_reporting_settings (account_id, reminder_days_before, variance_threshold_pct, due_days_after_period, updated_by)
  VALUES (v_account, v_rem, round(v_thr, 2), v_due, public.ma_me())
  ON CONFLICT (COALESCE(account_id, '00000000-0000-0000-0000-000000000000'::uuid)) DO UPDATE SET
    reminder_days_before = EXCLUDED.reminder_days_before, variance_threshold_pct = EXCLUDED.variance_threshold_pct,
    due_days_after_period = EXCLUDED.due_days_after_period, updated_by = EXCLUDED.updated_by, updated_at = NOW();
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Grants: helpers are internal; the donor_* functions are what the apps call.
-- ═════════════════════════════════════════════════════════════════════════════
DO $do$
DECLARE
  f RECORD;
BEGIN
  FOR f IN SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS args
             FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname IN ('public', 'sim') AND (p.proname LIKE 'dr\_%' OR p.proname LIKE 'donor\_%') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM PUBLIC, anon', f.nspname, f.proname, f.args);
    IF f.proname LIKE 'donor\_%' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %I.%I(%s) TO authenticated, service_role', f.nspname, f.proname, f.args);
    ELSE
      EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM authenticated', f.nspname, f.proname, f.args);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %I.%I(%s) TO service_role', f.nspname, f.proname, f.args);
    END IF;
  END LOOP;
END $do$;

NOTIFY pgrst, 'reload schema';
