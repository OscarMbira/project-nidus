-- =============================================================================
-- v1755 — v1374 Accounting export — demo data (rule 18.2)
--   Platform: the v1584 sample billing organisation (project SEED334-PRJ-08) gets a default "File export" ledger
--   connection with a complete mapping, and the project gets its tracking code — so the Files tab and the Mapping
--   tab show something straight away. Nothing is sent anywhere (a file connection never sends).
--   Simulator: the v1584 practice learner gets the practice ledger (created by sim.ae_ensure_practice) with a
--   complete mapping, the practice project's tracking code and one practice cost to read back.
--   References are left blank so the Admin ID Generation trigger assigns them (rule 16.2).
--   Fixed ids a1374000-…; idempotent. Skips quietly when the v1584 sample data is not there. Run after v1750–v1754.
-- =============================================================================

-- ── Platform ─────────────────────────────────────────────────────────────────
DO $do$
DECLARE
  v_project UUID;
  v_account UUID;
  v_conn    UUID := 'a1374000-0000-4000-8000-000000000001';
BEGIN
  v_project := (SELECT p.id FROM public.projects p WHERE p.project_code = 'SEED334-PRJ-08' AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1);
  v_account := (SELECT p.account_id FROM public.projects p WHERE p.id = v_project);
  IF v_project IS NULL THEN
    RAISE NOTICE 'SKIP v1755 platform — project SEED334-PRJ-08 was not found';
    RETURN;
  END IF;

  INSERT INTO public.ledger_connections (id, scope_id, connection_reference, name, provider, status, is_default)
  SELECT v_conn, v_account, '', 'Example ledger (file export)', 'file', 'connected',
         NOT EXISTS (SELECT 1 FROM public.ledger_connections c WHERE c.scope_id = v_account AND c.is_default AND c.status <> 'removed')
   WHERE NOT EXISTS (SELECT 1 FROM public.ledger_connections c WHERE c.scope_id = v_account AND c.status <> 'removed'
                       AND lower(btrim(c.name)) = 'example ledger (file export)')
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (SELECT 1 FROM public.ledger_connections c WHERE c.id = v_conn) THEN
    RAISE NOTICE 'SKIP v1755 platform mapping — a connection with the same name already exists';
    RETURN;
  END IF;

  INSERT INTO public.ledger_mappings (connection_id, kind, nidus_key, ledger_code)
  SELECT v_conn, 'tax_code', t.id::TEXT, CASE WHEN t.rate_percent > 0 THEN 'OUTPUT2' ELSE 'EXEMPTOUTPUT' END
    FROM public.tax_codes t WHERE t.account_id = v_account
  UNION ALL SELECT v_conn, 'tax_code', 'none', 'NONE'
  UNION ALL SELECT v_conn, 'line_type', v.k, v.c FROM (VALUES ('time', '4000'), ('expense', '4010'), ('schedule', '4020'), ('manual', '4090')) v(k, c)
  UNION ALL SELECT v_conn, 'journal_debit', 'journal', '6900'
  UNION ALL SELECT v_conn, 'journal_credit', 'journal', '4900'
  ON CONFLICT (connection_id, kind, nidus_key) DO NOTHING;

  INSERT INTO public.project_ledger_settings (project_id, connection_id, tracking_code)
  VALUES (v_project, NULL, 'SEED334-PRJ-08')
  ON CONFLICT (project_id) DO NOTHING;

  RAISE NOTICE 'v1755 platform sample file-export ledger is in place';
END $do$;

-- ── Simulator ────────────────────────────────────────────────────────────────
DO $do$
DECLARE
  v_project UUID;
  v_user    UUID;
  v_conn    UUID;
  v_code    TEXT;
BEGIN
  v_project := (SELECT pp.id FROM sim.practice_projects pp ORDER BY pp.created_at LIMIT 1);
  v_user := (SELECT pp.user_id FROM sim.practice_projects pp WHERE pp.id = v_project);
  IF v_project IS NULL OR v_user IS NULL THEN
    RAISE NOTICE 'SKIP v1755 simulator — no practice project';
    RETURN;
  END IF;
  v_conn := sim.ae_ensure_practice(v_user);
  v_code := (SELECT COALESCE(NULLIF(pp.project_code, ''), NULLIF(pp.practice_code, '')) FROM sim.practice_projects pp WHERE pp.id = v_project);

  INSERT INTO sim.ledger_mappings (connection_id, kind, nidus_key, ledger_code)
  SELECT v_conn, 'tax_code', t.id::TEXT, CASE WHEN t.rate_percent > 0 THEN 'STD' ELSE 'EXEMPT' END
    FROM sim.tax_codes t WHERE t.user_id = v_user
  UNION ALL SELECT v_conn, 'tax_code', 'none', 'NONE'
  UNION ALL SELECT v_conn, 'line_type', v.k, v.c FROM (VALUES ('time', '4000'), ('expense', '4010'), ('schedule', '4020'), ('manual', '4090')) v(k, c)
  UNION ALL SELECT v_conn, 'journal_debit', 'journal', '6900'
  UNION ALL SELECT v_conn, 'journal_credit', 'journal', '4900'
  ON CONFLICT (connection_id, kind, nidus_key) DO NOTHING;

  IF v_code IS NOT NULL THEN
    INSERT INTO sim.project_ledger_settings (project_id, connection_id, tracking_code)
    VALUES (v_project, NULL, v_code)
    ON CONFLICT (project_id) DO NOTHING;
    INSERT INTO sim.ae_practice_spend (id, connection_id, tracking_code, account_name, spent_on, amount, description)
    VALUES ('a1374000-0000-4000-8000-000000000021', v_conn, v_code, '5100 Subcontractors', CURRENT_DATE - 7, 750,
            'Site survey by Example Surveys Ltd (practice)')
    ON CONFLICT (id) DO NOTHING;
  END IF;

  RAISE NOTICE 'v1755 simulator practice ledger is in place';
END $do$;
