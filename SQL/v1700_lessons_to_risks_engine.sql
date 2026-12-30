-- =============================================================================
-- v1700 — v1367 Lessons to Risks (module 2) — engine + client functions (Platform on public, Simulator on sim)
--
-- Each client function exists twice with the same name: public.lessons_to_risks_* (platformDb) and
-- sim.lessons_to_risks_* (simDb), both calling one public.ltr_*_impl(p_schema, …) implementation.
-- Checks on every call: signed in, module 'lessons_to_risks' on (Step 0), reader on the project (rule 81 set
-- helpers via the module 1 helpers ew_resolve_project / ew_can_read / ew_project_info), and for changes a risk
-- editor (L9: project manager, risk manager / owner on the project, PMO admin of the organisation).
--
-- Scoring (L1–L3): candidates are lessons from the organisation's OTHER projects (Platform) or the learner's
-- other practice projects plus the example library (Simulator). Never the project's own lessons.
--   text  = max(keyword overlap: least(1, shared words / 4), meaning: (cosine − 0.75) / 0.20 clamped 0..1)
--   score = least(1, 0.60 × text + 0.15 same industry + 0.10 same project type + 0.05 same methodology + 0.10 promoted)
-- Kind: challenge / improvement-opportunity / untyped lessons → 'risk'; success / best-practice → 'tip'
-- (Simulator: effect 'positive' → 'tip'). Only title, summary, recommendations and the source project name
-- are returned for lessons from other projects (L9).
--
--   lessons_to_risks_suggestions(p_project, p_include_dismissed)   panel: risks, tips, dismissed
--   lessons_to_risks_lesson_prefill(p_project, p_lesson)           field mapping for the create page (L6)
--   lessons_to_risks_accept(p_project, p_lesson, p_risk)           link the saved risk, record the decision (L5)
--   lessons_to_risks_dismiss(p_project, p_lesson, p_reason, p_note)  (L7)
--   lessons_to_risks_restore(p_project, p_lesson)
--   lessons_to_risks_prompt(p_project)                             one-time notice after create (L4)
--   lessons_to_risks_risk_source(p_risk)                           "From lesson" line on risk detail
--   lessons_to_risks_lesson_usage(p_lesson)                        "Used on N · Dismissed N" on a lesson (L8)
--   lessons_to_risks_reuse()                                       PMO Lesson Reuse page (L8)
--   lessons_to_risks_promote(p_lesson, p_note)                     promote from the PMO page (L8, manual)
--   lessons_to_risks_settings_get() / _settings_set(…)             organisation settings (L11)
-- Idempotent. Run after v1699.
-- =============================================================================

-- ── 0. Helpers ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ltr_module_on(p_info JSONB)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT auth.uid() IS NOT NULL AND p_info IS NOT NULL AND public.module_available_for(
    'lessons_to_risks', p_info ->> 'app',
    CASE WHEN p_info ->> 'app' = 'simulator' THEN (p_info ->> 'owner_auth_id')::UUID ELSE auth.uid() END,
    (p_info ->> 'account_id')::UUID);
$$;

-- App of the reader's current organisation, for organisation-level pages (reuse, settings).
CREATE OR REPLACE FUNCTION public.ltr_reader_app(p_schema TEXT)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT CASE WHEN p_schema = 'sim' THEN 'simulator'
              WHEN public.auth_user_account_edition() = 'planner' THEN 'planner' ELSE 'platform' END;
$$;

CREATE OR REPLACE FUNCTION public.ltr_require_project(p_schema TEXT, p_ref TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_id   UUID;
  v_info JSONB;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  v_id := public.ew_resolve_project(p_schema, p_ref);
  IF v_id IS NULL OR NOT public.ew_can_read(p_schema, v_id) THEN
    RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
  END IF;
  v_info := public.ew_project_info(p_schema, v_id);
  IF NOT public.ltr_module_on(v_info) THEN
    RAISE EXCEPTION 'Lessons to Risks is not available for this organisation.' USING ERRCODE = '42501';
  END IF;
  RETURN v_info;
END;
$$;

-- L9: who may accept / dismiss / restore on a project.
CREATE OR REPLACE FUNCTION public.ltr_can_act(p_schema TEXT, p_project UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF p_project IS NULL OR auth.uid() IS NULL THEN RETURN FALSE; END IF;
  IF public.ew_can_manage(p_schema, p_project) THEN RETURN TRUE; END IF;
  IF p_schema = 'sim' THEN RETURN FALSE; END IF;
  RETURN EXISTS (
    SELECT 1
      FROM public.project_memberships pm
      JOIN public.project_roles pr ON pr.id = pm.project_role_id
      JOIN public.users u ON u.id = pm.user_id
     WHERE pm.project_id = p_project
       AND u.auth_user_id = auth.uid()
       AND COALESCE(pm.invitation_status, 'accepted') = 'accepted'
       AND NOT COALESCE((to_jsonb(pm) ->> 'is_deleted')::BOOLEAN, FALSE)
       AND COALESCE((to_jsonb(pm) ->> 'is_active')::BOOLEAN, TRUE)
       AND pr.role_name IN ('risk_manager', 'risk_owner'));
END;
$$;

CREATE OR REPLACE FUNCTION public.ltr_require_act(p_schema TEXT, p_project UUID)
RETURNS VOID
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF NOT public.ltr_can_act(p_schema, p_project) THEN
    RAISE EXCEPTION 'Only the project manager, a risk manager or a PMO admin can do this.' USING ERRCODE = '42501';
  END IF;
END;
$$;

-- Effective settings: organisation row over the Admin defaults row (L11).
CREATE OR REPLACE FUNCTION public.ltr_settings(p_account UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  WITH d AS (SELECT * FROM public.lessons_to_risks_settings WHERE account_id IS NULL LIMIT 1),
       o AS (SELECT * FROM public.lessons_to_risks_settings WHERE p_account IS NOT NULL AND account_id = p_account LIMIT 1)
  SELECT jsonb_build_object(
    'max_suggestions',     COALESCE((SELECT max_suggestions FROM o), (SELECT max_suggestions FROM d), 10),
    'min_score',           COALESCE((SELECT min_score FROM o), (SELECT min_score FROM d), 0.35),
    'promote_threshold',   COALESCE((SELECT promote_threshold FROM o), (SELECT promote_threshold FROM d), 3),
    'prompt_after_create', COALESCE((SELECT prompt_after_create FROM o), (SELECT prompt_after_create FROM d), TRUE),
    'source',              CASE WHEN EXISTS (SELECT 1 FROM o) THEN 'organisation' ELSE 'default' END);
$$;

-- Number of distinct words two texts share (English stop words and stems handled by to_tsvector).
CREATE OR REPLACE FUNCTION public.ltr_shared_words(a TSVECTOR, b TSVECTOR)
RETURNS INT
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT COUNT(*)::INT FROM (
    SELECT unnest(tsvector_to_array(COALESCE(a, ''::tsvector)))
    INTERSECT
    SELECT unnest(tsvector_to_array(COALESCE(b, ''::tsvector)))) x;
$$;

CREATE OR REPLACE FUNCTION public.ltr_score(p_words INT, p_cosine DOUBLE PRECISION, p_ind BOOLEAN, p_type BOOLEAN, p_meth BOOLEAN, p_promoted BOOLEAN)
RETURNS NUMERIC
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT round(LEAST(1.0,
           0.60 * GREATEST(LEAST(1.0, COALESCE(p_words, 0) / 4.0),
                           CASE WHEN p_cosine IS NULL THEN 0 ELSE GREATEST(0.0, LEAST(1.0, (p_cosine::NUMERIC - 0.75) / 0.20)) END)
         + CASE WHEN p_ind THEN 0.15 ELSE 0 END
         + CASE WHEN p_type THEN 0.10 ELSE 0 END
         + CASE WHEN p_meth THEN 0.05 ELSE 0 END
         + CASE WHEN p_promoted THEN 0.10 ELSE 0 END)::NUMERIC, 2);
$$;

CREATE OR REPLACE FUNCTION public.ltr_reasons(p_words INT, p_cosine DOUBLE PRECISION, p_ind BOOLEAN, p_type BOOLEAN, p_meth BOOLEAN, p_promoted BOOLEAN)
RETURNS TEXT[]
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT array_remove(ARRAY[
    CASE WHEN p_cosine IS NOT NULL AND p_cosine >= 0.85 THEN 'similar_description' END,
    CASE WHEN COALESCE(p_words, 0) >= 2 THEN 'similar_words' END,
    CASE WHEN p_ind THEN 'same_industry' END,
    CASE WHEN p_type THEN 'same_project_type' END,
    CASE WHEN p_meth THEN 'same_methodology' END,
    CASE WHEN p_promoted THEN 'promoted' END], NULL);
$$;

-- ── 1. Candidates (internal; every lesson in scope, scored, with this project's decision) ──
CREATE OR REPLACE FUNCTION public.ltr_candidates_public(p_project UUID)
RETURNS TABLE (source TEXT, lesson_id UUID, lesson_ref TEXT, title TEXT, summary TEXT, recommendations TEXT,
               source_project_name TEXT, kind TEXT, score NUMERIC, reasons TEXT[], promoted BOOLEAN,
               decision TEXT, reason_code TEXT, note TEXT, risk_id UUID, decided_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions SET row_security = off
AS $$
  WITH me AS (
    SELECT p.id, p.account_id,
           to_jsonb(p) ->> 'industry_category_id' AS ind,
           to_jsonb(p) ->> 'project_type_id' AS ptype,
           lower(NULLIF(btrim(COALESCE(to_jsonb(p) ->> 'delivery_methodology', '')), '')) AS meth,
           to_tsvector('english', concat_ws(' ', p.project_name, to_jsonb(p) ->> 'project_description',
                                            to_jsonb(p) ->> 'project_objectives', to_jsonb(p) ->> 'business_objective')) AS tv
      FROM public.projects p WHERE p.id = p_project),
  pv AS (
    SELECT si.embedding FROM public.search_index si
     WHERE si.entity_type = 'projects' AND si.entity_id = p_project AND NOT si.is_deleted AND si.embedding IS NOT NULL
     LIMIT 1),
  c AS (
    SELECT l.id, lj, src.project_name AS src_name,
           (me.ind IS NOT NULL AND to_jsonb(src) ->> 'industry_category_id' = me.ind) AS same_ind,
           (me.ptype IS NOT NULL AND to_jsonb(src) ->> 'project_type_id' = me.ptype) AS same_type,
           (me.meth IS NOT NULL AND lower(btrim(COALESCE(to_jsonb(src) ->> 'delivery_methodology', ''))) = me.meth) AS same_meth,
           (COALESCE((lj ->> 'is_corporate_lesson')::BOOLEAN, FALSE)
             OR EXISTS (SELECT 1 FROM public.corporate_lessons_repository cr
                         WHERE cr.lesson_id = l.id AND COALESCE(cr.is_active, TRUE))) AS is_promoted,
           public.ltr_shared_words(me.tv, to_tsvector('english', concat_ws(' ',
             lj ->> 'lesson_title', lj ->> 'what_happened', lj ->> 'why_it_happened', lj ->> 'situation_description',
             lj ->> 'event_description', lj ->> 'cause_description', lj ->> 'impact_description', lj ->> 'lesson_learned',
             lj ->> 'recommendations', lj ->> 'lesson_category',
             CASE WHEN jsonb_typeof(lj -> 'tags') = 'array'
                  THEN (SELECT string_agg(t, ' ') FROM jsonb_array_elements_text(lj -> 'tags') t) END))) AS words,
           (SELECT 1 - (le.embedding <=> pv.embedding) FROM public.search_index le, pv
             WHERE le.entity_type = 'lessons' AND le.entity_id = l.id AND NOT le.is_deleted AND le.embedding IS NOT NULL
             LIMIT 1) AS cosine
      FROM public.lessons_learned l
      CROSS JOIN LATERAL (SELECT to_jsonb(l) AS lj) j
      JOIN public.projects src ON src.id = l.project_id
      CROSS JOIN me
     WHERE src.account_id = me.account_id
       AND l.project_id <> me.id
       AND NOT COALESCE(l.is_deleted, FALSE)
       AND NOT COALESCE(src.is_deleted, FALSE))
  SELECT 'lesson'::TEXT, c.id, COALESCE(NULLIF(c.lj ->> 'lesson_reference', ''), c.id::TEXT),
         c.lj ->> 'lesson_title',
         LEFT(COALESCE(NULLIF(c.lj ->> 'what_happened', ''), NULLIF(c.lj ->> 'event_description', ''),
                       NULLIF(c.lj ->> 'situation_description', ''), c.lj ->> 'lesson_learned'), 2000),
         LEFT(COALESCE(NULLIF(c.lj ->> 'recommendations', ''), NULLIF(c.lj ->> 'recommended_actions', ''),
                       c.lj ->> 'preventive_measures'), 2000),
         c.src_name,
         CASE WHEN lower(COALESCE(c.lj ->> 'lesson_type', '')) IN ('success', 'best-practice', 'best_practice') THEN 'tip' ELSE 'risk' END,
         public.ltr_score(c.words, c.cosine, c.same_ind, c.same_type, c.same_meth, c.is_promoted),
         public.ltr_reasons(c.words, c.cosine, c.same_ind, c.same_type, c.same_meth, c.is_promoted),
         c.is_promoted,
         d.decision, d.reason_code, d.note, d.risk_id, d.decided_at
    FROM c
    LEFT JOIN public.lesson_suggestion_decisions d ON d.project_id = p_project AND d.lesson_id = c.id;
$$;

CREATE OR REPLACE FUNCTION public.ltr_candidates_sim(p_project UUID)
RETURNS TABLE (source TEXT, lesson_id UUID, lesson_ref TEXT, title TEXT, summary TEXT, recommendations TEXT,
               source_project_name TEXT, kind TEXT, score NUMERIC, reasons TEXT[], promoted BOOLEAN,
               decision TEXT, reason_code TEXT, note TEXT, risk_id UUID, decided_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = sim, public, extensions SET row_security = off
AS $$
  WITH me AS (
    SELECT pp.id, pp.user_id,
           (SELECT ic.name FROM sim.practice_project_industries ppi JOIN public.industry_categories ic ON ic.id = ppi.industry_category_id
             WHERE ppi.practice_project_id = pp.id ORDER BY ppi.is_primary DESC NULLS LAST, ic.name LIMIT 1) AS ind_name,
           lower(NULLIF(btrim(COALESCE(to_jsonb(pp) ->> 'delivery_methodology_track', '')), '')) AS meth,
           to_tsvector('english', concat_ws(' ', pp.project_name, to_jsonb(pp) ->> 'project_description')) AS tv
      FROM sim.practice_projects pp WHERE pp.id = p_project),
  pv AS (
    SELECT si.embedding FROM sim.search_index si
     WHERE si.entity_type = 'projects' AND si.entity_id = p_project AND NOT si.is_deleted AND si.embedding IS NOT NULL
     LIMIT 1),
  own AS (
    SELECT e.id, to_jsonb(e) AS ej, op.project_name AS src_name,
           (me.ind_name IS NOT NULL AND EXISTS (
              SELECT 1 FROM sim.practice_project_industries x JOIN public.industry_categories ic ON ic.id = x.industry_category_id
               WHERE x.practice_project_id = op.id AND ic.name = me.ind_name)) AS same_ind,
           (me.meth IS NOT NULL AND lower(btrim(COALESCE(to_jsonb(op) ->> 'delivery_methodology_track', ''))) = me.meth) AS same_meth,
           (COALESCE(e.lesson_scope, '') LIKE '%corporate%') AS is_promoted,
           public.ltr_shared_words(me.tv, to_tsvector('english', concat_ws(' ', e.lesson_title, e.lesson_description,
             e.lesson_category, array_to_string(e.tags, ' ')))) AS words,
           (SELECT 1 - (le.embedding <=> pv.embedding) FROM sim.search_index le, pv
             WHERE le.entity_type = 'lessons' AND le.entity_id = e.id AND NOT le.is_deleted AND le.embedding IS NOT NULL
             LIMIT 1) AS cosine
      FROM sim.practice_lesson_entries e
      JOIN sim.practice_lessons_log lg ON lg.id = e.practice_lessons_log_id
      JOIN sim.practice_projects op ON op.id = lg.practice_project_id
      CROSS JOIN me
     WHERE op.user_id = me.user_id
       AND op.id <> me.id
       AND NOT COALESCE(lg.is_deleted, FALSE)
       AND NOT COALESCE((to_jsonb(op) ->> 'is_deleted')::BOOLEAN, FALSE)),
  lib AS (
    SELECT ll.*, (me.ind_name IS NOT NULL AND ll.industry_name = me.ind_name) AS same_ind,
           (me.meth IS NOT NULL AND lower(COALESCE(ll.methodology, '')) = me.meth) AS same_meth,
           public.ltr_shared_words(me.tv, to_tsvector('english', concat_ws(' ', ll.title, ll.description, ll.cause,
             ll.effect, ll.recommendation, array_to_string(ll.tags, ' ')))) AS words
      FROM sim.lesson_library ll
      CROSS JOIN me
     WHERE ll.is_active
       AND (ll.industry_name IS NULL OR me.ind_name IS NULL OR ll.industry_name = me.ind_name))
  SELECT 'lesson'::TEXT, o.id, COALESCE(NULLIF(o.ej ->> 'lesson_reference', ''), o.id::TEXT),
         o.ej ->> 'lesson_title', LEFT(o.ej ->> 'lesson_description', 2000), NULL::TEXT, o.src_name,
         CASE WHEN o.ej ->> 'effect_type' = 'positive' THEN 'tip' ELSE 'risk' END,
         public.ltr_score(o.words, o.cosine, o.same_ind, FALSE, o.same_meth, o.is_promoted),
         public.ltr_reasons(o.words, o.cosine, o.same_ind, FALSE, o.same_meth, o.is_promoted),
         o.is_promoted, d.decision, d.reason_code, d.note, d.risk_id, d.decided_at
    FROM own o
    LEFT JOIN sim.lesson_suggestion_decisions d ON d.practice_project_id = p_project AND d.lesson_id = o.id
  UNION ALL
  SELECT 'library'::TEXT, b.id, b.library_code, b.title, LEFT(b.description, 2000), b.recommendation, 'Example lessons library',
         CASE WHEN b.effect_type = 'positive' THEN 'tip' ELSE 'risk' END,
         -- Library lessons are written for teaching: one for the project's industry (or for any industry) gets a
         -- 0.20 lift so a learner sees examples even when the practice project's description is short.
         LEAST(1.0, public.ltr_score(b.words, NULL, b.same_ind, FALSE, b.same_meth, FALSE)
                    + CASE WHEN b.same_ind OR b.industry_name IS NULL THEN 0.20 ELSE 0 END),
         public.ltr_reasons(b.words, NULL, b.same_ind, FALSE, b.same_meth, FALSE) || ARRAY['example_library'],
         FALSE, d.decision, d.reason_code, d.note, d.risk_id, d.decided_at
    FROM lib b
    LEFT JOIN sim.lesson_suggestion_decisions d ON d.practice_project_id = p_project AND d.library_lesson_id = b.id;
$$;

CREATE OR REPLACE FUNCTION public.ltr_candidates(p_schema TEXT, p_project UUID)
RETURNS TABLE (source TEXT, lesson_id UUID, lesson_ref TEXT, title TEXT, summary TEXT, recommendations TEXT,
               source_project_name TEXT, kind TEXT, score NUMERIC, reasons TEXT[], promoted BOOLEAN,
               decision TEXT, reason_code TEXT, note TEXT, risk_id UUID, decided_at TIMESTAMPTZ)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
BEGIN
  IF p_schema = 'sim' THEN
    RETURN QUERY SELECT * FROM public.ltr_candidates_sim(p_project);
  ELSIF p_schema = 'public' THEN
    RETURN QUERY SELECT * FROM public.ltr_candidates_public(p_project);
  END IF;
END;
$$;

-- One candidate by its reference (lesson_reference, library code or id), within this project's scope.
CREATE OR REPLACE FUNCTION public.ltr_find_candidate(p_schema TEXT, p_project UUID, p_lesson TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_ref TEXT := NULLIF(btrim(COALESCE(p_lesson, '')), '');
  v JSONB;
BEGIN
  IF v_ref IS NULL THEN RAISE EXCEPTION 'Choose a lesson.' USING ERRCODE = '22023'; END IF;
  v := (SELECT to_jsonb(c) FROM public.ltr_candidates(p_schema, p_project) c
         WHERE c.lesson_ref = v_ref OR c.lesson_id::TEXT = lower(v_ref)
         ORDER BY CASE WHEN c.lesson_ref = v_ref THEN 0 ELSE 1 END LIMIT 1);
  IF v IS NULL THEN RAISE EXCEPTION 'Lesson not found.' USING ERRCODE = 'P0002'; END IF;
  RETURN v;
END;
$$;

-- ── 2. Suggestions panel ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ltr_suggestions_impl(p_schema TEXT, p_ref TEXT, p_include_dismissed BOOLEAN DEFAULT FALSE)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info JSONB := public.ltr_require_project(p_schema, p_ref);
  v_id   UUID := (v_info ->> 'id')::UUID;
  v_set  JSONB := public.ltr_settings((v_info ->> 'account_id')::UUID);
  v_max  INT := (v_set ->> 'max_suggestions')::INT;
  v_min  NUMERIC := (v_set ->> 'min_score')::NUMERIC;
  v_all  JSONB;
BEGIN
  -- Work the candidates out once (rule 66), then pick the lists from that one result.
  v_all := COALESCE((SELECT jsonb_agg(to_jsonb(c)) FROM public.ltr_candidates(p_schema, v_id) c), '[]'::jsonb);
  RETURN jsonb_build_object(
    'project', jsonb_build_object('id', v_id, 'code', v_info ->> 'code', 'name', v_info ->> 'name'),
    'can_act', public.ltr_can_act(p_schema, v_id),
    'settings', jsonb_build_object('max_suggestions', v_max, 'min_score', v_min),
    'risks', COALESCE((SELECT jsonb_agg(s.v ORDER BY (s.v ->> 'score')::NUMERIC DESC, lower(s.v ->> 'title'), s.v ->> 'lesson_ref') FROM (
               SELECT e.v FROM jsonb_array_elements(v_all) AS e(v)
                WHERE e.v ->> 'kind' = 'risk' AND COALESCE(e.v ->> 'decision', 'restored') = 'restored'
                  AND (e.v ->> 'score')::NUMERIC >= v_min
                ORDER BY (e.v ->> 'score')::NUMERIC DESC, lower(e.v ->> 'title') LIMIT v_max) s), '[]'::jsonb),
    'tips', COALESCE((SELECT jsonb_agg(s.v ORDER BY (s.v ->> 'score')::NUMERIC DESC, lower(s.v ->> 'title'), s.v ->> 'lesson_ref') FROM (
               SELECT e.v FROM jsonb_array_elements(v_all) AS e(v)
                WHERE e.v ->> 'kind' = 'tip' AND (e.v ->> 'score')::NUMERIC >= v_min
                ORDER BY (e.v ->> 'score')::NUMERIC DESC, lower(e.v ->> 'title') LIMIT v_max) s), '[]'::jsonb),
    'dismissed', CASE WHEN p_include_dismissed THEN COALESCE((
               SELECT jsonb_agg(e.v ORDER BY e.v ->> 'decided_at' DESC)
                 FROM jsonb_array_elements(v_all) AS e(v) WHERE e.v ->> 'decision' = 'dismissed'), '[]'::jsonb) ELSE NULL END,
    'accepted_count', (SELECT COUNT(*) FROM jsonb_array_elements(v_all) AS e(v) WHERE e.v ->> 'decision' = 'accepted'),
    'dismissed_count', (SELECT COUNT(*) FROM jsonb_array_elements(v_all) AS e(v) WHERE e.v ->> 'decision' = 'dismissed'),
    'learning_tip', CASE WHEN p_schema = 'sim' THEN
      'Experienced project managers read the lessons log of earlier projects before writing a new risk register. '
      'Write each repeated problem as a risk with a cause, an event and an effect, and decide a response before it happens again.'
      END);
END;
$$;

-- ── 3. Prefill for the risk create page (L6 field mapping) ───────────────────
CREATE OR REPLACE FUNCTION public.ltr_prefill_impl(p_schema TEXT, p_ref TEXT, p_lesson TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info JSONB := public.ltr_require_project(p_schema, p_ref);
  v_id   UUID := (v_info ->> 'id')::UUID;
  c      JSONB;
  l      JSONB;
  v_risk JSONB;
BEGIN
  PERFORM public.ltr_require_act(p_schema, v_id);
  c := public.ltr_find_candidate(p_schema, v_id, p_lesson);

  IF p_schema = 'public' THEN
    l := (SELECT to_jsonb(x) FROM public.lessons_learned x WHERE x.id = (c ->> 'lesson_id')::UUID);
    v_risk := jsonb_build_object(
      'risk_title', LEFT(COALESCE(l ->> 'lesson_title', ''), 200),
      'risk_type', 'threat',
      'cause_description', COALESCE(NULLIF(l ->> 'why_it_happened', ''), NULLIF(l ->> 'cause_description', ''), ''),
      'event_description', COALESCE(NULLIF(l ->> 'event_description', ''), NULLIF(l ->> 'what_happened', ''),
                                    NULLIF(l ->> 'situation_description', ''), ''),
      'effect_description', COALESCE(NULLIF(l ->> 'impact_description', ''), NULLIF(l ->> 'effect_description', ''), ''),
      'response_strategy', COALESCE(NULLIF(l ->> 'recommendations', ''), NULLIF(l ->> 'recommended_actions', ''),
                                    NULLIF(l ->> 'preventive_measures', ''), ''),
      'trigger_conditions', COALESCE(l ->> 'early_warning_indicators', ''));
  ELSIF c ->> 'source' = 'library' THEN
    l := (SELECT to_jsonb(x) FROM sim.lesson_library x WHERE x.id = (c ->> 'lesson_id')::UUID);
    v_risk := jsonb_build_object(
      'risk_title', LEFT(COALESCE(l ->> 'title', ''), 200),
      'risk_description', concat_ws(E'\n',
        l ->> 'description',
        CASE WHEN NULLIF(l ->> 'cause', '') IS NOT NULL THEN 'Cause: ' || (l ->> 'cause') END,
        CASE WHEN NULLIF(l ->> 'effect', '') IS NOT NULL THEN 'Effect: ' || (l ->> 'effect') END,
        CASE WHEN NULLIF(l ->> 'recommendation', '') IS NOT NULL THEN 'Suggested response: ' || (l ->> 'recommendation') END));
  ELSE
    l := (SELECT to_jsonb(x) FROM sim.practice_lesson_entries x WHERE x.id = (c ->> 'lesson_id')::UUID);
    v_risk := jsonb_build_object(
      'risk_title', LEFT(COALESCE(l ->> 'lesson_title', ''), 200),
      'risk_description', COALESCE(l ->> 'lesson_description', ''));
  END IF;

  RETURN jsonb_build_object(
    'source', c ->> 'source', 'lesson_id', c ->> 'lesson_id', 'lesson_ref', c ->> 'lesson_ref',
    'title', c ->> 'title', 'summary', c ->> 'summary', 'recommendations', c ->> 'recommendations',
    'source_project_name', c ->> 'source_project_name', 'kind', c ->> 'kind',
    'risk', v_risk);
END;
$$;

-- ── 4. Decisions: accept / dismiss / restore ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.ltr_decide(p_schema TEXT, p_project UUID, c JSONB, p_decision TEXT,
                                             p_reason TEXT, p_note TEXT, p_risk UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_lesson  UUID := (c ->> 'lesson_id')::UUID;
  v_library BOOLEAN := (c ->> 'source') = 'library';
BEGIN
  IF p_schema = 'public' THEN
    INSERT INTO public.lesson_suggestion_decisions AS d (project_id, lesson_id, decision, reason_code, note, risk_id, decided_by, decided_at)
    VALUES (p_project, v_lesson, p_decision, p_reason, p_note, p_risk, auth.uid(), NOW())
    ON CONFLICT (project_id, lesson_id) DO UPDATE SET
      decision = EXCLUDED.decision, reason_code = EXCLUDED.reason_code, note = EXCLUDED.note,
      risk_id = COALESCE(EXCLUDED.risk_id, CASE WHEN EXCLUDED.decision = 'accepted' THEN d.risk_id END),
      decided_by = EXCLUDED.decided_by, decided_at = EXCLUDED.decided_at,
      restored_by = NULL, restored_at = NULL, updated_at = NOW();
  ELSIF v_library THEN
    UPDATE sim.lesson_suggestion_decisions SET decision = p_decision, reason_code = p_reason, note = p_note,
           risk_id = COALESCE(p_risk, CASE WHEN p_decision = 'accepted' THEN risk_id END),
           decided_by = auth.uid(), decided_at = NOW(), restored_by = NULL, restored_at = NULL, updated_at = NOW()
     WHERE practice_project_id = p_project AND library_lesson_id = v_lesson;
    IF NOT FOUND THEN
      INSERT INTO sim.lesson_suggestion_decisions (practice_project_id, library_lesson_id, decision, reason_code, note, risk_id, decided_by)
      VALUES (p_project, v_lesson, p_decision, p_reason, p_note, p_risk, auth.uid());
    END IF;
  ELSE
    UPDATE sim.lesson_suggestion_decisions SET decision = p_decision, reason_code = p_reason, note = p_note,
           risk_id = COALESCE(p_risk, CASE WHEN p_decision = 'accepted' THEN risk_id END),
           decided_by = auth.uid(), decided_at = NOW(), restored_by = NULL, restored_at = NULL, updated_at = NOW()
     WHERE practice_project_id = p_project AND lesson_id = v_lesson;
    IF NOT FOUND THEN
      INSERT INTO sim.lesson_suggestion_decisions (practice_project_id, lesson_id, decision, reason_code, note, risk_id, decided_by)
      VALUES (p_project, v_lesson, p_decision, p_reason, p_note, p_risk, auth.uid());
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.ltr_accept_impl(p_schema TEXT, p_ref TEXT, p_lesson TEXT, p_risk UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info JSONB := public.ltr_require_project(p_schema, p_ref);
  v_id   UUID := (v_info ->> 'id')::UUID;
  c      JSONB;
BEGIN
  PERFORM public.ltr_require_act(p_schema, v_id);
  c := public.ltr_find_candidate(p_schema, v_id, p_lesson);
  IF p_risk IS NULL THEN RAISE EXCEPTION 'Save the risk first.' USING ERRCODE = '22023'; END IF;

  IF p_schema = 'public' THEN
    UPDATE public.risks SET source_lesson_id = (c ->> 'lesson_id')::UUID
     WHERE id = p_risk AND project_id = v_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Risk not found on this project.' USING ERRCODE = 'P0002'; END IF;
    UPDATE public.lessons_learned
       SET times_referenced = COALESCE(times_referenced, 0) + 1, last_referenced_date = CURRENT_DATE
     WHERE id = (c ->> 'lesson_id')::UUID;
  ELSE
    UPDATE sim.practice_risks
       SET source_lesson_id = CASE WHEN c ->> 'source' = 'lesson' THEN (c ->> 'lesson_id')::UUID END,
           source_library_lesson_id = CASE WHEN c ->> 'source' = 'library' THEN (c ->> 'lesson_id')::UUID END
     WHERE id = p_risk AND practice_project_id = v_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Risk not found on this project.' USING ERRCODE = 'P0002'; END IF;
  END IF;

  PERFORM public.ltr_decide(p_schema, v_id, c, 'accepted', NULL, NULL, p_risk);
  RETURN jsonb_build_object('lesson_ref', c ->> 'lesson_ref', 'risk_id', p_risk, 'decision', 'accepted');
END;
$$;

CREATE OR REPLACE FUNCTION public.ltr_dismiss_impl(p_schema TEXT, p_ref TEXT, p_lesson TEXT, p_reason TEXT, p_note TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info JSONB := public.ltr_require_project(p_schema, p_ref);
  v_id   UUID := (v_info ->> 'id')::UUID;
  v_note TEXT := NULLIF(btrim(COALESCE(p_note, '')), '');
  c      JSONB;
BEGIN
  PERFORM public.ltr_require_act(p_schema, v_id);
  IF p_reason IS NULL OR p_reason NOT IN ('not_relevant', 'already_covered', 'other') THEN
    RAISE EXCEPTION 'Choose a reason.' USING ERRCODE = '22023';
  END IF;
  IF p_reason = 'other' AND v_note IS NULL THEN
    RAISE EXCEPTION 'Add a note when the reason is Other.' USING ERRCODE = '22023';
  END IF;
  IF length(COALESCE(v_note, '')) > 1000 THEN
    RAISE EXCEPTION 'Keep the note to 1000 characters.' USING ERRCODE = '22023';
  END IF;
  c := public.ltr_find_candidate(p_schema, v_id, p_lesson);
  IF c ->> 'decision' = 'accepted' THEN
    RAISE EXCEPTION 'This lesson is already a risk on this project.' USING ERRCODE = '22023';
  END IF;
  PERFORM public.ltr_decide(p_schema, v_id, c, 'dismissed', p_reason, v_note, NULL);
  RETURN jsonb_build_object('lesson_ref', c ->> 'lesson_ref', 'decision', 'dismissed');
END;
$$;

CREATE OR REPLACE FUNCTION public.ltr_restore_impl(p_schema TEXT, p_ref TEXT, p_lesson TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info JSONB := public.ltr_require_project(p_schema, p_ref);
  v_id   UUID := (v_info ->> 'id')::UUID;
  c      JSONB;
BEGIN
  PERFORM public.ltr_require_act(p_schema, v_id);
  c := public.ltr_find_candidate(p_schema, v_id, p_lesson);
  IF COALESCE(c ->> 'decision', '') <> 'dismissed' THEN
    RAISE EXCEPTION 'This lesson is not dismissed.' USING ERRCODE = '22023';
  END IF;
  IF p_schema = 'public' THEN
    UPDATE public.lesson_suggestion_decisions SET decision = 'restored', restored_by = auth.uid(), restored_at = NOW(), updated_at = NOW()
     WHERE project_id = v_id AND lesson_id = (c ->> 'lesson_id')::UUID;
  ELSE
    UPDATE sim.lesson_suggestion_decisions SET decision = 'restored', restored_by = auth.uid(), restored_at = NOW(), updated_at = NOW()
     WHERE practice_project_id = v_id
       AND ((c ->> 'source' = 'lesson' AND lesson_id = (c ->> 'lesson_id')::UUID)
         OR (c ->> 'source' = 'library' AND library_lesson_id = (c ->> 'lesson_id')::UUID));
  END IF;
  RETURN jsonb_build_object('lesson_ref', c ->> 'lesson_ref', 'decision', 'restored');
END;
$$;

-- ── 5. One-time notice after a project is created (L4) ───────────────────────
CREATE OR REPLACE FUNCTION public.ltr_prompt_impl(p_schema TEXT, p_ref TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info  JSONB;
  v_id    UUID;
  v_set   JSONB;
  v_count INT;
BEGIN
  BEGIN
    v_info := public.ltr_require_project(p_schema, p_ref);
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('show', FALSE);   -- module off or no access: simply no notice
  END;
  v_id := (v_info ->> 'id')::UUID;
  v_set := public.ltr_settings((v_info ->> 'account_id')::UUID);
  -- Only for new projects (created in the last 30 days), so older projects never pay for the check.
  IF COALESCE((v_info ->> 'created_at')::TIMESTAMPTZ, NOW()) < NOW() - INTERVAL '30 days' THEN
    RETURN jsonb_build_object('show', FALSE);
  END IF;
  IF NOT (v_set ->> 'prompt_after_create')::BOOLEAN OR NOT public.ltr_can_act(p_schema, v_id) THEN
    RETURN jsonb_build_object('show', FALSE);
  END IF;
  IF p_schema = 'public' AND EXISTS (SELECT 1 FROM public.lessons_to_risks_prompts WHERE project_id = v_id) THEN
    RETURN jsonb_build_object('show', FALSE);
  END IF;
  IF p_schema = 'sim' AND EXISTS (SELECT 1 FROM sim.lessons_to_risks_prompts WHERE practice_project_id = v_id) THEN
    RETURN jsonb_build_object('show', FALSE);
  END IF;
  v_count := (SELECT COUNT(*) FROM public.ltr_candidates(p_schema, v_id) c
               WHERE c.kind = 'risk' AND c.decision IS NULL AND c.score >= (v_set ->> 'min_score')::NUMERIC);
  v_count := LEAST(v_count, (v_set ->> 'max_suggestions')::INT);
  IF v_count = 0 THEN RETURN jsonb_build_object('show', FALSE); END IF;
  IF p_schema = 'public' THEN
    INSERT INTO public.lessons_to_risks_prompts (project_id, shown_by) VALUES (v_id, auth.uid()) ON CONFLICT DO NOTHING;
  ELSE
    INSERT INTO sim.lessons_to_risks_prompts (practice_project_id, shown_by) VALUES (v_id, auth.uid()) ON CONFLICT DO NOTHING;
  END IF;
  RETURN jsonb_build_object('show', TRUE, 'count', v_count,
                            'project', jsonb_build_object('id', v_id, 'code', v_info ->> 'code', 'name', v_info ->> 'name'));
END;
$$;

-- ── 6. "From lesson" on a risk (risk detail) ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.ltr_risk_source_impl(p_schema TEXT, p_risk UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_project UUID;
  v_lesson  UUID;
  v_library UUID;
  v_info    JSONB;
  c         JSONB;
BEGIN
  IF auth.uid() IS NULL OR p_risk IS NULL THEN RETURN NULL; END IF;
  IF p_schema = 'public' THEN
    v_project := (SELECT r.project_id FROM public.risks r WHERE r.id = p_risk);
    v_lesson  := (SELECT r.source_lesson_id FROM public.risks r WHERE r.id = p_risk);
  ELSE
    v_project := (SELECT r.practice_project_id FROM sim.practice_risks r WHERE r.id = p_risk);
    v_lesson  := (SELECT r.source_lesson_id FROM sim.practice_risks r WHERE r.id = p_risk);
    v_library := (SELECT r.source_library_lesson_id FROM sim.practice_risks r WHERE r.id = p_risk);
  END IF;
  IF v_project IS NULL OR (v_lesson IS NULL AND v_library IS NULL) OR NOT public.ew_can_read(p_schema, v_project) THEN
    RETURN NULL;
  END IF;
  v_info := public.ew_project_info(p_schema, v_project);
  IF NOT public.ltr_module_on(v_info) THEN RETURN NULL; END IF;
  c := (SELECT to_jsonb(x) FROM public.ltr_candidates(p_schema, v_project) x
         WHERE x.lesson_id = COALESCE(v_lesson, v_library) LIMIT 1);
  IF c IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('source', c ->> 'source', 'lesson_ref', c ->> 'lesson_ref', 'title', c ->> 'title',
                            'summary', c ->> 'summary', 'recommendations', c ->> 'recommendations',
                            'source_project_name', c ->> 'source_project_name');
END;
$$;

-- ── 7. Reuse counts on one lesson (lesson detail, L8) ────────────────────────
CREATE OR REPLACE FUNCTION public.ltr_lesson_usage_impl(p_schema TEXT, p_lesson TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_ref     TEXT := NULLIF(btrim(COALESCE(p_lesson, '')), '');
  v_id      UUID;
  v_project UUID;
  v_info    JSONB;
BEGIN
  IF auth.uid() IS NULL OR v_ref IS NULL THEN RETURN NULL; END IF;
  IF p_schema = 'public' THEN
    v_id := (SELECT l.id FROM public.lessons_learned l
              WHERE (l.id::TEXT = lower(v_ref) OR l.lesson_reference = v_ref)
                AND l.project_id IN (SELECT public.auth_user_accessible_project_ids())
              ORDER BY CASE WHEN l.id::TEXT = lower(v_ref) THEN 0 ELSE 1 END LIMIT 1);
    v_project := (SELECT l.project_id FROM public.lessons_learned l WHERE l.id = v_id);
  ELSE
    v_id := (SELECT e.id FROM sim.practice_lesson_entries e
               JOIN sim.practice_lessons_log lg ON lg.id = e.practice_lessons_log_id
              WHERE (e.id::TEXT = lower(v_ref) OR e.lesson_reference = v_ref)
                AND lg.practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids())
              ORDER BY CASE WHEN e.id::TEXT = lower(v_ref) THEN 0 ELSE 1 END LIMIT 1);
    v_project := (SELECT lg.practice_project_id FROM sim.practice_lesson_entries e
                    JOIN sim.practice_lessons_log lg ON lg.id = e.practice_lessons_log_id WHERE e.id = v_id);
  END IF;
  IF v_id IS NULL THEN RETURN NULL; END IF;
  v_info := public.ew_project_info(p_schema, v_project);
  IF NOT public.ltr_module_on(v_info) THEN RETURN NULL; END IF;

  IF p_schema = 'public' THEN
    RETURN jsonb_build_object(
      'used_on', (SELECT COUNT(DISTINCT d.project_id) FROM public.lesson_suggestion_decisions d WHERE d.lesson_id = v_id AND d.decision = 'accepted'),
      'dismissed', (SELECT COUNT(*) FROM public.lesson_suggestion_decisions d WHERE d.lesson_id = v_id AND d.decision = 'dismissed'),
      'projects', COALESCE((SELECT jsonb_agg(jsonb_build_object('project_id', p.id, 'project_code', p.project_code,
                                   'project_name', p.project_name, 'decision', d.decision, 'reason_code', d.reason_code,
                                   'decided_at', d.decided_at) ORDER BY lower(p.project_name), d.decided_at)
                             FROM public.lesson_suggestion_decisions d JOIN public.projects p ON p.id = d.project_id
                            WHERE d.lesson_id = v_id AND d.decision IN ('accepted', 'dismissed')
                              AND p.id IN (SELECT public.auth_user_accessible_project_ids())), '[]'::jsonb));
  END IF;
  RETURN jsonb_build_object(
    'used_on', (SELECT COUNT(DISTINCT d.practice_project_id) FROM sim.lesson_suggestion_decisions d WHERE d.lesson_id = v_id AND d.decision = 'accepted'),
    'dismissed', (SELECT COUNT(*) FROM sim.lesson_suggestion_decisions d WHERE d.lesson_id = v_id AND d.decision = 'dismissed'),
    'projects', COALESCE((SELECT jsonb_agg(jsonb_build_object('project_id', p.id,
                                 'project_code', COALESCE(to_jsonb(p) ->> 'project_code', to_jsonb(p) ->> 'practice_code'),
                                 'project_name', p.project_name, 'decision', d.decision, 'reason_code', d.reason_code,
                                 'decided_at', d.decided_at) ORDER BY lower(p.project_name), d.decided_at)
                           FROM sim.lesson_suggestion_decisions d JOIN sim.practice_projects p ON p.id = d.practice_project_id
                          WHERE d.lesson_id = v_id AND d.decision IN ('accepted', 'dismissed')
                            AND p.id IN (SELECT sim.auth_user_visible_practice_project_ids())), '[]'::jsonb));
END;
$$;

-- ── 8. PMO "Lesson Reuse" page (L8) ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ltr_reuse_impl(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_account   UUID := public.auth_user_current_account_id();
  v_set       JSONB;
  v_threshold INT;
  v_can_promote BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF NOT public.module_available('lessons_to_risks', public.ltr_reader_app(p_schema)) THEN
    RAISE EXCEPTION 'Lessons to Risks is not available for this organisation.' USING ERRCODE = '42501';
  END IF;
  v_set := public.ltr_settings(v_account);
  v_threshold := (v_set ->> 'promote_threshold')::INT;

  IF p_schema = 'sim' THEN
    -- The learner's own lessons (any practice project) plus library lessons used on their practice projects.
    RETURN jsonb_build_object('promote_threshold', v_threshold, 'can_promote', TRUE, 'rows', COALESCE((
      SELECT jsonb_agg(r ORDER BY lower(r ->> 'title'), r ->> 'lesson_ref') FROM (
        SELECT jsonb_build_object(
                 'source', 'lesson', 'lesson_id', e.id, 'lesson_ref', COALESCE(e.lesson_reference, e.id::TEXT),
                 'title', e.lesson_title, 'source_project_name', p.project_name,
                 'kind', CASE WHEN e.effect_type = 'positive' THEN 'tip' ELSE 'risk' END,
                 'promoted', COALESCE(e.lesson_scope, '') LIKE '%corporate%',
                 'used_on', COUNT(DISTINCT d.practice_project_id) FILTER (WHERE d.decision = 'accepted'),
                 'dismissed', COUNT(d.id) FILTER (WHERE d.decision = 'dismissed'),
                 'not_relevant', COUNT(d.id) FILTER (WHERE d.decision = 'dismissed' AND d.reason_code = 'not_relevant'),
                 'already_covered', COUNT(d.id) FILTER (WHERE d.decision = 'dismissed' AND d.reason_code = 'already_covered'),
                 'other', COUNT(d.id) FILTER (WHERE d.decision = 'dismissed' AND d.reason_code = 'other'),
                 'last_used_at', MAX(d.decided_at) FILTER (WHERE d.decision = 'accepted'),
                 'created_at', e.created_at) AS r
          FROM sim.practice_lesson_entries e
          JOIN sim.practice_lessons_log lg ON lg.id = e.practice_lessons_log_id
          JOIN sim.practice_projects p ON p.id = lg.practice_project_id
          LEFT JOIN sim.lesson_suggestion_decisions d ON d.lesson_id = e.id
         WHERE p.user_id = auth.uid() AND NOT COALESCE(lg.is_deleted, FALSE)
         GROUP BY e.id, p.project_name
        UNION ALL
        SELECT jsonb_build_object(
                 'source', 'library', 'lesson_id', ll.id, 'lesson_ref', ll.library_code, 'title', ll.title,
                 'source_project_name', 'Example lessons library',
                 'kind', CASE WHEN ll.effect_type = 'positive' THEN 'tip' ELSE 'risk' END, 'promoted', FALSE,
                 'used_on', COUNT(DISTINCT d.practice_project_id) FILTER (WHERE d.decision = 'accepted'),
                 'dismissed', COUNT(d.id) FILTER (WHERE d.decision = 'dismissed'),
                 'not_relevant', COUNT(d.id) FILTER (WHERE d.decision = 'dismissed' AND d.reason_code = 'not_relevant'),
                 'already_covered', COUNT(d.id) FILTER (WHERE d.decision = 'dismissed' AND d.reason_code = 'already_covered'),
                 'other', COUNT(d.id) FILTER (WHERE d.decision = 'dismissed' AND d.reason_code = 'other'),
                 'last_used_at', MAX(d.decided_at) FILTER (WHERE d.decision = 'accepted'),
                 'created_at', ll.created_at)
          FROM sim.lesson_library ll
          JOIN sim.lesson_suggestion_decisions d ON d.library_lesson_id = ll.id
          JOIN sim.practice_projects p ON p.id = d.practice_project_id AND p.user_id = auth.uid()
         GROUP BY ll.id) q), '[]'::jsonb));
  END IF;

  IF v_account IS NULL OR NOT (v_account IN (SELECT public.auth_user_pmo_admin_account_ids())
                               OR v_account IN (SELECT public.auth_user_portfolio_manager_account_ids())) THEN
    RAISE EXCEPTION 'Only a PMO admin or portfolio manager of this organisation can open Lesson Reuse.' USING ERRCODE = '42501';
  END IF;
  v_can_promote := v_account IN (SELECT public.auth_user_pmo_admin_account_ids());

  RETURN jsonb_build_object('promote_threshold', v_threshold, 'can_promote', v_can_promote, 'rows', COALESCE((
    SELECT jsonb_agg(r ORDER BY lower(r ->> 'title'), r ->> 'created_at') FROM (
      SELECT jsonb_build_object(
               'source', 'lesson', 'lesson_id', l.id, 'lesson_ref', COALESCE(l.lesson_reference, l.id::TEXT),
               'title', l.lesson_title, 'source_project_name', p.project_name,
               'kind', CASE WHEN lower(COALESCE(l.lesson_type::TEXT, '')) IN ('success', 'best-practice', 'best_practice') THEN 'tip' ELSE 'risk' END,
               'promoted', COALESCE(l.is_corporate_lesson, FALSE)
                           OR EXISTS (SELECT 1 FROM public.corporate_lessons_repository cr WHERE cr.lesson_id = l.id AND COALESCE(cr.is_active, TRUE)),
               'used_on', COUNT(DISTINCT d.project_id) FILTER (WHERE d.decision = 'accepted'),
               'dismissed', COUNT(d.id) FILTER (WHERE d.decision = 'dismissed'),
               'not_relevant', COUNT(d.id) FILTER (WHERE d.decision = 'dismissed' AND d.reason_code = 'not_relevant'),
               'already_covered', COUNT(d.id) FILTER (WHERE d.decision = 'dismissed' AND d.reason_code = 'already_covered'),
               'other', COUNT(d.id) FILTER (WHERE d.decision = 'dismissed' AND d.reason_code = 'other'),
               'last_used_at', MAX(d.decided_at) FILTER (WHERE d.decision = 'accepted'),
               'created_at', l.created_at) AS r
        FROM public.lessons_learned l
        JOIN public.projects p ON p.id = l.project_id
        LEFT JOIN public.lesson_suggestion_decisions d ON d.lesson_id = l.id
       WHERE p.account_id = v_account AND NOT COALESCE(l.is_deleted, FALSE) AND NOT COALESCE(p.is_deleted, FALSE)
       GROUP BY l.id, p.project_name) q), '[]'::jsonb));
END;
$$;

-- Promotion stays a person's decision (L8): PMO admin (Platform) or the learner (Simulator).
CREATE OR REPLACE FUNCTION public.ltr_promote_impl(p_schema TEXT, p_lesson TEXT, p_note TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_ref     TEXT := NULLIF(btrim(COALESCE(p_lesson, '')), '');
  v_account UUID := public.auth_user_current_account_id();
  v_id      UUID;
  v_user    UUID;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF NOT public.module_available('lessons_to_risks', public.ltr_reader_app(p_schema)) THEN
    RAISE EXCEPTION 'Lessons to Risks is not available for this organisation.' USING ERRCODE = '42501';
  END IF;
  IF length(COALESCE(p_note, '')) > 1000 THEN RAISE EXCEPTION 'Keep the note to 1000 characters.' USING ERRCODE = '22023'; END IF;

  IF p_schema = 'sim' THEN
    v_id := (SELECT e.id FROM sim.practice_lesson_entries e
               JOIN sim.practice_lessons_log lg ON lg.id = e.practice_lessons_log_id
               JOIN sim.practice_projects p ON p.id = lg.practice_project_id
              WHERE p.user_id = auth.uid() AND (e.id::TEXT = lower(v_ref) OR e.lesson_reference = v_ref)
              ORDER BY CASE WHEN e.id::TEXT = lower(v_ref) THEN 0 ELSE 1 END LIMIT 1);
    IF v_id IS NULL THEN RAISE EXCEPTION 'Lesson not found.' USING ERRCODE = 'P0002'; END IF;
    UPDATE sim.practice_lesson_entries SET lesson_scope = 'corporate', updated_at = NOW() WHERE id = v_id;
    RETURN jsonb_build_object('lesson_id', v_id, 'promoted', TRUE);
  END IF;

  IF v_account IS NULL OR v_account NOT IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN
    RAISE EXCEPTION 'Only a PMO admin of this organisation can promote a lesson.' USING ERRCODE = '42501';
  END IF;
  v_id := (SELECT l.id FROM public.lessons_learned l JOIN public.projects p ON p.id = l.project_id
            WHERE p.account_id = v_account AND NOT COALESCE(l.is_deleted, FALSE)
              AND (l.id::TEXT = lower(v_ref) OR l.lesson_reference = v_ref)
            ORDER BY CASE WHEN l.id::TEXT = lower(v_ref) THEN 0 ELSE 1 END LIMIT 1);
  IF v_id IS NULL THEN RAISE EXCEPTION 'Lesson not found.' USING ERRCODE = 'P0002'; END IF;
  v_user := (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid() LIMIT 1);

  IF NOT EXISTS (SELECT 1 FROM public.corporate_lessons_repository cr
                  WHERE cr.lesson_id = v_id AND cr.organisation_id = v_account AND COALESCE(cr.is_active, TRUE)) THEN
    INSERT INTO public.corporate_lessons_repository (lesson_id, organisation_id, promoted_date, promoted_by, applicability_notes, is_active)
    VALUES (v_id, v_account, CURRENT_DATE, v_user, NULLIF(btrim(COALESCE(p_note, '')), ''), TRUE);
  END IF;
  UPDATE public.lessons_learned SET is_corporate_lesson = TRUE WHERE id = v_id;
  RETURN jsonb_build_object('lesson_id', v_id, 'promoted', TRUE);
END;
$$;

-- ── 9. Organisation settings (L11) ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ltr_settings_get_impl(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_account UUID := public.auth_user_current_account_id();
  d JSONB;
  o JSONB;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF v_account IS NULL OR NOT public.auth_user_belongs_to_account(v_account) THEN
    RAISE EXCEPTION 'Organisation not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.module_available('lessons_to_risks', public.ltr_reader_app(p_schema)) THEN
    RAISE EXCEPTION 'Lessons to Risks is not available for this organisation.' USING ERRCODE = '42501';
  END IF;
  d := (SELECT to_jsonb(s) FROM public.lessons_to_risks_settings s WHERE s.account_id IS NULL LIMIT 1);
  o := (SELECT to_jsonb(s) FROM public.lessons_to_risks_settings s WHERE s.account_id = v_account LIMIT 1);
  RETURN jsonb_build_object(
    'account_id', v_account,
    'can_edit', v_account IN (SELECT public.auth_user_pmo_admin_account_ids()),
    'defaults', jsonb_build_object('max_suggestions', d -> 'max_suggestions', 'min_score', d -> 'min_score',
                                   'promote_threshold', d -> 'promote_threshold', 'prompt_after_create', d -> 'prompt_after_create'),
    'organisation', CASE WHEN o IS NULL THEN NULL ELSE jsonb_build_object(
                      'id', o -> 'id', 'max_suggestions', o -> 'max_suggestions', 'min_score', o -> 'min_score',
                      'promote_threshold', o -> 'promote_threshold', 'prompt_after_create', o -> 'prompt_after_create',
                      'created_at', o -> 'created_at', 'updated_at', o -> 'updated_at',
                      'updated_by_name', (SELECT COALESCE(u.full_name, u.email) FROM public.users u
                                           WHERE u.auth_user_id = (o ->> 'updated_by')::UUID LIMIT 1)) END,
    'effective', public.ltr_settings(v_account));
END;
$$;

-- p_inherit = TRUE removes the organisation row (back to the Admin defaults).
CREATE OR REPLACE FUNCTION public.ltr_settings_set_impl(p_schema TEXT, p_max INT, p_min NUMERIC, p_threshold INT,
                                                         p_prompt BOOLEAN, p_inherit BOOLEAN DEFAULT FALSE)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_account UUID := public.auth_user_current_account_id();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF NOT public.module_available('lessons_to_risks', public.ltr_reader_app(p_schema)) THEN
    RAISE EXCEPTION 'Lessons to Risks is not available for this organisation.' USING ERRCODE = '42501';
  END IF;
  IF v_account IS NULL OR v_account NOT IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN
    RAISE EXCEPTION 'Only a PMO admin of this organisation can change these settings.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_inherit, FALSE) THEN
    DELETE FROM public.lessons_to_risks_settings WHERE account_id = v_account;
    RETURN public.ltr_settings_get_impl(p_schema);
  END IF;
  IF p_max IS NULL OR p_max < 1 OR p_max > 50 THEN RAISE EXCEPTION 'Number of suggestions must be between 1 and 50.' USING ERRCODE = '22023'; END IF;
  IF p_min IS NULL OR p_min < 0 OR p_min > 1 THEN RAISE EXCEPTION 'Minimum match must be between 0 and 1.' USING ERRCODE = '22023'; END IF;
  IF p_threshold IS NULL OR p_threshold < 1 OR p_threshold > 100 THEN RAISE EXCEPTION 'Promotion threshold must be between 1 and 100.' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.lessons_to_risks_settings (account_id, max_suggestions, min_score, promote_threshold, prompt_after_create, updated_by)
  VALUES (v_account, p_max, p_min, p_threshold, COALESCE(p_prompt, TRUE), auth.uid())
  ON CONFLICT (COALESCE(account_id, '00000000-0000-0000-0000-000000000000'::uuid)) DO UPDATE SET
    max_suggestions = EXCLUDED.max_suggestions, min_score = EXCLUDED.min_score,
    promote_threshold = EXCLUDED.promote_threshold, prompt_after_create = EXCLUDED.prompt_after_create,
    updated_by = EXCLUDED.updated_by, updated_at = NOW();
  RETURN public.ltr_settings_get_impl(p_schema);
END;
$$;

-- ── 10. Client entry points: public.* (Platform) and sim.* (Simulator) ───────
CREATE OR REPLACE FUNCTION public.lessons_to_risks_suggestions(p_project TEXT, p_include_dismissed BOOLEAN DEFAULT FALSE)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ltr_suggestions_impl('public', p_project, p_include_dismissed); $$;
CREATE OR REPLACE FUNCTION sim.lessons_to_risks_suggestions(p_project TEXT, p_include_dismissed BOOLEAN DEFAULT FALSE)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ltr_suggestions_impl('sim', p_project, p_include_dismissed); $$;

CREATE OR REPLACE FUNCTION public.lessons_to_risks_lesson_prefill(p_project TEXT, p_lesson TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ltr_prefill_impl('public', p_project, p_lesson); $$;
CREATE OR REPLACE FUNCTION sim.lessons_to_risks_lesson_prefill(p_project TEXT, p_lesson TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ltr_prefill_impl('sim', p_project, p_lesson); $$;

CREATE OR REPLACE FUNCTION public.lessons_to_risks_accept(p_project TEXT, p_lesson TEXT, p_risk UUID)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ltr_accept_impl('public', p_project, p_lesson, p_risk); $$;
CREATE OR REPLACE FUNCTION sim.lessons_to_risks_accept(p_project TEXT, p_lesson TEXT, p_risk UUID)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ltr_accept_impl('sim', p_project, p_lesson, p_risk); $$;

CREATE OR REPLACE FUNCTION public.lessons_to_risks_dismiss(p_project TEXT, p_lesson TEXT, p_reason TEXT, p_note TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ltr_dismiss_impl('public', p_project, p_lesson, p_reason, p_note); $$;
CREATE OR REPLACE FUNCTION sim.lessons_to_risks_dismiss(p_project TEXT, p_lesson TEXT, p_reason TEXT, p_note TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ltr_dismiss_impl('sim', p_project, p_lesson, p_reason, p_note); $$;

CREATE OR REPLACE FUNCTION public.lessons_to_risks_restore(p_project TEXT, p_lesson TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ltr_restore_impl('public', p_project, p_lesson); $$;
CREATE OR REPLACE FUNCTION sim.lessons_to_risks_restore(p_project TEXT, p_lesson TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ltr_restore_impl('sim', p_project, p_lesson); $$;

CREATE OR REPLACE FUNCTION public.lessons_to_risks_prompt(p_project TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ltr_prompt_impl('public', p_project); $$;
CREATE OR REPLACE FUNCTION sim.lessons_to_risks_prompt(p_project TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ltr_prompt_impl('sim', p_project); $$;

CREATE OR REPLACE FUNCTION public.lessons_to_risks_risk_source(p_risk UUID)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ltr_risk_source_impl('public', p_risk); $$;
CREATE OR REPLACE FUNCTION sim.lessons_to_risks_risk_source(p_risk UUID)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ltr_risk_source_impl('sim', p_risk); $$;

CREATE OR REPLACE FUNCTION public.lessons_to_risks_lesson_usage(p_lesson TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ltr_lesson_usage_impl('public', p_lesson); $$;
CREATE OR REPLACE FUNCTION sim.lessons_to_risks_lesson_usage(p_lesson TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ltr_lesson_usage_impl('sim', p_lesson); $$;

CREATE OR REPLACE FUNCTION public.lessons_to_risks_reuse()
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ltr_reuse_impl('public'); $$;
CREATE OR REPLACE FUNCTION sim.lessons_to_risks_reuse()
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ltr_reuse_impl('sim'); $$;

CREATE OR REPLACE FUNCTION public.lessons_to_risks_promote(p_lesson TEXT, p_note TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ltr_promote_impl('public', p_lesson, p_note); $$;
CREATE OR REPLACE FUNCTION sim.lessons_to_risks_promote(p_lesson TEXT, p_note TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ltr_promote_impl('sim', p_lesson, p_note); $$;

CREATE OR REPLACE FUNCTION public.lessons_to_risks_settings_get()
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ltr_settings_get_impl('public'); $$;
CREATE OR REPLACE FUNCTION sim.lessons_to_risks_settings_get()
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ltr_settings_get_impl('sim'); $$;

CREATE OR REPLACE FUNCTION public.lessons_to_risks_settings_set(p_max INT, p_min NUMERIC, p_threshold INT, p_prompt BOOLEAN, p_inherit BOOLEAN DEFAULT FALSE)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ltr_settings_set_impl('public', p_max, p_min, p_threshold, p_prompt, p_inherit); $$;
CREATE OR REPLACE FUNCTION sim.lessons_to_risks_settings_set(p_max INT, p_min NUMERIC, p_threshold INT, p_prompt BOOLEAN, p_inherit BOOLEAN DEFAULT FALSE)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ltr_settings_set_impl('sim', p_max, p_min, p_threshold, p_prompt, p_inherit); $$;

-- ── 11. Grants ───────────────────────────────────────────────────────────────
DO $$
DECLARE
  fn TEXT;
BEGIN
  -- internal: nobody calls these directly
  FOREACH fn IN ARRAY ARRAY[
    'public.ltr_module_on(jsonb)', 'public.ltr_reader_app(text)', 'public.ltr_require_project(text,text)',
    'public.ltr_can_act(text,uuid)', 'public.ltr_require_act(text,uuid)', 'public.ltr_settings(uuid)',
    'public.ltr_shared_words(tsvector,tsvector)',
    'public.ltr_score(integer,double precision,boolean,boolean,boolean,boolean)',
    'public.ltr_reasons(integer,double precision,boolean,boolean,boolean,boolean)',
    'public.ltr_candidates_public(uuid)', 'public.ltr_candidates_sim(uuid)', 'public.ltr_candidates(text,uuid)',
    'public.ltr_find_candidate(text,uuid,text)', 'public.ltr_suggestions_impl(text,text,boolean)',
    'public.ltr_prefill_impl(text,text,text)', 'public.ltr_decide(text,uuid,jsonb,text,text,text,uuid)',
    'public.ltr_accept_impl(text,text,text,uuid)', 'public.ltr_dismiss_impl(text,text,text,text,text)',
    'public.ltr_restore_impl(text,text,text)', 'public.ltr_prompt_impl(text,text)',
    'public.ltr_risk_source_impl(text,uuid)', 'public.ltr_lesson_usage_impl(text,text)',
    'public.ltr_reuse_impl(text)', 'public.ltr_promote_impl(text,text,text)',
    'public.ltr_settings_get_impl(text)', 'public.ltr_settings_set_impl(text,integer,numeric,integer,boolean,boolean)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
  END LOOP;

  -- client entry points: signed-in users only (every function checks the module, the project and the role)
  FOREACH fn IN ARRAY ARRAY[
    'lessons_to_risks_suggestions(text,boolean)', 'lessons_to_risks_lesson_prefill(text,text)',
    'lessons_to_risks_accept(text,text,uuid)', 'lessons_to_risks_dismiss(text,text,text,text)',
    'lessons_to_risks_restore(text,text)', 'lessons_to_risks_prompt(text)', 'lessons_to_risks_risk_source(uuid)',
    'lessons_to_risks_lesson_usage(text)', 'lessons_to_risks_reuse()', 'lessons_to_risks_promote(text,text)',
    'lessons_to_risks_settings_get()', 'lessons_to_risks_settings_set(integer,numeric,integer,boolean,boolean)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', fn);
    EXECUTE format('REVOKE ALL ON FUNCTION sim.%s FROM PUBLIC, anon', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION sim.%s TO authenticated', fn);
  END LOOP;
END $$;

DO $$ BEGIN RAISE NOTICE 'v1700_lessons_to_risks_engine.sql completed — run v1701 next'; END $$;
