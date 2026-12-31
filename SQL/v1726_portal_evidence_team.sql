-- =============================================================================
-- v1726 — v1371 Client and donor portal with evidence — team functions (Platform public + Simulator sim)
-- PRD: projectprd/v1371_client_donor_portal_evidence_PRD.md · Plan: projectplan/v1371_client_donor_portal_evidence_plan.md
--
-- Logic lives in public.pe_*_impl(p_schema, …) (SECURITY DEFINER, server only); public.portal_* and sim.portal_*
-- are thin wrappers. Who may do what (P10):
--   read the portal, add / edit evidence drafts      any member of the project (learner in the Simulator)
--   guests, publish, share, sign-off, reports        the project manager or a PMO admin of the organisation
--   organisation guest limits                        PMO admin (portal_settings_get / _set, Platform only)
-- Simulator (P11): no emails; a sign-off is decided at once by the practice client (accept when the milestone
-- is achieved and has published evidence, else reject with the reason); sim.portal_preview = "View as client".
-- Requires v1724, v1725. Idempotent.
-- =============================================================================

-- ── 0. Small helpers ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pe_fail(p_reason TEXT, p_extra JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE sql IMMUTABLE
AS $$
  SELECT jsonb_build_object('ok', FALSE, 'reason', p_reason) || COALESCE(p_extra, '{}'::jsonb);
$$;

-- Portal of a guest / evidence item / sign-off / shared item / report (any schema).
CREATE OR REPLACE FUNCTION public.pe_parent_portal(p_schema TEXT, p_kind TEXT, p_id UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE
    WHEN p_schema = 'sim' AND p_kind = 'guest'    THEN (SELECT x.portal_id FROM sim.client_portal_guests x WHERE x.id = p_id)
    WHEN p_schema = 'sim' AND p_kind = 'evidence' THEN (SELECT x.portal_id FROM sim.portal_evidence_items x WHERE x.id = p_id)
    WHEN p_schema = 'sim' AND p_kind = 'signoff'  THEN (SELECT x.portal_id FROM sim.portal_signoffs x WHERE x.id = p_id)
    WHEN p_schema = 'sim' AND p_kind = 'shared'   THEN (SELECT x.portal_id FROM sim.portal_shared_items x WHERE x.id = p_id)
    WHEN p_schema = 'sim' AND p_kind = 'report'   THEN (SELECT x.portal_id FROM sim.portal_reports x WHERE x.id = p_id)
    WHEN p_kind = 'guest'    THEN (SELECT x.portal_id FROM public.client_portal_guests x WHERE x.id = p_id)
    WHEN p_kind = 'evidence' THEN (SELECT x.portal_id FROM public.portal_evidence_items x WHERE x.id = p_id)
    WHEN p_kind = 'signoff'  THEN (SELECT x.portal_id FROM public.portal_signoffs x WHERE x.id = p_id)
    WHEN p_kind = 'shared'   THEN (SELECT x.portal_id FROM public.portal_shared_items x WHERE x.id = p_id)
    WHEN p_kind = 'report'   THEN (SELECT x.portal_id FROM public.portal_reports x WHERE x.id = p_id)
  END;
$$;

-- Access check for a portal: 'member' or 'manager'. Returns NULL when allowed, else a failure JSON.
CREATE OR REPLACE FUNCTION public.pe_check(p_schema TEXT, p_portal UUID, p_need TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_project UUID := public.pe_portal_project(p_schema, p_portal);
  v_account UUID;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF v_project IS NULL OR NOT public.pe_is_member(p_schema, v_project) THEN RETURN public.pe_fail('not_found'); END IF;
  v_account := public.ma_project_account(p_schema, v_project);
  IF NOT public.pe_module_on(p_schema, v_account, auth.uid()) THEN RETURN public.pe_fail('module_off'); END IF;
  IF p_need = 'manager' AND NOT public.pe_is_manager(p_schema, v_project) THEN RETURN public.pe_fail('not_allowed'); END IF;
  RETURN NULL;
END;
$$;

-- Active guests of a portal (not revoked, not expired).
CREATE OR REPLACE FUNCTION public.pe_active_guest_count(p_schema TEXT, p_portal UUID)
RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT (SELECT count(*) FROM public.client_portal_guests g WHERE p_schema = 'public' AND g.portal_id = p_portal
             AND g.status = 'active' AND NOT g.is_deleted AND (g.expires_at IS NULL OR g.expires_at > NOW()))::INTEGER
       + (SELECT count(*) FROM sim.client_portal_guests g WHERE p_schema = 'sim' AND g.portal_id = p_portal
             AND g.status = 'active' AND NOT g.is_deleted AND (g.expires_at IS NULL OR g.expires_at > NOW()))::INTEGER;
$$;

-- Files of the project a team member may pick as evidence (P6): field-capture photos (register Photos fields and
-- task progress notes) and current register attachments.
CREATE OR REPLACE FUNCTION public.pe_pickable(p_schema TEXT, p_project UUID)
RETURNS TABLE (source TEXT, source_id UUID, storage_bucket TEXT, storage_path TEXT, file_name TEXT,
               mime_type TEXT, file_size BIGINT, origin TEXT, added_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  -- Photos fields on register records
  SELECT 'field_capture', (ph ->> 'photo_id')::UUID, 'field-capture-photos', ph ->> 'path',
         COALESCE(NULLIF(btrim(ph ->> 'caption'), ''), 'Photo') || '.jpg', 'image/jpeg', NULLIF(ph ->> 'bytes', '')::BIGINT,
         COALESCE(NULLIF(r.display_id, ''), r.title), COALESCE(NULLIF(ph ->> 'taken_at', '')::TIMESTAMPTZ, r.updated_at::TIMESTAMPTZ)
    FROM public.local_register_records r
    CROSS JOIN LATERAL jsonb_each(COALESCE(r.field_values, '{}'::jsonb)) fv
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(fv.value) = 'array' THEN fv.value ELSE '[]'::jsonb END) ph
   WHERE p_schema = 'public' AND COALESCE(r.record_project_id, r.project_id) = p_project AND NOT r.is_deleted
     AND jsonb_typeof(ph) = 'object' AND ph ? 'photo_id' AND ph ? 'path'
     AND (ph ->> 'photo_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  UNION ALL
  SELECT 'field_capture', (ph ->> 'photo_id')::UUID, 'field-capture-photos', ph ->> 'path',
         COALESCE(NULLIF(btrim(ph ->> 'caption'), ''), 'Photo') || '.jpg', 'image/jpeg', NULLIF(ph ->> 'bytes', '')::BIGINT,
         COALESCE(NULLIF(r.display_id, ''), r.title), COALESCE(NULLIF(ph ->> 'taken_at', '')::TIMESTAMPTZ, r.updated_at::TIMESTAMPTZ)
    FROM sim.local_register_records r
    CROSS JOIN LATERAL jsonb_each(COALESCE(r.field_values, '{}'::jsonb)) fv
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(fv.value) = 'array' THEN fv.value ELSE '[]'::jsonb END) ph
   WHERE p_schema = 'sim' AND r.record_project_id = p_project AND NOT r.is_deleted
     AND jsonb_typeof(ph) = 'object' AND ph ? 'photo_id' AND ph ? 'path'
     AND (ph ->> 'photo_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  UNION ALL
  -- Task progress notes
  SELECT 'field_capture', (ph ->> 'photo_id')::UUID, 'field-capture-photos', ph ->> 'path',
         COALESCE(NULLIF(btrim(ph ->> 'caption'), ''), 'Photo') || '.jpg', 'image/jpeg', NULLIF(ph ->> 'bytes', '')::BIGINT,
         'Progress note', n.created_at
    FROM public.task_progress_notes n
    CROSS JOIN LATERAL jsonb_array_elements(n.photos) ph
   WHERE p_schema = 'public' AND n.project_id = p_project AND NOT n.is_deleted
     AND jsonb_typeof(ph) = 'object' AND ph ? 'photo_id' AND ph ? 'path'
     AND (ph ->> 'photo_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  UNION ALL
  SELECT 'field_capture', (ph ->> 'photo_id')::UUID, 'field-capture-photos', ph ->> 'path',
         COALESCE(NULLIF(btrim(ph ->> 'caption'), ''), 'Photo') || '.jpg', 'image/jpeg', NULLIF(ph ->> 'bytes', '')::BIGINT,
         'Progress note', n.created_at
    FROM sim.task_progress_notes n
    CROSS JOIN LATERAL jsonb_array_elements(n.photos) ph
   WHERE p_schema = 'sim' AND n.practice_project_id = p_project AND NOT n.is_deleted
     AND jsonb_typeof(ph) = 'object' AND ph ? 'photo_id' AND ph ? 'path'
     AND (ph ->> 'photo_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  UNION ALL
  -- Register attachments (current version only)
  SELECT 'register_attachment', a.id, a.storage_bucket, a.storage_path, a.file_name, a.mime_type, a.file_size,
         COALESCE(NULLIF(r.display_id, ''), r.title), a.uploaded_at
    FROM public.local_register_record_attachments a
    JOIN public.local_register_records r ON r.id = a.record_id
   WHERE p_schema = 'public' AND COALESCE(r.record_project_id, r.project_id) = p_project
     AND a.is_current AND NOT a.is_deleted AND NOT r.is_deleted
  UNION ALL
  SELECT 'register_attachment', a.id, a.storage_bucket, a.storage_path, a.file_name, a.mime_type, a.file_size,
         COALESCE(NULLIF(r.display_id, ''), r.title), a.uploaded_at
    FROM sim.local_register_record_attachments a
    JOIN sim.local_register_records r ON r.id = a.record_id
   WHERE p_schema = 'sim' AND r.record_project_id = p_project
     AND a.is_current AND NOT a.is_deleted AND NOT r.is_deleted;
$$;

-- Published evidence of a milestone, as kept in a sign-off (P4).
CREATE OR REPLACE FUNCTION public.pe_evidence_snapshot(p_schema TEXT, p_portal UUID, p_milestone UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', e.id, 'reference', e.ref, 'title', e.title, 'note', e.note,
                                               'published_at', e.published_at, 'files', e.files) ORDER BY e.published_at), '[]'::jsonb)
    FROM (SELECT i.id, i.evidence_reference ref, i.title, i.note, i.published_at,
                 (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.file_name, 'mime_type', f.mime_type, 'size', f.file_size)), '[]'::jsonb)
                    FROM public.portal_evidence_files f WHERE f.item_id = i.id AND NOT f.is_deleted) files
            FROM public.portal_evidence_items i
           WHERE p_schema = 'public' AND i.portal_id = p_portal AND i.milestone_id = p_milestone AND i.status = 'published' AND NOT i.is_deleted
          UNION ALL
          SELECT i.id, i.evidence_reference, i.title, i.note, i.published_at,
                 (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.file_name, 'mime_type', f.mime_type, 'size', f.file_size)), '[]'::jsonb)
                    FROM sim.portal_evidence_files f WHERE f.item_id = i.id AND NOT f.is_deleted)
            FROM sim.portal_evidence_items i
           WHERE p_schema = 'sim' AND i.portal_id = p_portal AND i.milestone_id = p_milestone AND i.status = 'published' AND NOT i.is_deleted) e;
$$;

-- ── 1. The portal detail page in one call ────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pe_team_state_impl(p_schema TEXT, p_portal UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_fail    JSONB := public.pe_check(p_schema, p_portal, 'member');
  v_project UUID := public.pe_portal_project(p_schema, p_portal);
  v_account UUID;
  v_set     public.portal_settings;
  v_audience TEXT;
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  v_account := public.ma_project_account(p_schema, v_project);
  v_set := public.pe_settings(v_account);
  v_audience := CASE WHEN p_schema = 'sim' THEN (SELECT c.audience FROM sim.client_portal_configs c WHERE c.id = p_portal)
                     ELSE (SELECT c.audience FROM public.client_portal_configs c WHERE c.id = p_portal) END;
  RETURN jsonb_build_object(
    'ok', TRUE, 'schema', p_schema, 'project_id', v_project,
    'can_manage', public.pe_is_manager(p_schema, v_project),
    'audience', v_audience,
    'wording', public.pe_wording(v_audience),
    'section_catalogue', (SELECT COALESCE(jsonb_agg(jsonb_build_object('key', t.text_key,
                            'label', CASE WHEN v_audience = 'donor' THEN t.donor_text ELSE t.client_text END,
                            'description', t.description, 'sort_order', t.sort_order) ORDER BY t.sort_order), '[]'::jsonb)
                            FROM public.portal_text_catalogue t WHERE t.kind = 'section' AND t.is_active),
    'limits', jsonb_build_object('max_guests', v_set.max_guests, 'invite_days_default', v_set.invite_days_default,
                                 'invite_days_max', v_set.invite_days_max),
    'milestones', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.milestone_name, 'status', m.status,
                                                                'target_date', m.target_date, 'actual_date', m.actual_date)
                                             ORDER BY m.sequence_order, m.target_date, m.milestone_name), '[]'::jsonb)
                     FROM (SELECT mm.id, mm.milestone_name, mm.status, mm.target_date, mm.actual_date, mm.sequence_order
                             FROM public.milestones mm WHERE p_schema = 'public' AND mm.project_id = v_project AND NOT mm.is_deleted
                           UNION ALL
                           SELECT mm.id, mm.milestone_name, mm.status, mm.target_date, mm.actual_date, mm.sequence_order
                             FROM sim.milestones mm WHERE p_schema = 'sim' AND mm.project_id = v_project AND NOT mm.is_deleted) m),
    'evidence', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', e.id, 'reference', e.ref, 'title', e.title, 'status', e.status,
                                                              'milestone_id', e.milestone_id, 'files', e.files,
                                                              'created_by', public.bac_user_name(public.ma_user(e.created_by)),
                                                              'created_at', e.created_at, 'published_at', e.published_at)
                                           ORDER BY lower(e.title), e.created_at), '[]'::jsonb)
                   FROM (SELECT i.id, i.evidence_reference ref, i.title, i.status, i.milestone_id, i.created_by, i.created_at, i.published_at,
                                (SELECT count(*) FROM public.portal_evidence_files f WHERE f.item_id = i.id AND NOT f.is_deleted) files
                           FROM public.portal_evidence_items i WHERE p_schema = 'public' AND i.portal_id = p_portal AND NOT i.is_deleted
                         UNION ALL
                         SELECT i.id, i.evidence_reference, i.title, i.status, i.milestone_id, i.created_by, i.created_at, i.published_at,
                                (SELECT count(*) FROM sim.portal_evidence_files f WHERE f.item_id = i.id AND NOT f.is_deleted)
                           FROM sim.portal_evidence_items i WHERE p_schema = 'sim' AND i.portal_id = p_portal AND NOT i.is_deleted) e),
    'signoffs', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', s.id, 'reference', s.ref, 'milestone_id', s.milestone_id, 'status', s.status,
                                                              'sent_at', s.sent_at, 'sent_by', public.bac_user_name(public.ma_user(s.sent_by)),
                                                              'decided_name', s.decided_name, 'decided_at', s.decided_at, 'comment', s.comment,
                                                              'evidence', s.snap)
                                           ORDER BY s.sent_at DESC), '[]'::jsonb)
                   FROM (SELECT x.id, x.signoff_reference ref, x.milestone_id, x.status, x.sent_at, x.sent_by, x.decided_name, x.decided_at,
                                x.comment, x.evidence_snapshot snap
                           FROM public.portal_signoffs x WHERE p_schema = 'public' AND x.portal_id = p_portal
                         UNION ALL
                         SELECT x.id, x.signoff_reference, x.milestone_id, x.status, x.sent_at, x.sent_by, x.decided_name, x.decided_at,
                                x.comment, x.evidence_snapshot
                           FROM sim.portal_signoffs x WHERE p_schema = 'sim' AND x.portal_id = p_portal) s),
    'shared', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'type', x.item_type, 'item_id', x.item_id, 'summary', x.client_summary,
                                                            'title', x.title, 'reference', x.ref, 'status', x.status, 'shared_at', x.shared_at)
                                         ORDER BY x.item_type DESC, lower(x.title)), '[]'::jsonb)
                 FROM (SELECT si.id, si.item_type, si.item_id, si.client_summary, si.shared_at,
                              COALESCE(r.risk_title, i.issue_title) title, COALESCE(r.risk_code, r.risk_identifier, i.issue_code, i.issue_identifier) ref,
                              COALESCE(r.status, i.status) status
                         FROM public.portal_shared_items si
                         LEFT JOIN public.risks r ON si.item_type = 'risk' AND r.id = si.item_id
                         LEFT JOIN public.issues i ON si.item_type = 'issue' AND i.id = si.item_id
                        WHERE p_schema = 'public' AND si.portal_id = p_portal
                       UNION ALL
                       SELECT si.id, si.item_type, si.item_id, si.client_summary, si.shared_at,
                              COALESCE(r.risk_title, i.issue_title), COALESCE(r.risk_code, i.issue_code, i.issue_identifier), COALESCE(r.status, i.status)
                         FROM sim.portal_shared_items si
                         LEFT JOIN sim.practice_risks r ON si.item_type = 'risk' AND r.id = si.item_id
                         LEFT JOIN sim.practice_issues i ON si.item_type = 'issue' AND i.id = si.item_id
                        WHERE p_schema = 'sim' AND si.portal_id = p_portal) x),
    'share_options', (SELECT COALESCE(jsonb_agg(jsonb_build_object('type', o.t, 'id', o.id, 'title', o.title, 'reference', o.ref, 'status', o.status)
                                                ORDER BY o.t DESC, lower(o.title)), '[]'::jsonb)
                        FROM (SELECT 'risk' t, r.id, r.risk_title title, COALESCE(r.risk_code, r.risk_identifier) ref, r.status
                                FROM public.risks r WHERE p_schema = 'public' AND r.project_id = v_project AND NOT COALESCE(r.is_deleted, FALSE)
                              UNION ALL
                              SELECT 'issue', i.id, i.issue_title, COALESCE(i.issue_code, i.issue_identifier), i.status
                                FROM public.issues i WHERE p_schema = 'public' AND i.project_id = v_project AND NOT COALESCE(i.is_deleted, FALSE)
                              UNION ALL
                              SELECT 'risk', r.id, r.risk_title, r.risk_code, r.status
                                FROM sim.practice_risks r WHERE p_schema = 'sim' AND r.practice_project_id = v_project AND NOT COALESCE(r.is_deleted, FALSE)
                              UNION ALL
                              SELECT 'issue', i.id, i.issue_title, COALESCE(i.issue_code, i.issue_identifier), i.status
                                FROM sim.practice_issues i WHERE p_schema = 'sim' AND i.practice_project_id = v_project AND NOT COALESCE(i.is_deleted, FALSE)) o),
    'reports', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'title', r.title, 'file_name', r.file_name,
                                                             'storage_path', r.storage_path, 'published_at', r.published_at,
                                                             'published_by', public.bac_user_name(public.ma_user(r.published_by)),
                                                             'unpublished_at', r.unpublished_at) ORDER BY r.published_at DESC), '[]'::jsonb)
                  FROM (SELECT x.id, x.kind, x.title, x.file_name, x.storage_path, x.published_at, x.published_by, x.unpublished_at
                          FROM public.portal_reports x WHERE p_schema = 'public' AND x.portal_id = p_portal
                        UNION ALL
                        SELECT x.id, x.kind, x.title, x.file_name, x.storage_path, x.published_at, x.published_by, x.unpublished_at
                          FROM sim.portal_reports x WHERE p_schema = 'sim' AND x.portal_id = p_portal) r),
    'highlight_reports', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', h.id, 'title', h.title, 'report_date', h.report_date, 'status', h.status)
                                                    ORDER BY h.report_date DESC), '[]'::jsonb)
                            FROM (SELECT x.id, COALESCE(x.report_title, 'Highlight report') title, x.report_date, x.status
                                    FROM public.highlight_reports x WHERE p_schema = 'public' AND x.project_id = v_project
                                  UNION ALL
                                  SELECT x.id, x.report_title, x.report_date, x.status
                                    FROM sim.practice_highlight_reports x WHERE p_schema = 'sim' AND x.practice_project_id = v_project) h),
    'guests', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.guest_name, 'email', g.guest_email, 'status',
                                                            CASE WHEN g.status = 'revoked' THEN 'revoked'
                                                                 WHEN g.expires_at IS NOT NULL AND g.expires_at <= NOW() THEN 'expired'
                                                                 ELSE 'active' END,
                                                            'expires_at', g.expires_at, 'last_visit_at', g.last_visit_at,
                                                            'invite_sent_at', g.invite_sent_at, 'created_at', g.created_at,
                                                            'is_practice_client', g.is_practice_client)
                                         ORDER BY lower(COALESCE(g.guest_name, g.guest_email)), g.created_at), '[]'::jsonb)
                 FROM (SELECT x.id, x.guest_name, x.guest_email, x.status, x.expires_at, x.last_visit_at, x.invite_sent_at, x.created_at, x.is_practice_client
                         FROM public.client_portal_guests x WHERE p_schema = 'public' AND x.portal_id = p_portal AND NOT x.is_deleted
                       UNION ALL
                       SELECT x.id, x.guest_name, x.guest_email, x.status, x.expires_at, x.last_visit_at, x.invite_sent_at, x.created_at, x.is_practice_client
                         FROM sim.client_portal_guests x WHERE p_schema = 'sim' AND x.portal_id = p_portal AND NOT x.is_deleted) g));
END;
$$;

-- ── 2. Guests (P2, P8, P15) ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pe_guest_candidates_impl(p_schema TEXT, p_portal UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_fail    JSONB := public.pe_check(p_schema, p_portal, 'manager');
  v_project UUID := public.pe_portal_project(p_schema, p_portal);
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  RETURN jsonb_build_object('ok', TRUE, 'candidates', (
    SELECT COALESCE(jsonb_agg(jsonb_build_object('source', c.src, 'id', c.id, 'name', c.name, 'email', c.email, 'organisation', c.org,
                                                 'is_staff', EXISTS (SELECT 1 FROM public.users u
                                                                      WHERE lower(u.email) = lower(c.email)
                                                                        AND u.id IN (SELECT public.auth_user_colleague_ids())))
                              ORDER BY lower(c.name)), '[]'::jsonb)
      FROM (SELECT 'stakeholder' src, s.id, s.stakeholder_name name, s.email, s.stakeholder_organization org
              FROM public.stakeholders s
             WHERE p_schema = 'public' AND s.project_id = v_project AND NULLIF(btrim(s.email), '') IS NOT NULL
               AND NOT COALESCE(s.is_deleted, FALSE)
            UNION ALL
            SELECT DISTINCT ON (cc.id) 'contact', cc.id, cc.name, cc.email, cl.name
              FROM public.client_invoices ci
              JOIN public.clients cl ON cl.id = ci.client_id
              JOIN public.client_contacts cc ON cc.client_id = cl.id
             WHERE p_schema = 'public' AND ci.project_id = v_project AND NULLIF(btrim(cc.email), '') IS NOT NULL
            UNION ALL
            SELECT DISTINCT ON (cc.id) 'contact', cc.id, cc.name, cc.email, cl.name
              FROM sim.client_invoices ci
              JOIN sim.clients cl ON cl.id = ci.client_id
              JOIN sim.client_contacts cc ON cc.client_id = cl.id
             WHERE p_schema = 'sim' AND ci.project_id = v_project AND NULLIF(btrim(cc.email), '') IS NOT NULL) c));
END;
$$;

-- Invite a guest (P2, P8). Platform: a personal link is emailed (only its hash is kept). Simulator: the guest
-- is kept for practice and never emailed (P11). Returns is_staff when the email belongs to the organisation's
-- own staff (P15: a warning, not a block).
CREATE OR REPLACE FUNCTION public.pe_invite_guest_impl(p_schema TEXT, p_portal UUID, p_email TEXT, p_name TEXT,
                                                       p_expires_on DATE, p_stakeholder UUID, p_contact UUID)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_fail    JSONB := public.pe_check(p_schema, p_portal, 'manager');
  v_project UUID := public.pe_portal_project(p_schema, p_portal);
  v_account UUID;
  v_set     public.portal_settings;
  v_email   TEXT := lower(btrim(COALESCE(p_email, '')));
  v_expires DATE;
  v_token   TEXT;
  v_id      UUID := gen_random_uuid();
  v_portal  public.client_portal_configs;
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  IF v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN RETURN public.pe_fail('email_invalid'); END IF;
  v_account := public.ma_project_account(p_schema, v_project);
  v_set := public.pe_settings(v_account);
  v_expires := COALESCE(p_expires_on, CURRENT_DATE + v_set.invite_days_default);
  IF v_expires <= CURRENT_DATE OR v_expires > CURRENT_DATE + v_set.invite_days_max THEN
    RETURN public.pe_fail('expiry_out_of_range', jsonb_build_object('max_days', v_set.invite_days_max));
  END IF;
  IF public.pe_active_guest_count(p_schema, p_portal) >= v_set.max_guests THEN
    RETURN public.pe_fail('guest_limit', jsonb_build_object('max_guests', v_set.max_guests));
  END IF;
  IF (p_schema = 'public' AND EXISTS (SELECT 1 FROM public.client_portal_guests g WHERE g.portal_id = p_portal AND lower(g.guest_email) = v_email
                                         AND g.status = 'active' AND NOT g.is_deleted AND (g.expires_at IS NULL OR g.expires_at > NOW())))
     OR (p_schema = 'sim' AND EXISTS (SELECT 1 FROM sim.client_portal_guests g WHERE g.portal_id = p_portal AND lower(g.guest_email) = v_email
                                         AND g.status = 'active' AND NOT g.is_deleted AND (g.expires_at IS NULL OR g.expires_at > NOW()))) THEN
    RETURN public.pe_fail('already_invited');
  END IF;
  v_token := public.pe_random_token();
  IF p_schema = 'sim' THEN
    INSERT INTO sim.client_portal_guests (id, portal_id, guest_email, guest_name, access_token_hash, expires_at, invited_by,
                                          stakeholder_id, contact_id, status)
    VALUES (v_id, p_portal, v_email, NULLIF(btrim(COALESCE(p_name, '')), ''), public.pe_hash(v_token),
            (v_expires + 1)::TIMESTAMPTZ, auth.uid(), p_stakeholder, p_contact, 'active');
  ELSE
    INSERT INTO public.client_portal_guests (id, portal_id, guest_email, guest_name, access_token_hash, expires_at, invited_by,
                                             stakeholder_id, contact_id, status, invite_sent_at)
    VALUES (v_id, p_portal, v_email, NULLIF(btrim(COALESCE(p_name, '')), ''), public.pe_hash(v_token),
            (v_expires + 1)::TIMESTAMPTZ, auth.uid(), p_stakeholder, p_contact, 'active', NOW());
    v_portal := (SELECT c FROM public.client_portal_configs c WHERE c.id = p_portal);
    PERFORM public.pe_guest_email(v_email, 'portal_invite',
      jsonb_build_object('portal', v_portal.portal_name, 'project', public.ma_project_name('public', v_project),
                         'manager', public.bac_user_name(public.ma_me()), 'expires', to_char(v_expires, 'DD Mon YYYY')),
      '/portal/' || v_portal.portal_slug || '?t=' || v_token, 'portal-invite:' || v_id::TEXT, v_account);
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'expires_on', v_expires, 'emailed', p_schema = 'public',
                            'is_staff', EXISTS (SELECT 1 FROM public.users u WHERE lower(u.email) = v_email
                                                   AND u.id IN (SELECT public.auth_user_colleague_ids())));
END;
$$;

-- Revoke: the guest's link and any open visit stop working at once.
CREATE OR REPLACE FUNCTION public.pe_revoke_guest_impl(p_schema TEXT, p_guest UUID)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_portal UUID := public.pe_parent_portal(p_schema, 'guest', p_guest);
  v_fail   JSONB := public.pe_check(p_schema, v_portal, 'manager');
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  IF p_schema = 'sim' THEN
    UPDATE sim.client_portal_guests SET status = 'revoked', revoked_at = NOW(), revoked_by = auth.uid(), updated_at = NOW()
     WHERE id = p_guest AND status = 'active';
  ELSE
    UPDATE public.client_portal_guests SET status = 'revoked', revoked_at = NOW(), revoked_by = auth.uid(), updated_at = NOW()
     WHERE id = p_guest AND status = 'active';
    UPDATE public.client_portal_sessions SET session_ended_at = NOW(), end_reason = 'revoked'
     WHERE guest_id = p_guest AND session_ended_at IS NULL;
  END IF;
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- Renew: a new end date, and (Platform) a new personal link emailed — the old link stops working.
CREATE OR REPLACE FUNCTION public.pe_renew_guest_impl(p_schema TEXT, p_guest UUID, p_expires_on DATE)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_portal  UUID := public.pe_parent_portal(p_schema, 'guest', p_guest);
  v_fail    JSONB := public.pe_check(p_schema, v_portal, 'manager');
  v_project UUID := public.pe_portal_project(p_schema, v_portal);
  v_account UUID;
  v_set     public.portal_settings;
  v_expires DATE;
  v_token   TEXT := public.pe_random_token();
  v_g       public.client_portal_guests;
  v_cfg     public.client_portal_configs;
  v_status  TEXT;
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  v_account := public.ma_project_account(p_schema, v_project);
  v_set := public.pe_settings(v_account);
  v_expires := COALESCE(p_expires_on, CURRENT_DATE + v_set.invite_days_default);
  IF v_expires <= CURRENT_DATE OR v_expires > CURRENT_DATE + v_set.invite_days_max THEN
    RETURN public.pe_fail('expiry_out_of_range', jsonb_build_object('max_days', v_set.invite_days_max));
  END IF;
  v_status := CASE WHEN p_schema = 'sim' THEN (SELECT g.status FROM sim.client_portal_guests g WHERE g.id = p_guest)
                   ELSE (SELECT g.status FROM public.client_portal_guests g WHERE g.id = p_guest) END;
  IF v_status = 'revoked' AND public.pe_active_guest_count(p_schema, v_portal) >= v_set.max_guests THEN
    RETURN public.pe_fail('guest_limit', jsonb_build_object('max_guests', v_set.max_guests));
  END IF;
  IF p_schema = 'sim' THEN
    UPDATE sim.client_portal_guests SET status = 'active', revoked_at = NULL, revoked_by = NULL,
           expires_at = (v_expires + 1)::TIMESTAMPTZ, access_token_hash = public.pe_hash(v_token), updated_at = NOW()
     WHERE id = p_guest;
  ELSE
    UPDATE public.client_portal_guests SET status = 'active', revoked_at = NULL, revoked_by = NULL,
           expires_at = (v_expires + 1)::TIMESTAMPTZ, access_token_hash = public.pe_hash(v_token),
           invite_sent_at = NOW(), updated_at = NOW()
     WHERE id = p_guest;
    v_g := (SELECT g FROM public.client_portal_guests g WHERE g.id = p_guest);
    v_cfg := (SELECT c FROM public.client_portal_configs c WHERE c.id = v_portal);
    PERFORM public.pe_guest_email(v_g.guest_email, 'portal_invite',
      jsonb_build_object('portal', v_cfg.portal_name, 'project', public.ma_project_name('public', v_project),
                         'manager', public.bac_user_name(public.ma_me()), 'expires', to_char(v_expires, 'DD Mon YYYY')),
      '/portal/' || v_cfg.portal_slug || '?t=' || v_token, 'portal-renew:' || p_guest::TEXT || ':' || extract(epoch FROM NOW())::BIGINT::TEXT,
      v_account);
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'expires_on', v_expires, 'emailed', p_schema = 'public');
END;
$$;

-- ── 3. Shared risks / issues (P3) ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pe_share_item_impl(p_schema TEXT, p_portal UUID, p_type TEXT, p_item UUID, p_summary TEXT)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_fail    JSONB := public.pe_check(p_schema, p_portal, 'manager');
  v_project UUID := public.pe_portal_project(p_schema, p_portal);
  v_summary TEXT := btrim(COALESCE(p_summary, ''));
  v_ok      BOOLEAN;
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  IF p_type NOT IN ('risk', 'issue') THEN RETURN public.pe_fail('type_invalid'); END IF;
  IF v_summary = '' THEN RETURN public.pe_fail('summary_required'); END IF;
  IF length(v_summary) > 500 THEN RETURN public.pe_fail('summary_too_long'); END IF;
  v_ok := CASE
    WHEN p_schema = 'sim' AND p_type = 'risk'  THEN EXISTS (SELECT 1 FROM sim.practice_risks r WHERE r.id = p_item AND r.practice_project_id = v_project)
    WHEN p_schema = 'sim' AND p_type = 'issue' THEN EXISTS (SELECT 1 FROM sim.practice_issues i WHERE i.id = p_item AND i.practice_project_id = v_project)
    WHEN p_type = 'risk'  THEN EXISTS (SELECT 1 FROM public.risks r WHERE r.id = p_item AND r.project_id = v_project)
    ELSE EXISTS (SELECT 1 FROM public.issues i WHERE i.id = p_item AND i.project_id = v_project) END;
  IF NOT v_ok THEN RETURN public.pe_fail('not_found'); END IF;
  IF p_schema = 'sim' THEN
    INSERT INTO sim.portal_shared_items (portal_id, item_type, item_id, client_summary, shared_by)
    VALUES (p_portal, p_type, p_item, v_summary, auth.uid())
    ON CONFLICT (portal_id, item_type, item_id) DO UPDATE SET client_summary = EXCLUDED.client_summary, updated_at = NOW();
  ELSE
    INSERT INTO public.portal_shared_items (portal_id, item_type, item_id, client_summary, shared_by)
    VALUES (p_portal, p_type, p_item, v_summary, public.ma_me())
    ON CONFLICT (portal_id, item_type, item_id) DO UPDATE SET client_summary = EXCLUDED.client_summary, updated_at = NOW();
  END IF;
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

CREATE OR REPLACE FUNCTION public.pe_unshare_item_impl(p_schema TEXT, p_shared UUID)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_fail JSONB := public.pe_check(p_schema, public.pe_parent_portal(p_schema, 'shared', p_shared), 'manager');
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  IF p_schema = 'sim' THEN DELETE FROM sim.portal_shared_items WHERE id = p_shared;
  ELSE DELETE FROM public.portal_shared_items WHERE id = p_shared; END IF;
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- ── 4. Evidence (P6, P10) ────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pe_pickable_files_impl(p_schema TEXT, p_portal UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_fail JSONB := public.pe_check(p_schema, p_portal, 'member');
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  RETURN jsonb_build_object('ok', TRUE, 'files', (
    SELECT COALESCE(jsonb_agg(jsonb_build_object('source', f.source, 'source_id', f.source_id, 'bucket', f.storage_bucket,
                                                 'path', f.storage_path, 'name', f.file_name, 'mime_type', f.mime_type,
                                                 'size', f.file_size, 'origin', f.origin, 'added_at', f.added_at)
                              ORDER BY f.added_at DESC NULLS LAST), '[]'::jsonb)
      FROM public.pe_pickable(p_schema, public.pe_portal_project(p_schema, p_portal)) f));
END;
$$;

-- One evidence item with its files (team view: storage paths included; team members read Storage directly).
CREATE OR REPLACE FUNCTION public.pe_evidence_get_impl(p_schema TEXT, p_portal UUID, p_ref TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_fail JSONB := public.pe_check(p_schema, p_portal, 'member');
  v_is_uuid BOOLEAN := COALESCE(p_ref, '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_out JSONB;
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  IF p_schema = 'sim' THEN
    v_out := (SELECT jsonb_build_object('id', i.id, 'reference', i.evidence_reference, 'title', i.title, 'note', i.note,
                       'milestone_id', i.milestone_id, 'status', i.status, 'created_at', i.created_at, 'updated_at', i.updated_at,
                       'published_at', i.published_at, 'created_by', public.bac_user_name(public.ma_user(i.created_by)),
                       'updated_by', public.bac_user_name(public.ma_user(i.updated_by)),
                       'published_by', public.bac_user_name(public.ma_user(i.published_by)),
                       'files', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', f.id, 'source', f.source, 'source_id', f.source_id,
                                   'bucket', f.storage_bucket, 'path', f.storage_path, 'name', f.file_name, 'mime_type', f.mime_type,
                                   'size', f.file_size, 'added_at', f.added_at) ORDER BY f.added_at), '[]'::jsonb)
                                   FROM sim.portal_evidence_files f WHERE f.item_id = i.id AND NOT f.is_deleted))
                FROM sim.portal_evidence_items i
               WHERE i.portal_id = p_portal AND NOT i.is_deleted
                 AND ((v_is_uuid AND i.id = p_ref::UUID) OR i.evidence_reference = p_ref) LIMIT 1);
  ELSE
    v_out := (SELECT jsonb_build_object('id', i.id, 'reference', i.evidence_reference, 'title', i.title, 'note', i.note,
                       'milestone_id', i.milestone_id, 'status', i.status, 'created_at', i.created_at, 'updated_at', i.updated_at,
                       'published_at', i.published_at, 'created_by', public.bac_user_name(i.created_by),
                       'updated_by', public.bac_user_name(i.updated_by), 'published_by', public.bac_user_name(i.published_by),
                       'files', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', f.id, 'source', f.source, 'source_id', f.source_id,
                                   'bucket', f.storage_bucket, 'path', f.storage_path, 'name', f.file_name, 'mime_type', f.mime_type,
                                   'size', f.file_size, 'added_at', f.added_at) ORDER BY f.added_at), '[]'::jsonb)
                                   FROM public.portal_evidence_files f WHERE f.item_id = i.id AND NOT f.is_deleted))
                FROM public.portal_evidence_items i
               WHERE i.portal_id = p_portal AND NOT i.is_deleted
                 AND ((v_is_uuid AND i.id = p_ref::UUID) OR i.evidence_reference = p_ref) LIMIT 1);
  END IF;
  IF v_out IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'can_manage', public.pe_is_manager(p_schema, public.pe_portal_project(p_schema, p_portal)),
                            'item', v_out);
END;
$$;

-- Create or update an evidence item. p_item may be a new id chosen by the page (so files can be uploaded to
-- <app>/<project>/<item>/ first). p_add_files: [{source, source_id, bucket, path, name, mime_type, size}].
-- Uploads must sit under this item's folder of the portal-evidence bucket; picked files must be in
-- pe_pickable for this project. Members edit drafts; a published item can be edited by a manager only.
CREATE OR REPLACE FUNCTION public.pe_evidence_save_impl(p_schema TEXT, p_portal UUID, p_item UUID, p_milestone UUID,
                                                        p_title TEXT, p_note TEXT, p_add_files JSONB, p_remove_files UUID[])
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_fail    JSONB := public.pe_check(p_schema, p_portal, 'member');
  v_project UUID := public.pe_portal_project(p_schema, p_portal);
  v_id      UUID := COALESCE(p_item, gen_random_uuid());
  v_title   TEXT := btrim(COALESCE(p_title, ''));
  v_note    TEXT := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_status  TEXT;
  v_prefix  TEXT;
  v_me      UUID := CASE WHEN p_schema = 'sim' THEN auth.uid() ELSE public.ma_me() END;
  f         JSONB;
  v_ref     TEXT;
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  IF v_title = '' THEN RETURN public.pe_fail('title_required'); END IF;
  IF length(v_title) > 200 THEN RETURN public.pe_fail('title_too_long'); END IF;
  IF length(COALESCE(v_note, '')) > 2000 THEN RETURN public.pe_fail('note_too_long'); END IF;
  IF p_milestone IS NOT NULL AND NOT (
       (p_schema = 'public' AND EXISTS (SELECT 1 FROM public.milestones m WHERE m.id = p_milestone AND m.project_id = v_project AND NOT m.is_deleted))
    OR (p_schema = 'sim' AND EXISTS (SELECT 1 FROM sim.milestones m WHERE m.id = p_milestone AND m.project_id = v_project AND NOT m.is_deleted))) THEN
    RETURN public.pe_fail('milestone_invalid');
  END IF;
  -- Existing item?
  IF p_schema = 'sim' THEN
    v_status := (SELECT i.status FROM sim.portal_evidence_items i WHERE i.id = v_id AND i.portal_id = p_portal AND NOT i.is_deleted);
    IF v_status IS NULL AND EXISTS (SELECT 1 FROM sim.portal_evidence_items i WHERE i.id = v_id) THEN RETURN public.pe_fail('not_found'); END IF;
  ELSE
    v_status := (SELECT i.status FROM public.portal_evidence_items i WHERE i.id = v_id AND i.portal_id = p_portal AND NOT i.is_deleted);
    IF v_status IS NULL AND EXISTS (SELECT 1 FROM public.portal_evidence_items i WHERE i.id = v_id) THEN RETURN public.pe_fail('not_found'); END IF;
  END IF;
  IF v_status = 'published' AND NOT public.pe_is_manager(p_schema, v_project) THEN RETURN public.pe_fail('not_allowed'); END IF;

  -- Check new files before writing anything.
  v_prefix := CASE WHEN p_schema = 'sim' THEN 'simulator/' ELSE 'platform/' END || v_project::TEXT || '/' || v_id::TEXT || '/';
  FOR f IN SELECT * FROM jsonb_array_elements(COALESCE(p_add_files, '[]'::jsonb)) LOOP
    IF f ->> 'source' = 'upload' THEN
      IF f ->> 'bucket' <> 'portal-evidence' OR left(COALESCE(f ->> 'path', ''), length(v_prefix)) <> v_prefix
         OR (f ->> 'path') LIKE '%..%' THEN
        RETURN public.pe_fail('file_invalid', jsonb_build_object('file', f ->> 'name'));
      END IF;
    ELSIF f ->> 'source' IN ('field_capture', 'register_attachment') THEN
      IF NOT EXISTS (SELECT 1 FROM public.pe_pickable(p_schema, v_project) k
                      WHERE k.source = f ->> 'source' AND k.source_id::TEXT = f ->> 'source_id'
                        AND k.storage_bucket = f ->> 'bucket' AND k.storage_path = f ->> 'path') THEN
        RETURN public.pe_fail('file_invalid', jsonb_build_object('file', f ->> 'name'));
      END IF;
    ELSE
      RETURN public.pe_fail('file_invalid', jsonb_build_object('file', f ->> 'name'));
    END IF;
  END LOOP;

  IF p_schema = 'sim' THEN
    IF v_status IS NULL THEN
      INSERT INTO sim.portal_evidence_items (id, portal_id, practice_project_id, milestone_id, title, note, created_by, updated_by)
      VALUES (v_id, p_portal, v_project, p_milestone, v_title, v_note, v_me, v_me);
    ELSE
      UPDATE sim.portal_evidence_items SET milestone_id = p_milestone, title = v_title, note = v_note, updated_by = v_me, updated_at = NOW()
       WHERE id = v_id;
    END IF;
    UPDATE sim.portal_evidence_files SET is_deleted = TRUE WHERE item_id = v_id AND id = ANY (COALESCE(p_remove_files, ARRAY[]::UUID[]));
    INSERT INTO sim.portal_evidence_files (item_id, source, source_id, storage_bucket, storage_path, file_name, mime_type, file_size, added_by)
    SELECT v_id, x ->> 'source', NULLIF(x ->> 'source_id', '')::UUID, x ->> 'bucket', x ->> 'path', left(COALESCE(NULLIF(btrim(x ->> 'name'), ''), 'File'), 255),
           NULLIF(x ->> 'mime_type', ''), NULLIF(x ->> 'size', '')::BIGINT, v_me
      FROM jsonb_array_elements(COALESCE(p_add_files, '[]'::jsonb)) x;
    v_ref := (SELECT i.evidence_reference FROM sim.portal_evidence_items i WHERE i.id = v_id);
  ELSE
    IF v_status IS NULL THEN
      INSERT INTO public.portal_evidence_items (id, portal_id, project_id, milestone_id, title, note, created_by, updated_by)
      VALUES (v_id, p_portal, v_project, p_milestone, v_title, v_note, v_me, v_me);
    ELSE
      UPDATE public.portal_evidence_items SET milestone_id = p_milestone, title = v_title, note = v_note, updated_by = v_me, updated_at = NOW()
       WHERE id = v_id;
    END IF;
    UPDATE public.portal_evidence_files SET is_deleted = TRUE WHERE item_id = v_id AND id = ANY (COALESCE(p_remove_files, ARRAY[]::UUID[]));
    INSERT INTO public.portal_evidence_files (item_id, source, source_id, storage_bucket, storage_path, file_name, mime_type, file_size, added_by)
    SELECT v_id, x ->> 'source', NULLIF(x ->> 'source_id', '')::UUID, x ->> 'bucket', x ->> 'path', left(COALESCE(NULLIF(btrim(x ->> 'name'), ''), 'File'), 255),
           NULLIF(x ->> 'mime_type', ''), NULLIF(x ->> 'size', '')::BIGINT, v_me
      FROM jsonb_array_elements(COALESCE(p_add_files, '[]'::jsonb)) x;
    v_ref := (SELECT i.evidence_reference FROM public.portal_evidence_items i WHERE i.id = v_id);
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'reference', NULLIF(v_ref, ''), 'created', v_status IS NULL);
END;
$$;

-- publish / unpublish (manager); delete (manager, or the person who made a draft).
CREATE OR REPLACE FUNCTION public.pe_evidence_action_impl(p_schema TEXT, p_item UUID, p_action TEXT)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_portal  UUID := public.pe_parent_portal(p_schema, 'evidence', p_item);
  v_fail    JSONB := public.pe_check(p_schema, v_portal, 'member');
  v_project UUID := public.pe_portal_project(p_schema, v_portal);
  v_manager BOOLEAN;
  v_me      UUID := CASE WHEN p_schema = 'sim' THEN auth.uid() ELSE public.ma_me() END;
  v_status  TEXT;
  v_owner   UUID;
  v_files   INTEGER;
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  IF p_action NOT IN ('publish', 'unpublish', 'delete') THEN RETURN public.pe_fail('action_invalid'); END IF;
  v_manager := public.pe_is_manager(p_schema, v_project);
  IF p_schema = 'sim' THEN
    v_status := (SELECT i.status FROM sim.portal_evidence_items i WHERE i.id = p_item AND NOT i.is_deleted);
    v_owner := (SELECT i.created_by FROM sim.portal_evidence_items i WHERE i.id = p_item);
    v_files := (SELECT count(*) FROM sim.portal_evidence_files f WHERE f.item_id = p_item AND NOT f.is_deleted);
  ELSE
    v_status := (SELECT i.status FROM public.portal_evidence_items i WHERE i.id = p_item AND NOT i.is_deleted);
    v_owner := (SELECT i.created_by FROM public.portal_evidence_items i WHERE i.id = p_item);
    v_files := (SELECT count(*) FROM public.portal_evidence_files f WHERE f.item_id = p_item AND NOT f.is_deleted);
  END IF;
  IF v_status IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  IF NOT v_manager AND NOT (p_action = 'delete' AND v_status = 'draft' AND v_owner = v_me) THEN RETURN public.pe_fail('not_allowed'); END IF;
  IF p_action = 'publish' AND v_files = 0 THEN RETURN public.pe_fail('no_files'); END IF;
  IF p_schema = 'sim' THEN
    UPDATE sim.portal_evidence_items SET
      status = CASE p_action WHEN 'publish' THEN 'published' WHEN 'unpublish' THEN 'draft' ELSE status END,
      published_at = CASE p_action WHEN 'publish' THEN NOW() WHEN 'unpublish' THEN NULL ELSE published_at END,
      published_by = CASE p_action WHEN 'publish' THEN v_me WHEN 'unpublish' THEN NULL ELSE published_by END,
      is_deleted = (p_action = 'delete'), deleted_at = CASE WHEN p_action = 'delete' THEN NOW() END,
      deleted_by = CASE WHEN p_action = 'delete' THEN v_me END, updated_by = v_me, updated_at = NOW()
     WHERE id = p_item;
  ELSE
    UPDATE public.portal_evidence_items SET
      status = CASE p_action WHEN 'publish' THEN 'published' WHEN 'unpublish' THEN 'draft' ELSE status END,
      published_at = CASE p_action WHEN 'publish' THEN NOW() WHEN 'unpublish' THEN NULL ELSE published_at END,
      published_by = CASE p_action WHEN 'publish' THEN v_me WHEN 'unpublish' THEN NULL ELSE published_by END,
      is_deleted = (p_action = 'delete'), deleted_at = CASE WHEN p_action = 'delete' THEN NOW() END,
      deleted_by = CASE WHEN p_action = 'delete' THEN v_me END, updated_by = v_me, updated_at = NOW()
     WHERE id = p_item;
  END IF;
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- ── 5. Sign-off (P4, P5, P9, P11) ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pe_send_for_signoff_impl(p_schema TEXT, p_portal UUID, p_milestone UUID)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_fail     JSONB := public.pe_check(p_schema, p_portal, 'manager');
  v_project  UUID := public.pe_portal_project(p_schema, p_portal);
  v_account  UUID;
  v_status   TEXT;
  v_mname    TEXT;
  v_snapshot JSONB;
  v_id       UUID := gen_random_uuid();
  v_cfg      public.client_portal_configs;
  v_audience TEXT;
  v_npc      TEXT;
  v_reason   TEXT;
  g          RECORD;
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  v_account := public.ma_project_account(p_schema, v_project);
  IF p_schema = 'sim' THEN
    v_status := (SELECT m.status FROM sim.milestones m WHERE m.id = p_milestone AND m.project_id = v_project AND NOT m.is_deleted);
    v_mname := (SELECT m.milestone_name FROM sim.milestones m WHERE m.id = p_milestone);
  ELSE
    v_status := (SELECT m.status FROM public.milestones m WHERE m.id = p_milestone AND m.project_id = v_project AND NOT m.is_deleted);
    v_mname := (SELECT m.milestone_name FROM public.milestones m WHERE m.id = p_milestone);
  END IF;
  IF v_status IS NULL THEN RETURN public.pe_fail('milestone_invalid'); END IF;
  v_snapshot := public.pe_evidence_snapshot(p_schema, p_portal, p_milestone);

  IF p_schema = 'sim' THEN
    -- The practice client decides at once (P11). Checks are the practice client's, so the learner sees why.
    IF EXISTS (SELECT 1 FROM sim.portal_signoffs s WHERE s.portal_id = p_portal AND s.milestone_id = p_milestone AND s.status = 'waiting') THEN
      RETURN public.pe_fail('already_waiting');
    END IF;
    v_audience := (SELECT c.audience FROM sim.client_portal_configs c WHERE c.id = p_portal);
    v_npc := COALESCE((SELECT n.character_name FROM sim.npc_characters n
                        WHERE n.role_name = CASE WHEN v_audience = 'donor' THEN 'portal_donor' ELSE 'portal_client' END),
                      public.pe_wording(v_audience) ->> 'party');
    v_reason := CASE
      WHEN v_status <> 'achieved' THEN 'The milestone is not complete yet (status: ' || v_status || '). Mark it Achieved when the work is done, then send it again.'
      WHEN jsonb_array_length(v_snapshot) = 0 THEN 'No evidence was published for this milestone. Publish evidence that shows the work is done, then send it again.'
      END;
    INSERT INTO sim.portal_signoffs (id, portal_id, practice_project_id, milestone_id, status, sent_by, sent_at, decided_name,
                                     decided_at, comment, evidence_snapshot)
    VALUES (v_id, p_portal, v_project, p_milestone, CASE WHEN v_reason IS NULL THEN 'accepted' ELSE 'rejected' END, auth.uid(), NOW(),
            v_npc, NOW(), COALESCE(v_reason, 'The milestone is complete and the evidence shows it. Accepted.'), v_snapshot);
    IF v_reason IS NOT NULL AND v_status = 'achieved' THEN
      UPDATE sim.milestones SET status = 'planned', actual_date = NULL, updated_at = NOW() WHERE id = p_milestone;
    END IF;
    PERFORM public.pe_notify_manager('sim', v_project,
      CASE WHEN v_reason IS NULL THEN 'portal_signoff_accepted' ELSE 'portal_signoff_rejected' END,
      jsonb_build_object('milestone', v_mname, 'guest', v_npc, 'party', public.pe_wording(v_audience) ->> 'party',
                         'portal', (SELECT c.portal_name FROM sim.client_portal_configs c WHERE c.id = p_portal),
                         'comment', COALESCE(v_reason, 'Accepted.'), 'project', public.ma_project_name('sim', v_project)),
      '/simulator/practice-projects/' || v_project::TEXT || '/milestones/' || p_milestone::TEXT, 'milestone', p_milestone, FALSE, NULL);
    RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'status', CASE WHEN v_reason IS NULL THEN 'accepted' ELSE 'rejected' END,
                              'decided_by', v_npc, 'comment', COALESCE(v_reason, 'Accepted.'));
  END IF;

  -- Platform (P5): only a completed milestone with published evidence, to at least one active guest.
  IF v_status <> 'achieved' THEN RETURN public.pe_fail('milestone_not_achieved'); END IF;
  IF jsonb_array_length(v_snapshot) = 0 THEN RETURN public.pe_fail('no_evidence'); END IF;
  IF public.pe_active_guest_count('public', p_portal) = 0 THEN RETURN public.pe_fail('no_guests'); END IF;
  IF EXISTS (SELECT 1 FROM public.portal_signoffs s WHERE s.portal_id = p_portal AND s.milestone_id = p_milestone AND s.status = 'waiting') THEN
    RETURN public.pe_fail('already_waiting');
  END IF;
  INSERT INTO public.portal_signoffs (id, portal_id, project_id, milestone_id, status, sent_by, evidence_snapshot)
  VALUES (v_id, p_portal, v_project, p_milestone, 'waiting', public.ma_me(), v_snapshot);
  v_cfg := (SELECT c FROM public.client_portal_configs c WHERE c.id = p_portal);
  FOR g IN SELECT x.id, x.guest_email FROM public.client_portal_guests x
            WHERE x.portal_id = p_portal AND x.status = 'active' AND NOT x.is_deleted AND (x.expires_at IS NULL OR x.expires_at > NOW()) LOOP
    PERFORM public.pe_guest_email(g.guest_email, 'portal_signoff_request',
      jsonb_build_object('milestone', v_mname, 'project', public.ma_project_name('public', v_project),
                         'manager', public.bac_user_name(public.ma_me()), 'portal', v_cfg.portal_name),
      '/portal/' || v_cfg.portal_slug, 'portal-signoff:' || v_id::TEXT || ':' || g.id::TEXT, v_account);
  END LOOP;
  RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'status', 'waiting',
                            'reference', NULLIF((SELECT s.signoff_reference FROM public.portal_signoffs s WHERE s.id = v_id), ''));
END;
$$;

CREATE OR REPLACE FUNCTION public.pe_withdraw_signoff_impl(p_schema TEXT, p_signoff UUID)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_fail JSONB := public.pe_check(p_schema, public.pe_parent_portal(p_schema, 'signoff', p_signoff), 'manager');
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  IF p_schema = 'sim' THEN
    UPDATE sim.portal_signoffs SET status = 'withdrawn', withdrawn_by = auth.uid(), withdrawn_at = NOW(), updated_at = NOW()
     WHERE id = p_signoff AND status = 'waiting';
  ELSE
    UPDATE public.portal_signoffs SET status = 'withdrawn', withdrawn_by = public.ma_me(), withdrawn_at = NOW(), updated_at = NOW()
     WHERE id = p_signoff AND status = 'waiting';
  END IF;
  IF NOT FOUND THEN RETURN public.pe_fail('not_waiting'); END IF;
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- Badge on the milestone page: the latest decided sign-off of this milestone in any portal (P5).
CREATE OR REPLACE FUNCTION public.pe_milestone_signoff_impl(p_schema TEXT, p_milestone UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_project UUID := CASE WHEN p_schema = 'sim' THEN (SELECT m.project_id FROM sim.milestones m WHERE m.id = p_milestone)
                         ELSE (SELECT m.project_id FROM public.milestones m WHERE m.id = p_milestone) END;
  v_out JSONB;
BEGIN
  IF v_project IS NULL OR NOT public.pe_is_member(p_schema, v_project) THEN RETURN jsonb_build_object('ok', TRUE, 'signoff', NULL); END IF;
  IF NOT public.pe_module_on(p_schema, public.ma_project_account(p_schema, v_project), auth.uid()) THEN
    RETURN jsonb_build_object('ok', TRUE, 'signoff', NULL);
  END IF;
  v_out := (SELECT jsonb_build_object('id', s.id, 'reference', s.ref, 'status', s.status, 'decided_name', s.decided_name,
                                      'decided_at', s.decided_at, 'sent_at', s.sent_at, 'comment', s.comment,
                                      'label', public.pe_wording(s.audience) ->> CASE s.status WHEN 'accepted' THEN 'accepted'
                                                                                               WHEN 'rejected' THEN 'rejected' ELSE 'party' END,
                                      'portal', s.portal_name)
              FROM (SELECT x.id, x.signoff_reference ref, x.status, x.decided_name, x.decided_at, x.sent_at, x.comment, c.audience, c.portal_name
                      FROM public.portal_signoffs x JOIN public.client_portal_configs c ON c.id = x.portal_id
                     WHERE p_schema = 'public' AND x.milestone_id = p_milestone AND x.status IN ('waiting', 'accepted', 'rejected')
                    UNION ALL
                    SELECT x.id, x.signoff_reference, x.status, x.decided_name, x.decided_at, x.sent_at, x.comment, c.audience, c.portal_name
                      FROM sim.portal_signoffs x JOIN sim.client_portal_configs c ON c.id = x.portal_id
                     WHERE p_schema = 'sim' AND x.milestone_id = p_milestone AND x.status IN ('waiting', 'accepted', 'rejected')) s
             ORDER BY s.sent_at DESC LIMIT 1);
  RETURN jsonb_build_object('ok', TRUE, 'signoff', v_out);
END;
$$;

-- ── 6. Reports (P7, P9) ──────────────────────────────────────────────────────
-- p_kind 'highlight': p_source = a highlight report of this project, kept as a snapshot.
-- p_kind 'file': p_file = {bucket:'portal-evidence', path:'<app>/<project>/reports/…', name}.
CREATE OR REPLACE FUNCTION public.pe_publish_report_impl(p_schema TEXT, p_portal UUID, p_kind TEXT, p_source UUID, p_title TEXT, p_file JSONB)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_fail     JSONB := public.pe_check(p_schema, p_portal, 'manager');
  v_project  UUID := public.pe_portal_project(p_schema, p_portal);
  v_account  UUID;
  v_snapshot JSONB;
  v_title    TEXT := NULLIF(btrim(COALESCE(p_title, '')), '');
  v_prefix   TEXT;
  v_id       UUID := gen_random_uuid();
  v_cfg      public.client_portal_configs;
  g          RECORD;
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  v_account := public.ma_project_account(p_schema, v_project);
  IF p_kind = 'highlight' THEN
    v_snapshot := CASE WHEN p_schema = 'sim' THEN
        (SELECT jsonb_build_object('title', h.report_title, 'report_date', h.report_date, 'period_start', h.reporting_period_start,
                                   'period_end', h.reporting_period_end, 'executive_summary', h.executive_summary, 'status', h.status)
           FROM sim.practice_highlight_reports h WHERE h.id = p_source AND h.practice_project_id = v_project)
      ELSE
        (SELECT jsonb_strip_nulls(jsonb_build_object('title', h.report_title, 'report_date', h.report_date,
                                   'period_start', h.reporting_period_start, 'period_end', h.reporting_period_end,
                                   'executive_summary', h.executive_summary, 'overall_status', h.overall_status_summary,
                                   'progress', h.progress_summary, 'completed_this_period', h.completed_this_period,
                                   'planned_next_period', h.planned_next_period, 'schedule', h.schedule_status,
                                   'budget', h.budget_status, 'quality', h.quality_status, 'risks', h.risks_summary,
                                   'issues', h.issues_summary, 'decisions_required', h.decisions_required,
                                   'recommendations', h.recommendations))
           FROM public.highlight_reports h WHERE h.id = p_source AND h.project_id = v_project) END;
    IF v_snapshot IS NULL THEN RETURN public.pe_fail('report_invalid'); END IF;
    v_title := COALESCE(v_title, v_snapshot ->> 'title', 'Highlight report ' || COALESCE(v_snapshot ->> 'report_date', ''));
  ELSIF p_kind = 'file' THEN
    v_prefix := CASE WHEN p_schema = 'sim' THEN 'simulator/' ELSE 'platform/' END || v_project::TEXT || '/reports/';
    IF p_file ->> 'bucket' <> 'portal-evidence' OR left(COALESCE(p_file ->> 'path', ''), length(v_prefix)) <> v_prefix
       OR (p_file ->> 'path') LIKE '%..%' THEN
      RETURN public.pe_fail('file_invalid');
    END IF;
    v_title := COALESCE(v_title, NULLIF(btrim(p_file ->> 'name'), ''), 'Report');
  ELSE
    RETURN public.pe_fail('kind_invalid');
  END IF;
  IF length(v_title) > 200 THEN RETURN public.pe_fail('title_too_long'); END IF;

  IF p_schema = 'sim' THEN
    INSERT INTO sim.portal_reports (id, portal_id, kind, source_id, title, snapshot, storage_bucket, storage_path, file_name, published_by)
    VALUES (v_id, p_portal, p_kind, p_source, v_title, v_snapshot, p_file ->> 'bucket', p_file ->> 'path', p_file ->> 'name', auth.uid());
  ELSE
    INSERT INTO public.portal_reports (id, portal_id, kind, source_id, title, snapshot, storage_bucket, storage_path, file_name, published_by)
    VALUES (v_id, p_portal, p_kind, p_source, v_title, v_snapshot, p_file ->> 'bucket', p_file ->> 'path', p_file ->> 'name', public.ma_me());
    v_cfg := (SELECT c FROM public.client_portal_configs c WHERE c.id = p_portal);
    FOR g IN SELECT x.id, x.guest_email FROM public.client_portal_guests x
              WHERE x.portal_id = p_portal AND x.status = 'active' AND NOT x.is_deleted AND (x.expires_at IS NULL OR x.expires_at > NOW()) LOOP
      PERFORM public.pe_guest_email(g.guest_email, 'portal_report_published',
        jsonb_build_object('report', v_title, 'project', public.ma_project_name('public', v_project),
                           'manager', public.bac_user_name(public.ma_me()), 'portal', v_cfg.portal_name),
        '/portal/' || v_cfg.portal_slug, 'portal-report:' || v_id::TEXT || ':' || g.id::TEXT, v_account);
    END LOOP;
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'id', v_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.pe_unpublish_report_impl(p_schema TEXT, p_report UUID)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_fail JSONB := public.pe_check(p_schema, public.pe_parent_portal(p_schema, 'report', p_report), 'manager');
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  IF p_schema = 'sim' THEN UPDATE sim.portal_reports SET unpublished_at = NOW() WHERE id = p_report AND unpublished_at IS NULL;
  ELSE UPDATE public.portal_reports SET unpublished_at = NOW() WHERE id = p_report AND unpublished_at IS NULL; END IF;
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- ── 7. Activity and settings (Platform; P8, P13) ─────────────────────────────
CREATE OR REPLACE FUNCTION public.portal_activity_list(p_portal UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_fail JSONB := public.pe_check('public', p_portal, 'manager');
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  RETURN jsonb_build_object('ok', TRUE, 'activity', (
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'detail', a.detail, 'at', a.created_at,
                                                 'guest', COALESCE(NULLIF(btrim(g.guest_name), ''), g.guest_email))
                              ORDER BY a.created_at DESC), '[]'::jsonb)
      FROM (SELECT x.* FROM public.portal_activity x WHERE x.portal_id = p_portal ORDER BY x.created_at DESC LIMIT 1000) a
      LEFT JOIN public.client_portal_guests g ON g.id = a.guest_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.portal_settings_get()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_account UUID := public.auth_user_current_account_id();
  v_sys     public.portal_settings;
  v_org     public.portal_settings;
BEGIN
  IF v_account IS NULL OR v_account NOT IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN RETURN public.pe_fail('not_allowed'); END IF;
  v_sys := (SELECT s FROM public.portal_settings s WHERE s.account_id IS NULL LIMIT 1);
  v_org := (SELECT s FROM public.portal_settings s WHERE s.account_id = v_account);
  RETURN jsonb_build_object('ok', TRUE,
    'system', to_jsonb(v_sys) - 'updated_by_admin' - 'updated_by' - 'id',
    'organisation', CASE WHEN v_org.id IS NULL THEN NULL ELSE to_jsonb(v_org) - 'updated_by_admin' - 'id'
                         || jsonb_build_object('updated_by_name', public.bac_user_name(v_org.updated_by)) END);
END;
$$;

-- Sets the organisation's own values (never above the system maximums); p_values NULL = back to system defaults.
CREATE OR REPLACE FUNCTION public.portal_settings_set(p_values JSONB)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_account UUID := public.auth_user_current_account_id();
  v_sys     public.portal_settings;
  v_inv     INTEGER;
  v_min     INTEGER;
  v_tries   INTEGER;
  v_hours   INTEGER;
  v_guests  INTEGER;
  v_rem     INTEGER;
BEGIN
  IF v_account IS NULL OR v_account NOT IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN RETURN public.pe_fail('not_allowed'); END IF;
  IF p_values IS NULL THEN
    DELETE FROM public.portal_settings WHERE account_id = v_account;
    RETURN jsonb_build_object('ok', TRUE, 'reset', TRUE);
  END IF;
  v_sys := (SELECT s FROM public.portal_settings s WHERE s.account_id IS NULL LIMIT 1);
  v_inv := COALESCE(NULLIF(p_values ->> 'invite_days_default', '')::INTEGER, v_sys.invite_days_default);
  v_min := COALESCE(NULLIF(p_values ->> 'code_minutes', '')::INTEGER, v_sys.code_minutes);
  v_tries := COALESCE(NULLIF(p_values ->> 'code_tries', '')::INTEGER, v_sys.code_tries);
  v_hours := COALESCE(NULLIF(p_values ->> 'visit_hours', '')::INTEGER, v_sys.visit_hours);
  v_guests := COALESCE(NULLIF(p_values ->> 'max_guests', '')::INTEGER, v_sys.max_guests);
  v_rem := COALESCE(NULLIF(p_values ->> 'reminder_working_days', '')::INTEGER, v_sys.reminder_working_days);
  IF v_inv < 1 OR v_inv > v_sys.invite_days_max THEN RETURN public.pe_fail('invite_days_out_of_range', jsonb_build_object('max', v_sys.invite_days_max)); END IF;
  IF v_min < 5 OR v_min > v_sys.code_minutes THEN RETURN public.pe_fail('code_minutes_out_of_range', jsonb_build_object('max', v_sys.code_minutes)); END IF;
  IF v_tries < 3 OR v_tries > v_sys.code_tries THEN RETURN public.pe_fail('code_tries_out_of_range', jsonb_build_object('max', v_sys.code_tries)); END IF;
  IF v_hours < 1 OR v_hours > v_sys.visit_hours THEN RETURN public.pe_fail('visit_hours_out_of_range', jsonb_build_object('max', v_sys.visit_hours)); END IF;
  IF v_guests < 1 OR v_guests > v_sys.max_guests THEN RETURN public.pe_fail('max_guests_out_of_range', jsonb_build_object('max', v_sys.max_guests)); END IF;
  IF v_rem < 1 OR v_rem > 30 THEN RETURN public.pe_fail('reminder_days_out_of_range', jsonb_build_object('max', 30)); END IF;
  INSERT INTO public.portal_settings (account_id, invite_days_default, invite_days_max, code_minutes, code_tries, visit_hours,
                                      max_guests, reminder_working_days, updated_by)
  VALUES (v_account, v_inv, v_sys.invite_days_max, v_min, v_tries, v_hours, v_guests, v_rem, public.ma_me())
  ON CONFLICT (COALESCE(account_id, '00000000-0000-0000-0000-000000000000'::uuid)) DO UPDATE SET
    invite_days_default = EXCLUDED.invite_days_default, invite_days_max = EXCLUDED.invite_days_max,
    code_minutes = EXCLUDED.code_minutes, code_tries = EXCLUDED.code_tries, visit_hours = EXCLUDED.visit_hours,
    max_guests = EXCLUDED.max_guests, reminder_working_days = EXCLUDED.reminder_working_days,
    updated_by = EXCLUDED.updated_by, updated_at = NOW();
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- ── 8. Simulator "View as client" (P11) ──────────────────────────────────────
CREATE OR REPLACE FUNCTION sim.portal_preview(p_portal UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_fail JSONB := public.pe_check('sim', p_portal, 'member');
BEGIN
  IF v_fail IS NOT NULL THEN RETURN v_fail; END IF;
  RETURN jsonb_build_object('ok', TRUE, 'preview', TRUE) || public.pe_portal_payload('sim', p_portal, NULL);
END;
$$;

-- ── 9. Wrappers (public = Platform, sim = Simulator) ─────────────────────────
DO $do$
DECLARE
  s TEXT;
BEGIN
  FOREACH s IN ARRAY ARRAY['public', 'sim'] LOOP
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_team_state(p_portal UUID) RETURNS JSONB
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_team_state_impl(%2$L, p_portal)$b$$f$, s, s);
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_guest_candidates(p_portal UUID) RETURNS JSONB
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_guest_candidates_impl(%2$L, p_portal)$b$$f$, s, s);
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_invite_guest(p_portal UUID, p_email TEXT, p_name TEXT DEFAULT NULL,
        p_expires_on DATE DEFAULT NULL, p_stakeholder UUID DEFAULT NULL, p_contact UUID DEFAULT NULL) RETURNS JSONB
      LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_invite_guest_impl(%2$L, p_portal, p_email, p_name, p_expires_on, p_stakeholder, p_contact)$b$$f$, s, s);
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_revoke_guest(p_guest UUID) RETURNS JSONB
      LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_revoke_guest_impl(%2$L, p_guest)$b$$f$, s, s);
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_renew_guest(p_guest UUID, p_expires_on DATE DEFAULT NULL) RETURNS JSONB
      LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_renew_guest_impl(%2$L, p_guest, p_expires_on)$b$$f$, s, s);
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_share_item(p_portal UUID, p_type TEXT, p_item UUID, p_summary TEXT) RETURNS JSONB
      LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_share_item_impl(%2$L, p_portal, p_type, p_item, p_summary)$b$$f$, s, s);
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_unshare_item(p_shared UUID) RETURNS JSONB
      LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_unshare_item_impl(%2$L, p_shared)$b$$f$, s, s);
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_pickable_files(p_portal UUID) RETURNS JSONB
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_pickable_files_impl(%2$L, p_portal)$b$$f$, s, s);
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_evidence_get(p_portal UUID, p_ref TEXT) RETURNS JSONB
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_evidence_get_impl(%2$L, p_portal, p_ref)$b$$f$, s, s);
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_evidence_save(p_portal UUID, p_item UUID, p_milestone UUID, p_title TEXT,
        p_note TEXT DEFAULT NULL, p_add_files JSONB DEFAULT '[]'::jsonb, p_remove_files UUID[] DEFAULT NULL) RETURNS JSONB
      LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_evidence_save_impl(%2$L, p_portal, p_item, p_milestone, p_title, p_note, p_add_files, p_remove_files)$b$$f$, s, s);
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_evidence_action(p_item UUID, p_action TEXT) RETURNS JSONB
      LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_evidence_action_impl(%2$L, p_item, p_action)$b$$f$, s, s);
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_send_for_signoff(p_portal UUID, p_milestone UUID) RETURNS JSONB
      LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_send_for_signoff_impl(%2$L, p_portal, p_milestone)$b$$f$, s, s);
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_withdraw_signoff(p_signoff UUID) RETURNS JSONB
      LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_withdraw_signoff_impl(%2$L, p_signoff)$b$$f$, s, s);
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_milestone_signoff(p_milestone UUID) RETURNS JSONB
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_milestone_signoff_impl(%2$L, p_milestone)$b$$f$, s, s);
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_publish_report(p_portal UUID, p_kind TEXT, p_source UUID DEFAULT NULL,
        p_title TEXT DEFAULT NULL, p_file JSONB DEFAULT NULL) RETURNS JSONB
      LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_publish_report_impl(%2$L, p_portal, p_kind, p_source, p_title, p_file)$b$$f$, s, s);
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.portal_unpublish_report(p_report UUID) RETURNS JSONB
      LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$SELECT public.pe_unpublish_report_impl(%2$L, p_report)$b$$f$, s, s);
  END LOOP;
END $do$;

-- ── 10. Grants ───────────────────────────────────────────────────────────────
DO $$
DECLARE
  f TEXT;
  s TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.pe_parent_portal(text, text, uuid)', 'public.pe_check(text, uuid, text)', 'public.pe_active_guest_count(text, uuid)',
    'public.pe_pickable(text, uuid)', 'public.pe_evidence_snapshot(text, uuid, uuid)',
    'public.pe_team_state_impl(text, uuid)', 'public.pe_guest_candidates_impl(text, uuid)',
    'public.pe_invite_guest_impl(text, uuid, text, text, date, uuid, uuid)', 'public.pe_revoke_guest_impl(text, uuid)',
    'public.pe_renew_guest_impl(text, uuid, date)', 'public.pe_share_item_impl(text, uuid, text, uuid, text)',
    'public.pe_unshare_item_impl(text, uuid)', 'public.pe_pickable_files_impl(text, uuid)',
    'public.pe_evidence_get_impl(text, uuid, text)',
    'public.pe_evidence_save_impl(text, uuid, uuid, uuid, text, text, jsonb, uuid[])',
    'public.pe_evidence_action_impl(text, uuid, text)', 'public.pe_send_for_signoff_impl(text, uuid, uuid)',
    'public.pe_withdraw_signoff_impl(text, uuid)', 'public.pe_milestone_signoff_impl(text, uuid)',
    'public.pe_publish_report_impl(text, uuid, text, uuid, text, jsonb)', 'public.pe_unpublish_report_impl(text, uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  FOREACH s IN ARRAY ARRAY['public', 'sim'] LOOP
    FOREACH f IN ARRAY ARRAY[
      'portal_team_state(uuid)', 'portal_guest_candidates(uuid)', 'portal_invite_guest(uuid, text, text, date, uuid, uuid)',
      'portal_revoke_guest(uuid)', 'portal_renew_guest(uuid, date)', 'portal_share_item(uuid, text, uuid, text)',
      'portal_unshare_item(uuid)', 'portal_pickable_files(uuid)', 'portal_evidence_get(uuid, text)',
      'portal_evidence_save(uuid, uuid, uuid, text, text, jsonb, uuid[])', 'portal_evidence_action(uuid, text)',
      'portal_send_for_signoff(uuid, uuid)', 'portal_withdraw_signoff(uuid)', 'portal_milestone_signoff(uuid)',
      'portal_publish_report(uuid, text, uuid, text, jsonb)', 'portal_unpublish_report(uuid)'
    ] LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %I.%s FROM PUBLIC, anon', s, f);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %I.%s TO authenticated, service_role', s, f);
    END LOOP;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['public.portal_activity_list(uuid)', 'public.portal_settings_get()', 'public.portal_settings_set(jsonb)',
                           'sim.portal_preview(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

DO $$ BEGIN RAISE NOTICE 'v1726_portal_evidence_team.sql completed'; END $$;
