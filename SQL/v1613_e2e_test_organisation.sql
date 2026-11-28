-- =============================================================================
-- v1613 — v1360 Slice 1: flagged test organisation, guarded reset, outbound email suppression
-- PRD:  projectprd/v1360_production_readiness_e2e_gate_PRD.md (D2: flagged test organisation + reset)
-- Plan: projectplan/v1360_production_readiness_e2e_gate_plan.md (S1; gaps G4, G9)
-- =============================================================================
-- The automated browser gate works in its own organisation(s) beside real data in the same Supabase project.
--   accounts.is_e2e_test          Marks a test organisation. Only the service key (the gate's provisioning
--                                 script) can set it, and only for an organisation owned by a test user.
--   public.e2e_is_test_address    Test users use reserved, undeliverable domains (*.example, *.test, *.invalid,
--                                 *.localhost, example.com / .net / .org).
--   public.email_send_suppressed  TRUE for a test address, or for a person whose every organisation is a test
--                                 organisation. The send-email function then records the email (delivery_status
--                                 'suppressed', full body kept so a test can read an invitation link) and does
--                                 not send it.
--   public.e2e_reset_test_organisation
--                                 Deletes the test organisation's PROJECT data (projects, every table with a
--                                 project_id, and their required children) so each gate run starts clean. The
--                                 organisation itself, its people and its settings stay. Refuses any organisation
--                                 that is not flagged or whose owner is not a test user. Works in time-limited
--                                 calls: call again until it returns done = true.
-- No new table. Service key only (no client grant). Idempotent. Tests: v1614 (rolled back).
-- =============================================================================

-- ── 1. Flag ──────────────────────────────────────────────────────────────────
ALTER TABLE public.accounts ADD COLUMN IF NOT EXISTS is_e2e_test BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN public.accounts.is_e2e_test IS
  'v1360: TRUE for an organisation used by the automated production-readiness gate. Set only by the service key (public.e2e_flag_test_organisation); its project data can be reset and its people''s emails are not sent.';
CREATE INDEX IF NOT EXISTS idx_accounts_is_e2e_test ON public.accounts (id) WHERE is_e2e_test;

-- Signed-in users (and anonymous visitors) can never set or clear the flag, whatever route their update takes.
CREATE OR REPLACE FUNCTION public.trg_accounts_guard_e2e_flag()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND COALESCE(NEW.is_e2e_test, FALSE) IS DISTINCT FROM (CASE WHEN TG_OP = 'INSERT' THEN FALSE ELSE COALESCE(OLD.is_e2e_test, FALSE) END) THEN
    RAISE EXCEPTION 'The test-organisation flag can only be changed by the service key';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_accounts_guard_e2e_flag ON public.accounts;
CREATE TRIGGER trg_accounts_guard_e2e_flag
  BEFORE INSERT OR UPDATE OF is_e2e_test ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION public.trg_accounts_guard_e2e_flag();

-- ── 2. Test addresses ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.e2e_is_test_address(p_email TEXT)
RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE
AS $$
  SELECT COALESCE(
    lower(btrim(p_email)) ~ '@([a-z0-9-]+\.)*[a-z0-9-]+\.(example|test|invalid|localhost)$'
    OR lower(btrim(p_email)) ~ '@([a-z0-9-]+\.)*example\.(com|net|org)$',
    FALSE);
$$;

-- ── 3. Flag an organisation (service key only) ───────────────────────────────
CREATE OR REPLACE FUNCTION public.e2e_flag_test_organisation(p_account_id UUID, p_flag BOOLEAN DEFAULT TRUE)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_acc   public.accounts;
  v_email TEXT;
BEGIN
  v_acc := (SELECT a FROM public.accounts a WHERE a.id = p_account_id);
  IF v_acc.id IS NULL THEN RAISE EXCEPTION 'Organisation not found'; END IF;
  v_email := (SELECT u.email FROM public.users u WHERE u.id = v_acc.owner_user_id);
  IF COALESCE(p_flag, TRUE) AND NOT public.e2e_is_test_address(v_email) THEN
    RAISE EXCEPTION 'Refused: only an organisation owned by a test user (reserved test domain) can be flagged';
  END IF;
  UPDATE public.accounts SET is_e2e_test = COALESCE(p_flag, TRUE), updated_at = NOW() WHERE id = p_account_id;
  RETURN jsonb_build_object('account_id', v_acc.id, 'account_name', v_acc.account_name, 'is_e2e_test', COALESCE(p_flag, TRUE));
END;
$$;

-- ── 4. Email suppression ─────────────────────────────────────────────────────
-- The organisations a person belongs to: owner, last active organisation, or a role on one of its projects.
CREATE OR REPLACE FUNCTION public.email_send_suppressed(p_to TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_accounts UUID[];
BEGIN
  IF public.e2e_is_test_address(p_to) THEN RETURN TRUE; END IF;
  v_accounts := ARRAY(
    SELECT DISTINCT x.id FROM (
      SELECT a.id FROM public.users u JOIN public.accounts a ON a.owner_user_id = u.id
       WHERE lower(u.email) = lower(btrim(p_to))
      UNION SELECT u.last_active_account_id FROM public.users u
       WHERE lower(u.email) = lower(btrim(p_to)) AND u.last_active_account_id IS NOT NULL
      UNION SELECT p.account_id FROM public.users u
        JOIN public.user_roles ur ON ur.user_id = u.id AND ur.is_active AND NOT COALESCE(ur.is_deleted, FALSE)
        JOIN public.projects p ON p.id = ur.project_id
       WHERE lower(u.email) = lower(btrim(p_to))
    ) x
    JOIN public.accounts a ON a.id = x.id AND NOT COALESCE(a.is_deleted, FALSE));
  RETURN cardinality(v_accounts) > 0
     AND NOT EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = ANY (v_accounts) AND NOT a.is_e2e_test);
END;
$$;

-- ── 5. Reset scope: the organisation's project data ──────────────────────────
-- projects of the organisation; every table with a project_id (rows of those projects); then up to three levels
-- of required children (a NOT NULL single-column link to a table already in scope, including links to projects
-- under another column name). Nullable links are left to
-- their own ON DELETE rule (or cleared by the reset when they block it), so organisation-level rows that only
-- point at a project row are never deleted. Tables kept by the v1358 rules (audit and security logs, billing,
-- job records) are excluded. Deepest tables first, projects last.
CREATE OR REPLACE FUNCTION public.e2e_reset_scope(p_account_id UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_scope JSONB;
  v_d     INTEGER;
  v_pf    TEXT;
  t       RECORD;
BEGIN
  v_scope := jsonb_build_object('projects', jsonb_build_object('depth', 0, 'filter', '{a}.account_id = $1'));

  FOR t IN
    SELECT c.relname AS tbl
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
     WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition AND a.atttypid = 'uuid'::regtype
       AND a.attname = 'project_id' AND c.relname NOT IN ('accounts', 'users', 'projects')
     ORDER BY c.relname
  LOOP
    v_scope := v_scope || jsonb_build_object(t.tbl, jsonb_build_object('depth', 1,
      'filter', '{a}.project_id IN (SELECT p0.id FROM public.projects p0 WHERE p0.account_id = $1)'));
  END LOOP;

  FOR v_d IN 1..4 LOOP
    FOR t IN
      SELECT child.relname AS child, ca.attname AS col, parent.relname AS parent
        FROM pg_constraint con
        JOIN pg_class child ON child.oid = con.conrelid
        JOIN pg_namespace cn ON cn.oid = child.relnamespace AND cn.nspname = 'public'
        JOIN pg_class parent ON parent.oid = con.confrelid
        JOIN pg_namespace pn ON pn.oid = parent.relnamespace AND pn.nspname = 'public'
        JOIN pg_attribute ca ON ca.attrelid = con.conrelid AND ca.attnum = con.conkey[1]
        JOIN pg_attribute pa ON pa.attrelid = con.confrelid AND pa.attnum = con.confkey[1]
       WHERE con.contype = 'f' AND cardinality(con.conkey) = 1 AND pa.attname = 'id' AND ca.attnotnull
         AND NOT child.relispartition AND child.relname <> parent.relname
         AND child.relname NOT IN ('accounts', 'users')
       ORDER BY child.relname, ca.attname
    LOOP
      CONTINUE WHEN v_scope ? t.child;
      CONTINUE WHEN NOT (v_scope ? t.parent);
      CONTINUE WHEN (v_scope -> t.parent ->> 'depth')::INTEGER <> v_d - 1;
      v_pf := replace(v_scope -> t.parent ->> 'filter', '{a}', 'p' || v_d);
      v_scope := v_scope || jsonb_build_object(t.child, jsonb_build_object('depth', v_d,
        'filter', format('{a}.%I IN (SELECT p%s.id FROM public.%I p%s WHERE %s)', t.col, v_d, t.parent, v_d, v_pf)));
    END LOOP;
  END LOOP;

  RETURN (
    SELECT COALESCE(jsonb_agg(jsonb_build_object('table', e.key, 'depth', (e.value ->> 'depth')::INTEGER, 'filter', e.value ->> 'filter')
             ORDER BY (e.value ->> 'depth')::INTEGER DESC, e.key), '[]'::jsonb)
      FROM jsonb_each(v_scope) e
     WHERE NOT EXISTS (SELECT 1 FROM public.organisation_data_table_rules r
                        WHERE r.table_schema = 'public' AND r.table_name = e.key AND r.on_delete = 'keep'));
END;
$$;

-- Clear nullable, non-cascading links (from any public table) that point at rows still to delete.
CREATE OR REPLACE FUNCTION public.e2e_reset_unlink(p_account_id UUID, p_scope JSONB, p_tables TEXT[])
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  fk  RECORD;
  v_n BIGINT;
  v_k INTEGER := 0;
BEGIN
  FOR fk IN
    SELECT ch.relname AS child, ca.attname AS col, pa.relname AS parent, s.value ->> 'filter' AS filter_sql
      FROM pg_constraint con
      JOIN pg_class ch ON ch.oid = con.conrelid
      JOIN pg_namespace chn ON chn.oid = ch.relnamespace AND chn.nspname = 'public'
      JOIN pg_class pa ON pa.oid = con.confrelid
      JOIN pg_namespace pan ON pan.oid = pa.relnamespace AND pan.nspname = 'public'
      JOIN pg_attribute ca ON ca.attrelid = con.conrelid AND ca.attnum = con.conkey[1]
      JOIN pg_attribute paa ON paa.attrelid = con.confrelid AND paa.attnum = con.confkey[1]
      JOIN jsonb_array_elements(p_scope) s ON s.value ->> 'table' = pa.relname
     WHERE con.contype = 'f' AND cardinality(con.conkey) = 1 AND paa.attname = 'id' AND NOT ch.relispartition
       AND con.confdeltype IN ('a', 'r') AND NOT ca.attnotnull AND pa.relname = ANY (p_tables)
  LOOP
    BEGIN
      EXECUTE format('UPDATE public.%I k SET %I = NULL WHERE k.%I IN (SELECT q0.id FROM public.%I q0 WHERE %s)',
                     fk.child, fk.col, fk.col, fk.parent, replace(fk.filter_sql, '{a}', 'q0'))
        USING p_account_id;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n > 0 THEN v_k := v_k + 1; END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END LOOP;
  RETURN v_k;
END;
$$;

-- ── 6. Reset (service key only) ──────────────────────────────────────────────
-- Each pass deletes every table in scope (a table blocked by a link is retried on the next pass); a pass that
-- deletes nothing clears blocking nullable links once, then gives up with the errors. Returns
-- { done, deleted, tables_left, projects_left, errors }; call again while done is false and errors is empty.
CREATE OR REPLACE FUNCTION public.e2e_reset_test_organisation(p_account_id UUID, p_budget_ms INTEGER DEFAULT 20000)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_acc     public.accounts;
  v_scope   JSONB;
  v_start   TIMESTAMPTZ := clock_timestamp();
  v_budget  INTERVAL := make_interval(secs => GREATEST(LEAST(COALESCE(p_budget_ms, 20000), 60000), 1000) / 1000.0);
  v_left    TEXT[];
  v_errors  JSONB := '{}'::jsonb;
  v_total   BIGINT := 0;
  v_moved   BIGINT;
  v_n       BIGINT;
  v_relaxed BOOLEAN := FALSE;
  v_stalled BOOLEAN := FALSE;
  v_out     BOOLEAN := FALSE;
  v_name    TEXT;
  e         RECORD;
BEGIN
  v_acc := (SELECT a FROM public.accounts a WHERE a.id = p_account_id);
  IF v_acc.id IS NULL THEN RAISE EXCEPTION 'Organisation not found'; END IF;
  IF NOT v_acc.is_e2e_test THEN
    RAISE EXCEPTION 'Refused: % is not a flagged test organisation', v_acc.account_name;
  END IF;
  IF NOT public.e2e_is_test_address((SELECT u.email FROM public.users u WHERE u.id = v_acc.owner_user_id)) THEN
    RAISE EXCEPTION 'Refused: the owner of % is not a test user', v_acc.account_name;
  END IF;

  v_scope := public.e2e_reset_scope(p_account_id);

  <<passes>>
  LOOP
    v_moved := 0;
    v_left := ARRAY[]::TEXT[];
    v_errors := '{}'::jsonb;
    FOR e IN SELECT s.value AS entry FROM jsonb_array_elements(v_scope) WITH ORDINALITY s(value, n) ORDER BY s.n LOOP
      v_name := e.entry ->> 'table';
      IF v_out OR clock_timestamp() - v_start > v_budget THEN
        v_out := TRUE;
        v_left := v_left || v_name;
        CONTINUE;
      END IF;
      BEGIN
        EXECUTE format('DELETE FROM public.%I x WHERE %s', v_name, replace(e.entry ->> 'filter', '{a}', 'x')) USING p_account_id;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        v_moved := v_moved + v_n;
      EXCEPTION WHEN OTHERS THEN
        v_errors := v_errors || jsonb_build_object(v_name, SQLERRM);
        v_left := v_left || v_name;
      END;
    END LOOP;
    v_total := v_total + v_moved;
    EXIT passes WHEN v_out OR cardinality(v_left) = 0;
    IF v_moved = 0 THEN
      IF v_relaxed THEN v_stalled := TRUE; EXIT passes; END IF;
      PERFORM public.e2e_reset_unlink(p_account_id, v_scope, v_left);
      v_relaxed := TRUE;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'done', NOT v_out AND cardinality(v_left) = 0,
    'deleted', v_total,
    'tables_left', cardinality(v_left),
    'projects_left', (SELECT count(*) FROM public.projects p WHERE p.account_id = p_account_id),
    'stalled', v_stalled,
    'errors', CASE WHEN v_stalled THEN v_errors ELSE '{}'::jsonb END);
END;
$$;

-- ── 7. Access: service key only ──────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.e2e_flag_test_organisation(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.email_send_suppressed(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.e2e_reset_scope(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.e2e_reset_unlink(UUID, JSONB, TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.e2e_reset_test_organisation(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.e2e_flag_test_organisation(UUID, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.email_send_suppressed(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.e2e_reset_scope(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.e2e_reset_unlink(UUID, JSONB, TEXT[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.e2e_reset_test_organisation(UUID, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.e2e_is_test_address(TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

-- ── Check (read-only) ────────────────────────────────────────────────────────
SELECT a.account_name, a.is_e2e_test, u.email AS owner_email
  FROM public.accounts a LEFT JOIN public.users u ON u.id = a.owner_user_id
 WHERE a.is_e2e_test
 ORDER BY a.created_at;
