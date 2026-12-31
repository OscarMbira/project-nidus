-- =============================================================================
-- v1725 — v1371 Client and donor portal with evidence — shared helpers and the guest functions
-- PRD: projectprd/v1371_client_donor_portal_evidence_PRD.md · Plan: projectplan/v1371_client_donor_portal_evidence_plan.md
--
-- Guests never sign in to Supabase (P2). The guest page calls these functions with the anon key:
--   portal_guest_branding(slug, token)   organisation logo / colours, portal name and wording for the sign-in step
--   portal_guest_start(slug, token)      checks the personal link and emails a 6-digit code (P8: 10 minutes, 5 tries)
--   portal_guest_verify(slug, token, code)  checks the code and returns a visit token (P8: 8 hours)
--   portal_guest_view(visit)             the switched-on sections of the portal (P3, P6, P7)
--   portal_guest_decide(visit, signoff, decision, comment)  accept / reject a milestone (P4, P5, P14)
--   portal_guest_open_report(visit, report)  logs that a report was read (P13)
--   portal_guest_sign_out(visit)
-- portal_guest_file_location(visit, kind, id) is for the portal-file Edge Function only (service role).
-- Personal links, codes and visit tokens are stored as SHA-256 hashes only. Guest emails go through the
-- background job 'portal.email' (handler builds the link from SITE_URL). Texts are database rows (rule 25.1).
-- Requires v1724. Idempotent.
-- =============================================================================

-- ── 0. Helpers ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pe_hash(p_text TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT encode(sha256(convert_to(COALESCE(p_text, ''), 'UTF8')), 'hex');
$$;

-- 64 hex characters (two random UUIDs, 244 random bits) for personal links and visit tokens.
CREATE OR REPLACE FUNCTION public.pe_random_token()
RETURNS TEXT
LANGUAGE sql VOLATILE
AS $$
  SELECT replace(gen_random_uuid()::TEXT, '-', '') || replace(gen_random_uuid()::TEXT, '-', '');
$$;

-- A 6-digit code from the random part of a UUID.
CREATE OR REPLACE FUNCTION public.pe_random_code()
RETURNS TEXT
LANGUAGE sql VOLATILE
AS $$
  SELECT lpad(((('x' || substr(replace(gen_random_uuid()::TEXT, '-', ''), 13, 8))::bit(32)::bigint) % 1000000)::TEXT, 6, '0');
$$;

-- Effective settings of an organisation: its own row, else the system row (P8).
CREATE OR REPLACE FUNCTION public.pe_settings(p_account UUID)
RETURNS public.portal_settings
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT s FROM public.portal_settings s
   WHERE s.account_id = p_account OR s.account_id IS NULL
   ORDER BY (s.account_id IS NULL), s.created_at
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.pe_portal_project(p_schema TEXT, p_portal UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN p_schema = 'sim'
              THEN (SELECT c.practice_project_id FROM sim.client_portal_configs c WHERE c.id = p_portal)
              ELSE (SELECT c.project_id FROM public.client_portal_configs c WHERE c.id = p_portal) END;
$$;

-- Module check (step 0). Guests have no sign-in, so a Platform organisation's plan decides (p_auth NULL).
CREATE OR REPLACE FUNCTION public.pe_module_on(p_schema TEXT, p_account UUID, p_auth UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT p_account IS NOT NULL
     AND public.ma_app(p_schema, p_account) IN ('platform', 'simulator')
     AND public.module_available_for('portal_evidence', public.ma_app(p_schema, p_account), p_auth, p_account);
$$;

-- Does the signed-in person manage this project's portal? Project manager or a PMO admin of its organisation
-- (Platform, P10); the learner who owns the practice project (Simulator).
CREATE OR REPLACE FUNCTION public.pe_is_manager(p_schema TEXT, p_project UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN p_project IS NULL OR auth.uid() IS NULL THEN FALSE
              WHEN p_schema = 'sim' THEN EXISTS (SELECT 1 FROM sim.practice_projects pp
                                                   WHERE pp.id = p_project AND pp.user_id = auth.uid()
                                                     AND NOT COALESCE(pp.is_deleted, FALSE))
              ELSE p_project IN (SELECT public.pe_manager_project_ids()) END;
$$;

-- Can the signed-in person see this project (team members prepare evidence drafts, P10)?
CREATE OR REPLACE FUNCTION public.pe_is_member(p_schema TEXT, p_project UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN p_project IS NULL OR auth.uid() IS NULL THEN FALSE
              WHEN p_schema = 'sim' THEN p_project IN (SELECT sim.auth_user_visible_practice_project_ids())
              ELSE p_project IN (SELECT public.auth_user_accessible_project_ids()) END;
$$;

-- Section names and terms in the portal's audience wording (P7).
CREATE OR REPLACE FUNCTION public.pe_wording(p_audience TEXT)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT COALESCE(jsonb_object_agg(t.text_key, CASE WHEN p_audience = 'donor' THEN t.donor_text ELSE t.client_text END), '{}'::jsonb)
    FROM public.portal_text_catalogue t WHERE t.is_active;
$$;

-- "h***@company.example" — enough for a guest to recognise where the code went.
CREATE OR REPLACE FUNCTION public.pe_mask_email(p_email TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN position('@' IN COALESCE(p_email, '')) < 2 THEN '***'
              ELSE left(p_email, 1) || '***' || substr(p_email, position('@' IN p_email)) END;
$$;

-- Queue one guest email (Platform only; the Simulator never emails, P11). Subject and body come from
-- public.background_job_messages; p_path (optional) becomes the link <SITE_URL><path> in the handler.
CREATE OR REPLACE FUNCTION public.pe_guest_email(p_to TEXT, p_message_key TEXT, p_vars JSONB, p_path TEXT,
                                                 p_dedupe_key TEXT, p_account UUID)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_msg public.background_job_messages;
BEGIN
  IF COALESCE(btrim(p_to), '') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN RETURN NULL; END IF;
  v_msg := (SELECT m FROM public.background_job_messages m WHERE m.message_key = p_message_key);
  IF v_msg.message_key IS NULL THEN RAISE EXCEPTION 'pe_guest_email: unknown message key %', p_message_key; END IF;
  RETURN public.enqueue_background_job('portal.email',
    jsonb_strip_nulls(jsonb_build_object('to', lower(btrim(p_to)),
      'subject', left(public.bj_render(v_msg.title, p_vars), 300),
      'body', public.bj_render(v_msg.body, p_vars),
      'path', p_path)),
    NULL, p_dedupe_key, p_account);
END;
$$;

-- In-app notice (+ email) to the project manager of a portal's project (P9).
CREATE OR REPLACE FUNCTION public.pe_notify_manager(p_schema TEXT, p_project UUID, p_message_key TEXT, p_vars JSONB,
                                                    p_action_url TEXT, p_entity_type TEXT, p_entity_id UUID,
                                                    p_email BOOLEAN, p_dedupe_key TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_msg     public.background_job_messages;
  v_user    UUID;
  v_title   TEXT;
  v_body    TEXT;
  v_email   TEXT;
  v_account UUID := public.ma_project_account(p_schema, p_project);
BEGIN
  v_user := CASE WHEN p_schema = 'sim'
                 THEN (SELECT COALESCE(public.ma_user(pp.project_manager_user_id), public.ma_user(pp.user_id))
                         FROM sim.practice_projects pp WHERE pp.id = p_project)
                 ELSE (SELECT public.ma_user(p.project_manager_user_id) FROM public.projects p WHERE p.id = p_project) END;
  IF v_user IS NULL THEN RETURN; END IF;
  v_msg := (SELECT m FROM public.background_job_messages m WHERE m.message_key = p_message_key);
  IF v_msg.message_key IS NULL THEN RAISE EXCEPTION 'pe_notify_manager: unknown message key %', p_message_key; END IF;
  v_title := public.bj_render(v_msg.title, p_vars);
  v_body := public.bj_render(v_msg.body, p_vars);
  INSERT INTO public.notifications (user_id, notification_type, notification_category, title, message,
                                    related_entity_type, related_entity_id, delivery_method, action_url, action_label,
                                    notification_data, project_id)
  VALUES (v_user, 'info', 'client_portal', left(v_title, 200), v_body, p_entity_type, p_entity_id, 'in_app',
          p_action_url, 'Open', jsonb_build_object('schema', p_schema, 'message_key', p_message_key, 'source', 'portal_evidence'),
          CASE WHEN p_schema = 'public' THEN p_project END);
  IF p_email AND p_schema = 'public' THEN
    v_email := (SELECT NULLIF(btrim(u.email), '') FROM public.users u WHERE u.id = v_user AND NOT COALESCE(u.is_deleted, FALSE));
    IF v_email IS NOT NULL THEN
      PERFORM public.enqueue_background_job('portal.email',
        jsonb_strip_nulls(jsonb_build_object('to', lower(v_email), 'subject', left(v_title, 300), 'body', v_body,
                                             'path', p_action_url)),
        NULL, CASE WHEN p_dedupe_key IS NOT NULL THEN p_dedupe_key || ':' || v_user::TEXT END, v_account);
    END IF;
  END IF;
END;
$$;

-- Activity row (Platform guests only, P13).
CREATE OR REPLACE FUNCTION public.pe_log(p_portal UUID, p_guest UUID, p_kind TEXT, p_item_type TEXT, p_item UUID, p_detail TEXT)
RETURNS VOID
LANGUAGE sql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  INSERT INTO public.portal_activity (portal_id, guest_id, kind, item_type, item_id, detail)
  VALUES (p_portal, p_guest, p_kind, p_item_type, p_item, left(p_detail, 300));
$$;

-- The guest a personal link belongs to, if the link can still be used.
CREATE OR REPLACE FUNCTION public.pe_link_guest(p_slug TEXT, p_token TEXT)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT g.id
    FROM public.client_portal_guests g
    JOIN public.client_portal_configs c ON c.id = g.portal_id
    JOIN public.projects p ON p.id = c.project_id
   WHERE lower(c.portal_slug) = lower(btrim(COALESCE(p_slug, '')))
     AND g.access_token_hash = public.pe_hash(btrim(COALESCE(p_token, '')))
     AND length(btrim(COALESCE(p_token, ''))) >= 32
     AND g.status = 'active' AND NOT g.is_deleted
     AND (g.expires_at IS NULL OR g.expires_at > NOW())
     AND c.is_active AND NOT c.is_deleted AND NOT COALESCE(p.is_deleted, FALSE)
     AND public.pe_module_on('public', p.account_id, NULL)
   LIMIT 1;
$$;

-- The guest of a visit token, if the visit is still open (P8: visit length; revoke ends it at once).
CREATE OR REPLACE FUNCTION public.pe_visit_guest(p_visit TEXT)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT g.id
    FROM public.client_portal_sessions s
    JOIN public.client_portal_guests g ON g.id = s.guest_id
    JOIN public.client_portal_configs c ON c.id = g.portal_id
    JOIN public.projects p ON p.id = c.project_id
   WHERE s.visit_token_hash = public.pe_hash(btrim(COALESCE(p_visit, '')))
     AND length(btrim(COALESCE(p_visit, ''))) >= 32
     AND s.session_ended_at IS NULL AND s.expires_at > NOW()
     AND g.status = 'active' AND NOT g.is_deleted
     AND (g.expires_at IS NULL OR g.expires_at > NOW())
     AND c.is_active AND NOT c.is_deleted AND NOT COALESCE(p.is_deleted, FALSE)
     AND public.pe_module_on('public', p.account_id, NULL)
   LIMIT 1;
$$;

-- Organisation look of a portal (P12).
CREATE OR REPLACE FUNCTION public.pe_branding(p_account UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT jsonb_build_object(
    'organisation_name', COALESCE(NULLIF(btrim(b.app_display_name), ''), NULLIF(btrim(a.account_display_name), ''), a.account_name),
    'logo_url', COALESCE(b.primary_logo_url, a.logo_url),
    'primary_color', COALESCE(b.primary_color, a.brand_color),
    'accent_color', b.accent_color,
    'button_color', b.button_color,
    'header_bg_color', b.header_bg_color)
    FROM public.accounts a
    LEFT JOIN LATERAL (SELECT ob.* FROM public.organisation_branding ob
                        WHERE ob.account_id = a.id AND ob.is_active AND NOT ob.is_deleted
                        ORDER BY ob.updated_at DESC LIMIT 1) b ON TRUE
   WHERE a.id = p_account;
$$;

-- ── 1. What a guest sees (public and sim; sim = "View as client", P11) ───────
CREATE OR REPLACE FUNCTION public.pe_portal_payload(p_schema TEXT, p_portal UUID, p_guest UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_project  UUID := public.pe_portal_project(p_schema, p_portal);
  v_account  UUID := public.ma_project_account(p_schema, v_project);
  v_audience TEXT;
  v_name     TEXT;
  v_slug     TEXT;
  v_wording  JSONB;
  v_sections TEXT[];
  v_manager  UUID;
  v_out      JSONB;
BEGIN
  IF v_project IS NULL THEN RETURN NULL; END IF;
  IF p_schema = 'sim' THEN
    v_audience := (SELECT c.audience FROM sim.client_portal_configs c WHERE c.id = p_portal);
    v_name := (SELECT c.portal_name FROM sim.client_portal_configs c WHERE c.id = p_portal);
    v_slug := (SELECT c.portal_slug FROM sim.client_portal_configs c WHERE c.id = p_portal);
    v_sections := ARRAY(SELECT s.section_key FROM sim.client_portal_sections s WHERE s.portal_id = p_portal AND s.is_visible);
    v_manager := (SELECT COALESCE(public.ma_user(pp.project_manager_user_id), public.ma_user(pp.user_id))
                    FROM sim.practice_projects pp WHERE pp.id = v_project);
  ELSE
    v_audience := (SELECT c.audience FROM public.client_portal_configs c WHERE c.id = p_portal);
    v_name := (SELECT c.portal_name FROM public.client_portal_configs c WHERE c.id = p_portal);
    v_slug := (SELECT c.portal_slug FROM public.client_portal_configs c WHERE c.id = p_portal);
    v_sections := ARRAY(SELECT s.section_key FROM public.client_portal_sections s WHERE s.portal_id = p_portal AND s.is_visible);
    v_manager := (SELECT public.ma_user(p.project_manager_user_id) FROM public.projects p WHERE p.id = v_project);
  END IF;
  v_wording := public.pe_wording(v_audience);

  v_out := jsonb_build_object(
    'schema', p_schema,
    'portal', jsonb_build_object('id', p_portal, 'name', v_name, 'slug', v_slug, 'audience', v_audience),
    'branding', public.pe_branding(v_account),
    'wording', v_wording,
    'regional', (SELECT jsonb_build_object('date_format', r.date_format, 'time_format', r.time_format, 'time_zone', r.time_zone,
                                           'currency_code', r.currency_code, 'decimal_places', r.decimal_places,
                                           'number_grouping', r.number_grouping, 'locale', r.locale,
                                           'negative_number_style', r.negative_number_style)
                   FROM public.organisation_regional_format_settings r
                  WHERE r.account_id = v_account AND NOT r.is_deleted LIMIT 1),
    'sections', (SELECT COALESCE(jsonb_agg(jsonb_build_object('key', t.text_key,
                          'label', CASE WHEN v_audience = 'donor' THEN t.donor_text ELSE t.client_text END) ORDER BY t.sort_order), '[]'::jsonb)
                   FROM public.portal_text_catalogue t
                  WHERE t.kind = 'section' AND t.is_active AND t.text_key = ANY (v_sections)),
    'manager', jsonb_build_object('name', public.bac_user_name(v_manager),
                                  'email', (SELECT u.email FROM public.users u WHERE u.id = v_manager)),
    'guest', CASE WHEN p_guest IS NULL THEN NULL ELSE
               (SELECT jsonb_build_object('name', g.guest_name, 'email', g.guest_email, 'expires_at', g.expires_at)
                  FROM public.client_portal_guests g WHERE g.id = p_guest) END,
    'project', (SELECT jsonb_build_object('name', x.project_name, 'code', x.project_code, 'planned_start', x.ps, 'planned_end', x.pe,
                                          'actual_start', x.acs, 'actual_end', x.ace, 'health', x.health)
                  FROM (SELECT p.project_name, p.project_code, p.planned_start_date ps, p.planned_end_date pe,
                               p.actual_start_date acs, p.actual_end_date ace, p.health_status health
                          FROM public.projects p WHERE p_schema = 'public' AND p.id = v_project
                        UNION ALL
                        SELECT pp.project_name, COALESCE(pp.project_code, pp.practice_code), pp.planned_start_date, pp.planned_end_date,
                               pp.actual_start_date, pp.actual_end_date, pp.health_status
                          FROM sim.practice_projects pp WHERE p_schema = 'sim' AND pp.id = v_project) x LIMIT 1));

  -- Overview: latest status update and milestone counts.
  IF 'overview' = ANY (v_sections) THEN
    v_out := v_out || jsonb_build_object('overview', jsonb_build_object(
      'status', (SELECT jsonb_build_object('rag', u.rag, 'note', u.note, 'at', u.created_at)
                   FROM (SELECT su.rag, su.note, su.created_at FROM public.project_status_updates su
                          WHERE p_schema = 'public' AND su.project_id = v_project AND NOT su.is_deleted
                         UNION ALL
                         SELECT su.rag, su.note, su.created_at FROM sim.practice_project_status_updates su
                          WHERE p_schema = 'sim' AND su.practice_project_id = v_project AND NOT su.is_deleted) u
                  ORDER BY u.created_at DESC LIMIT 1),
      'milestones_total', (SELECT count(*) FROM (SELECT m.id FROM public.milestones m WHERE p_schema = 'public' AND m.project_id = v_project AND NOT m.is_deleted
                                                 UNION ALL SELECT m.id FROM sim.milestones m WHERE p_schema = 'sim' AND m.project_id = v_project AND NOT m.is_deleted) z),
      'milestones_achieved', (SELECT count(*) FROM (SELECT m.id FROM public.milestones m WHERE p_schema = 'public' AND m.project_id = v_project AND NOT m.is_deleted AND m.status = 'achieved'
                                                    UNION ALL SELECT m.id FROM sim.milestones m WHERE p_schema = 'sim' AND m.project_id = v_project AND NOT m.is_deleted AND m.status = 'achieved') z)));
  END IF;

  -- Milestones with their latest sign-off; waiting sign-offs carry their evidence snapshot (P4).
  IF 'milestones' = ANY (v_sections) OR 'overview' = ANY (v_sections) THEN
    v_out := v_out || jsonb_build_object('milestones', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'id', m.id, 'name', m.milestone_name, 'target_date', m.target_date, 'forecast_date', m.forecast_date,
               'actual_date', m.actual_date, 'status', m.status,
               'signoff', so.j) ORDER BY m.sequence_order, m.target_date, m.milestone_name), '[]'::jsonb)
        FROM (SELECT mm.id, mm.milestone_name, mm.target_date, mm.forecast_date, mm.actual_date, mm.status, mm.sequence_order
                FROM public.milestones mm WHERE p_schema = 'public' AND mm.project_id = v_project AND NOT mm.is_deleted
              UNION ALL
              SELECT mm.id, mm.milestone_name, mm.target_date, mm.forecast_date, mm.actual_date, mm.status, mm.sequence_order
                FROM sim.milestones mm WHERE p_schema = 'sim' AND mm.project_id = v_project AND NOT mm.is_deleted) m
        LEFT JOIN LATERAL (
          SELECT jsonb_build_object('id', s.id, 'reference', s.ref, 'status', s.status, 'sent_at', s.sent_at,
                                    'decided_at', s.decided_at, 'decided_name', s.decided_name, 'comment', s.comment,
                                    'evidence', CASE WHEN s.status = 'waiting' THEN s.snap END) AS j
            FROM (SELECT ps.id, ps.signoff_reference ref, ps.status, ps.sent_at, ps.decided_at, ps.decided_name, ps.comment, ps.evidence_snapshot snap
                    FROM public.portal_signoffs ps WHERE p_schema = 'public' AND ps.portal_id = p_portal AND ps.milestone_id = m.id AND ps.status <> 'withdrawn'
                  UNION ALL
                  SELECT ps.id, ps.signoff_reference, ps.status, ps.sent_at, ps.decided_at, ps.decided_name, ps.comment, ps.evidence_snapshot
                    FROM sim.portal_signoffs ps WHERE p_schema = 'sim' AND ps.portal_id = p_portal AND ps.milestone_id = m.id AND ps.status <> 'withdrawn') s
           ORDER BY s.sent_at DESC LIMIT 1) so ON TRUE));
  END IF;

  -- Published evidence with its files (names only; links come from portal-file, P6).
  IF 'evidence' = ANY (v_sections) THEN
    v_out := v_out || jsonb_build_object('evidence', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', e.id, 'reference', e.ref, 'title', e.title, 'note', e.note,
                                                   'milestone_id', e.milestone_id, 'published_at', e.published_at,
                                                   'files', e.files) ORDER BY e.published_at DESC, e.title), '[]'::jsonb)
        FROM (SELECT i.id, i.evidence_reference ref, i.title, i.note, i.milestone_id, i.published_at,
                     (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.file_name, 'mime_type', f.mime_type, 'size', f.file_size)
                                                ORDER BY f.added_at), '[]'::jsonb)
                        FROM public.portal_evidence_files f WHERE f.item_id = i.id AND NOT f.is_deleted) files
                FROM public.portal_evidence_items i
               WHERE p_schema = 'public' AND i.portal_id = p_portal AND i.status = 'published' AND NOT i.is_deleted
              UNION ALL
              SELECT i.id, i.evidence_reference, i.title, i.note, i.milestone_id, i.published_at,
                     (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.file_name, 'mime_type', f.mime_type, 'size', f.file_size)
                                                ORDER BY f.added_at), '[]'::jsonb)
                        FROM sim.portal_evidence_files f WHERE f.item_id = i.id AND NOT f.is_deleted)
                FROM sim.portal_evidence_items i
               WHERE p_schema = 'sim' AND i.portal_id = p_portal AND i.status = 'published' AND NOT i.is_deleted) e));
  END IF;

  -- Invoices of this project that were issued (no drafts, P3).
  IF 'invoices' = ANY (v_sections) THEN
    v_out := v_out || jsonb_build_object('invoices', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('reference', x.invoice_reference, 'status', x.status,
               'invoice_date', x.invoice_date, 'due_date', x.due_date, 'currency', x.currency,
               'amount', x.gross_amount, 'paid', x.amount_paid,
               'outstanding', GREATEST(x.gross_amount - x.amount_paid, 0)) ORDER BY x.invoice_date DESC NULLS LAST, x.invoice_reference), '[]'::jsonb)
        FROM (SELECT ci.invoice_reference, ci.status, ci.invoice_date, ci.due_date, ci.currency, ci.gross_amount, ci.amount_paid
                FROM public.client_invoices ci WHERE p_schema = 'public' AND ci.project_id = v_project AND ci.status IN ('issued', 'part_paid', 'paid')
              UNION ALL
              SELECT ci.invoice_reference, ci.status, ci.invoice_date, ci.due_date, ci.currency, ci.gross_amount, ci.amount_paid
                FROM sim.client_invoices ci WHERE p_schema = 'sim' AND ci.project_id = v_project AND ci.status IN ('issued', 'part_paid', 'paid')) x));
  END IF;

  -- Only the risks and issues the team shared, with the client summary and status (P3).
  IF 'risks_issues' = ANY (v_sections) THEN
    v_out := v_out || jsonb_build_object('risks_issues', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('type', x.item_type, 'reference', x.ref, 'title', x.title,
                                                   'status', x.status, 'summary', x.client_summary, 'shared_at', x.shared_at)
                                ORDER BY x.item_type DESC, x.title), '[]'::jsonb)
        FROM (SELECT si.item_type, si.client_summary, si.shared_at,
                     COALESCE(r.risk_code, r.risk_identifier, i.issue_code, i.issue_identifier) ref,
                     COALESCE(r.risk_title, i.issue_title) title, COALESCE(r.status, i.status) status
                FROM public.portal_shared_items si
                LEFT JOIN public.risks r ON si.item_type = 'risk' AND r.id = si.item_id AND NOT COALESCE(r.is_deleted, FALSE)
                LEFT JOIN public.issues i ON si.item_type = 'issue' AND i.id = si.item_id AND NOT COALESCE(i.is_deleted, FALSE)
               WHERE p_schema = 'public' AND si.portal_id = p_portal AND (r.id IS NOT NULL OR i.id IS NOT NULL)
              UNION ALL
              SELECT si.item_type, si.client_summary, si.shared_at,
                     COALESCE(r.risk_code, i.issue_code, i.issue_identifier), COALESCE(r.risk_title, i.issue_title), COALESCE(r.status, i.status)
                FROM sim.portal_shared_items si
                LEFT JOIN sim.practice_risks r ON si.item_type = 'risk' AND r.id = si.item_id AND NOT COALESCE(r.is_deleted, FALSE)
                LEFT JOIN sim.practice_issues i ON si.item_type = 'issue' AND i.id = si.item_id AND NOT COALESCE(i.is_deleted, FALSE)
               WHERE p_schema = 'sim' AND si.portal_id = p_portal AND (r.id IS NOT NULL OR i.id IS NOT NULL)) x));
  END IF;

  -- Published reports (P7): a highlight report snapshot, or a PDF file (link from portal-file).
  IF 'reports' = ANY (v_sections) THEN
    v_out := v_out || jsonb_build_object('reports', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'title', x.title, 'published_at', x.published_at,
                                                   'snapshot', x.snapshot, 'file_name', x.file_name) ORDER BY x.published_at DESC), '[]'::jsonb)
        FROM (SELECT r.id, r.kind, r.title, r.published_at, r.snapshot, r.file_name FROM public.portal_reports r
               WHERE p_schema = 'public' AND r.portal_id = p_portal AND r.unpublished_at IS NULL
              UNION ALL
              SELECT r.id, r.kind, r.title, r.published_at, r.snapshot, r.file_name FROM sim.portal_reports r
               WHERE p_schema = 'sim' AND r.portal_id = p_portal AND r.unpublished_at IS NULL) x));
  END IF;

  RETURN v_out;
END;
$$;

-- ── 2. Guest functions (Platform, anon) ──────────────────────────────────────
-- Sign-in step look: only for a valid personal link, so a portal address alone reveals nothing.
CREATE OR REPLACE FUNCTION public.portal_guest_branding(p_slug TEXT, p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_guest UUID := public.pe_link_guest(p_slug, p_token);
  v_portal public.client_portal_configs;
BEGIN
  IF v_guest IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'link_invalid'); END IF;
  v_portal := (SELECT c FROM public.client_portal_configs c JOIN public.client_portal_guests g ON g.portal_id = c.id WHERE g.id = v_guest);
  RETURN jsonb_build_object('ok', TRUE,
    'portal', jsonb_build_object('name', v_portal.portal_name, 'audience', v_portal.audience),
    'branding', public.pe_branding(public.ma_project_account('public', v_portal.project_id)),
    'wording', public.pe_wording(v_portal.audience),
    'email_hint', public.pe_mask_email((SELECT g.guest_email FROM public.client_portal_guests g WHERE g.id = v_guest)));
END;
$$;

-- Sends a new 6-digit code by email. A new code is not sent within 60 seconds of the last one.
CREATE OR REPLACE FUNCTION public.portal_guest_start(p_slug TEXT, p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_guest   UUID := public.pe_link_guest(p_slug, p_token);
  v_g       public.client_portal_guests;
  v_project UUID;
  v_account UUID;
  v_set     public.portal_settings;
  v_code    TEXT;
  v_code_id UUID := gen_random_uuid();
BEGIN
  IF v_guest IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'link_invalid'); END IF;
  v_g := (SELECT g FROM public.client_portal_guests g WHERE g.id = v_guest);
  IF EXISTS (SELECT 1 FROM public.portal_guest_codes pc
              WHERE pc.guest_id = v_guest AND pc.used_at IS NULL AND pc.created_at > NOW() - INTERVAL '60 seconds') THEN
    RETURN jsonb_build_object('ok', TRUE, 'sent', FALSE, 'email_hint', public.pe_mask_email(v_g.guest_email));
  END IF;
  v_project := public.pe_portal_project('public', v_g.portal_id);
  v_account := public.ma_project_account('public', v_project);
  v_set := public.pe_settings(v_account);
  v_code := public.pe_random_code();
  -- Older unused codes stop working when a new one is sent.
  UPDATE public.portal_guest_codes SET used_at = NOW() WHERE guest_id = v_guest AND used_at IS NULL;
  INSERT INTO public.portal_guest_codes (id, guest_id, code_hash, expires_at)
  VALUES (v_code_id, v_guest, public.pe_hash(v_guest::TEXT || ':' || v_code), NOW() + make_interval(mins => v_set.code_minutes));
  PERFORM public.pe_guest_email(v_g.guest_email, 'portal_code',
    jsonb_build_object('code', v_code, 'minutes', v_set.code_minutes,
                       'portal', (SELECT c.portal_name FROM public.client_portal_configs c WHERE c.id = v_g.portal_id)),
    NULL, 'portal-code:' || v_code_id::TEXT, v_account);
  RETURN jsonb_build_object('ok', TRUE, 'sent', TRUE, 'email_hint', public.pe_mask_email(v_g.guest_email),
                            'minutes', v_set.code_minutes);
END;
$$;

-- Checks the code; after the set number of wrong tries the code stops working and a new one is needed.
CREATE OR REPLACE FUNCTION public.portal_guest_verify(p_slug TEXT, p_token TEXT, p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_guest   UUID := public.pe_link_guest(p_slug, p_token);
  v_g       public.client_portal_guests;
  v_code    public.portal_guest_codes;
  v_set     public.portal_settings;
  v_account UUID;
  v_visit   TEXT;
  v_expires TIMESTAMPTZ;
BEGIN
  IF v_guest IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'link_invalid'); END IF;
  v_g := (SELECT g FROM public.client_portal_guests g WHERE g.id = v_guest);
  v_account := public.ma_project_account('public', public.pe_portal_project('public', v_g.portal_id));
  v_set := public.pe_settings(v_account);
  v_code := (SELECT pc FROM public.portal_guest_codes pc
              WHERE pc.guest_id = v_guest AND pc.used_at IS NULL AND pc.expires_at > NOW()
              ORDER BY pc.created_at DESC LIMIT 1);
  IF v_code.id IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'code_expired'); END IF;
  IF v_code.tries >= v_set.code_tries THEN
    UPDATE public.portal_guest_codes SET used_at = NOW() WHERE id = v_code.id;
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'too_many_tries');
  END IF;
  IF v_code.code_hash <> public.pe_hash(v_guest::TEXT || ':' || regexp_replace(COALESCE(p_code, ''), '\D', '', 'g')) THEN
    UPDATE public.portal_guest_codes SET tries = tries + 1,
           used_at = CASE WHEN tries + 1 >= v_set.code_tries THEN NOW() END
     WHERE id = v_code.id;
    RETURN jsonb_build_object('ok', FALSE,
      'reason', CASE WHEN v_code.tries + 1 >= v_set.code_tries THEN 'too_many_tries' ELSE 'code_wrong' END,
      'tries_left', GREATEST(v_set.code_tries - v_code.tries - 1, 0));
  END IF;
  UPDATE public.portal_guest_codes SET used_at = NOW() WHERE id = v_code.id;
  v_visit := public.pe_random_token();
  v_expires := NOW() + make_interval(hours => v_set.visit_hours);
  INSERT INTO public.client_portal_sessions (guest_id, session_started_at, visit_token_hash, expires_at, pages_viewed)
  VALUES (v_guest, NOW(), public.pe_hash(v_visit), v_expires, '[]'::jsonb);
  UPDATE public.client_portal_guests SET last_visit_at = NOW(), updated_at = NOW() WHERE id = v_guest;
  PERFORM public.pe_log(v_g.portal_id, v_guest, 'sign_in', NULL, NULL, NULL);
  RETURN jsonb_build_object('ok', TRUE, 'visit_token', v_visit, 'expires_at', v_expires);
END;
$$;

CREATE OR REPLACE FUNCTION public.portal_guest_view(p_visit TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_guest  UUID := public.pe_visit_guest(p_visit);
  v_portal UUID;
BEGIN
  IF v_guest IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'visit_ended'); END IF;
  v_portal := (SELECT g.portal_id FROM public.client_portal_guests g WHERE g.id = v_guest);
  RETURN jsonb_build_object('ok', TRUE,
    'expires_at', (SELECT s.expires_at FROM public.client_portal_sessions s WHERE s.visit_token_hash = public.pe_hash(btrim(p_visit))))
    || public.pe_portal_payload('public', v_portal, v_guest);
END;
$$;

CREATE OR REPLACE FUNCTION public.portal_guest_sign_out(p_visit TEXT)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
BEGIN
  UPDATE public.client_portal_sessions
     SET session_ended_at = NOW(), end_reason = 'signed_out'
   WHERE visit_token_hash = public.pe_hash(btrim(COALESCE(p_visit, ''))) AND session_ended_at IS NULL;
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- Accept / reject a milestone (P4, P5). The first decision wins; a comment is required. Reject reopens the
-- milestone (planned, no actual date) and the project manager is told in-app and by email (P9).
CREATE OR REPLACE FUNCTION public.portal_guest_decide(p_visit TEXT, p_signoff UUID, p_decision TEXT, p_comment TEXT)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_guest   UUID := public.pe_visit_guest(p_visit);
  v_g       public.client_portal_guests;
  v_so      public.portal_signoffs;
  v_comment TEXT := btrim(COALESCE(p_comment, ''));
  v_status  TEXT;
  v_mname   TEXT;
  v_portal  public.client_portal_configs;
  v_wording JSONB;
BEGIN
  IF v_guest IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'visit_ended'); END IF;
  IF p_decision NOT IN ('accept', 'reject') THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'decision_invalid'); END IF;
  IF v_comment = '' THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'comment_required'); END IF;
  IF length(v_comment) > 2000 THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'comment_too_long'); END IF;
  v_g := (SELECT g FROM public.client_portal_guests g WHERE g.id = v_guest);
  PERFORM 1 FROM public.portal_signoffs s WHERE s.id = p_signoff FOR UPDATE;
  v_so := (SELECT s FROM public.portal_signoffs s WHERE s.id = p_signoff AND s.portal_id = v_g.portal_id);
  IF v_so.id IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'not_found'); END IF;
  IF v_so.status <> 'waiting' THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'already_decided', 'status', v_so.status,
                              'decided_name', v_so.decided_name, 'decided_at', v_so.decided_at);
  END IF;
  v_status := CASE WHEN p_decision = 'accept' THEN 'accepted' ELSE 'rejected' END;
  UPDATE public.portal_signoffs
     SET status = v_status, decided_guest_id = v_guest, decided_name = COALESCE(NULLIF(btrim(v_g.guest_name), ''), v_g.guest_email),
         decided_email = v_g.guest_email, decided_at = NOW(), comment = v_comment, updated_at = NOW()
   WHERE id = v_so.id;
  IF v_status = 'rejected' THEN
    UPDATE public.milestones SET status = 'planned', actual_date = NULL, updated_at = NOW()
     WHERE id = v_so.milestone_id AND status = 'achieved';
  END IF;
  v_mname := (SELECT m.milestone_name FROM public.milestones m WHERE m.id = v_so.milestone_id);
  v_portal := (SELECT c FROM public.client_portal_configs c WHERE c.id = v_g.portal_id);
  v_wording := public.pe_wording(v_portal.audience);
  PERFORM public.pe_log(v_g.portal_id, v_guest, 'decision', 'signoff', v_so.id, v_status || ': ' || COALESCE(v_mname, ''));
  PERFORM public.pe_notify_manager('public', v_so.project_id,
    CASE WHEN v_status = 'accepted' THEN 'portal_signoff_accepted' ELSE 'portal_signoff_rejected' END,
    jsonb_build_object('milestone', v_mname, 'guest', COALESCE(NULLIF(btrim(v_g.guest_name), ''), v_g.guest_email),
                       'party', v_wording ->> 'party', 'portal', v_portal.portal_name, 'comment', v_comment,
                       'project', public.ma_project_name('public', v_so.project_id)),
    '/platform/milestones/' || v_so.milestone_id::TEXT, 'milestone', v_so.milestone_id, TRUE, 'portal-decision:' || v_so.id::TEXT);
  RETURN jsonb_build_object('ok', TRUE, 'status', v_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.portal_guest_open_report(p_visit TEXT, p_report UUID)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_guest  UUID := public.pe_visit_guest(p_visit);
  v_portal UUID;
  v_title  TEXT;
BEGIN
  IF v_guest IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'visit_ended'); END IF;
  v_portal := (SELECT g.portal_id FROM public.client_portal_guests g WHERE g.id = v_guest);
  v_title := (SELECT r.title FROM public.portal_reports r WHERE r.id = p_report AND r.portal_id = v_portal AND r.unpublished_at IS NULL);
  IF v_title IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'not_found'); END IF;
  PERFORM public.pe_log(v_portal, v_guest, 'report', 'report', p_report, v_title);
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- For the portal-file Edge Function (service role): where a guest's file is, if the guest may open it.
-- p_kind 'evidence' = a file of a published evidence item of the guest's portal; 'report' = a published PDF report.
CREATE OR REPLACE FUNCTION public.portal_guest_file_location(p_visit TEXT, p_kind TEXT, p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_guest  UUID := public.pe_visit_guest(p_visit);
  v_portal UUID;
  v_out    JSONB;
BEGIN
  IF v_guest IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'visit_ended'); END IF;
  v_portal := (SELECT g.portal_id FROM public.client_portal_guests g WHERE g.id = v_guest);
  IF p_kind = 'evidence' THEN
    v_out := (SELECT jsonb_build_object('ok', TRUE, 'bucket', f.storage_bucket, 'path', f.storage_path, 'file_name', f.file_name,
                                        'mime_type', f.mime_type)
                FROM public.portal_evidence_files f
                JOIN public.portal_evidence_items i ON i.id = f.item_id
               WHERE f.id = p_id AND NOT f.is_deleted AND i.portal_id = v_portal AND i.status = 'published' AND NOT i.is_deleted);
  ELSIF p_kind = 'report' THEN
    v_out := (SELECT jsonb_build_object('ok', TRUE, 'bucket', r.storage_bucket, 'path', r.storage_path, 'file_name', r.file_name,
                                        'mime_type', 'application/pdf')
                FROM public.portal_reports r
               WHERE r.id = p_id AND r.portal_id = v_portal AND r.kind = 'file' AND r.unpublished_at IS NULL);
  END IF;
  IF v_out IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'not_found'); END IF;
  PERFORM public.pe_log(v_portal, v_guest, CASE WHEN p_kind = 'report' THEN 'report' ELSE 'file' END, p_kind, p_id, v_out ->> 'file_name');
  RETURN v_out;
END;
$$;

-- ── 3. Message texts (rule 25.1; {placeholders} filled by bj_render) ─────────
INSERT INTO public.background_job_messages (message_key, title, body, description) VALUES
  ('portal_invite', 'You are invited to the {portal} portal',
   E'{manager} invited you to follow {project} on the {portal} portal.\n\nOpen your personal link below. Each time you visit we email you a 6-digit code. The link works until {expires}.\n\nPlease do not forward this email: the link is personal to you.',
   'v1371: invitation to a client / donor portal guest (link to the portal).'),
  ('portal_code', 'Your code for the {portal} portal: {code}',
   E'Your sign-in code is {code}.\n\nIt works for {minutes} minutes. If you did not ask for a code, you can ignore this email.',
   'v1371: 6-digit sign-in code for a portal guest.'),
  ('portal_signoff_request', 'Please review milestone "{milestone}"',
   E'{manager} asks you to review milestone "{milestone}" of {project} and accept or reject it.\n\nThe evidence is on the portal. A short comment is needed with your decision.',
   'v1371: a milestone was sent to portal guests for sign-off.'),
  ('portal_signoff_reminder', 'Reminder: milestone "{milestone}" is waiting for your review',
   E'Milestone "{milestone}" of {project} has been waiting for your decision since {sent}.\n\nThe evidence is on the portal.',
   'v1371: one reminder after the set number of working days.'),
  ('portal_report_published', 'New report on the {portal} portal: {report}',
   E'{manager} published "{report}" for {project}. You can read it on the portal.',
   'v1371: a report was published to a portal.'),
  ('portal_signoff_accepted', '{party} accepted milestone "{milestone}"',
   E'{guest} accepted milestone "{milestone}" of {project} on the {portal} portal.\n\nComment: {comment}',
   'v1371: to the project manager when a guest accepts a milestone.'),
  ('portal_signoff_rejected', '{party} rejected milestone "{milestone}"',
   E'{guest} rejected milestone "{milestone}" of {project} on the {portal} portal. The milestone is open again (Planned).\n\nReason: {comment}',
   'v1371: to the project manager when a guest rejects a milestone.')
ON CONFLICT (message_key) DO UPDATE SET
  title = EXCLUDED.title, body = EXCLUDED.body, description = EXCLUDED.description, updated_at = NOW();

-- ── 4. Grants ────────────────────────────────────────────────────────────────
DO $$
DECLARE
  f TEXT;
BEGIN
  -- Internal helpers: server only.
  FOREACH f IN ARRAY ARRAY[
    'public.pe_settings(uuid)', 'public.pe_portal_project(text, uuid)', 'public.pe_module_on(text, uuid, uuid)',
    'public.pe_guest_email(text, text, jsonb, text, text, uuid)',
    'public.pe_notify_manager(text, uuid, text, jsonb, text, text, uuid, boolean, text)',
    'public.pe_log(uuid, uuid, text, text, uuid, text)', 'public.pe_link_guest(text, text)', 'public.pe_visit_guest(text)',
    'public.pe_branding(uuid)', 'public.pe_portal_payload(text, uuid, uuid)', 'public.pe_wording(text)',
    'public.portal_guest_file_location(text, text, uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  -- Checks used by the team functions and their wrappers.
  FOREACH f IN ARRAY ARRAY['public.pe_is_manager(text, uuid)', 'public.pe_is_member(text, uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
  -- Guest page (anon key).
  FOREACH f IN ARRAY ARRAY[
    'public.portal_guest_branding(text, text)', 'public.portal_guest_start(text, text)',
    'public.portal_guest_verify(text, text, text)', 'public.portal_guest_view(text)', 'public.portal_guest_sign_out(text)',
    'public.portal_guest_decide(text, uuid, text, text)', 'public.portal_guest_open_report(text, uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated, service_role', f);
  END LOOP;
END $$;

DO $$ BEGIN RAISE NOTICE 'v1725_portal_evidence_guest.sql completed'; END $$;
