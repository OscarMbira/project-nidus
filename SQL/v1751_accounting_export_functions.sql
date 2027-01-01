-- =============================================================================
-- v1751 — v1374 Accounting export — functions (Platform public + Simulator sim)
-- PRD: projectprd/v1374_accounting_export_PRD.md · Plan: projectplan/v1374_accounting_export_plan.md
--
-- Part A  public.ae_* helpers taking p_schema ('public' | 'sim'): scope, module check, roles, settings, notices.
-- Part B  functions written once and created in both schemas from the same text (public.ae_* for Platform,
--         sim.ae_* for the Simulator). Placeholders: @S@ schema, @SC@ scope column of billing tables
--         (account_id / user_id), @PT@ project table, @PSC@ project scope column.
-- Part C  Platform only: connecting a live ledger (with the ledger-connect Edge Function), lists, settings.
-- Part D  Simulator only: the practice ledger (A10) — sending and reading happen at once, nothing outside.
-- Part E  Worker entry points (service role only): public.ae_w_* dispatch to the schema's functions.
--
-- Who may do what (A6b, A14): the Accounting page (records, files, connections, mapping, settings) — a PMO admin
-- or a Finance / Billing person of the organisation; a project's Ledger section — its project manager, a PMO admin
-- or Finance; the invoice ledger status and From-ledger actual costs — anyone on the project.
-- Simulator: the learner owns everything in their practice.
-- Every page function answers { ok: false, reason } instead of raising. Triggers raise (billing pattern).
-- Requires v1750, v1733 (dr_is_pm), v1725 (pe_*), v1718 (ma_*), v1562 (bj_*). Idempotent.
-- =============================================================================

-- ═════════════════════════════════════════════════════════════════════════════
-- Part A — helpers
-- ═════════════════════════════════════════════════════════════════════════════

-- Text of a both-schema function with the placeholders filled in.
CREATE OR REPLACE FUNCTION public.ae_fill(p_text TEXT, p_schema TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT replace(replace(replace(replace(p_text,
           '@PSC@', CASE WHEN p_schema = 'sim' THEN 'user_id' ELSE 'account_id' END),
           '@PT@',  CASE WHEN p_schema = 'sim' THEN 'sim.practice_projects' ELSE 'public.projects' END),
           '@SC@',  CASE WHEN p_schema = 'sim' THEN 'user_id' ELSE 'account_id' END),
           '@S@',   p_schema);
$$;

-- The organisation of a scope (sim: the learner's organisation, for the module check).
CREATE OR REPLACE FUNCTION public.ae_scope_account(p_schema TEXT, p_scope UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT CASE WHEN p_scope IS NULL THEN NULL
              WHEN p_schema = 'sim' THEN public.bj_user_account(public.bj_user_from_auth(p_scope))
              ELSE p_scope END;
$$;

-- Module check for a scope and person (triggers and jobs pass the person who made the change, or NULL).
CREATE OR REPLACE FUNCTION public.ae_on(p_schema TEXT, p_scope UUID, p_auth UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT p_scope IS NOT NULL AND CASE
    WHEN p_schema = 'sim' THEN public.module_available_for('accounting_export', 'simulator', COALESCE(p_auth, p_scope),
                                                           public.ae_scope_account('sim', p_scope))
    ELSE public.ma_app('public', p_scope) = 'platform'
         AND public.module_available_for('accounting_export', 'platform', p_auth, p_scope) END;
$$;

-- The caller's scope: their current organisation (Platform) or themselves (Simulator).
CREATE OR REPLACE FUNCTION public.ae_my_scope(p_schema TEXT)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL
              WHEN p_schema = 'sim' THEN auth.uid()
              ELSE public.auth_user_current_account_id() END;
$$;

-- PMO admin or Finance / Billing of an organisation (A6b).
CREATE OR REPLACE FUNCTION public.ae_is_finance(p_account UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT p_account IS NOT NULL AND auth.uid() IS NOT NULL AND (
    p_account IN (SELECT public.auth_user_pmo_admin_account_ids())
    OR (p_account IN (SELECT public.auth_user_account_ids()) AND EXISTS (
          SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
           WHERE ur.user_id = public.ma_me() AND ur.is_active AND NOT COALESCE(ur.is_deleted, FALSE)
             AND r.role_name IN ('finance_billing', 'finance')
             AND (ur.project_id IS NULL
                  OR ur.project_id IN (SELECT p.id FROM public.projects p WHERE p.account_id = p_account)))));
$$;

CREATE OR REPLACE FUNCTION public.ae_can_manage(p_schema TEXT, p_scope UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT CASE WHEN p_scope IS NULL OR auth.uid() IS NULL THEN FALSE
              WHEN p_schema = 'sim' THEN p_scope = auth.uid()
              ELSE public.ae_is_finance(p_scope) END;
$$;

-- Gate of the Accounting page: { ok, scope } or a failure.
CREATE OR REPLACE FUNCTION public.ae_gate(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_scope UUID;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  v_scope := public.ae_my_scope(p_schema);
  IF v_scope IS NULL THEN RETURN public.pe_fail('no_organisation'); END IF;
  IF NOT public.ae_on(p_schema, v_scope, auth.uid()) THEN RETURN public.pe_fail('module_off'); END IF;
  IF NOT public.ae_can_manage(p_schema, v_scope) THEN RETURN public.pe_fail('not_allowed'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'scope', v_scope);
END;
$$;

CREATE OR REPLACE FUNCTION public.ae_project_scope(p_schema TEXT, p_project UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN p_project IS NULL THEN NULL
              WHEN p_schema = 'sim' THEN (SELECT pp.user_id FROM sim.practice_projects pp WHERE pp.id = p_project)
              ELSE (SELECT p.account_id FROM public.projects p WHERE p.id = p_project) END;
$$;

CREATE OR REPLACE FUNCTION public.ae_can_see_project(p_schema TEXT, p_project UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT p_project IS NOT NULL AND auth.uid() IS NOT NULL AND CASE
    WHEN p_schema = 'sim' THEN p_project IN (SELECT sim.auth_user_visible_practice_project_ids())
    ELSE p_project IN (SELECT public.auth_user_accessible_project_ids()) END;
$$;

-- Project ledger section: project manager (or PMO admin), or Finance of the organisation.
CREATE OR REPLACE FUNCTION public.ae_can_edit_project(p_schema TEXT, p_project UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN p_project IS NULL OR auth.uid() IS NULL THEN FALSE
              WHEN p_schema = 'sim' THEN public.ae_project_scope('sim', p_project) = auth.uid()
              ELSE public.dr_is_pm('public', p_project) OR public.ae_is_finance(public.ae_project_scope('public', p_project)) END;
$$;

-- Effective settings of an organisation (its row, else the system row).
CREATE OR REPLACE FUNCTION public.ae_settings(p_account UUID)
RETURNS public.accounting_settings
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT s FROM public.accounting_settings s
   WHERE (p_account IS NOT NULL AND s.account_id = p_account) OR s.account_id IS NULL
   ORDER BY (s.account_id IS NULL), s.created_at
   LIMIT 1;
$$;

-- Organisation currency (A11). Simulator practice invoices use USD (as sim.issue_client_invoice).
CREATE OR REPLACE FUNCTION public.ae_org_currency(p_schema TEXT, p_scope UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT CASE WHEN p_schema = 'sim' THEN 'USD'
              ELSE upper(COALESCE(
                (SELECT NULLIF(btrim(r.currency_code), '') FROM public.organisation_regional_format_settings r
                  WHERE r.account_id = p_scope AND NOT COALESCE(r.is_deleted, FALSE) LIMIT 1),
                (SELECT NULLIF(btrim(a.default_currency), '') FROM public.accounts a WHERE a.id = p_scope),
                'USD')) END;
$$;

-- Organisation time zone, for the daily spend read (rule 68).
CREATE OR REPLACE FUNCTION public.ae_time_zone(p_schema TEXT, p_scope UUID)
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_tz TEXT;
BEGIN
  IF p_schema = 'public' THEN
    v_tz := (SELECT NULLIF(btrim(r.time_zone), '') FROM public.organisation_regional_format_settings r
              WHERE r.account_id = p_scope AND NOT COALESCE(r.is_deleted, FALSE) LIMIT 1);
  END IF;
  IF v_tz IS NULL OR NOT EXISTS (SELECT 1 FROM pg_timezone_names z WHERE z.name = v_tz) THEN RETURN 'UTC'; END IF;
  RETURN v_tz;
END;
$$;

-- Users (public.users ids) who manage accounting for an organisation: owner, PMO / org admins and Finance on
-- its projects or invited to it with those roles.
CREATE OR REPLACE FUNCTION public.ae_manager_user_ids(p_account UUID)
RETURNS SETOF UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT a.owner_user_id FROM public.accounts a WHERE a.id = p_account AND a.owner_user_id IS NOT NULL
  UNION
  SELECT ur.user_id FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
   WHERE ur.is_active AND NOT COALESCE(ur.is_deleted, FALSE)
     AND r.role_name IN ('pmo_admin', 'org_admin', 'finance_billing', 'finance')
     AND ur.project_id IN (SELECT p.id FROM public.projects p WHERE p.account_id = p_account)
  UNION
  SELECT COALESCE(oi.accepted_by_user_id, oi.invited_user_id)
    FROM public.organisation_invitations oi JOIN public.roles r ON r.id = oi.role_id
   WHERE oi.organisation_id = p_account AND oi.invitation_status = 'accepted' AND NOT COALESCE(oi.is_deleted, FALSE)
     AND r.role_name IN ('pmo_admin', 'org_admin', 'finance_billing', 'finance')
     AND COALESCE(oi.accepted_by_user_id, oi.invited_user_id) IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.ae_page_path(p_schema TEXT, p_tab TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN p_schema = 'sim' THEN '/simulator/billing/accounting' ELSE '/platform/billing/accounting' END
         || CASE WHEN p_tab IS NOT NULL THEN '?tab=' || p_tab ELSE '' END;
$$;

-- In-app notice to the people who manage accounting (A13): the learner in the Simulator.
CREATE OR REPLACE FUNCTION public.ae_notify(p_schema TEXT, p_scope UUID, p_message_key TEXT, p_vars JSONB, p_tab TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_msg   public.background_job_messages;
  v_title TEXT;
  v_body  TEXT;
BEGIN
  v_msg := (SELECT m FROM public.background_job_messages m WHERE m.message_key = p_message_key);
  IF v_msg.message_key IS NULL OR p_scope IS NULL THEN RETURN; END IF;
  v_title := public.bj_render(v_msg.title, p_vars);
  v_body := public.bj_render(v_msg.body, p_vars);
  INSERT INTO public.notifications (user_id, notification_type, notification_category, title, message,
                                    related_entity_type, delivery_method, action_url, action_label, notification_data)
  SELECT u.id, 'warning', 'accounting', left(v_title, 200), v_body, 'accounting', 'in_app',
         public.ae_page_path(p_schema, p_tab), 'Open',
         jsonb_build_object('schema', p_schema, 'message_key', p_message_key, 'source', 'accounting_export')
    FROM public.users u
   WHERE NOT COALESCE(u.is_deleted, FALSE)
     AND u.id IN (SELECT CASE WHEN p_schema = 'sim' THEN public.ma_user(p_scope) END
                  UNION SELECT x FROM public.ae_manager_user_ids(CASE WHEN p_schema = 'public' THEN p_scope END) x);
END;
$$;

-- Plain words for failure codes (stored on the record; the page shows them as written).
CREATE OR REPLACE FUNCTION public.ae_failure_text(p_code TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE p_code
    WHEN 'mapping_incomplete' THEN 'The mapping for this ledger is not complete. Finish it on the Mapping tab, then send again.'
    WHEN 'contact_choice_needed' THEN 'Several ledger contacts have this client''s name. Choose the ledger contact on the client''s page.'
    WHEN 'connection_needs_reconnect' THEN 'The ledger connection needs reconnecting. Reconnect it on the Connections tab.'
    WHEN 'connection_removed' THEN 'The ledger connection was removed.'
    WHEN 'module_off' THEN 'Accounting export is not switched on for this organisation.'
    WHEN 'too_many_tries' THEN 'The ledger did not accept this record after several tries.'
    ELSE NULL END;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Part B — both-schema functions
-- ═════════════════════════════════════════════════════════════════════════════
DO $do$
DECLARE
  s TEXT;
BEGIN
  FOREACH s IN ARRAY ARRAY['public', 'sim'] LOOP

    -- The ledger a project's records go to (A6a): its own choice, else the default. Removed ones never.
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_project_connection(p_project UUID)
      RETURNS @S@.ledger_connections
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
        SELECT c FROM @S@.ledger_connections c
         WHERE c.status <> 'removed' AND c.scope_id = public.ae_project_scope('@S@', p_project)
           AND (c.id = (SELECT s.connection_id FROM @S@.project_ledger_settings s WHERE s.project_id = p_project) OR c.is_default)
         ORDER BY COALESCE(c.id = (SELECT s.connection_id FROM @S@.project_ledger_settings s WHERE s.project_id = p_project), FALSE) DESC
         LIMIT 1;
      $b$;$t$, s);

    -- What the mapping still lacks (A3): every tax code of the scope plus "no tax code", every line type, and the
    -- two journal accounts when the scope has an internal client. Files never need it to send, only to fill codes.
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_mapping_missing(p_connection UUID)
      RETURNS JSONB
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
        WITH c AS (SELECT * FROM @S@.ledger_connections WHERE id = p_connection),
        need AS (
          SELECT 'tax_code' AS kind, t.id::TEXT AS nidus_key, 'Tax code ' || t.code || ' — ' || t.label AS label, 1 AS ord, lower(t.code) AS sort
            FROM @S@.tax_codes t, c WHERE t.@SC@ = c.scope_id
          UNION ALL SELECT 'tax_code', 'none', 'Lines without a tax code', 2, ''
          UNION ALL SELECT 'line_type', v.k, v.l, 3, v.o
            FROM (VALUES ('time', 'Time lines', '1'), ('expense', 'Expense lines', '2'), ('schedule', 'Fixed fee and milestone lines', '3'),
                         ('manual', 'Manual lines', '4')) v(k, l, o)
          UNION ALL SELECT k.kind, 'journal', k.label, 4, k.kind
            FROM (VALUES ('journal_debit', 'Internal recharges — account to debit'), ('journal_credit', 'Internal recharges — account to credit')) k(kind, label), c
           WHERE EXISTS (SELECT 1 FROM @S@.clients cl WHERE cl.@SC@ = c.scope_id AND cl.kind = 'internal' AND NOT COALESCE(cl.is_deleted, FALSE)))
        SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', n.kind, 'key', n.nidus_key, 'label', n.label) ORDER BY n.ord, n.sort), '[]'::jsonb)
          FROM need n
         WHERE NOT EXISTS (SELECT 1 FROM @S@.ledger_mappings m WHERE m.connection_id = p_connection AND m.kind = n.kind AND m.nidus_key = n.nidus_key);
      $b$;$t$, s);

    -- Hand a waiting record to its ledger: the practice ledger at once (Simulator), else the background job.
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_dispatch(p_record UUID)
      RETURNS VOID
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_provider TEXT;
        v_attempts INTEGER;
      BEGIN
        SELECT c.provider, r.attempts INTO v_provider, v_attempts
          FROM @S@.accounting_records r JOIN @S@.ledger_connections c ON c.id = r.connection_id
         WHERE r.id = p_record AND r.status = 'waiting';
        IF v_provider IS NULL THEN RETURN; END IF;
        IF v_provider = 'practice' THEN
          PERFORM sim.ae_practice_deliver(p_record);
        ELSE
          PERFORM public.enqueue_background_job('accounting.send', jsonb_build_object('schema', '@S@', 'record_id', p_record),
                                                NULL, 'ae-send:' || p_record::TEXT || ':' || extract(epoch FROM clock_timestamp())::BIGINT::TEXT,
                                                public.ae_scope_account('@S@', (SELECT scope_id FROM @S@.accounting_records WHERE id = p_record)));
        END IF;
      END;
      $b$;$t$, s);

    -- Queue an issued invoice or a new credit note for its ledger (A4, A6a). Nothing when the project's ledger is
    -- the file export or none; a credit note only follows an invoice that was sent to a ledger.
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_queue(p_kind TEXT, p_id UUID)
      RETURNS VOID
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_inv      @S@.client_invoices;
        v_cn       @S@.client_credit_notes;
        v_conn     @S@.ledger_connections;
        v_prev     @S@.accounting_records;
        v_scope    UUID;
        v_internal BOOLEAN;
        v_kind     TEXT;
        v_missing  JSONB;
        v_rec      UUID;
        v_rate     NUMERIC;
        v_net      NUMERIC;
        v_tax      NUMERIC;
        v_ref      TEXT;
      BEGIN
        IF p_kind = 'invoice' THEN
          v_inv := (SELECT i FROM @S@.client_invoices i WHERE i.id = p_id);
        ELSE
          v_cn := (SELECT c FROM @S@.client_credit_notes c WHERE c.id = p_id);
          IF v_cn.id IS NULL THEN RETURN; END IF;
          v_inv := (SELECT i FROM @S@.client_invoices i WHERE i.id = v_cn.invoice_id);
        END IF;
        IF v_inv.id IS NULL THEN RETURN; END IF;
        v_scope := public.ae_project_scope('@S@', v_inv.project_id);
        IF NOT public.ae_on('@S@', v_scope, auth.uid()) THEN RETURN; END IF;
        IF '@S@' = 'sim' THEN PERFORM sim.ae_ensure_practice(v_scope); END IF;
        v_internal := EXISTS (SELECT 1 FROM @S@.clients c WHERE c.id = v_inv.client_id AND c.kind = 'internal');
        v_rate := COALESCE(NULLIF(v_inv.exchange_rate, 0), 1);

        IF p_kind = 'invoice' THEN
          v_conn := @S@.ae_project_connection(v_inv.project_id);
          v_kind := CASE WHEN v_internal THEN 'journal' ELSE 'invoice' END;
          v_net := v_inv.net_amount; v_tax := CASE WHEN v_internal THEN 0 ELSE v_inv.tax_amount END;
          v_ref := v_inv.invoice_reference;
        ELSE
          v_prev := (SELECT r FROM @S@.accounting_records r WHERE r.source_kind = 'invoice' AND r.source_id = v_inv.id
                      ORDER BY r.queued_at DESC LIMIT 1);
          IF v_prev.id IS NULL THEN RETURN; END IF;
          v_conn := (SELECT c FROM @S@.ledger_connections c WHERE c.id = v_prev.connection_id);
          v_kind := CASE WHEN v_prev.record_kind = 'journal' THEN 'journal' ELSE 'credit_note' END;
          v_net := v_cn.net_amount; v_tax := CASE WHEN v_internal THEN 0 ELSE v_cn.tax_amount END;
          v_ref := v_cn.credit_note_reference;
        END IF;
        IF v_conn.id IS NULL OR v_conn.provider = 'file' OR v_conn.status IN ('removed', 'pending') THEN RETURN; END IF;

        v_missing := @S@.ae_mapping_missing(v_conn.id);
        INSERT INTO @S@.accounting_records (scope_id, connection_id, source_kind, source_id, record_kind, record_reference,
                                            project_id, client_id, invoice_id, status, failure_code, failure_message, failure_detail,
                                            org_currency, net_org, tax_org, gross_org)
        VALUES (v_scope, v_conn.id, p_kind, p_id, v_kind, v_ref, v_inv.project_id, v_inv.client_id, v_inv.id,
                CASE WHEN jsonb_array_length(v_missing) > 0 THEN 'failed' ELSE 'waiting' END,
                CASE WHEN jsonb_array_length(v_missing) > 0 THEN 'mapping_incomplete' END,
                CASE WHEN jsonb_array_length(v_missing) > 0 THEN public.ae_failure_text('mapping_incomplete') END,
                CASE WHEN jsonb_array_length(v_missing) > 0 THEN jsonb_build_object('missing', v_missing) END,
                public.ae_org_currency('@S@', v_scope),
                round(v_net * v_rate, 2), round(v_tax * v_rate, 2), round(v_net * v_rate, 2) + round(v_tax * v_rate, 2))
        ON CONFLICT (connection_id, source_kind, source_id) DO NOTHING
        RETURNING id INTO v_rec;
        IF v_rec IS NULL THEN RETURN; END IF;
        IF jsonb_array_length(v_missing) > 0 THEN
          PERFORM public.ae_notify('@S@', v_scope, 'accounting_record_failed',
                                   jsonb_build_object('reference', COALESCE(NULLIF(v_ref, ''), 'A record'), 'reason', public.ae_failure_text('mapping_incomplete')),
                                   'records');
        ELSE
          PERFORM @S@.ae_dispatch(v_rec);
        END IF;
      END;
      $b$;$t$, s);

    -- Triggers: issue → queue (A4); a credit note at the end of its transaction, when its lines are counted.
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_trg_invoice_issued()
      RETURNS TRIGGER
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      BEGIN
        IF NEW.status = 'issued' AND OLD.status IS DISTINCT FROM NEW.status AND OLD.status NOT IN ('issued', 'part_paid', 'paid') THEN
          -- Accounting never stops an invoice being issued: an unexpected error is logged, and the file export
          -- still includes the invoice.
          BEGIN
            PERFORM @S@.ae_queue('invoice', NEW.id);
          EXCEPTION WHEN OTHERS THEN
            RAISE WARNING 'accounting export: invoice % not queued: %', NEW.id, SQLERRM;
          END;
        END IF;
        RETURN NULL;
      END;
      $b$;$t$, s);

    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_trg_credit_note()
      RETURNS TRIGGER
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      BEGIN
        BEGIN
          PERFORM @S@.ae_queue('credit_note', NEW.id);
        EXCEPTION WHEN OTHERS THEN
          RAISE WARNING 'accounting export: credit note % not queued: %', NEW.id, SQLERRM;
        END;
        RETURN NULL;
      END;
      $b$;$t$, s);

    -- A8: an invoice sent to a ledger takes payments only from that ledger.
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_trg_payment_guard()
      RETURNS TRIGGER
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      BEGIN
        IF current_setting('nidus.ae_apply', TRUE) = 'on' THEN
          RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
        END IF;
        -- Deletes that cascade from a parent (invoice, project, organisation deletion) or come from the service role
        -- (support / clean-up) are not a person changing ledger data.
        IF TG_OP = 'DELETE' AND (pg_trigger_depth() > 1
             OR COALESCE(NULLIF(current_setting('request.jwt.claims', TRUE), ''), '{}')::jsonb ->> 'role' = 'service_role') THEN
          RETURN OLD;
        END IF;
        IF TG_OP = 'INSERT' THEN
          IF NEW.source = 'ledger' THEN
            RAISE EXCEPTION 'BILLING_LEDGER: Payments from the ledger are added by the ledger read only.';
          END IF;
          IF EXISTS (SELECT 1 FROM @S@.accounting_records r JOIN @S@.ledger_connections c ON c.id = r.connection_id
                      WHERE r.invoice_id = NEW.invoice_id AND r.source_kind = 'invoice' AND r.record_kind = 'invoice'
                        AND r.status = 'sent' AND c.status <> 'removed') THEN
            RAISE EXCEPTION 'BILLING_LEDGER: This invoice was sent to the ledger, so its payments come from the ledger. Record the payment there.';
          END IF;
          RETURN NEW;
        END IF;
        IF OLD.source = 'ledger' THEN
          RAISE EXCEPTION 'BILLING_LEDGER: This payment comes from the ledger. Change it there.';
        END IF;
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
      END;
      $b$;$t$, s);

    -- A7: actual costs read from the ledger are changed only by the ledger read.
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_trg_actual_guard()
      RETURNS TRIGGER
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      BEGIN
        IF current_setting('nidus.ae_apply', TRUE) = 'on' THEN
          RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
        END IF;
        -- Deletes that cascade from a parent (invoice, project, organisation deletion) or come from the service role
        -- (support / clean-up) are not a person changing ledger data.
        IF TG_OP = 'DELETE' AND (pg_trigger_depth() > 1
             OR COALESCE(NULLIF(current_setting('request.jwt.claims', TRUE), ''), '{}')::jsonb ->> 'role' = 'service_role') THEN
          RETURN OLD;
        END IF;
        IF TG_OP = 'INSERT' AND NEW.source = 'ledger' THEN
          RAISE EXCEPTION 'COST_LEDGER: Actual costs from the ledger are added by the ledger read only.';
        END IF;
        IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.source = 'ledger' THEN
          RAISE EXCEPTION 'COST_LEDGER: This actual cost comes from the ledger. Change it in the ledger; Nidus updates it on the next read.';
        END IF;
        IF TG_OP = 'UPDATE' AND NEW.source = 'ledger' THEN
          RAISE EXCEPTION 'COST_LEDGER: Actual costs from the ledger are added by the ledger read only.';
        END IF;
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
      END;
      $b$;$t$, s);

    -- ── Accounting page ─────────────────────────────────────────────────────
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_overview()
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate  JSONB := public.ae_gate('@S@');
        v_scope UUID;
        v_set   public.accounting_settings;
        v_sys   public.accounting_settings;
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        v_scope := (v_gate ->> 'scope')::UUID;
        IF '@S@' = 'sim' THEN PERFORM sim.ae_ensure_practice(v_scope); END IF;
        v_set := public.ae_settings(public.ae_scope_account('@S@', v_scope));
        v_sys := public.ae_settings(NULL);
        RETURN jsonb_build_object('ok', TRUE,
          'app', CASE WHEN '@S@' = 'sim' THEN 'simulator' ELSE 'platform' END,
          'providers', CASE WHEN '@S@' = 'sim' THEN '["practice"]'::jsonb ELSE '["xero", "sage_bca", "file"]'::jsonb END,
          'org_currency', public.ae_org_currency('@S@', v_scope),
          'settings', jsonb_build_object('payment_read_hours', v_set.payment_read_hours, 'spend_read_hour', v_set.spend_read_hour,
                                         'max_retries', v_set.max_retries, 'own', v_set.account_id IS NOT NULL,
                                         'system_payment_read_hours', v_sys.payment_read_hours, 'system_spend_read_hour', v_sys.spend_read_hour,
                                         'can_edit', '@S@' = 'public'),
          'counts', (SELECT jsonb_build_object(
                        'waiting', count(*) FILTER (WHERE r.status = 'waiting'),
                        'sent', count(*) FILTER (WHERE r.status = 'sent'),
                        'failed', count(*) FILTER (WHERE r.status = 'failed'))
                       FROM @S@.accounting_records r WHERE r.scope_id = v_scope),
          'connections', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                     'id', c.id, 'reference', c.connection_reference, 'name', c.name, 'provider', c.provider, 'status', c.status,
                     'is_default', c.is_default, 'ledger_org_name', c.ledger_org_name, 'base_currency', c.base_currency,
                     'last_payment_read_at', c.last_payment_read_at, 'last_spend_read_at', c.last_spend_read_at,
                     'last_lists_at', c.last_lists_at, 'last_error', c.last_error, 'created_at', c.created_at,
                     'missing', jsonb_array_length(@S@.ae_mapping_missing(c.id)),
                     'failed', (SELECT count(*) FROM @S@.accounting_records r WHERE r.connection_id = c.id AND r.status = 'failed'),
                     'projects', (SELECT count(*) FROM @S@.project_ledger_settings p WHERE p.connection_id = c.id))
                   ORDER BY lower(c.name), c.created_at)
              FROM @S@.ledger_connections c WHERE c.scope_id = v_scope AND c.status <> 'removed'), '[]'::jsonb));
      END;
      $b$;$t$, s);

    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_records(p_status TEXT DEFAULT NULL)
      RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate  JSONB := public.ae_gate('@S@');
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        RETURN jsonb_build_object('ok', TRUE, 'records', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
                   'id', r.id, 'source_kind', r.source_kind, 'source_id', r.source_id, 'record_kind', r.record_kind,
                   'reference', r.record_reference, 'status', r.status, 'attempts', r.attempts,
                   'failure_code', r.failure_code, 'failure_message', r.failure_message, 'failure_detail', r.failure_detail,
                   'ledger_number', r.ledger_document_number, 'org_currency', r.org_currency,
                   'net_org', r.net_org, 'tax_org', r.tax_org, 'gross_org', r.gross_org,
                   'queued_at', r.queued_at, 'sent_at', r.sent_at, 'updated_at', r.updated_at,
                   'invoice_id', r.invoice_id, 'client_id', r.client_id,
                   'client', (SELECT c.name FROM @S@.clients c WHERE c.id = r.client_id),
                   'project_code', public.ma_project_code('@S@', r.project_id),
                   'connection', (SELECT c.name FROM @S@.ledger_connections c WHERE c.id = r.connection_id))
                 ORDER BY r.queued_at DESC)
            FROM @S@.accounting_records r
           WHERE r.scope_id = (v_gate ->> 'scope')::UUID
             AND (p_status IS NULL OR p_status = '' OR r.status = p_status)), '[]'::jsonb));
      END;
      $b$;$t$, s);

    -- Send a failed record again (story 16).
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_record_retry(p_record UUID)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate    JSONB := public.ae_gate('@S@');
        v_rec     @S@.accounting_records;
        v_conn    @S@.ledger_connections;
        v_missing JSONB;
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        v_rec := (SELECT r FROM @S@.accounting_records r WHERE r.id = p_record AND r.scope_id = (v_gate ->> 'scope')::UUID FOR UPDATE);
        IF v_rec.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        IF v_rec.status <> 'failed' THEN RETURN public.pe_fail('not_failed'); END IF;
        v_conn := (SELECT c FROM @S@.ledger_connections c WHERE c.id = v_rec.connection_id);
        IF v_conn.status = 'removed' THEN RETURN public.pe_fail('connection_removed'); END IF;
        IF v_conn.status IN ('needs_reconnect', 'pending') THEN RETURN public.pe_fail('connection_needs_reconnect'); END IF;
        v_missing := @S@.ae_mapping_missing(v_conn.id);
        IF jsonb_array_length(v_missing) > 0 THEN
          RETURN public.pe_fail('mapping_incomplete', jsonb_build_object('missing', v_missing));
        END IF;
        UPDATE @S@.accounting_records
           SET status = 'waiting', attempts = 0, failure_code = NULL, failure_message = NULL, failure_detail = NULL, updated_at = NOW()
         WHERE id = v_rec.id;
        PERFORM @S@.ae_dispatch(v_rec.id);
        RETURN jsonb_build_object('ok', TRUE, 'id', v_rec.id,
                                  'status', (SELECT r.status FROM @S@.accounting_records r WHERE r.id = v_rec.id));
      END;
      $b$;$t$, s);

    -- Remove a connection (story 3): stops sending and reading, keeps the history.
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_connection_remove(p_connection UUID)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate JSONB := public.ae_gate('@S@');
        v_conn @S@.ledger_connections;
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        v_conn := (SELECT c FROM @S@.ledger_connections c WHERE c.id = p_connection AND c.scope_id = (v_gate ->> 'scope')::UUID AND c.status <> 'removed');
        IF v_conn.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        IF v_conn.provider = 'practice' THEN RETURN public.pe_fail('practice_fixed'); END IF;
        UPDATE @S@.ledger_connections SET status = 'removed', is_default = FALSE, removed_at = NOW(), updated_at = NOW(),
                                          updated_by = public.ma_me()
         WHERE id = v_conn.id;
        IF '@S@' = 'public' THEN DELETE FROM public.ledger_connection_tokens WHERE connection_id = v_conn.id; END IF;
        UPDATE @S@.accounting_records SET status = 'failed', failure_code = 'connection_removed',
                                          failure_message = public.ae_failure_text('connection_removed'), updated_at = NOW()
         WHERE connection_id = v_conn.id AND status = 'waiting';
        RETURN jsonb_build_object('ok', TRUE, 'id', v_conn.id, 'reference', v_conn.connection_reference);
      END;
      $b$;$t$, s);

    -- ── Mapping (A3) ────────────────────────────────────────────────────────
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_mapping_get(p_connection UUID)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate JSONB := public.ae_gate('@S@');
        v_conn @S@.ledger_connections;
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        v_conn := (SELECT c FROM @S@.ledger_connections c WHERE c.id = p_connection AND c.scope_id = (v_gate ->> 'scope')::UUID AND c.status <> 'removed');
        IF v_conn.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        RETURN jsonb_build_object('ok', TRUE,
          'connection', jsonb_build_object('id', v_conn.id, 'name', v_conn.name, 'provider', v_conn.provider, 'status', v_conn.status,
                                           'reference', v_conn.connection_reference, 'last_lists_at', v_conn.last_lists_at),
          'tax_codes', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'label', t.label, 'rate', t.rate_percent, 'kind', t.kind)
                                                  ORDER BY lower(t.code), t.created_at)
                                   FROM @S@.tax_codes t WHERE t.@SC@ = v_conn.scope_id), '[]'::jsonb),
          'has_internal', EXISTS (SELECT 1 FROM @S@.clients cl WHERE cl.@SC@ = v_conn.scope_id AND cl.kind = 'internal' AND NOT COALESCE(cl.is_deleted, FALSE)),
          'mappings', COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', m.kind, 'key', m.nidus_key, 'code', m.ledger_code,
                                                                    'updated_at', m.updated_at) ORDER BY m.kind, m.nidus_key)
                                  FROM @S@.ledger_mappings m WHERE m.connection_id = v_conn.id), '[]'::jsonb),
          'lists', COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', l.list_kind, 'code', l.code, 'name', l.name) ORDER BY l.list_kind, lower(l.name), l.code)
                               FROM @S@.ledger_lists l WHERE l.connection_id = v_conn.id), '[]'::jsonb),
          'missing', @S@.ae_mapping_missing(v_conn.id));
      END;
      $b$;$t$, s);

    -- p_items: [{ kind, key, code }]; an empty code clears that row. Codes must be on the ledger's list when the
    -- ledger has lists; the file export takes typed codes (A9).
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_mapping_save(p_connection UUID, p_items JSONB)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate   JSONB := public.ae_gate('@S@');
        v_conn   @S@.ledger_connections;
        v_item   JSONB;
        v_kind   TEXT;
        v_key    TEXT;
        v_code   TEXT;
        v_lists  BOOLEAN;
        v_saved  INTEGER := 0;
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        v_conn := (SELECT c FROM @S@.ledger_connections c WHERE c.id = p_connection AND c.scope_id = (v_gate ->> 'scope')::UUID AND c.status <> 'removed');
        IF v_conn.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        IF jsonb_typeof(p_items) <> 'array' THEN RETURN public.pe_fail('value_invalid'); END IF;
        FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
          v_kind := v_item ->> 'kind';
          v_key := btrim(COALESCE(v_item ->> 'key', ''));
          v_code := btrim(COALESCE(v_item ->> 'code', ''));
          IF v_kind NOT IN ('tax_code', 'line_type', 'journal_debit', 'journal_credit') OR v_key = '' THEN
            RETURN public.pe_fail('value_invalid');
          END IF;
          IF v_kind = 'tax_code' AND v_key <> 'none'
             AND NOT EXISTS (SELECT 1 FROM @S@.tax_codes t WHERE t.id::TEXT = v_key AND t.@SC@ = v_conn.scope_id) THEN
            RETURN public.pe_fail('tax_code_unknown');
          END IF;
          IF v_kind = 'line_type' AND v_key NOT IN ('time', 'expense', 'schedule', 'manual') THEN RETURN public.pe_fail('value_invalid'); END IF;
          IF v_kind IN ('journal_debit', 'journal_credit') AND v_key <> 'journal' THEN RETURN public.pe_fail('value_invalid'); END IF;
          IF char_length(v_code) > 120 THEN RETURN public.pe_fail('code_too_long'); END IF;
          IF v_code = '' THEN
            DELETE FROM @S@.ledger_mappings WHERE connection_id = v_conn.id AND kind = v_kind AND nidus_key = v_key;
            CONTINUE;
          END IF;
          v_lists := EXISTS (SELECT 1 FROM @S@.ledger_lists l WHERE l.connection_id = v_conn.id
                              AND l.list_kind = CASE WHEN v_kind = 'tax_code' THEN 'tax_rate' ELSE 'account' END);
          IF v_lists AND NOT EXISTS (SELECT 1 FROM @S@.ledger_lists l WHERE l.connection_id = v_conn.id AND l.code = v_code
                                       AND l.list_kind = CASE WHEN v_kind = 'tax_code' THEN 'tax_rate' ELSE 'account' END) THEN
            RETURN public.pe_fail('code_not_in_ledger', jsonb_build_object('code', v_code));
          END IF;
          INSERT INTO @S@.ledger_mappings (connection_id, kind, nidus_key, ledger_code, updated_by, updated_at)
          VALUES (v_conn.id, v_kind, v_key, v_code, public.ma_me(), NOW())
          ON CONFLICT (connection_id, kind, nidus_key) DO UPDATE SET ledger_code = EXCLUDED.ledger_code, updated_by = EXCLUDED.updated_by, updated_at = NOW();
          v_saved := v_saved + 1;
        END LOOP;
        RETURN jsonb_build_object('ok', TRUE, 'id', v_conn.id, 'reference', v_conn.connection_reference, 'saved', v_saved,
                                  'missing', @S@.ae_mapping_missing(v_conn.id));
      END;
      $b$;$t$, s);

    -- ── Project ledger section (A3, A6a) ────────────────────────────────────
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_project_ledger_get(p_project UUID)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_scope UUID;
        v_set   @S@.project_ledger_settings;
        v_eff   @S@.ledger_connections;
      BEGIN
        IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
        IF NOT public.ae_can_see_project('@S@', p_project) THEN RETURN public.pe_fail('not_found'); END IF;
        v_scope := public.ae_project_scope('@S@', p_project);
        IF NOT public.ae_on('@S@', v_scope, auth.uid()) THEN RETURN public.pe_fail('module_off'); END IF;
        IF '@S@' = 'sim' THEN PERFORM sim.ae_ensure_practice(v_scope); END IF;
        v_set := (SELECT x FROM @S@.project_ledger_settings x WHERE x.project_id = p_project);
        v_eff := @S@.ae_project_connection(p_project);
        RETURN jsonb_build_object('ok', TRUE,
          'can_edit', public.ae_can_edit_project('@S@', p_project),
          'connection_id', v_set.connection_id, 'tracking_code', v_set.tracking_code,
          'revenue_account_override', v_set.revenue_account_override, 'updated_at', v_set.updated_at,
          'effective', CASE WHEN v_eff.id IS NOT NULL THEN jsonb_build_object('id', v_eff.id, 'name', v_eff.name, 'provider', v_eff.provider,
                                                                              'status', v_eff.status, 'is_default', v_eff.is_default) END,
          'connections', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'provider', c.provider,
                                                                       'is_default', c.is_default, 'status', c.status) ORDER BY lower(c.name), c.created_at)
                                     FROM @S@.ledger_connections c WHERE c.scope_id = v_scope AND c.status <> 'removed'), '[]'::jsonb),
          'tracking', COALESCE((SELECT jsonb_agg(jsonb_build_object('connection_id', l.connection_id, 'code', l.code, 'name', l.name)
                                                 ORDER BY lower(l.name), l.code)
                                  FROM @S@.ledger_lists l JOIN @S@.ledger_connections c ON c.id = l.connection_id
                                 WHERE c.scope_id = v_scope AND c.status <> 'removed' AND l.list_kind = 'tracking'), '[]'::jsonb),
          'accounts', COALESCE((SELECT jsonb_agg(jsonb_build_object('connection_id', l.connection_id, 'code', l.code, 'name', l.name)
                                                 ORDER BY lower(l.name), l.code)
                                  FROM @S@.ledger_lists l JOIN @S@.ledger_connections c ON c.id = l.connection_id
                                 WHERE c.scope_id = v_scope AND c.status <> 'removed' AND l.list_kind = 'account'), '[]'::jsonb),
          'waiting', (SELECT count(*) FROM @S@.accounting_records r WHERE r.project_id = p_project AND r.status IN ('waiting', 'failed')));
      END;
      $b$;$t$, s);

    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_project_ledger_save(p_project UUID, p_connection UUID, p_tracking TEXT, p_override TEXT)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_scope    UUID;
        v_tracking TEXT := NULLIF(btrim(COALESCE(p_tracking, '')), '');
        v_override TEXT := NULLIF(btrim(COALESCE(p_override, '')), '');
      BEGIN
        IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
        IF NOT public.ae_can_see_project('@S@', p_project) THEN RETURN public.pe_fail('not_found'); END IF;
        v_scope := public.ae_project_scope('@S@', p_project);
        IF NOT public.ae_on('@S@', v_scope, auth.uid()) THEN RETURN public.pe_fail('module_off'); END IF;
        IF NOT public.ae_can_edit_project('@S@', p_project) THEN RETURN public.pe_fail('not_allowed_project'); END IF;
        IF p_connection IS NOT NULL AND NOT EXISTS (SELECT 1 FROM @S@.ledger_connections c WHERE c.id = p_connection AND c.scope_id = v_scope AND c.status <> 'removed') THEN
          RETURN public.pe_fail('connection_unknown');
        END IF;
        IF char_length(COALESCE(v_tracking, '')) > 200 THEN RETURN public.pe_fail('tracking_too_long'); END IF;
        IF char_length(COALESCE(v_override, '')) > 120 THEN RETURN public.pe_fail('code_too_long'); END IF;
        INSERT INTO @S@.project_ledger_settings (project_id, connection_id, tracking_code, revenue_account_override, updated_by, updated_at)
        VALUES (p_project, p_connection, v_tracking, v_override, public.ma_me(), NOW())
        ON CONFLICT (project_id) DO UPDATE SET connection_id = EXCLUDED.connection_id, tracking_code = EXCLUDED.tracking_code,
                                               revenue_account_override = EXCLUDED.revenue_account_override,
                                               updated_by = EXCLUDED.updated_by, updated_at = NOW();
        RETURN jsonb_build_object('ok', TRUE, 'project_id', p_project, 'reference', public.ma_project_code('@S@', p_project));
      END;
      $b$;$t$, s);

    -- ── Client ledger contact (A5) ──────────────────────────────────────────
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_client_ledger_get(p_client UUID)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate  JSONB := public.ae_gate('@S@');
        v_scope UUID;
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        v_scope := (v_gate ->> 'scope')::UUID;
        IF NOT EXISTS (SELECT 1 FROM @S@.clients c WHERE c.id = p_client AND c.@SC@ = v_scope) THEN RETURN public.pe_fail('not_found'); END IF;
        RETURN jsonb_build_object('ok', TRUE,
          'links', COALESCE((SELECT jsonb_agg(jsonb_build_object('connection_id', l.connection_id, 'connection', c.name, 'provider', c.provider,
                                                                 'contact_id', l.ledger_contact_id, 'contact_name', l.ledger_contact_name,
                                                                 'linked_at', l.linked_at) ORDER BY lower(c.name))
                               FROM @S@.client_ledger_links l JOIN @S@.ledger_connections c ON c.id = l.connection_id
                              WHERE l.client_id = p_client AND c.status <> 'removed'), '[]'::jsonb),
          'choices', COALESCE((SELECT jsonb_agg(jsonb_build_object('record_id', r.id, 'reference', r.record_reference, 'connection_id', r.connection_id,
                                                                   'connection', c.name, 'candidates', COALESCE(r.failure_detail -> 'candidates', '[]'::jsonb))
                                                ORDER BY r.queued_at)
                                 FROM @S@.accounting_records r JOIN @S@.ledger_connections c ON c.id = r.connection_id
                                WHERE r.client_id = p_client AND r.status = 'failed' AND r.failure_code = 'contact_choice_needed'), '[]'::jsonb));
      END;
      $b$;$t$, s);

    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_client_ledger_link(p_client UUID, p_connection UUID, p_contact_id TEXT, p_contact_name TEXT)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate  JSONB := public.ae_gate('@S@');
        v_scope UUID;
        v_rec   UUID;
        v_n     INTEGER := 0;
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        v_scope := (v_gate ->> 'scope')::UUID;
        IF NOT EXISTS (SELECT 1 FROM @S@.clients c WHERE c.id = p_client AND c.@SC@ = v_scope) THEN RETURN public.pe_fail('not_found'); END IF;
        IF NOT EXISTS (SELECT 1 FROM @S@.ledger_connections c WHERE c.id = p_connection AND c.scope_id = v_scope AND c.status <> 'removed') THEN
          RETURN public.pe_fail('connection_unknown');
        END IF;
        IF NULLIF(btrim(COALESCE(p_contact_id, '')), '') IS NULL THEN RETURN public.pe_fail('contact_required'); END IF;
        INSERT INTO @S@.client_ledger_links (client_id, connection_id, ledger_contact_id, ledger_contact_name, linked_by, linked_at)
        VALUES (p_client, p_connection, btrim(p_contact_id), left(NULLIF(btrim(COALESCE(p_contact_name, '')), ''), 200), public.ma_me(), NOW())
        ON CONFLICT (client_id, connection_id) DO UPDATE SET ledger_contact_id = EXCLUDED.ledger_contact_id,
                                                             ledger_contact_name = EXCLUDED.ledger_contact_name,
                                                             linked_by = EXCLUDED.linked_by, linked_at = NOW();
        -- Records that waited for this choice go again.
        FOR v_rec IN SELECT r.id FROM @S@.accounting_records r
                      WHERE r.client_id = p_client AND r.connection_id = p_connection AND r.status = 'failed'
                        AND r.failure_code = 'contact_choice_needed' LOOP
          UPDATE @S@.accounting_records SET status = 'waiting', attempts = 0, failure_code = NULL, failure_message = NULL,
                                            failure_detail = NULL, updated_at = NOW() WHERE id = v_rec;
          PERFORM @S@.ae_dispatch(v_rec);
          v_n := v_n + 1;
        END LOOP;
        RETURN jsonb_build_object('ok', TRUE, 'requeued', v_n,
                                  'reference', (SELECT c.client_reference FROM @S@.clients c WHERE c.id = p_client));
      END;
      $b$;$t$, s);

    -- ── Invoice ledger status (story 15, A8) — anyone on the project ─────────
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_invoice_ledger(p_invoice UUID)
      RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_inv @S@.client_invoices;
        v_rec @S@.accounting_records;
      BEGIN
        IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
        v_inv := (SELECT i FROM @S@.client_invoices i WHERE i.id = p_invoice);
        IF v_inv.id IS NULL OR NOT public.ae_can_see_project('@S@', v_inv.project_id) THEN RETURN public.pe_fail('not_found'); END IF;
        IF NOT public.ae_on('@S@', public.ae_project_scope('@S@', v_inv.project_id), auth.uid()) THEN RETURN public.pe_fail('module_off'); END IF;
        v_rec := (SELECT r FROM @S@.accounting_records r WHERE r.source_kind = 'invoice' AND r.source_id = p_invoice
                   ORDER BY r.queued_at DESC LIMIT 1);
        RETURN jsonb_build_object('ok', TRUE,
          'record', CASE WHEN v_rec.id IS NOT NULL THEN jsonb_build_object(
                      'id', v_rec.id, 'status', v_rec.status, 'record_kind', v_rec.record_kind, 'failure_message', v_rec.failure_message,
                      'ledger_number', v_rec.ledger_document_number, 'sent_at', v_rec.sent_at, 'queued_at', v_rec.queued_at,
                      'connection', (SELECT c.name FROM @S@.ledger_connections c WHERE c.id = v_rec.connection_id)) END,
          'payments_from_ledger', v_rec.id IS NOT NULL AND v_rec.status = 'sent' AND v_rec.record_kind = 'invoice'
                                  AND EXISTS (SELECT 1 FROM @S@.ledger_connections c WHERE c.id = v_rec.connection_id AND c.status <> 'removed'),
          'credit_notes', COALESCE((SELECT jsonb_agg(jsonb_build_object('reference', r.record_reference, 'status', r.status,
                                                                        'ledger_number', r.ledger_document_number) ORDER BY r.queued_at)
                                      FROM @S@.accounting_records r WHERE r.invoice_id = p_invoice AND r.source_kind = 'credit_note'), '[]'::jsonb));
      END;
      $b$;$t$, s);

    -- ── Refresh now (story 23) ──────────────────────────────────────────────
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_refresh_connection(p_connection UUID)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_conn @S@.ledger_connections;
      BEGIN
        v_conn := (SELECT c FROM @S@.ledger_connections c WHERE c.id = p_connection);
        IF v_conn.id IS NULL OR v_conn.status = 'removed' THEN RETURN public.pe_fail('not_found'); END IF;
        IF v_conn.provider = 'file' THEN RETURN public.pe_fail('file_no_reads'); END IF;
        IF v_conn.status <> 'connected' THEN RETURN public.pe_fail('connection_needs_reconnect'); END IF;
        IF v_conn.provider = 'practice' THEN
          RETURN sim.ae_practice_read(v_conn.id) || jsonb_build_object('done', TRUE);
        END IF;
        PERFORM public.enqueue_background_job('accounting.refresh', jsonb_build_object('schema', '@S@', 'connection_id', v_conn.id),
                                              NULL, 'ae-refresh:' || v_conn.id::TEXT || ':' || to_char(NOW(), 'YYYYMMDDHH24MI'),
                                              public.ae_scope_account('@S@', v_conn.scope_id));
        RETURN jsonb_build_object('ok', TRUE, 'queued', TRUE);
      END;
      $b$;$t$, s);

    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_refresh_now(p_connection UUID)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate JSONB := public.ae_gate('@S@');
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        IF NOT EXISTS (SELECT 1 FROM @S@.ledger_connections c WHERE c.id = p_connection AND c.scope_id = (v_gate ->> 'scope')::UUID) THEN
          RETURN public.pe_fail('not_found');
        END IF;
        RETURN @S@.ae_refresh_connection(p_connection);
      END;
      $b$;$t$, s);

    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_project_refresh(p_project UUID)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_conn @S@.ledger_connections;
      BEGIN
        IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
        IF NOT public.ae_can_see_project('@S@', p_project) THEN RETURN public.pe_fail('not_found'); END IF;
        IF NOT public.ae_on('@S@', public.ae_project_scope('@S@', p_project), auth.uid()) THEN RETURN public.pe_fail('module_off'); END IF;
        v_conn := @S@.ae_project_connection(p_project);
        IF v_conn.id IS NULL THEN RETURN public.pe_fail('no_ledger'); END IF;
        RETURN @S@.ae_refresh_connection(v_conn.id);
      END;
      $b$;$t$, s);

    -- ── Actual costs page (A7, story 22) ────────────────────────────────────
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_project_actuals_info(p_project UUID)
      RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_conn @S@.ledger_connections;
        v_set  @S@.project_ledger_settings;
      BEGIN
        IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
        IF NOT public.ae_can_see_project('@S@', p_project) THEN RETURN public.pe_fail('not_found'); END IF;
        IF NOT public.ae_on('@S@', public.ae_project_scope('@S@', p_project), auth.uid()) THEN RETURN public.pe_fail('module_off'); END IF;
        v_conn := @S@.ae_project_connection(p_project);
        v_set := (SELECT x FROM @S@.project_ledger_settings x WHERE x.project_id = p_project);
        RETURN jsonb_build_object('ok', TRUE,
          'connected', v_conn.id IS NOT NULL AND v_conn.provider <> 'file' AND v_set.tracking_code IS NOT NULL,
          'connection', v_conn.name, 'provider', v_conn.provider, 'tracking_code', v_set.tracking_code,
          'last_read_at', v_conn.last_spend_read_at, 'status', v_conn.status,
          'ledger_rows', (SELECT count(*) FROM @S@.cost_actuals a WHERE a.project_id = p_project AND a.source = 'ledger' AND NOT COALESCE(a.is_deleted, FALSE)),
          'overlap_months', COALESCE((
            SELECT jsonb_agg(m ORDER BY m) FROM (
              SELECT to_char(a.transaction_date, 'YYYY-MM') AS m
                FROM @S@.cost_actuals a
               WHERE a.project_id = p_project AND a.transaction_type = 'actual' AND NOT COALESCE(a.is_deleted, FALSE)
               GROUP BY 1
              HAVING bool_or(a.source = 'ledger') AND bool_or(a.source = 'manual')) x), '[]'::jsonb));
      END;
      $b$;$t$, s);

    -- ── File export (A9) ────────────────────────────────────────────────────
    -- Rows for a scope: one per invoice / credit-note line (internal clients: a debit and a credit row per line).
    -- p_batch given: exactly the documents of that batch (download again). Codes come from each document's project
    -- ledger mapping; blank when there is none.
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_export_rows(p_scope UUID, p_from DATE, p_to DATE, p_project UUID, p_include BOOLEAN, p_batch UUID)
      RETURNS JSONB
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
        WITH docs AS (
          SELECT 'invoice'::TEXT AS source_kind, i.id AS source_id, i.id AS invoice_id, i.invoice_reference AS reference,
                 'invoice'::TEXT AS doc_type, i.invoice_date AS doc_date, i.due_date, i.created_at
            FROM @S@.client_invoices i
           WHERE i.@SC@ = p_scope AND i.status IN ('issued', 'part_paid', 'paid')
             AND (p_batch IS NOT NULL OR (i.invoice_date BETWEEN p_from AND p_to AND (p_project IS NULL OR i.project_id = p_project)))
          UNION ALL
          SELECT 'credit_note', c.id, c.invoice_id, c.credit_note_reference, 'credit_note', c.created_at::DATE, NULL::DATE, c.created_at
            FROM @S@.client_credit_notes c JOIN @S@.client_invoices i ON i.id = c.invoice_id
           WHERE i.@SC@ = p_scope
             AND (p_batch IS NOT NULL OR (c.created_at::DATE BETWEEN p_from AND p_to AND (p_project IS NULL OR i.project_id = p_project)))),
        chosen AS (
          SELECT d.* FROM docs d
           WHERE (p_batch IS NULL AND (p_include OR NOT EXISTS (SELECT 1 FROM @S@.accounting_export_batch_items b
                                                                 WHERE b.source_kind = d.source_kind AND b.source_id = d.source_id)))
              OR (p_batch IS NOT NULL AND EXISTS (SELECT 1 FROM @S@.accounting_export_batch_items b
                                                   WHERE b.batch_id = p_batch AND b.source_kind = d.source_kind AND b.source_id = d.source_id))),
        lines AS (
          SELECT d.source_kind, d.source_id, d.reference, d.doc_type, d.doc_date, d.due_date, d.created_at, i.project_id, i.client_id,
                 i.currency, COALESCE(NULLIF(i.exchange_rate, 0), 1) AS rate, l.source AS line_type, l.description, l.quantity, l.unit,
                 l.rate AS unit_price, l.tax_code_id, l.id AS line_id,
                 CASE WHEN d.source_kind = 'invoice' THEN l.amount ELSE cl.amount END AS net,
                 CASE WHEN d.source_kind = 'invoice' THEN l.tax_amount ELSE cl.tax_amount END AS tax
            FROM chosen d
            JOIN @S@.client_invoices i ON i.id = d.invoice_id
            LEFT JOIN @S@.client_credit_note_lines cl ON d.source_kind = 'credit_note' AND cl.credit_note_id = d.source_id
            JOIN @S@.client_invoice_lines l ON (d.source_kind = 'invoice' AND l.invoice_id = i.id)
                                            OR (d.source_kind = 'credit_note' AND l.id = cl.invoice_line_id)),
        enriched AS (
          SELECT ln.*, cl.name AS client_name, cl.client_reference, cl.kind AS client_kind,
                 public.ma_project_code('@S@', ln.project_id) AS project_code,
                 pls.tracking_code, pls.revenue_account_override,
                 (@S@.ae_project_connection(ln.project_id)).id AS connection_id,
                 t.code AS tax_code, public.ae_org_currency('@S@', p_scope) AS org_currency
            FROM lines ln
            JOIN @S@.clients cl ON cl.id = ln.client_id
            LEFT JOIN @S@.project_ledger_settings pls ON pls.project_id = ln.project_id
            LEFT JOIN @S@.tax_codes t ON t.id = ln.tax_code_id),
        coded AS (
          SELECT e.*,
                 COALESCE(e.revenue_account_override,
                          (SELECT m.ledger_code FROM @S@.ledger_mappings m WHERE m.connection_id = e.connection_id AND m.kind = 'line_type' AND m.nidus_key = e.line_type)) AS revenue_code,
                 (SELECT m.ledger_code FROM @S@.ledger_mappings m WHERE m.connection_id = e.connection_id AND m.kind = 'tax_code'
                     AND m.nidus_key = COALESCE(e.tax_code_id::TEXT, 'none')) AS ledger_tax_code,
                 (SELECT m.ledger_code FROM @S@.ledger_mappings m WHERE m.connection_id = e.connection_id AND m.kind = 'journal_debit') AS debit_code,
                 (SELECT m.ledger_code FROM @S@.ledger_mappings m WHERE m.connection_id = e.connection_id AND m.kind = 'journal_credit') AS credit_code,
                 CASE WHEN e.source_kind = 'credit_note' THEN -1 ELSE 1 END AS sign
            FROM enriched e),
        out_rows AS (
          SELECT c.*, x.row_type, x.account_code, x.dr_cr
            FROM coded c
            CROSS JOIN LATERAL (
              SELECT CASE WHEN c.source_kind = 'invoice' THEN 'invoice_line' ELSE 'credit_line' END, c.revenue_code, NULL::TEXT
               WHERE c.client_kind <> 'internal'
              UNION ALL SELECT 'journal_line', CASE WHEN c.sign > 0 THEN c.debit_code ELSE c.credit_code END, 'debit' WHERE c.client_kind = 'internal'
              UNION ALL SELECT 'journal_line', CASE WHEN c.sign > 0 THEN c.credit_code ELSE c.debit_code END, 'credit' WHERE c.client_kind = 'internal'
            ) x(row_type, account_code, dr_cr))
        SELECT jsonb_build_object(
          'rows', COALESCE(jsonb_agg(jsonb_build_object(
            'row_type', o.row_type, 'document_type', CASE WHEN o.client_kind = 'internal' THEN 'journal' ELSE o.doc_type END,
            'document_reference', o.reference, 'document_date', o.doc_date, 'due_date', o.due_date,
            'client', o.client_name, 'client_reference', o.client_reference, 'project_code', o.project_code,
            'tracking_code', o.tracking_code, 'description', o.description, 'line_type', o.line_type,
            'quantity', o.quantity, 'unit', o.unit, 'unit_price', o.unit_price,
            'debit_credit', o.dr_cr, 'account_code', o.account_code,
            'tax_code', CASE WHEN o.client_kind = 'internal' THEN NULL ELSE o.tax_code END,
            'ledger_tax_code', CASE WHEN o.client_kind = 'internal' THEN NULL ELSE o.ledger_tax_code END,
            'currency', o.currency,
            'net', o.sign * o.net, 'tax', CASE WHEN o.client_kind = 'internal' THEN 0 ELSE o.sign * o.tax END,
            'gross', o.sign * (o.net + CASE WHEN o.client_kind = 'internal' THEN 0 ELSE o.tax END),
            'exchange_rate', o.rate, 'org_currency', o.org_currency,
            'net_org', round(o.sign * o.net * o.rate, 2),
            'tax_org', CASE WHEN o.client_kind = 'internal' THEN 0 ELSE round(o.sign * o.tax * o.rate, 2) END,
            'gross_org', round(o.sign * o.net * o.rate, 2) + CASE WHEN o.client_kind = 'internal' THEN 0 ELSE round(o.sign * o.tax * o.rate, 2) END)
            ORDER BY o.doc_date, o.created_at, o.reference, o.line_id, o.dr_cr), '[]'::jsonb),
          'documents', COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', d.source_kind, 'id', d.source_id)) FROM chosen d), '[]'::jsonb))
          FROM out_rows o;
      $b$;$t$, s);

    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_export(p_from DATE, p_to DATE, p_project UUID, p_include_exported BOOLEAN, p_format TEXT)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate  JSONB := public.ae_gate('@S@');
        v_scope UUID;
        v_out   JSONB;
        v_batch UUID;
        v_docs  INTEGER;
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        v_scope := (v_gate ->> 'scope')::UUID;
        IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN RETURN public.pe_fail('dates_invalid'); END IF;
        IF p_to - p_from > 731 THEN RETURN public.pe_fail('range_too_long'); END IF;
        IF p_format NOT IN ('csv', 'xlsx', 'json') THEN RETURN public.pe_fail('format_invalid'); END IF;
        IF p_project IS NOT NULL AND public.ae_project_scope('@S@', p_project) IS DISTINCT FROM v_scope THEN RETURN public.pe_fail('project_unknown'); END IF;
        v_out := @S@.ae_export_rows(v_scope, p_from, p_to, p_project, COALESCE(p_include_exported, FALSE), NULL);
        v_docs := jsonb_array_length(v_out -> 'documents');
        IF v_docs = 0 THEN RETURN public.pe_fail('nothing_to_export'); END IF;
        INSERT INTO @S@.accounting_export_batches (scope_id, date_from, date_to, project_id, include_exported, file_format, row_count,
                                                   document_count, created_by)
        VALUES (v_scope, p_from, p_to, p_project, COALESCE(p_include_exported, FALSE), p_format, jsonb_array_length(v_out -> 'rows'),
                v_docs, public.ma_me())
        RETURNING id INTO v_batch;
        INSERT INTO @S@.accounting_export_batch_items (batch_id, source_kind, source_id)
        SELECT v_batch, d ->> 'kind', (d ->> 'id')::UUID FROM jsonb_array_elements(v_out -> 'documents') d
        ON CONFLICT DO NOTHING;
        RETURN jsonb_build_object('ok', TRUE, 'id', v_batch,
                                  'reference', (SELECT b.batch_reference FROM @S@.accounting_export_batches b WHERE b.id = v_batch),
                                  'rows', v_out -> 'rows', 'documents', v_docs);
      END;
      $b$;$t$, s);

    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_export_batches()
      RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate JSONB := public.ae_gate('@S@');
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        RETURN jsonb_build_object('ok', TRUE, 'batches', COALESCE((
          SELECT jsonb_agg(jsonb_build_object('id', b.id, 'reference', b.batch_reference, 'date_from', b.date_from, 'date_to', b.date_to,
                                              'project_code', public.ma_project_code('@S@', b.project_id), 'include_exported', b.include_exported,
                                              'format', b.file_format, 'rows', b.row_count, 'documents', b.document_count,
                                              'created_at', b.created_at, 'created_by', public.bac_user_name(b.created_by))
                           ORDER BY b.created_at DESC)
            FROM @S@.accounting_export_batches b WHERE b.scope_id = (v_gate ->> 'scope')::UUID), '[]'::jsonb));
      END;
      $b$;$t$, s);

    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_export_batch_rows(p_batch UUID)
      RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate  JSONB := public.ae_gate('@S@');
        v_batch @S@.accounting_export_batches;
        v_out   JSONB;
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        v_batch := (SELECT b FROM @S@.accounting_export_batches b WHERE b.id = p_batch AND b.scope_id = (v_gate ->> 'scope')::UUID);
        IF v_batch.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
        v_out := @S@.ae_export_rows(v_batch.scope_id, NULL, NULL, NULL, TRUE, v_batch.id);
        RETURN jsonb_build_object('ok', TRUE, 'id', v_batch.id, 'reference', v_batch.batch_reference, 'format', v_batch.file_format,
                                  'rows', v_out -> 'rows');
      END;
      $b$;$t$, s);

    -- ── Sending: context for the worker / practice ledger, and the result (A4, A5, A11) ──
    -- One document in organisation currency. Each invoice line goes as quantity 1 at its converted amount, with
    -- the original quantity and rate in the description, so the ledger total is exactly the converted total.
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_send_context(p_record UUID)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_rec     @S@.accounting_records;
        v_conn    @S@.ledger_connections;
        v_inv     @S@.client_invoices;
        v_cn      @S@.client_credit_notes;
        v_pls     @S@.project_ledger_settings;
        v_client  @S@.clients;
        v_rate    NUMERIC;
        v_missing JSONB;
        v_lines   JSONB;
        v_debit   TEXT;
        v_credit  TEXT;
        v_code    TEXT;
        v_fail    TEXT;
      BEGIN
        v_rec := (SELECT r FROM @S@.accounting_records r WHERE r.id = p_record);
        IF v_rec.id IS NULL THEN RETURN jsonb_build_object('skip', 'not_found'); END IF;
        IF v_rec.status <> 'waiting' THEN RETURN jsonb_build_object('skip', 'not_waiting'); END IF;
        v_conn := (SELECT c FROM @S@.ledger_connections c WHERE c.id = v_rec.connection_id);
        v_fail := CASE WHEN v_conn.status = 'removed' THEN 'connection_removed'
                       WHEN v_conn.status IN ('needs_reconnect', 'pending') THEN 'connection_needs_reconnect'
                       WHEN NOT public.ae_on('@S@', v_rec.scope_id, NULL) THEN 'module_off' END;
        IF v_fail IS NULL AND jsonb_array_length(@S@.ae_mapping_missing(v_conn.id)) > 0 THEN
          v_fail := 'mapping_incomplete';
          v_missing := @S@.ae_mapping_missing(v_conn.id);
        END IF;
        IF v_fail IS NOT NULL THEN
          PERFORM @S@.ae_send_result(p_record, 'failed', v_fail, public.ae_failure_text(v_fail), NULL, NULL, NULL,
                                     CASE WHEN v_missing IS NOT NULL THEN jsonb_build_object('missing', v_missing) END);
          RETURN jsonb_build_object('skip', v_fail);
        END IF;

        v_inv := (SELECT i FROM @S@.client_invoices i WHERE i.id = v_rec.invoice_id);
        v_pls := (SELECT x FROM @S@.project_ledger_settings x WHERE x.project_id = v_inv.project_id);
        v_client := (SELECT c FROM @S@.clients c WHERE c.id = v_inv.client_id);
        v_rate := COALESCE(NULLIF(v_inv.exchange_rate, 0), 1);
        IF v_rec.source_kind = 'credit_note' THEN v_cn := (SELECT c FROM @S@.client_credit_notes c WHERE c.id = v_rec.source_id); END IF;
        v_debit := (SELECT m.ledger_code FROM @S@.ledger_mappings m WHERE m.connection_id = v_conn.id AND m.kind = 'journal_debit');
        v_credit := (SELECT m.ledger_code FROM @S@.ledger_mappings m WHERE m.connection_id = v_conn.id AND m.kind = 'journal_credit');

        SELECT COALESCE(jsonb_agg(jsonb_build_object(
                 'description', left(x.description
                                     || CASE WHEN x.quantity IS DISTINCT FROM 1 OR upper(v_inv.currency) <> upper(v_rec.org_currency)
                                             THEN ' (' || trim(to_char(x.quantity, 'FM999999990.##')) || COALESCE(' ' || NULLIF(x.unit, ''), '')
                                                  || ' at ' || trim(to_char(x.unit_price, 'FM999999999990.00')) || ' ' || upper(v_inv.currency) || ')'
                                             ELSE '' END, 4000),
                 'quantity', 1,
                 'amount', round(x.net * v_rate, 2),
                 'tax_amount', CASE WHEN v_rec.record_kind = 'journal' THEN 0 ELSE round(x.tax * v_rate, 2) END,
                 'account_code', CASE WHEN v_rec.record_kind = 'journal' THEN NULL
                                      ELSE COALESCE(v_pls.revenue_account_override,
                                                    (SELECT m.ledger_code FROM @S@.ledger_mappings m WHERE m.connection_id = v_conn.id
                                                        AND m.kind = 'line_type' AND m.nidus_key = x.line_type)) END,
                 'tax_code', CASE WHEN v_rec.record_kind = 'journal' THEN NULL
                                  ELSE (SELECT m.ledger_code FROM @S@.ledger_mappings m WHERE m.connection_id = v_conn.id
                                           AND m.kind = 'tax_code' AND m.nidus_key = COALESCE(x.tax_code_id::TEXT, 'none')) END,
                 'debit_code', CASE WHEN v_rec.record_kind = 'journal' THEN CASE WHEN v_rec.source_kind = 'invoice' THEN v_debit ELSE v_credit END END,
                 'credit_code', CASE WHEN v_rec.record_kind = 'journal' THEN CASE WHEN v_rec.source_kind = 'invoice' THEN v_credit ELSE v_debit END END,
                 'tracking_code', v_pls.tracking_code) ORDER BY x.ord), '[]'::jsonb)
          INTO v_lines
          FROM (SELECT l.description, l.quantity, l.unit, l.rate AS unit_price, l.source AS line_type, l.tax_code_id,
                       CASE WHEN v_rec.source_kind = 'invoice' THEN l.amount ELSE cl.amount END AS net,
                       CASE WHEN v_rec.source_kind = 'invoice' THEN l.tax_amount ELSE cl.tax_amount END AS tax,
                       row_number() OVER (ORDER BY l.id) AS ord
                  FROM @S@.client_invoice_lines l
                  LEFT JOIN @S@.client_credit_note_lines cl ON v_rec.source_kind = 'credit_note' AND cl.invoice_line_id = l.id
                                                           AND cl.credit_note_id = v_rec.source_id
                 WHERE l.invoice_id = v_inv.id
                   AND (v_rec.source_kind = 'invoice' OR cl.id IS NOT NULL)) x;

        UPDATE @S@.accounting_records
           SET net_org = (SELECT COALESCE(sum((e ->> 'amount')::NUMERIC), 0) FROM jsonb_array_elements(v_lines) e),
               tax_org = (SELECT COALESCE(sum((e ->> 'tax_amount')::NUMERIC), 0) FROM jsonb_array_elements(v_lines) e),
               gross_org = (SELECT COALESCE(sum((e ->> 'amount')::NUMERIC + (e ->> 'tax_amount')::NUMERIC), 0) FROM jsonb_array_elements(v_lines) e),
               updated_at = NOW()
         WHERE id = v_rec.id;

        RETURN jsonb_build_object(
          'schema', '@S@', 'record_id', v_rec.id, 'record_kind', v_rec.record_kind, 'source_kind', v_rec.source_kind,
          'attempts', v_rec.attempts, 'max_retries', (public.ae_settings(public.ae_scope_account('@S@', v_rec.scope_id))).max_retries,
          'connection', jsonb_build_object('id', v_conn.id, 'provider', v_conn.provider, 'ledger_org_id', v_conn.ledger_org_id),
          'token_box', CASE WHEN '@S@' = 'public' THEN (SELECT t.token_box FROM public.ledger_connection_tokens t WHERE t.connection_id = v_conn.id) END,
          'token_expires_at', CASE WHEN '@S@' = 'public' THEN (SELECT t.expires_at FROM public.ledger_connection_tokens t WHERE t.connection_id = v_conn.id) END,
          'document', jsonb_build_object(
            'reference', COALESCE(NULLIF(v_rec.record_reference, ''), v_inv.invoice_reference),
            'invoice_reference', v_inv.invoice_reference,
            'date', COALESCE(CASE WHEN v_rec.source_kind = 'credit_note' THEN v_cn.created_at::DATE END, v_inv.invoice_date, v_inv.issued_at::DATE, CURRENT_DATE),
            'due_date', CASE WHEN v_rec.source_kind = 'invoice' THEN COALESCE(v_inv.due_date, v_inv.invoice_date) END,
            'currency', v_rec.org_currency,
            'narration', CASE WHEN v_rec.record_kind = 'journal'
                              THEN 'Internal recharge ' || COALESCE(v_rec.record_reference, '') || ' — ' || COALESCE(v_client.name, '') END,
            'original_ledger_id', CASE WHEN v_rec.source_kind = 'credit_note'
                                       THEN (SELECT r.ledger_document_id FROM @S@.accounting_records r WHERE r.source_kind = 'invoice'
                                               AND r.source_id = v_inv.id AND r.connection_id = v_conn.id) END,
            'lines', v_lines),
          'client', jsonb_build_object('id', v_client.id, 'name', v_client.name, 'tax_number', v_client.tax_number,
                                       'link', (SELECT jsonb_build_object('id', l.ledger_contact_id, 'name', l.ledger_contact_name)
                                                  FROM @S@.client_ledger_links l WHERE l.client_id = v_client.id AND l.connection_id = v_conn.id)));
      END;
      $b$;$t$, s);

    -- p_outcome: 'sent' | 'retry' | 'failed'. Retry counts a try and fails after the organisation's retries (A12).
    -- p_contact { id, name }: the ledger contact used (stored as the client's link, A5).
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_send_result(p_record UUID, p_outcome TEXT, p_code TEXT, p_message TEXT,
                                                    p_ledger_id TEXT, p_ledger_number TEXT, p_contact JSONB, p_detail JSONB)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_rec   @S@.accounting_records;
        v_max   INTEGER;
        v_final BOOLEAN := TRUE;
      BEGIN
        v_rec := (SELECT r FROM @S@.accounting_records r WHERE r.id = p_record FOR UPDATE);
        IF v_rec.id IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'not_found'); END IF;
        IF v_rec.status = 'sent' THEN RETURN jsonb_build_object('ok', TRUE, 'final', TRUE, 'status', 'sent'); END IF;
        v_max := (public.ae_settings(public.ae_scope_account('@S@', v_rec.scope_id))).max_retries;
        IF p_contact IS NOT NULL AND NULLIF(p_contact ->> 'id', '') IS NOT NULL AND v_rec.client_id IS NOT NULL THEN
          INSERT INTO @S@.client_ledger_links (client_id, connection_id, ledger_contact_id, ledger_contact_name, linked_at)
          VALUES (v_rec.client_id, v_rec.connection_id, p_contact ->> 'id', left(p_contact ->> 'name', 200), NOW())
          ON CONFLICT (client_id, connection_id) DO NOTHING;
        END IF;
        IF p_outcome = 'sent' THEN
          UPDATE @S@.accounting_records SET status = 'sent', sent_at = NOW(), attempts = attempts + 1,
                 ledger_document_id = p_ledger_id, ledger_document_number = left(p_ledger_number, 80),
                 failure_code = NULL, failure_message = NULL, failure_detail = NULL, updated_at = NOW()
           WHERE id = v_rec.id;
          RETURN jsonb_build_object('ok', TRUE, 'final', TRUE, 'status', 'sent');
        END IF;
        IF p_outcome = 'retry' AND v_rec.attempts + 1 < v_max THEN
          UPDATE @S@.accounting_records SET attempts = attempts + 1, failure_code = p_code, failure_message = left(p_message, 1000),
                 updated_at = NOW() WHERE id = v_rec.id;
          RETURN jsonb_build_object('ok', TRUE, 'final', FALSE, 'status', 'waiting', 'attempts', v_rec.attempts + 1);
        END IF;
        UPDATE @S@.accounting_records
           SET status = 'failed', attempts = attempts + CASE WHEN p_outcome = 'retry' THEN 1 ELSE 0 END,
               failure_code = COALESCE(p_code, CASE WHEN p_outcome = 'retry' THEN 'too_many_tries' END),
               failure_message = left(COALESCE(p_message, public.ae_failure_text(COALESCE(p_code, 'too_many_tries'))), 1000),
               failure_detail = p_detail, updated_at = NOW()
         WHERE id = v_rec.id;
        PERFORM public.ae_notify('@S@', v_rec.scope_id,
                                 CASE WHEN p_code = 'contact_choice_needed' THEN 'accounting_contact_choice' ELSE 'accounting_record_failed' END,
                                 jsonb_build_object('reference', COALESCE(NULLIF(v_rec.record_reference, ''), 'A record'),
                                                    'reason', left(COALESCE(p_message, public.ae_failure_text(p_code), ''), 300)),
                                 'records');
        RETURN jsonb_build_object('ok', TRUE, 'final', v_final, 'status', 'failed');
      END;
      $b$;$t$, s);

    -- ── Reading back (A7, A8) ───────────────────────────────────────────────
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_read_context(p_connection UUID, p_kind TEXT)
      RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_conn @S@.ledger_connections;
      BEGIN
        v_conn := (SELECT c FROM @S@.ledger_connections c WHERE c.id = p_connection);
        IF v_conn.id IS NULL OR v_conn.status <> 'connected' THEN RETURN jsonb_build_object('skip', 'not_connected'); END IF;
        IF NOT public.ae_on('@S@', v_conn.scope_id, NULL) THEN RETURN jsonb_build_object('skip', 'module_off'); END IF;
        RETURN jsonb_build_object(
          'schema', '@S@', 'kind', p_kind,
          'connection', jsonb_build_object('id', v_conn.id, 'provider', v_conn.provider, 'ledger_org_id', v_conn.ledger_org_id),
          'token_box', CASE WHEN '@S@' = 'public' THEN (SELECT t.token_box FROM public.ledger_connection_tokens t WHERE t.connection_id = v_conn.id) END,
          'token_expires_at', CASE WHEN '@S@' = 'public' THEN (SELECT t.expires_at FROM public.ledger_connection_tokens t WHERE t.connection_id = v_conn.id) END,
          'invoices', CASE WHEN p_kind = 'payments' THEN COALESCE((
              SELECT jsonb_agg(jsonb_build_object('record_id', r.id, 'ledger_document_id', r.ledger_document_id, 'invoice_id', r.invoice_id))
                FROM @S@.accounting_records r JOIN @S@.client_invoices i ON i.id = r.invoice_id
               WHERE r.connection_id = v_conn.id AND r.source_kind = 'invoice' AND r.record_kind = 'invoice' AND r.status = 'sent'
                 AND r.ledger_document_id IS NOT NULL AND i.status IN ('issued', 'part_paid')), '[]'::jsonb) END,
          'tracking', CASE WHEN p_kind = 'spend' THEN COALESCE((
              SELECT jsonb_agg(DISTINCT s.tracking_code)
                FROM @S@.project_ledger_settings s
               WHERE s.tracking_code IS NOT NULL AND (@S@.ae_project_connection(s.project_id)).id = v_conn.id), '[]'::jsonb) END,
          'since', (CURRENT_DATE - INTERVAL '24 months')::DATE);
      END;
      $b$;$t$, s);

    -- p_items: [{ ledger_document_id, ledger_payment_id, paid_on, amount (organisation currency), reference }].
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_apply_payments(p_connection UUID, p_items JSONB)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_item  JSONB;
        v_rec   @S@.accounting_records;
        v_inv   @S@.client_invoices;
        v_rate  NUMERIC;
        v_amt   NUMERIC;
        v_left  NUMERIC;
        v_paid  NUMERIC;
        v_added INTEGER := 0;
        v_id    UUID;
      BEGIN
        PERFORM set_config('nidus.ae_apply', 'on', TRUE);
        FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) LOOP
          v_rec := (SELECT r FROM @S@.accounting_records r WHERE r.connection_id = p_connection AND r.source_kind = 'invoice'
                       AND r.record_kind = 'invoice' AND r.ledger_document_id = v_item ->> 'ledger_document_id' LIMIT 1);
          CONTINUE WHEN v_rec.id IS NULL OR NULLIF(v_item ->> 'ledger_payment_id', '') IS NULL
                       OR COALESCE((v_item ->> 'amount')::NUMERIC, 0) <= 0;
          v_inv := (SELECT i FROM @S@.client_invoices i WHERE i.id = v_rec.invoice_id FOR UPDATE);
          v_rate := COALESCE(NULLIF(v_inv.exchange_rate, 0), 1);
          v_amt := round((v_item ->> 'amount')::NUMERIC / v_rate, 2);
          v_left := v_inv.gross_amount - v_inv.amount_paid;
          IF abs(v_amt - v_left) <= 0.05 THEN v_amt := v_left; END IF;
          CONTINUE WHEN v_amt <= 0;
          v_id := NULL;
          INSERT INTO @S@.client_payments (invoice_id, paid_on, amount, method, reference, source, ledger_connection_id, ledger_payment_id)
          VALUES (v_inv.id, COALESCE((v_item ->> 'paid_on')::DATE, CURRENT_DATE), v_amt, 'ledger',
                  left(COALESCE(NULLIF(v_item ->> 'reference', ''), 'Ledger payment'), 200), 'ledger', p_connection, v_item ->> 'ledger_payment_id')
          ON CONFLICT (ledger_connection_id, ledger_payment_id) WHERE ledger_payment_id IS NOT NULL DO NOTHING
          RETURNING id INTO v_id;
          CONTINUE WHEN v_id IS NULL;
          v_added := v_added + 1;
          v_paid := (SELECT COALESCE(sum(p.amount), 0) FROM @S@.client_payments p WHERE p.invoice_id = v_inv.id);
          UPDATE @S@.client_invoices
             SET amount_paid = v_paid,
                 status = CASE WHEN v_paid >= gross_amount THEN 'paid' WHEN v_paid > 0 THEN 'part_paid' ELSE status END,
                 updated_at = NOW()
           WHERE id = v_inv.id;
        END LOOP;
        UPDATE @S@.ledger_connections SET last_payment_read_at = NOW(), last_error = NULL, updated_at = NOW() WHERE id = p_connection;
        PERFORM set_config('nidus.ae_apply', 'off', TRUE);
        RETURN jsonb_build_object('ok', TRUE, 'added', v_added);
      END;
      $b$;$t$, s);

    -- p_items: [{ tracking_code, ledger_item_id, spent_on, amount, account_name, description }];
    -- p_done: tracking codes read completely — their ledger rows not in p_items were removed in the ledger.
    EXECUTE public.ae_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ae_apply_spend(p_connection UUID, p_items JSONB, p_done JSONB)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_item    JSONB;
        v_project UUID;
        v_upsert  INTEGER := 0;
        v_removed INTEGER := 0;
      BEGIN
        PERFORM set_config('nidus.ae_apply', 'on', TRUE);
        FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) LOOP
          v_project := (SELECT s.project_id FROM @S@.project_ledger_settings s
                         WHERE s.tracking_code = v_item ->> 'tracking_code' AND (@S@.ae_project_connection(s.project_id)).id = p_connection
                         ORDER BY s.updated_at DESC LIMIT 1);
          CONTINUE WHEN v_project IS NULL OR NULLIF(v_item ->> 'ledger_item_id', '') IS NULL OR (v_item ->> 'amount') IS NULL;
          INSERT INTO @S@.cost_actuals (project_id, transaction_type, amount, description, transaction_date, category, is_deleted,
                                        source, ledger_connection_id, ledger_item_id, ledger_account_name, ledger_read_at)
          VALUES (v_project, 'actual', round((v_item ->> 'amount')::NUMERIC, 2), left(COALESCE(NULLIF(v_item ->> 'description', ''), v_item ->> 'account_name'), 500),
                  COALESCE((v_item ->> 'spent_on')::DATE, CURRENT_DATE), left(v_item ->> 'account_name', 100), FALSE,
                  'ledger', p_connection, v_item ->> 'ledger_item_id', left(v_item ->> 'account_name', 200), NOW())
          ON CONFLICT (ledger_connection_id, ledger_item_id) WHERE ledger_item_id IS NOT NULL
          DO UPDATE SET project_id = EXCLUDED.project_id, amount = EXCLUDED.amount, description = EXCLUDED.description,
                        transaction_date = EXCLUDED.transaction_date, category = EXCLUDED.category, is_deleted = FALSE,
                        ledger_account_name = EXCLUDED.ledger_account_name, ledger_read_at = NOW(), updated_at = NOW();
          v_upsert := v_upsert + 1;
        END LOOP;
        UPDATE @S@.cost_actuals a SET is_deleted = TRUE, ledger_read_at = NOW(), updated_at = NOW()
         WHERE a.ledger_connection_id = p_connection AND a.source = 'ledger' AND NOT COALESCE(a.is_deleted, FALSE)
           AND a.project_id IN (SELECT s.project_id FROM @S@.project_ledger_settings s
                                 WHERE s.tracking_code IN (SELECT jsonb_array_elements_text(COALESCE(p_done, '[]'::jsonb))))
           AND a.ledger_item_id NOT IN (SELECT e ->> 'ledger_item_id' FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) e
                                         WHERE e ->> 'ledger_item_id' IS NOT NULL);
        GET DIAGNOSTICS v_removed = ROW_COUNT;
        UPDATE @S@.ledger_connections SET last_spend_read_at = NOW(), last_error = NULL, updated_at = NOW() WHERE id = p_connection;
        PERFORM set_config('nidus.ae_apply', 'off', TRUE);
        RETURN jsonb_build_object('ok', TRUE, 'saved', v_upsert, 'removed', v_removed);
      END;
      $b$;$t$, s);

    -- Triggers on the billing and cost tables.
    EXECUTE public.ae_fill($t$
      DROP TRIGGER IF EXISTS trg_ae_invoice_issued ON @S@.client_invoices;
      CREATE TRIGGER trg_ae_invoice_issued AFTER UPDATE OF status ON @S@.client_invoices
        FOR EACH ROW EXECUTE FUNCTION @S@.ae_trg_invoice_issued();
      DROP TRIGGER IF EXISTS trg_ae_credit_note ON @S@.client_credit_notes;
      CREATE CONSTRAINT TRIGGER trg_ae_credit_note AFTER INSERT ON @S@.client_credit_notes
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION @S@.ae_trg_credit_note();
      DROP TRIGGER IF EXISTS trg_ae_payment_guard ON @S@.client_payments;
      CREATE TRIGGER trg_ae_payment_guard BEFORE INSERT OR UPDATE OR DELETE ON @S@.client_payments
        FOR EACH ROW EXECUTE FUNCTION @S@.ae_trg_payment_guard();
      DROP TRIGGER IF EXISTS trg_ae_actual_guard ON @S@.cost_actuals;
      CREATE TRIGGER trg_ae_actual_guard BEFORE INSERT OR UPDATE OR DELETE ON @S@.cost_actuals
        FOR EACH ROW EXECUTE FUNCTION @S@.ae_trg_actual_guard();$t$, s);

  END LOOP;
END
$do$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Part C — Platform only: connections, lists, settings
-- ═════════════════════════════════════════════════════════════════════════════

-- Add a connection (file export: ready at once; Xero / Sage: 'pending' until signed in through ledger-connect),
-- or rename / make default.
CREATE OR REPLACE FUNCTION public.ae_connection_save(p_id UUID, p_name TEXT, p_provider TEXT, p_is_default BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_gate  JSONB := public.ae_gate('public');
  v_scope UUID;
  v_name  TEXT := btrim(COALESCE(p_name, ''));
  v_conn  public.ledger_connections;
  v_first BOOLEAN;
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  v_scope := (v_gate ->> 'scope')::UUID;
  IF char_length(v_name) NOT BETWEEN 1 AND 120 THEN RETURN public.pe_fail('name_invalid'); END IF;
  IF EXISTS (SELECT 1 FROM public.ledger_connections c WHERE c.scope_id = v_scope AND c.status <> 'removed'
               AND lower(btrim(c.name)) = lower(v_name) AND c.id IS DISTINCT FROM p_id) THEN
    RETURN public.pe_fail('name_taken');
  END IF;
  IF p_id IS NULL THEN
    IF p_provider NOT IN ('xero', 'sage_bca', 'file') THEN RETURN public.pe_fail('provider_invalid'); END IF;
    v_first := NOT EXISTS (SELECT 1 FROM public.ledger_connections c WHERE c.scope_id = v_scope AND c.status <> 'removed');
    IF COALESCE(p_is_default, FALSE) OR v_first THEN
      UPDATE public.ledger_connections SET is_default = FALSE, updated_at = NOW() WHERE scope_id = v_scope AND is_default;
    END IF;
    INSERT INTO public.ledger_connections (scope_id, name, provider, status, is_default, created_by, updated_by)
    VALUES (v_scope, v_name, p_provider, CASE WHEN p_provider = 'file' THEN 'connected' ELSE 'pending' END,
            COALESCE(p_is_default, FALSE) OR v_first, public.ma_me(), public.ma_me())
    RETURNING * INTO v_conn;
    RETURN jsonb_build_object('ok', TRUE, 'id', v_conn.id, 'operation', 'created',
                              'reference', (SELECT c.connection_reference FROM public.ledger_connections c WHERE c.id = v_conn.id),
                              'needs_sign_in', p_provider <> 'file');
  END IF;
  v_conn := (SELECT c FROM public.ledger_connections c WHERE c.id = p_id AND c.scope_id = v_scope AND c.status <> 'removed');
  IF v_conn.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  IF COALESCE(p_is_default, FALSE) AND NOT v_conn.is_default THEN
    UPDATE public.ledger_connections SET is_default = FALSE, updated_at = NOW() WHERE scope_id = v_scope AND is_default;
  END IF;
  UPDATE public.ledger_connections
     SET name = v_name, is_default = CASE WHEN p_is_default IS NULL THEN is_default ELSE p_is_default END,
         updated_by = public.ma_me(), updated_at = NOW()
   WHERE id = v_conn.id;
  RETURN jsonb_build_object('ok', TRUE, 'id', v_conn.id, 'operation', 'updated', 'reference', v_conn.connection_reference);
END;
$$;

-- Start signing in to a live ledger (called by the ledger-connect Edge Function with the person's own session).
CREATE OR REPLACE FUNCTION public.ae_connect_begin(p_connection UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_gate  JSONB := public.ae_gate('public');
  v_conn  public.ledger_connections;
  v_state TEXT;
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  v_conn := (SELECT c FROM public.ledger_connections c WHERE c.id = p_connection AND c.scope_id = (v_gate ->> 'scope')::UUID AND c.status <> 'removed');
  IF v_conn.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  IF v_conn.provider NOT IN ('xero', 'sage_bca') THEN RETURN public.pe_fail('provider_no_sign_in'); END IF;
  -- "<provider>.<random>": ledger-connect reads the provider back from the state when the ledger returns.
  v_state := v_conn.provider || '.' || replace(gen_random_uuid()::TEXT, '-', '') || replace(gen_random_uuid()::TEXT, '-', '');
  DELETE FROM public.ledger_connect_states WHERE expires_at < NOW() - INTERVAL '1 day';
  INSERT INTO public.ledger_connect_states (state, connection_id, auth_user_id) VALUES (v_state, v_conn.id, auth.uid());
  RETURN jsonb_build_object('ok', TRUE, 'state', v_state, 'provider', v_conn.provider, 'connection_id', v_conn.id);
END;
$$;

-- Finish signing in (service role, from ledger-connect after the provider hands back a code).
CREATE OR REPLACE FUNCTION public.ae_connect_complete(p_state TEXT, p_auth UUID, p_ledger_org_id TEXT, p_ledger_org_name TEXT,
                                                      p_base_currency TEXT, p_token_box TEXT, p_expires_at TIMESTAMPTZ)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_st   public.ledger_connect_states;
  v_conn public.ledger_connections;
  v_rec  UUID;
  v_n    INTEGER := 0;
BEGIN
  v_st := (SELECT s FROM public.ledger_connect_states s WHERE s.state = p_state FOR UPDATE);
  IF v_st.state IS NULL OR v_st.used_at IS NOT NULL OR v_st.expires_at < NOW() OR v_st.auth_user_id IS DISTINCT FROM p_auth THEN
    RETURN public.pe_fail('state_invalid');
  END IF;
  IF NULLIF(btrim(COALESCE(p_token_box, '')), '') IS NULL THEN RETURN public.pe_fail('token_missing'); END IF;
  UPDATE public.ledger_connect_states SET used_at = NOW() WHERE state = v_st.state;
  v_conn := (SELECT c FROM public.ledger_connections c WHERE c.id = v_st.connection_id AND c.status <> 'removed');
  IF v_conn.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  UPDATE public.ledger_connections
     SET status = 'connected', ledger_org_id = NULLIF(p_ledger_org_id, ''), ledger_org_name = left(NULLIF(p_ledger_org_name, ''), 200),
         base_currency = upper(NULLIF(p_base_currency, '')), last_error = NULL, updated_at = NOW()
   WHERE id = v_conn.id;
  INSERT INTO public.ledger_connection_tokens (connection_id, token_box, expires_at, updated_at)
  VALUES (v_conn.id, p_token_box, p_expires_at, NOW())
  ON CONFLICT (connection_id) DO UPDATE SET token_box = EXCLUDED.token_box, expires_at = EXCLUDED.expires_at, updated_at = NOW();
  -- Records that failed only because the connection had to be signed in again go again.
  FOR v_rec IN SELECT r.id FROM public.accounting_records r
                WHERE r.connection_id = v_conn.id AND r.status = 'failed' AND r.failure_code = 'connection_needs_reconnect' LOOP
    UPDATE public.accounting_records SET status = 'waiting', attempts = 0, failure_code = NULL, failure_message = NULL, updated_at = NOW()
     WHERE id = v_rec;
    PERFORM public.ae_dispatch(v_rec);
    v_n := v_n + 1;
  END LOOP;
  RETURN jsonb_build_object('ok', TRUE, 'connection_id', v_conn.id, 'reference', v_conn.connection_reference, 'requeued', v_n);
END;
$$;

-- Token and connection facts for ledger-connect (lists) — service role.
CREATE OR REPLACE FUNCTION public.ae_connect_context(p_connection UUID, p_auth UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_conn public.ledger_connections;
BEGIN
  v_conn := (SELECT c FROM public.ledger_connections c WHERE c.id = p_connection AND c.status = 'connected');
  IF v_conn.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'connection', jsonb_build_object('id', v_conn.id, 'provider', v_conn.provider, 'ledger_org_id', v_conn.ledger_org_id,
                                                                          'scope_id', v_conn.scope_id),
                            'token_box', (SELECT t.token_box FROM public.ledger_connection_tokens t WHERE t.connection_id = v_conn.id),
                            'token_expires_at', (SELECT t.expires_at FROM public.ledger_connection_tokens t WHERE t.connection_id = v_conn.id));
END;
$$;

-- May this person manage this connection? (ledger-connect checks it with the person's own session.)
CREATE OR REPLACE FUNCTION public.ae_connection_can_manage(p_connection UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_gate JSONB := public.ae_gate('public');
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ledger_connections c WHERE c.id = p_connection AND c.scope_id = (v_gate ->> 'scope')::UUID AND c.status = 'connected') THEN
    RETURN public.pe_fail('not_found');
  END IF;
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- Replace the ledger's lists (service role). p_lists: [{ kind, code, name, extra }].
CREATE OR REPLACE FUNCTION public.ae_lists_save(p_connection UUID, p_lists JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_n INTEGER;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.ledger_connections c WHERE c.id = p_connection AND c.status = 'connected') THEN
    RETURN public.pe_fail('not_found');
  END IF;
  DELETE FROM public.ledger_lists WHERE connection_id = p_connection;
  INSERT INTO public.ledger_lists (connection_id, list_kind, code, name, extra, fetched_at)
  SELECT DISTINCT ON (x ->> 'kind', x ->> 'code') p_connection, x ->> 'kind', left(x ->> 'code', 200), left(COALESCE(NULLIF(x ->> 'name', ''), x ->> 'code'), 300),
         COALESCE(x -> 'extra', '{}'::jsonb), NOW()
    FROM jsonb_array_elements(COALESCE(p_lists, '[]'::jsonb)) x
   WHERE x ->> 'kind' IN ('account', 'tax_rate', 'tracking') AND NULLIF(x ->> 'code', '') IS NOT NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  UPDATE public.ledger_connections SET last_lists_at = NOW(), updated_at = NOW() WHERE id = p_connection;
  RETURN jsonb_build_object('ok', TRUE, 'saved', v_n);
END;
$$;

-- Organisation read times (A12): within the allowed ranges.
CREATE OR REPLACE FUNCTION public.ae_settings_save(p_payment_read_hours INTEGER, p_spend_read_hour INTEGER)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_gate  JSONB := public.ae_gate('public');
  v_scope UUID;
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  v_scope := (v_gate ->> 'scope')::UUID;
  IF p_payment_read_hours IS NULL OR p_payment_read_hours NOT BETWEEN 1 AND 24 THEN RETURN public.pe_fail('hours_invalid'); END IF;
  IF p_spend_read_hour IS NULL OR p_spend_read_hour NOT BETWEEN 0 AND 23 THEN RETURN public.pe_fail('hour_invalid'); END IF;
  INSERT INTO public.accounting_settings (account_id, payment_read_hours, spend_read_hour, max_retries, updated_by)
  VALUES (v_scope, p_payment_read_hours, p_spend_read_hour, (public.ae_settings(NULL)).max_retries, public.ma_me())
  ON CONFLICT (account_id) WHERE account_id IS NOT NULL
  DO UPDATE SET payment_read_hours = EXCLUDED.payment_read_hours, spend_read_hour = EXCLUDED.spend_read_hour,
                updated_by = EXCLUDED.updated_by, updated_at = NOW();
  RETURN jsonb_build_object('ok', TRUE, 'operation', 'updated');
END;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Part D — Simulator practice ledger (A10)
-- ═════════════════════════════════════════════════════════════════════════════

-- The learner's practice ledger: one connection, its accounts and tax rates, and their practice projects' codes
-- as tracking codes.
CREATE OR REPLACE FUNCTION sim.ae_ensure_practice(p_scope UUID)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF p_scope IS NULL THEN RETURN NULL; END IF;
  v_id := (SELECT c.id FROM sim.ledger_connections c WHERE c.scope_id = p_scope AND c.provider = 'practice' AND c.status <> 'removed' LIMIT 1);
  IF v_id IS NULL THEN
    INSERT INTO sim.ledger_connections (scope_id, name, provider, status, is_default, ledger_org_name, base_currency, created_by)
    VALUES (p_scope, 'Practice ledger', 'practice', 'connected', TRUE, 'Practice ledger', 'USD', public.ma_user(p_scope))
    RETURNING id INTO v_id;
    INSERT INTO sim.ledger_lists (connection_id, list_kind, code, name)
    SELECT v_id, v.k, v.c, v.n
      FROM (VALUES ('account', '4000', '4000 Sales — services'), ('account', '4010', '4010 Sales — recharged expenses'),
                   ('account', '4020', '4020 Sales — fixed fees and milestones'), ('account', '4090', '4090 Sales — other'),
                   ('account', '4900', '4900 Internal recharges income'), ('account', '6900', '6900 Internal recharges cost'),
                   ('account', '5000', '5000 Project costs'), ('account', '5100', '5100 Subcontractors'), ('account', '5200', '5200 Travel'),
                   ('tax_rate', 'STD', 'Standard rate'), ('tax_rate', 'ZERO', 'Zero rate'), ('tax_rate', 'EXEMPT', 'Exempt'),
                   ('tax_rate', 'RC', 'Reverse charge'), ('tax_rate', 'NONE', 'No tax')) v(k, c, n)
    ON CONFLICT DO NOTHING;
  END IF;
  -- Tracking codes follow the learner's practice projects.
  INSERT INTO sim.ledger_lists (connection_id, list_kind, code, name)
  SELECT v_id, 'tracking', code, code
    FROM (SELECT DISTINCT COALESCE(NULLIF(pp.project_code, ''), NULLIF(pp.practice_code, '')) AS code
            FROM sim.practice_projects pp WHERE pp.user_id = p_scope AND NOT COALESCE(pp.is_deleted, FALSE)) x
   WHERE x.code IS NOT NULL
  ON CONFLICT (connection_id, list_kind, code) DO NOTHING;
  UPDATE sim.ledger_connections SET last_lists_at = NOW() WHERE id = v_id;
  RETURN v_id;
END;
$$;

-- Deliver one waiting record to the practice ledger (contact: link, else one exact name, else create; several →
-- the learner chooses, A5).
CREATE OR REPLACE FUNCTION sim.ae_practice_deliver(p_record UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_ctx      JSONB;
  v_rec      sim.accounting_records;
  v_name     TEXT;
  v_contact  UUID;
  v_matches  INTEGER;
  v_doc      UUID;
  v_number   TEXT;
BEGIN
  v_ctx := sim.ae_send_context(p_record);
  IF v_ctx ? 'skip' THEN RETURN v_ctx; END IF;
  v_rec := (SELECT r FROM sim.accounting_records r WHERE r.id = p_record);
  v_name := v_ctx #>> '{client,name}';
  v_contact := NULLIF(v_ctx #>> '{client,link,id}', '')::UUID;
  IF v_contact IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sim.ae_practice_contacts c WHERE c.id = v_contact AND c.connection_id = v_rec.connection_id) THEN
    v_contact := NULL;
  END IF;
  IF v_contact IS NULL AND v_rec.record_kind <> 'journal' THEN
    v_matches := (SELECT count(*) FROM sim.ae_practice_contacts c WHERE c.connection_id = v_rec.connection_id AND lower(btrim(c.name)) = lower(btrim(v_name)));
    IF v_matches > 1 THEN
      RETURN sim.ae_send_result(p_record, 'failed', 'contact_choice_needed', public.ae_failure_text('contact_choice_needed'), NULL, NULL, NULL,
        jsonb_build_object('candidates', (SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) ORDER BY c.created_at)
                                            FROM sim.ae_practice_contacts c
                                           WHERE c.connection_id = v_rec.connection_id AND lower(btrim(c.name)) = lower(btrim(v_name)))));
    END IF;
    v_contact := (SELECT c.id FROM sim.ae_practice_contacts c WHERE c.connection_id = v_rec.connection_id AND lower(btrim(c.name)) = lower(btrim(v_name)) LIMIT 1);
    IF v_contact IS NULL THEN
      INSERT INTO sim.ae_practice_contacts (connection_id, name) VALUES (v_rec.connection_id, left(btrim(v_name), 200)) RETURNING id INTO v_contact;
    END IF;
  END IF;
  v_number := CASE v_rec.record_kind WHEN 'invoice' THEN 'PL-INV-' WHEN 'credit_note' THEN 'PL-CN-' ELSE 'PL-JNL-' END
              || lpad((SELECT count(*) + 1 FROM sim.ae_practice_documents d WHERE d.connection_id = v_rec.connection_id AND d.kind = v_rec.record_kind)::TEXT, 4, '0');
  INSERT INTO sim.ae_practice_documents (connection_id, record_id, kind, number, contact_id, document_date, total, currency, lines)
  VALUES (v_rec.connection_id, v_rec.id, v_rec.record_kind, v_number, v_contact, (v_ctx #>> '{document,date}')::DATE,
          (SELECT COALESCE(sum((e ->> 'amount')::NUMERIC + (e ->> 'tax_amount')::NUMERIC), 0) FROM jsonb_array_elements(v_ctx #> '{document,lines}') e),
          COALESCE(v_ctx #>> '{document,currency}', 'USD'), v_ctx #> '{document,lines}')
  ON CONFLICT (record_id) DO NOTHING
  RETURNING id INTO v_doc;
  IF v_doc IS NULL THEN v_doc := (SELECT d.id FROM sim.ae_practice_documents d WHERE d.record_id = v_rec.id); END IF;
  RETURN sim.ae_send_result(p_record, 'sent', NULL, NULL, v_doc::TEXT, v_number,
                            CASE WHEN v_contact IS NOT NULL THEN jsonb_build_object('id', v_contact, 'name', v_name) END, NULL);
END;
$$;

-- Read payments and spend from the practice ledger (A7, A8).
CREATE OR REPLACE FUNCTION sim.ae_practice_read(p_connection UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_pay   JSONB;
  v_spend JSONB;
BEGIN
  v_pay := sim.ae_apply_payments(p_connection, COALESCE((
    SELECT jsonb_agg(jsonb_build_object('ledger_document_id', d.id::TEXT, 'ledger_payment_id', p.id::TEXT, 'paid_on', p.paid_on,
                                        'amount', p.amount, 'reference', COALESCE(p.reference, d.number)))
      FROM sim.ae_practice_payments p JOIN sim.ae_practice_documents d ON d.id = p.document_id
     WHERE p.connection_id = p_connection), '[]'::jsonb));
  v_spend := sim.ae_apply_spend(p_connection,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('tracking_code', s.tracking_code, 'ledger_item_id', s.id::TEXT, 'spent_on', s.spent_on,
                                                  'amount', s.amount, 'account_name', s.account_name, 'description', s.description))
                FROM sim.ae_practice_spend s WHERE s.connection_id = p_connection AND NOT s.is_deleted), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(DISTINCT s.tracking_code) FROM sim.project_ledger_settings s
               WHERE s.tracking_code IS NOT NULL AND (sim.ae_project_connection(s.project_id)).id = p_connection), '[]'::jsonb));
  RETURN jsonb_build_object('ok', TRUE, 'payments_added', v_pay -> 'added', 'spend_saved', v_spend -> 'saved', 'spend_removed', v_spend -> 'removed');
END;
$$;

-- The practice ledger as the learner sees it.
CREATE OR REPLACE FUNCTION sim.ae_practice_overview()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_gate JSONB := public.ae_gate('sim');
  v_conn UUID;
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  v_conn := sim.ae_ensure_practice((v_gate ->> 'scope')::UUID);
  RETURN jsonb_build_object('ok', TRUE, 'connection_id', v_conn,
    'documents', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', d.id, 'number', d.number, 'kind', d.kind, 'date', d.document_date,
                                                               'total', d.total, 'currency', d.currency, 'contact', c.name,
                                                               'reference', r.record_reference,
                                                               'paid', (SELECT COALESCE(sum(p.amount), 0) FROM sim.ae_practice_payments p WHERE p.document_id = d.id))
                                            ORDER BY d.created_at DESC)
                             FROM sim.ae_practice_documents d
                             LEFT JOIN sim.ae_practice_contacts c ON c.id = d.contact_id
                             JOIN sim.accounting_records r ON r.id = d.record_id
                            WHERE d.connection_id = v_conn), '[]'::jsonb),
    'contacts', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'created_at', c.created_at) ORDER BY lower(c.name), c.created_at)
                            FROM sim.ae_practice_contacts c WHERE c.connection_id = v_conn), '[]'::jsonb),
    'spend', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'tracking_code', s.tracking_code, 'account_name', s.account_name,
                                                           'spent_on', s.spent_on, 'amount', s.amount, 'description', s.description)
                                        ORDER BY s.spent_on DESC, s.created_at DESC)
                         FROM sim.ae_practice_spend s WHERE s.connection_id = v_conn AND NOT s.is_deleted), '[]'::jsonb),
    'tracking', COALESCE((SELECT jsonb_agg(jsonb_build_object('code', l.code, 'name', l.name) ORDER BY l.code)
                            FROM sim.ledger_lists l WHERE l.connection_id = v_conn AND l.list_kind = 'tracking'), '[]'::jsonb),
    'cost_accounts', COALESCE((SELECT jsonb_agg(l.name ORDER BY l.code) FROM sim.ledger_lists l
                                WHERE l.connection_id = v_conn AND l.list_kind = 'account' AND l.code LIKE '5___'), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION sim.ae_practice_contact_add(p_name TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_gate JSONB := public.ae_gate('sim');
  v_conn UUID;
  v_id   UUID;
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  IF char_length(btrim(COALESCE(p_name, ''))) NOT BETWEEN 1 AND 200 THEN RETURN public.pe_fail('name_invalid'); END IF;
  v_conn := sim.ae_ensure_practice((v_gate ->> 'scope')::UUID);
  INSERT INTO sim.ae_practice_contacts (connection_id, name) VALUES (v_conn, btrim(p_name)) RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'operation', 'created');
END;
$$;

CREATE OR REPLACE FUNCTION sim.ae_practice_pay(p_document UUID, p_amount NUMERIC, p_date DATE, p_reference TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_gate JSONB := public.ae_gate('sim');
  v_doc  sim.ae_practice_documents;
  v_id   UUID;
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  v_doc := (SELECT d FROM sim.ae_practice_documents d JOIN sim.ledger_connections c ON c.id = d.connection_id
             WHERE d.id = p_document AND c.scope_id = (v_gate ->> 'scope')::UUID);
  IF v_doc.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  IF v_doc.kind <> 'invoice' THEN RETURN public.pe_fail('not_an_invoice'); END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RETURN public.pe_fail('amount_invalid'); END IF;
  IF p_amount > v_doc.total - (SELECT COALESCE(sum(p.amount), 0) FROM sim.ae_practice_payments p WHERE p.document_id = v_doc.id) + 0.005 THEN
    RETURN public.pe_fail('amount_too_high');
  END IF;
  INSERT INTO sim.ae_practice_payments (connection_id, document_id, paid_on, amount, reference)
  VALUES (v_doc.connection_id, v_doc.id, COALESCE(p_date, CURRENT_DATE), round(p_amount, 2), left(NULLIF(btrim(COALESCE(p_reference, '')), ''), 200))
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'operation', 'created', 'reference', v_doc.number);
END;
$$;

CREATE OR REPLACE FUNCTION sim.ae_practice_spend_add(p_tracking TEXT, p_account TEXT, p_date DATE, p_amount NUMERIC, p_description TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_gate JSONB := public.ae_gate('sim');
  v_conn UUID;
  v_id   UUID;
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  v_conn := sim.ae_ensure_practice((v_gate ->> 'scope')::UUID);
  IF NOT EXISTS (SELECT 1 FROM sim.ledger_lists l WHERE l.connection_id = v_conn AND l.list_kind = 'tracking' AND l.code = p_tracking) THEN
    RETURN public.pe_fail('tracking_unknown');
  END IF;
  IF char_length(btrim(COALESCE(p_account, ''))) NOT BETWEEN 1 AND 200 THEN RETURN public.pe_fail('account_required'); END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RETURN public.pe_fail('amount_invalid'); END IF;
  IF char_length(COALESCE(p_description, '')) > 500 THEN RETURN public.pe_fail('description_too_long'); END IF;
  INSERT INTO sim.ae_practice_spend (connection_id, tracking_code, account_name, spent_on, amount, description)
  VALUES (v_conn, p_tracking, btrim(p_account), COALESCE(p_date, CURRENT_DATE), round(p_amount, 2), NULLIF(btrim(COALESCE(p_description, '')), ''))
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'operation', 'created');
END;
$$;

CREATE OR REPLACE FUNCTION sim.ae_practice_spend_remove(p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_gate JSONB := public.ae_gate('sim');
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  UPDATE sim.ae_practice_spend s SET is_deleted = TRUE, updated_at = NOW()
    FROM sim.ledger_connections c
   WHERE s.id = p_id AND c.id = s.connection_id AND c.scope_id = (v_gate ->> 'scope')::UUID AND NOT s.is_deleted;
  IF NOT FOUND THEN RETURN public.pe_fail('not_found'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'id', p_id, 'operation', 'deleted');
END;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Part E — worker entry points (service role only)
-- ═════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.ae_w_send_context(p_schema TEXT, p_record UUID)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT CASE WHEN p_schema = 'sim' THEN sim.ae_send_context(p_record) ELSE public.ae_send_context(p_record) END; $$;

CREATE OR REPLACE FUNCTION public.ae_w_send_result(p_schema TEXT, p_record UUID, p_outcome TEXT, p_code TEXT, p_message TEXT,
                                                   p_ledger_id TEXT, p_ledger_number TEXT, p_contact JSONB, p_detail JSONB)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT CASE WHEN p_schema = 'sim' THEN sim.ae_send_result(p_record, p_outcome, p_code, p_message, p_ledger_id, p_ledger_number, p_contact, p_detail)
                  ELSE public.ae_send_result(p_record, p_outcome, p_code, p_message, p_ledger_id, p_ledger_number, p_contact, p_detail) END; $$;

CREATE OR REPLACE FUNCTION public.ae_w_read_context(p_schema TEXT, p_connection UUID, p_kind TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT CASE WHEN p_schema = 'sim' THEN sim.ae_read_context(p_connection, p_kind) ELSE public.ae_read_context(p_connection, p_kind) END; $$;

CREATE OR REPLACE FUNCTION public.ae_w_apply_payments(p_schema TEXT, p_connection UUID, p_items JSONB)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT CASE WHEN p_schema = 'sim' THEN sim.ae_apply_payments(p_connection, p_items) ELSE public.ae_apply_payments(p_connection, p_items) END; $$;

CREATE OR REPLACE FUNCTION public.ae_w_apply_spend(p_schema TEXT, p_connection UUID, p_items JSONB, p_done JSONB)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT CASE WHEN p_schema = 'sim' THEN sim.ae_apply_spend(p_connection, p_items, p_done) ELSE public.ae_apply_spend(p_connection, p_items, p_done) END; $$;

CREATE OR REPLACE FUNCTION public.ae_w_practice_read(p_connection UUID)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT sim.ae_practice_read(p_connection); $$;

-- Token renewed by the worker after a refresh (Platform live ledgers).
CREATE OR REPLACE FUNCTION public.ae_w_token_save(p_connection UUID, p_token_box TEXT, p_expires_at TIMESTAMPTZ)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
BEGIN
  IF NULLIF(btrim(COALESCE(p_token_box, '')), '') IS NULL THEN RETURN public.pe_fail('token_missing'); END IF;
  UPDATE public.ledger_connection_tokens SET token_box = p_token_box, expires_at = p_expires_at, updated_at = NOW()
   WHERE connection_id = p_connection;
  RETURN jsonb_build_object('ok', FOUND);
END;
$$;

-- The ledger refused the sign-in (token could not be renewed): the connection needs reconnecting (A13).
CREATE OR REPLACE FUNCTION public.ae_w_connection_problem(p_connection UUID, p_message TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_conn public.ledger_connections;
BEGIN
  v_conn := (SELECT c FROM public.ledger_connections c WHERE c.id = p_connection);
  IF v_conn.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  UPDATE public.ledger_connections SET status = 'needs_reconnect', last_error = left(p_message, 1000), updated_at = NOW()
   WHERE id = v_conn.id AND status = 'connected';
  IF FOUND THEN
    PERFORM public.ae_notify('public', v_conn.scope_id, 'accounting_needs_reconnect', jsonb_build_object('connection', v_conn.name), 'connections');
  END IF;
  UPDATE public.accounting_records SET status = 'failed', failure_code = 'connection_needs_reconnect',
         failure_message = public.ae_failure_text('connection_needs_reconnect'), updated_at = NOW()
   WHERE connection_id = v_conn.id AND status = 'waiting';
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- Connections due a read now: payments every N hours; spend once a day at the organisation's hour (its time zone).
CREATE OR REPLACE FUNCTION public.ae_w_due_reads(p_kind TEXT)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  WITH all_conn AS (
    SELECT 'public'::TEXT AS sch, c.id, c.provider, c.scope_id, c.last_payment_read_at, c.last_spend_read_at
      FROM public.ledger_connections c WHERE c.status = 'connected' AND c.provider IN ('xero', 'sage_bca')
    UNION ALL
    SELECT 'sim', c.id, c.provider, c.scope_id, c.last_payment_read_at, c.last_spend_read_at
      FROM sim.ledger_connections c WHERE c.status = 'connected' AND c.provider = 'practice'),
  due AS (
    SELECT a.*, public.ae_settings(public.ae_scope_account(a.sch, a.scope_id)) AS st,
           public.ae_time_zone(a.sch, a.scope_id) AS tz
      FROM all_conn a)
  SELECT COALESCE(jsonb_agg(jsonb_build_object('schema', d.sch, 'connection_id', d.id, 'provider', d.provider)), '[]'::jsonb)
    FROM due d
   WHERE (p_kind = 'payments' AND (d.last_payment_read_at IS NULL OR d.last_payment_read_at + make_interval(hours => (d.st).payment_read_hours) <= NOW() + INTERVAL '2 minutes'))
      OR (p_kind = 'spend' AND extract(hour FROM NOW() AT TIME ZONE d.tz)::INTEGER = (d.st).spend_read_hour
          AND (d.last_spend_read_at IS NULL OR (d.last_spend_read_at AT TIME ZONE d.tz)::DATE < (NOW() AT TIME ZONE d.tz)::DATE));
$$;

-- ── Grants ───────────────────────────────────────────────────────────────────
DO $do$
DECLARE
  f TEXT;
BEGIN
  -- Internal helpers: nobody but the server.
  FOREACH f IN ARRAY ARRAY[
    'public.ae_fill(text, text)', 'public.ae_scope_account(text, uuid)', 'public.ae_on(text, uuid, uuid)', 'public.ae_my_scope(text)',
    'public.ae_is_finance(uuid)', 'public.ae_can_manage(text, uuid)', 'public.ae_gate(text)', 'public.ae_project_scope(text, uuid)',
    'public.ae_can_see_project(text, uuid)', 'public.ae_can_edit_project(text, uuid)', 'public.ae_settings(uuid)',
    'public.ae_org_currency(text, uuid)', 'public.ae_time_zone(text, uuid)', 'public.ae_manager_user_ids(uuid)',
    'public.ae_page_path(text, text)', 'public.ae_notify(text, uuid, text, jsonb, text)', 'public.ae_failure_text(text)',
    'public.ae_project_connection(uuid)', 'sim.ae_project_connection(uuid)', 'public.ae_mapping_missing(uuid)', 'sim.ae_mapping_missing(uuid)',
    'public.ae_dispatch(uuid)', 'sim.ae_dispatch(uuid)', 'public.ae_queue(text, uuid)', 'sim.ae_queue(text, uuid)',
    'public.ae_refresh_connection(uuid)', 'sim.ae_refresh_connection(uuid)',
    'public.ae_export_rows(uuid, date, date, uuid, boolean, uuid)', 'sim.ae_export_rows(uuid, date, date, uuid, boolean, uuid)',
    'public.ae_send_context(uuid)', 'sim.ae_send_context(uuid)',
    'public.ae_send_result(uuid, text, text, text, text, text, jsonb, jsonb)', 'sim.ae_send_result(uuid, text, text, text, text, text, jsonb, jsonb)',
    'public.ae_read_context(uuid, text)', 'sim.ae_read_context(uuid, text)', 'public.ae_apply_payments(uuid, jsonb)', 'sim.ae_apply_payments(uuid, jsonb)',
    'public.ae_apply_spend(uuid, jsonb, jsonb)', 'sim.ae_apply_spend(uuid, jsonb, jsonb)',
    'sim.ae_ensure_practice(uuid)', 'sim.ae_practice_deliver(uuid)', 'sim.ae_practice_read(uuid)',
    'public.ae_connect_complete(text, uuid, text, text, text, text, timestamptz)', 'public.ae_connect_context(uuid, uuid)',
    'public.ae_lists_save(uuid, jsonb)',
    'public.ae_w_send_context(text, uuid)', 'public.ae_w_send_result(text, uuid, text, text, text, text, text, jsonb, jsonb)',
    'public.ae_w_read_context(text, uuid, text)', 'public.ae_w_apply_payments(text, uuid, jsonb)',
    'public.ae_w_apply_spend(text, uuid, jsonb, jsonb)', 'public.ae_w_practice_read(uuid)', 'public.ae_w_token_save(uuid, text, timestamptz)',
    'public.ae_w_connection_problem(uuid, text)', 'public.ae_w_due_reads(text)',
    'public.ae_trg_invoice_issued()', 'sim.ae_trg_invoice_issued()', 'public.ae_trg_credit_note()', 'sim.ae_trg_credit_note()',
    'public.ae_trg_payment_guard()', 'sim.ae_trg_payment_guard()', 'public.ae_trg_actual_guard()', 'sim.ae_trg_actual_guard()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  -- Page functions: signed-in people (each checks who they are).
  FOREACH f IN ARRAY ARRAY[
    'public.ae_overview()', 'sim.ae_overview()', 'public.ae_records(text)', 'sim.ae_records(text)',
    'public.ae_record_retry(uuid)', 'sim.ae_record_retry(uuid)', 'public.ae_connection_remove(uuid)', 'sim.ae_connection_remove(uuid)',
    'public.ae_mapping_get(uuid)', 'sim.ae_mapping_get(uuid)', 'public.ae_mapping_save(uuid, jsonb)', 'sim.ae_mapping_save(uuid, jsonb)',
    'public.ae_project_ledger_get(uuid)', 'sim.ae_project_ledger_get(uuid)',
    'public.ae_project_ledger_save(uuid, uuid, text, text)', 'sim.ae_project_ledger_save(uuid, uuid, text, text)',
    'public.ae_client_ledger_get(uuid)', 'sim.ae_client_ledger_get(uuid)',
    'public.ae_client_ledger_link(uuid, uuid, text, text)', 'sim.ae_client_ledger_link(uuid, uuid, text, text)',
    'public.ae_invoice_ledger(uuid)', 'sim.ae_invoice_ledger(uuid)', 'public.ae_refresh_now(uuid)', 'sim.ae_refresh_now(uuid)',
    'public.ae_project_refresh(uuid)', 'sim.ae_project_refresh(uuid)', 'public.ae_project_actuals_info(uuid)', 'sim.ae_project_actuals_info(uuid)',
    'public.ae_export(date, date, uuid, boolean, text)', 'sim.ae_export(date, date, uuid, boolean, text)',
    'public.ae_export_batches()', 'sim.ae_export_batches()', 'public.ae_export_batch_rows(uuid)', 'sim.ae_export_batch_rows(uuid)',
    'public.ae_connection_save(uuid, text, text, boolean)', 'public.ae_connect_begin(uuid)', 'public.ae_connection_can_manage(uuid)',
    'public.ae_settings_save(integer, integer)',
    'sim.ae_practice_overview()', 'sim.ae_practice_contact_add(text)', 'sim.ae_practice_pay(uuid, numeric, date, text)',
    'sim.ae_practice_spend_add(text, text, date, numeric, text)', 'sim.ae_practice_spend_remove(uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END
$do$;

-- Check: both schemas have the page functions and the triggers.
SELECT n.nspname AS schema_name, count(*) FILTER (WHERE p.proname LIKE 'ae\_%') AS ae_functions
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public', 'sim')
 GROUP BY n.nspname ORDER BY 1;
SELECT event_object_schema, event_object_table, trigger_name
  FROM information_schema.triggers WHERE trigger_name LIKE 'trg\_ae\_%' ORDER BY 1, 2, 3;

DO $$ BEGIN RAISE NOTICE 'v1751_accounting_export_functions.sql completed'; END $$;
