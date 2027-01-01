-- ============================================================================
-- v1756 tests: v1374 Accounting export (SQL v1750–v1755).
-- Everything runs in one transaction that ROLLS BACK at the end: nothing is kept.
-- Uses the first Platform organisation whose owner can sign in and that has a project (the owner counts as PMO
-- admin). Inside the transaction only: the module is switched on for that organisation (override), its existing
-- ledger connections and accounting settings are removed, and test clients, tax codes and invoices are added.
--
-- Required columns checked before every insert:
--   module_access_overrides: module_code, account_id, is_enabled, reason
--   clients: account_id | user_id, name, kind · tax_codes: account_id | user_id, code, label, rate_percent, kind
--   client_invoices: client_id, project_id, status, currency, exchange_rate, net/tax/gross_amount, amount_paid
--   client_invoice_lines: invoice_id, source, description, quantity, rate, amount, tax_amount
--   client_credit_notes: invoice_id, reason, net_amount, tax_amount · client_credit_note_lines: credit_note_id,
--   invoice_line_id, amount, tax_amount · cost_actuals: project_id, transaction_type, amount, transaction_date
--
--   T1  module off → module_off
--   T2  connections: file is ready and default; Xero waits for sign-in; duplicate name / bad provider refused
--   T3  mapping: what is missing; invalid and unknown codes refused; complete
--   T4  project ledger: saved; effective ledger
--   T5  issue → one waiting record in organisation currency, queued; not twice
--   T6  send context (lines converted, codes, tracking); retry counts; sent stores the contact link
--   T7  payments from the ledger: manual payment refused; converted; not twice; snaps to the balance → Paid
--   T8  actual costs from the ledger: saved; locked; gone from the ledger → removed; overlap months
--   T9  credit note follows its invoice's ledger
--   T10 mapping incomplete → Failed with notice; Send again refused until mapped, then waiting
--   T11 reconnect: problem → needs reconnect, waiting records fail; sign-in → connected and sent again
--   T12 file export: no record sent; file rows; internal client → journal rows; once only; include again;
--       download again; bad dates refused
--   T13 settings: out of range refused; saved
--   T14 digest once a day; due reads
--   T15 another organisation: nothing found (rule 81)
--   T16 Simulator practice ledger: sent at once; payment and spend read back; contact choice
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_auth     UUID;
  v_acc      UUID;
  v_me       UUID;
  v_p        UUID;
  v_r        JSONB;
  v_file     UUID;
  v_xero     UUID;
  v_client   UUID := gen_random_uuid();
  v_int      UUID := gen_random_uuid();
  v_tax      UUID := gen_random_uuid();
  v_tax2     UUID := gen_random_uuid();
  v_inv      UUID := gen_random_uuid();
  v_inv2     UUID := gen_random_uuid();
  v_inv3     UUID := gen_random_uuid();
  v_inv4     UUID := gen_random_uuid();
  v_line1    UUID := gen_random_uuid();
  v_cn       UUID := gen_random_uuid();
  v_rec      UUID;
  v_rec2     UUID;
  v_n        INTEGER;
  v_state    TEXT;
  v_batch    UUID;
  v_ok       BOOLEAN;
  v_out_auth UUID;
  v_out_acc  UUID;
  v_sim_auth UUID;
  v_sim_acc  UUID;
  v_pp       UUID;
  v_pconn    UUID;
  v_sclient  UUID := gen_random_uuid();
  v_sclient2 UUID := gen_random_uuid();
  v_stax     UUID := gen_random_uuid();
  v_sinv     UUID := gen_random_uuid();
  v_sinv2    UUID := gen_random_uuid();
  v_doc      UUID;
  v_code     TEXT;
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
  v_p := (SELECT p.id FROM public.projects p WHERE p.account_id = v_acc AND NOT COALESCE(p.is_deleted, FALSE) ORDER BY p.created_at LIMIT 1);
  IF v_p IS NULL THEN RAISE NOTICE 'SKIP all (current organisation has no project)'; RETURN; END IF;
  DELETE FROM public.ledger_connections WHERE scope_id = v_acc;
  DELETE FROM public.accounting_settings WHERE account_id = v_acc;
  DELETE FROM public.project_ledger_settings WHERE project_id = v_p;
  INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
  VALUES ('accounting_export', v_acc, FALSE, 'v1756 test')
  ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = FALSE;

  INSERT INTO public.clients (id, account_id, client_reference, name, kind, currency, payment_terms_days, markup_percent, is_deleted)
  VALUES (v_client, v_acc, '', 'Example Test Freight Ltd (v1756)', 'external', 'EUR', 30, 0, FALSE),
         (v_int, v_acc, '', 'Example Internal Department (v1756)', 'internal', 'EUR', 30, 0, FALSE);
  INSERT INTO public.tax_codes (id, account_id, code, label, rate_percent, kind, is_default)
  VALUES (v_tax, v_acc, 'ZZT1', 'v1756 standard', 20, 'standard', FALSE);
  RAISE NOTICE 'Setup: organisation %, project %', v_acc, v_p;

  -- T1 ──────────────────────────────────────────────────────────────────────
  IF public.ae_overview() ->> 'reason' IS DISTINCT FROM 'module_off' THEN RAISE EXCEPTION 'FAIL T1: %', public.ae_overview(); END IF;
  UPDATE public.module_access_overrides SET is_enabled = TRUE WHERE module_code = 'accounting_export' AND account_id = v_acc;
  IF NOT COALESCE((public.ae_overview() ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T1: on: %', public.ae_overview(); END IF;
  RAISE NOTICE 'PASS T1 module off';

  -- T2 ──────────────────────────────────────────────────────────────────────
  v_r := public.ae_connection_save(NULL, 'T File ledger', 'file', FALSE);
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) OR (v_r ->> 'needs_sign_in')::BOOLEAN THEN RAISE EXCEPTION 'FAIL T2: file: %', v_r; END IF;
  v_file := (v_r ->> 'id')::UUID;
  IF NOT (SELECT c.is_default AND c.status = 'connected' FROM public.ledger_connections c WHERE c.id = v_file) THEN
    RAISE EXCEPTION 'FAIL T2: first connection should be connected and default';
  END IF;
  v_r := public.ae_connection_save(NULL, 'T Xero ledger', 'xero', FALSE);
  IF NOT COALESCE((v_r ->> 'needs_sign_in')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T2: xero: %', v_r; END IF;
  v_xero := (v_r ->> 'id')::UUID;
  IF (SELECT c.status FROM public.ledger_connections c WHERE c.id = v_xero) <> 'pending' THEN RAISE EXCEPTION 'FAIL T2: xero not pending'; END IF;
  IF public.ae_connection_save(NULL, ' t file LEDGER ', 'file', FALSE) ->> 'reason' IS DISTINCT FROM 'name_taken' THEN RAISE EXCEPTION 'FAIL T2: duplicate name'; END IF;
  IF public.ae_connection_save(NULL, 'Other', 'quickbooks', FALSE) ->> 'reason' IS DISTINCT FROM 'provider_invalid' THEN RAISE EXCEPTION 'FAIL T2: provider'; END IF;
  v_r := public.ae_connection_save(v_xero, 'T Xero ledger', NULL, TRUE);
  IF (SELECT c.is_default FROM public.ledger_connections c WHERE c.id = v_file) THEN RAISE EXCEPTION 'FAIL T2: old default kept'; END IF;
  IF NOT (SELECT c.is_default FROM public.ledger_connections c WHERE c.id = v_xero) THEN RAISE EXCEPTION 'FAIL T2: new default not set'; END IF;
  RAISE NOTICE 'PASS T2 connections';

  -- T3 ──────────────────────────────────────────────────────────────────────
  v_r := public.ae_mapping_get(v_xero);
  v_n := jsonb_array_length(v_r -> 'missing');
  IF v_n <> (SELECT count(*) FROM public.tax_codes t WHERE t.account_id = v_acc) + 1 + 4 + 2 THEN
    RAISE EXCEPTION 'FAIL T3: missing count % (expected tax codes + none + 4 line types + 2 journal accounts): %', v_n, v_r -> 'missing';
  END IF;
  IF public.ae_mapping_save(v_xero, '[{"kind":"colour","key":"x","code":"1"}]'::jsonb) ->> 'reason' IS DISTINCT FROM 'value_invalid' THEN RAISE EXCEPTION 'FAIL T3: bad kind'; END IF;
  IF public.ae_mapping_save(v_xero, jsonb_build_array(jsonb_build_object('kind', 'tax_code', 'key', gen_random_uuid(), 'code', 'X')))
       ->> 'reason' IS DISTINCT FROM 'tax_code_unknown' THEN RAISE EXCEPTION 'FAIL T3: unknown tax code'; END IF;
  v_r := public.ae_mapping_save(v_xero,
           (SELECT jsonb_agg(jsonb_build_object('kind', 'tax_code', 'key', t.id, 'code', 'OUTPUT2')) FROM public.tax_codes t WHERE t.account_id = v_acc)
           || '[{"kind":"tax_code","key":"none","code":"NONE"},
                {"kind":"line_type","key":"time","code":"4000"},{"kind":"line_type","key":"expense","code":"4010"},
                {"kind":"line_type","key":"schedule","code":"4020"},{"kind":"line_type","key":"manual","code":"4090"},
                {"kind":"journal_debit","key":"journal","code":"6900"},{"kind":"journal_credit","key":"journal","code":"4900"}]'::jsonb);
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) OR jsonb_array_length(v_r -> 'missing') <> 0 THEN RAISE EXCEPTION 'FAIL T3: save: %', v_r; END IF;
  -- The same mapping on the file connection (for T12).
  PERFORM public.ae_mapping_save(v_file, (SELECT jsonb_agg(jsonb_build_object('kind', m.kind, 'key', m.nidus_key, 'code', 'F' || m.ledger_code))
                                            FROM public.ledger_mappings m WHERE m.connection_id = v_xero));
  RAISE NOTICE 'PASS T3 mapping';

  -- T4 ──────────────────────────────────────────────────────────────────────
  v_r := public.ae_project_ledger_save(v_p, v_xero, 'TRK-V1756', NULL);
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T4: save: %', v_r; END IF;
  v_r := public.ae_project_ledger_get(v_p);
  IF (v_r #>> '{effective,id}')::UUID IS DISTINCT FROM v_xero OR NOT (v_r ->> 'can_edit')::BOOLEAN THEN RAISE EXCEPTION 'FAIL T4: get: %', v_r; END IF;
  RAISE NOTICE 'PASS T4 project ledger';

  -- T5 ──────────────────────────────────────────────────────────────────────
  UPDATE public.ledger_connections SET status = 'connected' WHERE id = v_xero;
  INSERT INTO public.ledger_connection_tokens (connection_id, token_box, expires_at) VALUES (v_xero, 'test-box', NOW() + INTERVAL '30 minutes');
  INSERT INTO public.client_invoices (id, account_id, client_id, project_id, invoice_reference, status, invoice_date, due_date, currency, exchange_rate,
                                      net_amount, tax_amount, gross_amount, amount_paid, created_at, updated_at)
  VALUES (v_inv, v_acc, v_client, v_p, 'V1756-INV-1', 'draft', CURRENT_DATE, CURRENT_DATE + 30, 'EUR', 1.2, 1050, 200, 1250, 0, NOW(), NOW());
  INSERT INTO public.client_invoice_lines (id, invoice_id, source, description, quantity, unit, rate, amount, tax_code_id, tax_amount, voided)
  VALUES (v_line1, v_inv, 'time', 'Consulting', 10, 'hour', 100, 1000, v_tax, 200, FALSE),
         (gen_random_uuid(), v_inv, 'expense', 'Train fare', 1, NULL, 50, 50, NULL, 0, FALSE);
  UPDATE public.client_invoices SET status = 'issued', issued_at = NOW() WHERE id = v_inv;
  v_rec := (SELECT r.id FROM public.accounting_records r WHERE r.source_kind = 'invoice' AND r.source_id = v_inv);
  IF v_rec IS NULL THEN RAISE EXCEPTION 'FAIL T5: no record on issue'; END IF;
  IF (SELECT r.status || '|' || r.net_org || '|' || r.tax_org || '|' || r.connection_id FROM public.accounting_records r WHERE r.id = v_rec)
       IS DISTINCT FROM 'waiting|1260.00|240.00|' || v_xero THEN
    RAISE EXCEPTION 'FAIL T5: record %', (SELECT to_jsonb(r) FROM public.accounting_records r WHERE r.id = v_rec);
  END IF;
  IF to_regclass('public.background_job_queue') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.background_job_queue q
              WHERE q.job_code = ''accounting.send'' AND q.payload ->> ''record_id'' = $1' INTO v_n USING v_rec::TEXT;
  ELSE
    EXECUTE 'SELECT count(*) FROM public.test_queue q WHERE q.code = ''accounting.send'' AND q.payload ->> ''record_id'' = $1' INTO v_n USING v_rec::TEXT;
  END IF;
  IF v_n < 1 THEN RAISE EXCEPTION 'FAIL T5: send not queued'; END IF;
  UPDATE public.client_invoices SET status = 'part_paid' WHERE id = v_inv;
  UPDATE public.client_invoices SET status = 'issued' WHERE id = v_inv;
  IF (SELECT count(*) FROM public.accounting_records r WHERE r.source_id = v_inv) <> 1 THEN RAISE EXCEPTION 'FAIL T5: queued twice'; END IF;
  RAISE NOTICE 'PASS T5 issue queues once';

  -- T6 ──────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', '', true);
  v_r := public.ae_w_send_context('public', v_rec);
  IF v_r ? 'skip' THEN RAISE EXCEPTION 'FAIL T6: skipped: %', v_r; END IF;
  IF jsonb_array_length(v_r #> '{document,lines}') <> 2
     OR (v_r #>> '{document,currency}') IS DISTINCT FROM public.ae_org_currency('public', v_acc)
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r #> '{document,lines}') l
                     WHERE (l ->> 'amount')::NUMERIC = 1200 AND (l ->> 'tax_amount')::NUMERIC = 240 AND l ->> 'account_code' = '4000'
                       AND l ->> 'tax_code' = 'OUTPUT2' AND l ->> 'tracking_code' = 'TRK-V1756' AND l ->> 'description' LIKE 'Consulting (10 hour at 100.00 EUR)%')
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r #> '{document,lines}') l WHERE l ->> 'tax_code' = 'NONE' AND l ->> 'account_code' = '4010')
     OR v_r ->> 'token_box' IS DISTINCT FROM 'test-box' THEN
    RAISE EXCEPTION 'FAIL T6: context %', v_r;
  END IF;
  v_r := public.ae_w_send_result('public', v_rec, 'retry', 'ledger_busy', 'The ledger is busy', NULL, NULL, NULL, NULL);
  IF (v_r ->> 'final')::BOOLEAN OR (SELECT r.attempts FROM public.accounting_records r WHERE r.id = v_rec) <> 1 THEN RAISE EXCEPTION 'FAIL T6: retry %', v_r; END IF;
  v_r := public.ae_w_send_result('public', v_rec, 'sent', NULL, NULL, 'X-INV-1', 'INV-0042', '{"id":"XC-1","name":"Example Test Freight Ltd"}'::jsonb, NULL);
  IF (SELECT r.status FROM public.accounting_records r WHERE r.id = v_rec) <> 'sent' THEN RAISE EXCEPTION 'FAIL T6: not sent'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.client_ledger_links l WHERE l.client_id = v_client AND l.connection_id = v_xero AND l.ledger_contact_id = 'XC-1') THEN
    RAISE EXCEPTION 'FAIL T6: contact link not stored';
  END IF;
  RAISE NOTICE 'PASS T6 send';

  -- T7 ──────────────────────────────────────────────────────────────────────
  v_ok := FALSE;
  BEGIN
    INSERT INTO public.client_payments (invoice_id, paid_on, amount, method, reference) VALUES (v_inv, CURRENT_DATE, 10, 'bank', 'manual');
  EXCEPTION WHEN OTHERS THEN v_ok := SQLERRM LIKE 'BILLING_LEDGER:%';
  END;
  IF NOT v_ok THEN RAISE EXCEPTION 'FAIL T7: manual payment on a sent invoice accepted'; END IF;
  v_r := public.ae_w_apply_payments('public', v_xero, '[{"ledger_document_id":"X-INV-1","ledger_payment_id":"XP-1","amount":600,"paid_on":"2027-01-01"}]'::jsonb);
  IF (v_r ->> 'added')::INTEGER <> 1 THEN RAISE EXCEPTION 'FAIL T7: %', v_r; END IF;
  IF (SELECT i.amount_paid || '|' || i.status FROM public.client_invoices i WHERE i.id = v_inv) <> '500.00|part_paid' THEN
    RAISE EXCEPTION 'FAIL T7: after first payment %', (SELECT i.amount_paid || '|' || i.status FROM public.client_invoices i WHERE i.id = v_inv);
  END IF;
  v_r := public.ae_w_apply_payments('public', v_xero, '[{"ledger_document_id":"X-INV-1","ledger_payment_id":"XP-1","amount":600}]'::jsonb);
  IF (v_r ->> 'added')::INTEGER <> 0 THEN RAISE EXCEPTION 'FAIL T7: payment added twice'; END IF;
  v_r := public.ae_w_apply_payments('public', v_xero, '[{"ledger_document_id":"X-INV-1","ledger_payment_id":"XP-2","amount":900.03}]'::jsonb);
  IF (SELECT i.amount_paid || '|' || i.status FROM public.client_invoices i WHERE i.id = v_inv) <> '1250.00|paid' THEN
    RAISE EXCEPTION 'FAIL T7: balance snap %', (SELECT i.amount_paid || '|' || i.status FROM public.client_invoices i WHERE i.id = v_inv);
  END IF;
  v_ok := FALSE;
  BEGIN
    DELETE FROM public.client_payments WHERE invoice_id = v_inv AND ledger_payment_id = 'XP-1';
  EXCEPTION WHEN OTHERS THEN v_ok := SQLERRM LIKE 'BILLING_LEDGER:%';
  END;
  IF NOT v_ok THEN RAISE EXCEPTION 'FAIL T7: ledger payment deleted by hand'; END IF;
  RAISE NOTICE 'PASS T7 payments';

  -- T8 ──────────────────────────────────────────────────────────────────────
  v_r := public.ae_w_apply_spend('public', v_xero,
           jsonb_build_array(jsonb_build_object('tracking_code', 'TRK-V1756', 'ledger_item_id', 'XS-1', 'amount', 300, 'spent_on', CURRENT_DATE,
                                                'account_name', '5100 Subcontractors', 'description', 'Survey')),
           '["TRK-V1756"]'::jsonb);
  IF (v_r ->> 'saved')::INTEGER <> 1 OR NOT EXISTS (SELECT 1 FROM public.cost_actuals a WHERE a.project_id = v_p AND a.ledger_item_id = 'XS-1'
                                                     AND a.source = 'ledger' AND a.amount = 300 AND NOT a.is_deleted) THEN
    RAISE EXCEPTION 'FAIL T8: save %', v_r;
  END IF;
  v_ok := FALSE;
  BEGIN
    UPDATE public.cost_actuals SET amount = 1 WHERE ledger_item_id = 'XS-1';
  EXCEPTION WHEN OTHERS THEN v_ok := SQLERRM LIKE 'COST_LEDGER:%';
  END;
  IF NOT v_ok THEN RAISE EXCEPTION 'FAIL T8: ledger cost edited by hand'; END IF;
  v_ok := FALSE;
  BEGIN
    INSERT INTO public.cost_actuals (project_id, transaction_type, amount, transaction_date, source) VALUES (v_p, 'actual', 5, CURRENT_DATE, 'ledger');
  EXCEPTION WHEN OTHERS THEN v_ok := SQLERRM LIKE 'COST_LEDGER:%';
  END;
  IF NOT v_ok THEN RAISE EXCEPTION 'FAIL T8: ledger cost added by hand'; END IF;
  INSERT INTO public.cost_actuals (project_id, transaction_type, amount, description, transaction_date, is_deleted)
  VALUES (v_p, 'actual', 40, 'v1756 manual cost', CURRENT_DATE, FALSE);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  v_r := public.ae_project_actuals_info(v_p);
  IF NOT (v_r ->> 'connected')::BOOLEAN OR NOT (v_r -> 'overlap_months') ? to_char(CURRENT_DATE, 'YYYY-MM') THEN RAISE EXCEPTION 'FAIL T8: info %', v_r; END IF;
  PERFORM set_config('request.jwt.claims', '', true);
  v_r := public.ae_w_apply_spend('public', v_xero, '[]'::jsonb, '["TRK-V1756"]'::jsonb);
  IF (v_r ->> 'removed')::INTEGER <> 1 OR NOT (SELECT a.is_deleted FROM public.cost_actuals a WHERE a.ledger_item_id = 'XS-1') THEN
    RAISE EXCEPTION 'FAIL T8: removal %', v_r;
  END IF;
  -- A person cannot delete a ledger row; the service role (support / clean-up) and cascades from a parent can.
  v_ok := FALSE;
  BEGIN
    DELETE FROM public.cost_actuals WHERE ledger_item_id = 'XS-1';
  EXCEPTION WHEN OTHERS THEN v_ok := SQLERRM LIKE 'COST_LEDGER:%';
  END;
  IF NOT v_ok THEN RAISE EXCEPTION 'FAIL T8: ledger cost deleted by hand'; END IF;
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  DELETE FROM public.cost_actuals WHERE ledger_item_id = 'XS-1';
  PERFORM set_config('request.jwt.claims', '', true);
  IF EXISTS (SELECT 1 FROM public.cost_actuals a WHERE a.ledger_item_id = 'XS-1') THEN RAISE EXCEPTION 'FAIL T8: service-role delete refused'; END IF;
  RAISE NOTICE 'PASS T8 actual costs';

  -- T9 ──────────────────────────────────────────────────────────────────────
  INSERT INTO public.client_credit_notes (id, invoice_id, credit_note_reference, reason, net_amount, tax_amount, created_at)
  VALUES (v_cn, v_inv, 'V1756-CN-1', 'Hours over-billed', 100, 20, NOW());
  INSERT INTO public.client_credit_note_lines (credit_note_id, invoice_line_id, amount, tax_amount) VALUES (v_cn, v_line1, 100, 20);
  SET CONSTRAINTS ALL IMMEDIATE;
  v_rec2 := (SELECT r.id FROM public.accounting_records r WHERE r.source_kind = 'credit_note' AND r.source_id = v_cn);
  IF v_rec2 IS NULL OR (SELECT r.connection_id FROM public.accounting_records r WHERE r.id = v_rec2) <> v_xero
     OR (SELECT r.record_kind FROM public.accounting_records r WHERE r.id = v_rec2) <> 'credit_note' THEN
    RAISE EXCEPTION 'FAIL T9: credit note record %', (SELECT to_jsonb(r) FROM public.accounting_records r WHERE r.id = v_rec2);
  END IF;
  v_r := public.ae_w_send_context('public', v_rec2);
  IF v_r #>> '{document,original_ledger_id}' IS DISTINCT FROM 'X-INV-1' OR jsonb_array_length(v_r #> '{document,lines}') <> 1
     OR (v_r #>> '{document,lines,0,amount}')::NUMERIC <> 120 THEN
    RAISE EXCEPTION 'FAIL T9: context %', v_r;
  END IF;
  PERFORM public.ae_w_send_result('public', v_rec2, 'sent', NULL, NULL, 'X-CN-1', 'CN-0007', NULL, NULL);
  RAISE NOTICE 'PASS T9 credit note follows its invoice';

  -- T10 ─────────────────────────────────────────────────────────────────────
  INSERT INTO public.tax_codes (id, account_id, code, label, rate_percent, kind, is_default)
  VALUES (v_tax2, v_acc, 'ZZT2', 'v1756 exempt', 0, 'exempt', FALSE);
  INSERT INTO public.client_invoices (id, account_id, client_id, project_id, invoice_reference, status, invoice_date, due_date, currency, exchange_rate,
                                      net_amount, tax_amount, gross_amount, amount_paid, created_at, updated_at)
  VALUES (v_inv2, v_acc, v_client, v_p, 'V1756-INV-2', 'draft', CURRENT_DATE, CURRENT_DATE + 30, 'EUR', 1.2, 200, 0, 200, 0, NOW(), NOW());
  INSERT INTO public.client_invoice_lines (invoice_id, source, description, quantity, unit, rate, amount, tax_code_id, tax_amount, voided)
  VALUES (v_inv2, 'manual', 'Training day', 1, 'day', 200, 200, v_tax2, 0, FALSE);
  UPDATE public.client_invoices SET status = 'issued', issued_at = NOW() WHERE id = v_inv2;
  v_rec2 := (SELECT r.id FROM public.accounting_records r WHERE r.source_id = v_inv2);
  IF (SELECT r.status || '|' || r.failure_code FROM public.accounting_records r WHERE r.id = v_rec2) IS DISTINCT FROM 'failed|mapping_incomplete' THEN
    RAISE EXCEPTION 'FAIL T10: expected failed mapping_incomplete';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = v_me AND n.notification_category = 'accounting'
                   AND n.notification_data ->> 'message_key' = 'accounting_record_failed') THEN
    RAISE EXCEPTION 'FAIL T10: no notice to the owner';
  END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  IF public.ae_record_retry(v_rec2) ->> 'reason' IS DISTINCT FROM 'mapping_incomplete' THEN RAISE EXCEPTION 'FAIL T10: retry before mapping'; END IF;
  PERFORM public.ae_mapping_save(v_xero, jsonb_build_array(jsonb_build_object('kind', 'tax_code', 'key', v_tax2, 'code', 'EXEMPTOUTPUT')));
  PERFORM public.ae_mapping_save(v_file, jsonb_build_array(jsonb_build_object('kind', 'tax_code', 'key', v_tax2, 'code', 'FEXEMPT')));
  v_r := public.ae_record_retry(v_rec2);
  IF v_r ->> 'status' IS DISTINCT FROM 'waiting' THEN RAISE EXCEPTION 'FAIL T10: retry %', v_r; END IF;
  RAISE NOTICE 'PASS T10 mapping incomplete';

  -- T11 ─────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM public.ae_w_connection_problem(v_xero, 'invalid_grant');
  IF (SELECT c.status FROM public.ledger_connections c WHERE c.id = v_xero) <> 'needs_reconnect'
     OR (SELECT r.failure_code FROM public.accounting_records r WHERE r.id = v_rec2) <> 'connection_needs_reconnect' THEN
    RAISE EXCEPTION 'FAIL T11: problem not recorded';
  END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  v_r := public.ae_connect_begin(v_xero);
  v_state := v_r ->> 'state';
  IF v_state IS NULL THEN RAISE EXCEPTION 'FAIL T11: begin %', v_r; END IF;
  PERFORM set_config('request.jwt.claims', '', true);
  IF public.ae_connect_complete(v_state, gen_random_uuid(), 'org-1', 'Example Ledger Org', 'gbp', 'box-2', NOW() + INTERVAL '30 minutes')
       ->> 'reason' IS DISTINCT FROM 'state_invalid' THEN RAISE EXCEPTION 'FAIL T11: someone else completed the sign-in'; END IF;
  v_r := public.ae_connect_complete(v_state, v_auth, 'org-1', 'Example Ledger Org', 'gbp', 'box-2', NOW() + INTERVAL '30 minutes');
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) OR (v_r ->> 'requeued')::INTEGER < 1
     OR (SELECT c.status || '|' || c.base_currency FROM public.ledger_connections c WHERE c.id = v_xero) <> 'connected|GBP'
     OR (SELECT r.status FROM public.accounting_records r WHERE r.id = v_rec2) <> 'waiting' THEN
    RAISE EXCEPTION 'FAIL T11: complete %', v_r;
  END IF;
  IF public.ae_connect_complete(v_state, v_auth, 'org-1', 'x', 'gbp', 'box-3', NULL) ->> 'reason' IS DISTINCT FROM 'state_invalid' THEN
    RAISE EXCEPTION 'FAIL T11: sign-in state used twice';
  END IF;
  RAISE NOTICE 'PASS T11 reconnect';

  -- T12 ─────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  PERFORM public.ae_project_ledger_save(v_p, v_file, 'TRK-V1756', NULL);
  INSERT INTO public.client_invoices (id, account_id, client_id, project_id, invoice_reference, status, invoice_date, due_date, currency, exchange_rate,
                                      net_amount, tax_amount, gross_amount, amount_paid, created_at, updated_at)
  VALUES (v_inv3, v_acc, v_int, v_p, 'V1756-INV-3', 'draft', CURRENT_DATE, CURRENT_DATE + 30, 'EUR', 1.2, 300, 0, 300, 0, NOW(), NOW());
  INSERT INTO public.client_invoice_lines (invoice_id, source, description, quantity, unit, rate, amount, tax_code_id, tax_amount, voided)
  VALUES (v_inv3, 'schedule', 'Recharge', 1, NULL, 300, 300, NULL, 0, FALSE);
  UPDATE public.client_invoices SET status = 'issued', issued_at = NOW() WHERE id = v_inv3;
  IF EXISTS (SELECT 1 FROM public.accounting_records r WHERE r.source_id = v_inv3) THEN RAISE EXCEPTION 'FAIL T12: file connection sent a record'; END IF;
  IF public.ae_export(CURRENT_DATE, CURRENT_DATE - 1, NULL, FALSE, 'csv') ->> 'reason' IS DISTINCT FROM 'dates_invalid' THEN RAISE EXCEPTION 'FAIL T12: dates'; END IF;
  IF public.ae_export(CURRENT_DATE, CURRENT_DATE, NULL, FALSE, 'pdf') ->> 'reason' IS DISTINCT FROM 'format_invalid' THEN RAISE EXCEPTION 'FAIL T12: format'; END IF;
  v_r := public.ae_export(CURRENT_DATE - 1, CURRENT_DATE + 1, v_p, FALSE, 'csv');
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T12: export %', v_r; END IF;
  v_batch := (v_r ->> 'id')::UUID;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'rows') x WHERE x ->> 'document_reference' = 'V1756-INV-3'
                   AND x ->> 'row_type' = 'journal_line' AND x ->> 'debit_credit' = 'debit' AND x ->> 'account_code' = 'F6900'
                   AND (x ->> 'net_org')::NUMERIC = 360) THEN
    RAISE EXCEPTION 'FAIL T12: journal rows %', v_r -> 'rows';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'rows') x WHERE x ->> 'document_reference' = 'V1756-CN-1'
                   AND x ->> 'row_type' = 'credit_line' AND (x ->> 'net')::NUMERIC = -100) THEN
    RAISE EXCEPTION 'FAIL T12: credit line';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'rows') x WHERE x ->> 'document_reference' = 'V1756-INV-1'
                   AND x ->> 'tracking_code' = 'TRK-V1756' AND x ->> 'account_code' = 'F4000' AND x ->> 'ledger_tax_code' = 'FOUTPUT2') THEN
    RAISE EXCEPTION 'FAIL T12: invoice line codes';
  END IF;
  v_n := jsonb_array_length(v_r -> 'rows');
  IF public.ae_export(CURRENT_DATE - 1, CURRENT_DATE + 1, v_p, FALSE, 'csv') ->> 'reason' IS DISTINCT FROM 'nothing_to_export' THEN
    RAISE EXCEPTION 'FAIL T12: exported twice';
  END IF;
  IF jsonb_array_length(public.ae_export(CURRENT_DATE - 1, CURRENT_DATE + 1, v_p, TRUE, 'json') -> 'rows') <> v_n THEN
    RAISE EXCEPTION 'FAIL T12: include already exported';
  END IF;
  IF jsonb_array_length(public.ae_export_batch_rows(v_batch) -> 'rows') <> v_n THEN RAISE EXCEPTION 'FAIL T12: download again'; END IF;
  IF jsonb_array_length(public.ae_export_batches() -> 'batches') < 2 THEN RAISE EXCEPTION 'FAIL T12: batches'; END IF;
  RAISE NOTICE 'PASS T12 file export';

  -- T13 ─────────────────────────────────────────────────────────────────────
  IF public.ae_settings_save(0, 2) ->> 'reason' IS DISTINCT FROM 'hours_invalid' THEN RAISE EXCEPTION 'FAIL T13: hours'; END IF;
  IF public.ae_settings_save(4, 24) ->> 'reason' IS DISTINCT FROM 'hour_invalid' THEN RAISE EXCEPTION 'FAIL T13: hour'; END IF;
  PERFORM public.ae_settings_save(6, 3);
  v_r := public.ae_overview();
  IF (v_r #>> '{settings,payment_read_hours}')::INTEGER <> 6 OR NOT (v_r #>> '{settings,own}')::BOOLEAN THEN RAISE EXCEPTION 'FAIL T13: %', v_r -> 'settings'; END IF;
  RAISE NOTICE 'PASS T13 settings';

  -- T14 ─────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM public.ae_w_send_result('public', v_rec2, 'failed', 'ledger_refused', 'The ledger refused the account code', NULL, NULL, NULL, NULL);
  v_r := public.run_accounting_digest('{}'::jsonb);
  IF (v_r ->> 'processed')::INTEGER < 1 THEN RAISE EXCEPTION 'FAIL T14: digest %', v_r; END IF;
  IF (public.run_accounting_digest('{}'::jsonb) ->> 'processed')::INTEGER <> 0 THEN RAISE EXCEPTION 'FAIL T14: digest sent twice'; END IF;
  UPDATE public.ledger_connections SET last_payment_read_at = NOW() - INTERVAL '7 hours' WHERE id = v_xero;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.ae_w_due_reads('payments')) x WHERE (x ->> 'connection_id')::UUID = v_xero) THEN
    RAISE EXCEPTION 'FAIL T14: payment read not due';
  END IF;
  UPDATE public.ledger_connections SET last_payment_read_at = NOW() - INTERVAL '1 hour' WHERE id = v_xero;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(public.ae_w_due_reads('payments')) x WHERE (x ->> 'connection_id')::UUID = v_xero) THEN
    RAISE EXCEPTION 'FAIL T14: payment read due too early';
  END IF;
  RAISE NOTICE 'PASS T14 digest and due reads';

  -- T15 ─────────────────────────────────────────────────────────────────────
  v_out_auth := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
                  WHERE u.auth_user_id IS NOT NULL AND u.auth_user_id <> v_auth AND a.id <> v_acc AND COALESCE(a.is_deleted, FALSE) = FALSE
                    AND COALESCE(a.product_edition, 'platform') <> 'planner'
                  ORDER BY a.created_at LIMIT 1);
  IF v_out_auth IS NULL THEN
    RAISE NOTICE 'SKIP T15 (no second organisation owner)';
  ELSE
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_out_auth, 'role', 'authenticated')::TEXT, true);
    v_out_acc := public.auth_user_current_account_id();
    IF v_out_acc = v_acc THEN
      RAISE NOTICE 'SKIP T15 (second owner is also in this organisation)';
    ELSE
      INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
      VALUES ('accounting_export', v_out_acc, TRUE, 'v1756 test')
      ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = TRUE;
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(public.ae_records(NULL) -> 'records') x WHERE (x ->> 'id')::UUID IN (v_rec, v_rec2)) THEN
        RAISE EXCEPTION 'FAIL T15: another organisation sees the records';
      END IF;
      IF public.ae_project_ledger_get(v_p) ->> 'reason' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'FAIL T15: project ledger'; END IF;
      IF public.ae_record_retry(v_rec2) ->> 'reason' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'FAIL T15: retry'; END IF;
      IF public.ae_mapping_get(v_xero) ->> 'reason' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'FAIL T15: mapping'; END IF;
      IF public.ae_invoice_ledger(v_inv) ->> 'reason' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'FAIL T15: invoice'; END IF;
      IF public.ae_connection_remove(v_file) ->> 'reason' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'FAIL T15: remove'; END IF;
      RAISE NOTICE 'PASS T15 another organisation';
    END IF;
  END IF;

  -- T16 ─────────────────────────────────────────────────────────────────────
  v_pp := (SELECT pp.id FROM sim.practice_projects pp
            WHERE pp.user_id IS NOT NULL AND COALESCE(NULLIF(pp.project_code, ''), NULLIF(pp.practice_code, '')) IS NOT NULL
              AND public.ae_scope_account('sim', pp.user_id) IS NOT NULL AND NOT COALESCE(pp.is_deleted, FALSE)
            ORDER BY pp.created_at LIMIT 1);
  IF v_pp IS NULL THEN
    RAISE NOTICE 'SKIP T16 (no practice project whose learner has an organisation)';
  ELSE
    v_sim_auth := (SELECT pp.user_id FROM sim.practice_projects pp WHERE pp.id = v_pp);
    v_sim_acc := public.ae_scope_account('sim', v_sim_auth);
    v_code := (SELECT COALESCE(NULLIF(pp.project_code, ''), NULLIF(pp.practice_code, '')) FROM sim.practice_projects pp WHERE pp.id = v_pp);
    INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
    VALUES ('accounting_export', v_sim_acc, TRUE, 'v1756 test')
    ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = TRUE;
    DELETE FROM sim.ledger_connections WHERE scope_id = v_sim_auth;
    DELETE FROM sim.project_ledger_settings WHERE project_id = v_pp;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_sim_auth, 'role', 'authenticated')::TEXT, true);
    v_r := sim.ae_overview();
    IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) OR jsonb_array_length(v_r -> 'connections') <> 1 THEN RAISE EXCEPTION 'FAIL T16: overview %', v_r; END IF;
    v_pconn := (v_r #>> '{connections,0,id}')::UUID;
    INSERT INTO sim.tax_codes (id, user_id, code, label, rate_percent, kind, is_default) VALUES (v_stax, v_sim_auth, 'ZZS1', 'v1756 practice', 10, 'standard', FALSE);
    INSERT INTO sim.clients (id, user_id, client_reference, name, kind, currency, payment_terms_days, markup_percent, is_deleted)
    VALUES (v_sclient, v_sim_auth, '', 'Example Practice Client (v1756)', 'external', 'USD', 30, 0, FALSE),
           (v_sclient2, v_sim_auth, '', 'Example Twin Ltd (v1756)', 'external', 'USD', 30, 0, FALSE);
    IF sim.ae_mapping_save(v_pconn, '[{"kind":"line_type","key":"time","code":"9999"}]'::jsonb) ->> 'reason' IS DISTINCT FROM 'code_not_in_ledger' THEN
      RAISE EXCEPTION 'FAIL T16: code not in the practice ledger accepted';
    END IF;
    v_r := sim.ae_mapping_save(v_pconn,
             (SELECT jsonb_agg(jsonb_build_object('kind', 'tax_code', 'key', t.id, 'code', 'STD')) FROM sim.tax_codes t WHERE t.user_id = v_sim_auth)
             || '[{"kind":"tax_code","key":"none","code":"NONE"},
                  {"kind":"line_type","key":"time","code":"4000"},{"kind":"line_type","key":"expense","code":"4010"},
                  {"kind":"line_type","key":"schedule","code":"4020"},{"kind":"line_type","key":"manual","code":"4090"},
                  {"kind":"journal_debit","key":"journal","code":"6900"},{"kind":"journal_credit","key":"journal","code":"4900"}]'::jsonb);
    IF jsonb_array_length(v_r -> 'missing') <> 0 THEN RAISE EXCEPTION 'FAIL T16: mapping %', v_r; END IF;
    v_r := sim.ae_project_ledger_save(v_pp, NULL, v_code, NULL);
    IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T16: project ledger %', v_r; END IF;

    INSERT INTO sim.client_invoices (id, user_id, client_id, project_id, invoice_reference, status, invoice_date, due_date, currency, exchange_rate,
                                     net_amount, tax_amount, gross_amount, amount_paid, created_at, updated_at)
    VALUES (v_sinv, v_sim_auth, v_sclient, v_pp, 'V1756-SIM-1', 'draft', CURRENT_DATE, CURRENT_DATE + 30, 'USD', 1, 500, 50, 550, 0, NOW(), NOW());
    INSERT INTO sim.client_invoice_lines (invoice_id, source, description, quantity, unit, rate, amount, tax_code_id, tax_amount, voided)
    VALUES (v_sinv, 'time', 'Practice hours', 5, 'hour', 100, 500, v_stax, 50, FALSE);
    UPDATE sim.client_invoices SET status = 'issued', issued_at = NOW() WHERE id = v_sinv;
    IF (SELECT r.status FROM sim.accounting_records r WHERE r.source_id = v_sinv) IS DISTINCT FROM 'sent' THEN
      RAISE EXCEPTION 'FAIL T16: practice invoice not sent at once: %', (SELECT to_jsonb(r) FROM sim.accounting_records r WHERE r.source_id = v_sinv);
    END IF;
    v_doc := (SELECT d.id FROM sim.ae_practice_documents d JOIN sim.accounting_records r ON r.id = d.record_id WHERE r.source_id = v_sinv);
    IF v_doc IS NULL OR NOT EXISTS (SELECT 1 FROM sim.ae_practice_contacts c WHERE c.connection_id = v_pconn AND c.name = 'Example Practice Client (v1756)') THEN
      RAISE EXCEPTION 'FAIL T16: document or contact missing';
    END IF;
    IF sim.ae_practice_pay(v_doc, 9999, CURRENT_DATE, NULL) ->> 'reason' IS DISTINCT FROM 'amount_too_high' THEN RAISE EXCEPTION 'FAIL T16: overpay'; END IF;
    v_r := sim.ae_practice_pay(v_doc, 200, CURRENT_DATE, 'BACS 1');
    IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T16: pay %', v_r; END IF;
    v_r := sim.ae_practice_spend_add(v_code, '5200 Travel', CURRENT_DATE, 80, 'Practice travel');
    IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T16: spend %', v_r; END IF;
    IF sim.ae_practice_spend_add('NO-SUCH-CODE', '5200 Travel', CURRENT_DATE, 80, NULL) ->> 'reason' IS DISTINCT FROM 'tracking_unknown' THEN
      RAISE EXCEPTION 'FAIL T16: unknown tracking code accepted';
    END IF;
    v_r := sim.ae_refresh_now(v_pconn);
    IF (v_r ->> 'payments_added')::INTEGER <> 1 OR (v_r ->> 'spend_saved')::INTEGER < 1 THEN RAISE EXCEPTION 'FAIL T16: refresh %', v_r; END IF;
    IF (SELECT i.amount_paid || '|' || i.status FROM sim.client_invoices i WHERE i.id = v_sinv) <> '200.00|part_paid' THEN RAISE EXCEPTION 'FAIL T16: invoice not part paid'; END IF;
    IF NOT EXISTS (SELECT 1 FROM sim.cost_actuals a WHERE a.project_id = v_pp AND a.source = 'ledger' AND a.amount = 80 AND NOT a.is_deleted) THEN
      RAISE EXCEPTION 'FAIL T16: practice spend not read';
    END IF;
    -- Contact choice: two practice contacts with the client's name.
    PERFORM sim.ae_practice_contact_add('Example Twin Ltd (v1756)');
    PERFORM sim.ae_practice_contact_add('Example Twin Ltd (v1756)');
    INSERT INTO sim.client_invoices (id, user_id, client_id, project_id, invoice_reference, status, invoice_date, due_date, currency, exchange_rate,
                                     net_amount, tax_amount, gross_amount, amount_paid, created_at, updated_at)
    VALUES (v_sinv2, v_sim_auth, v_sclient2, v_pp, 'V1756-SIM-2', 'draft', CURRENT_DATE, CURRENT_DATE + 30, 'USD', 1, 100, 0, 100, 0, NOW(), NOW());
    INSERT INTO sim.client_invoice_lines (invoice_id, source, description, quantity, unit, rate, amount, tax_code_id, tax_amount, voided)
    VALUES (v_sinv2, 'manual', 'Practice fee', 1, NULL, 100, 100, NULL, 0, FALSE);
    UPDATE sim.client_invoices SET status = 'issued', issued_at = NOW() WHERE id = v_sinv2;
    IF (SELECT r.failure_code FROM sim.accounting_records r WHERE r.source_id = v_sinv2) IS DISTINCT FROM 'contact_choice_needed' THEN
      RAISE EXCEPTION 'FAIL T16: expected contact choice';
    END IF;
    v_r := sim.ae_client_ledger_get(v_sclient2);
    IF jsonb_array_length(v_r #> '{choices,0,candidates}') <> 2 THEN RAISE EXCEPTION 'FAIL T16: candidates %', v_r; END IF;
    v_r := sim.ae_client_ledger_link(v_sclient2, v_pconn, v_r #>> '{choices,0,candidates,1,id}', 'Example Twin Ltd (v1756)');
    IF (v_r ->> 'requeued')::INTEGER <> 1 OR (SELECT r.status FROM sim.accounting_records r WHERE r.source_id = v_sinv2) <> 'sent' THEN
      RAISE EXCEPTION 'FAIL T16: choice did not send %', v_r;
    END IF;
    IF sim.ae_connection_remove(v_pconn) ->> 'reason' IS DISTINCT FROM 'practice_fixed' THEN RAISE EXCEPTION 'FAIL T16: practice ledger removed'; END IF;
    RAISE NOTICE 'PASS T16 Simulator practice ledger';
  END IF;

  PERFORM set_config('request.jwt.claims', '', true);
  RAISE NOTICE 'ALL v1756 TESTS PASSED';
END $$;

ROLLBACK;
