-- =============================================================================
-- v1699 — v1367 Lessons that seed the next risk register (module 2, 'lessons_to_risks') — foundation
-- PRD: projectprd/v1367_lessons_to_risks_PRD.md · Plan: projectplan/v1367_lessons_to_risks_plan.md
--
--   public.risks.source_lesson_id                 the lesson a risk came from (L5)
--   sim.practice_risks.source_lesson_id / .source_library_lesson_id
--   public|sim.lesson_suggestion_decisions        accept / dismiss / restore per project × lesson (L7, L8)
--   public|sim.lessons_to_risks_prompts           the one-time "lessons from similar projects" notice (L4)
--   public.lessons_to_risks_settings              Admin defaults row + one optional row per organisation (L11)
--   sim.lesson_library                            fictional example lessons for practice projects (L10; seed v1703)
--   public.ai_embed_text                          + a 'projects' branch so projects get a meaning vector (L2)
--   corporate_lessons_repository.lesson_id        repointed to lessons_learned when it still points at the old table
--
-- Suggestions are worked out when asked (v1700); only decisions are stored. Every new table has row-level
-- security on and no client grants — Platform and Simulator use the SECURITY DEFINER functions in v1700 (rule 81).
-- No human-readable reference columns, so no Admin ID rule (rule 16.2 n/a).
-- Idempotent. Run order: v1699 → v1700 → v1701 → v1702 → v1703 → re-run v1251 (Planner wall) → v1704 (tests).
-- =============================================================================

-- ── 1. Where a risk came from ────────────────────────────────────────────────
ALTER TABLE public.risks ADD COLUMN IF NOT EXISTS source_lesson_id UUID;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_risks_source_lesson') THEN
    ALTER TABLE public.risks ADD CONSTRAINT fk_risks_source_lesson
      FOREIGN KEY (source_lesson_id) REFERENCES public.lessons_learned(id) ON DELETE SET NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_risks_source_lesson ON public.risks (source_lesson_id) WHERE source_lesson_id IS NOT NULL;
COMMENT ON COLUMN public.risks.source_lesson_id IS
  'v1367: the lesson this risk was created from (Lessons to Risks, L5). Set by lessons_to_risks_accept after the risk is saved.';

-- ── 2. Simulator example library (rows seeded by v1703) ──────────────────────
CREATE TABLE IF NOT EXISTS sim.lesson_library (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  library_code    TEXT NOT NULL UNIQUE,
  title           TEXT NOT NULL,
  description     TEXT NOT NULL,
  cause           TEXT,
  effect          TEXT,
  recommendation  TEXT,
  effect_type     TEXT NOT NULL DEFAULT 'negative' CHECK (effect_type IN ('negative', 'positive', 'neutral')),
  industry_name   TEXT,          -- public.industry_categories.name; NULL = any industry
  methodology     TEXT,          -- delivery_methodology_track; NULL = any
  tags            TEXT[] NOT NULL DEFAULT '{}',
  sort_order      INT NOT NULL DEFAULT 0,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE sim.lesson_library ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sim.lesson_library FROM anon, authenticated;
COMMENT ON TABLE sim.lesson_library IS
  'v1367: fictional example lessons (rule 77) suggested to learners on practice projects alongside their own lessons (L10). Read through sim.lessons_to_risks_* only.';

ALTER TABLE sim.practice_risks ADD COLUMN IF NOT EXISTS source_lesson_id UUID;
ALTER TABLE sim.practice_risks ADD COLUMN IF NOT EXISTS source_library_lesson_id UUID;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_practice_risks_source_lesson') THEN
    ALTER TABLE sim.practice_risks ADD CONSTRAINT fk_practice_risks_source_lesson
      FOREIGN KEY (source_lesson_id) REFERENCES sim.practice_lesson_entries(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_practice_risks_source_library_lesson') THEN
    ALTER TABLE sim.practice_risks ADD CONSTRAINT fk_practice_risks_source_library_lesson
      FOREIGN KEY (source_library_lesson_id) REFERENCES sim.lesson_library(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ── 3. Decisions (public) ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.lesson_suggestion_decisions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  lesson_id    UUID NOT NULL REFERENCES public.lessons_learned(id) ON DELETE CASCADE,
  decision     TEXT NOT NULL CHECK (decision IN ('accepted', 'dismissed', 'restored')),
  reason_code  TEXT CHECK (reason_code IN ('not_relevant', 'already_covered', 'other')),
  note         TEXT CHECK (note IS NULL OR length(note) <= 1000),
  risk_id      UUID REFERENCES public.risks(id) ON DELETE SET NULL,
  decided_by   UUID,             -- auth user id
  decided_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  restored_by  UUID,
  restored_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_lesson_suggestion_decisions UNIQUE (project_id, lesson_id),
  CONSTRAINT chk_lsd_dismiss_reason CHECK (decision <> 'dismissed' OR reason_code IS NOT NULL),
  CONSTRAINT chk_lsd_other_note CHECK (reason_code IS DISTINCT FROM 'other' OR btrim(COALESCE(note, '')) <> '')
);
CREATE INDEX IF NOT EXISTS idx_lsd_lesson ON public.lesson_suggestion_decisions (lesson_id, decision);
ALTER TABLE public.lesson_suggestion_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lesson_suggestion_decisions FROM anon, authenticated;
COMMENT ON TABLE public.lesson_suggestion_decisions IS
  'v1367: what a project decided about a suggested lesson — accepted (with the risk it became), dismissed (with a reason) or restored. Read and written only through public.lessons_to_risks_* functions.';

CREATE TABLE IF NOT EXISTS public.lessons_to_risks_prompts (
  project_id  UUID PRIMARY KEY REFERENCES public.projects(id) ON DELETE CASCADE,
  shown_by    UUID,
  shown_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.lessons_to_risks_prompts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lessons_to_risks_prompts FROM anon, authenticated;
COMMENT ON TABLE public.lessons_to_risks_prompts IS
  'v1367: the project already saw the one-time "lessons from similar projects" notice after it was created (L4).';

-- ── 4. Decisions (sim) ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sim.lesson_suggestion_decisions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_project_id UUID NOT NULL REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  lesson_id           UUID REFERENCES sim.practice_lesson_entries(id) ON DELETE CASCADE,
  library_lesson_id   UUID REFERENCES sim.lesson_library(id) ON DELETE CASCADE,
  decision            TEXT NOT NULL CHECK (decision IN ('accepted', 'dismissed', 'restored')),
  reason_code         TEXT CHECK (reason_code IN ('not_relevant', 'already_covered', 'other')),
  note                TEXT CHECK (note IS NULL OR length(note) <= 1000),
  risk_id             UUID REFERENCES sim.practice_risks(id) ON DELETE SET NULL,
  decided_by          UUID,
  decided_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  restored_by         UUID,
  restored_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_sim_lsd_one_source CHECK ((lesson_id IS NULL) <> (library_lesson_id IS NULL)),
  CONSTRAINT chk_sim_lsd_dismiss_reason CHECK (decision <> 'dismissed' OR reason_code IS NOT NULL),
  CONSTRAINT chk_sim_lsd_other_note CHECK (reason_code IS DISTINCT FROM 'other' OR btrim(COALESCE(note, '')) <> '')
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sim_lsd_lesson ON sim.lesson_suggestion_decisions (practice_project_id, lesson_id) WHERE lesson_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sim_lsd_library ON sim.lesson_suggestion_decisions (practice_project_id, library_lesson_id) WHERE library_lesson_id IS NOT NULL;
ALTER TABLE sim.lesson_suggestion_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sim.lesson_suggestion_decisions FROM anon, authenticated;
COMMENT ON TABLE sim.lesson_suggestion_decisions IS
  'v1367: Simulator twin of public.lesson_suggestion_decisions — the learner''s own lesson or a library lesson. Read and written only through sim.lessons_to_risks_* functions.';

CREATE TABLE IF NOT EXISTS sim.lessons_to_risks_prompts (
  practice_project_id UUID PRIMARY KEY REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  shown_by            UUID,
  shown_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE sim.lessons_to_risks_prompts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sim.lessons_to_risks_prompts FROM anon, authenticated;

-- ── 5. Settings: Admin defaults (account_id NULL) + organisation overrides (L11) ──
CREATE TABLE IF NOT EXISTS public.lessons_to_risks_settings (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id          UUID REFERENCES public.accounts(id) ON DELETE CASCADE,
  max_suggestions     INT     NOT NULL DEFAULT 10   CHECK (max_suggestions BETWEEN 1 AND 50),
  min_score           NUMERIC NOT NULL DEFAULT 0.35 CHECK (min_score >= 0 AND min_score <= 1),
  promote_threshold   INT     NOT NULL DEFAULT 3    CHECK (promote_threshold BETWEEN 1 AND 100),
  prompt_after_create BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by          UUID,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ltr_settings_account
  ON public.lessons_to_risks_settings (COALESCE(account_id, '00000000-0000-0000-0000-000000000000'::uuid));
ALTER TABLE public.lessons_to_risks_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lessons_to_risks_settings FROM anon, authenticated;
COMMENT ON TABLE public.lessons_to_risks_settings IS
  'v1367: Lessons to Risks settings. The row with account_id NULL holds the Admin defaults (Admin v284); one optional row per organisation overrides them (PMO admin). No client grants.';

INSERT INTO public.lessons_to_risks_settings (account_id, max_suggestions, min_score, promote_threshold, prompt_after_create)
SELECT NULL, 10, 0.35, 3, TRUE
 WHERE NOT EXISTS (SELECT 1 FROM public.lessons_to_risks_settings WHERE account_id IS NULL);

-- ── 6. Corporate repository: make sure lesson_id points at lessons_learned ──
-- Two v169 files declared this table; one pointed lesson_id at the retired public.lessons table.
DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT con.conname
      FROM pg_constraint con
     WHERE con.conrelid = 'public.corporate_lessons_repository'::regclass
       AND con.contype = 'f'
       AND con.confrelid = to_regclass('public.lessons')
  LOOP
    EXECUTE format('ALTER TABLE public.corporate_lessons_repository DROP CONSTRAINT %I', c.conname);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint con
                  WHERE con.conrelid = 'public.corporate_lessons_repository'::regclass AND con.contype = 'f'
                    AND con.confrelid = 'public.lessons_learned'::regclass) THEN
    -- NOT VALID: older rows are left as they are; new rows must point at a real lesson.
    ALTER TABLE public.corporate_lessons_repository
      ADD CONSTRAINT fk_corporate_lessons_repository_lessons_learned
      FOREIGN KEY (lesson_id) REFERENCES public.lessons_learned(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;

-- ── 7. Meaning vectors for projects (L2): extend the v1283 text builder ───────
CREATE OR REPLACE FUNCTION public.ai_embed_text(p_schema TEXT, p_entity TEXT, p_id UUID, p_row JSONB)
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_base JSONB;
  v_path TEXT;
  v_text TEXT;
BEGIN
  IF p_row IS NULL THEN RETURN NULL; END IF;
  CASE p_entity
    WHEN 'risks' THEN
      v_text := concat_ws(E'\n', p_row ->> 'title', p_row ->> 'description', p_row ->> 'cause_description', p_row ->> 'effect_description');
    WHEN 'issues', 'actions', 'daily_log', 'meeting_summaries' THEN
      v_text := concat_ws(E'\n', CASE WHEN p_entity IN ('issues', 'actions') THEN p_row ->> 'title' END, p_row ->> 'description');
    WHEN 'decisions' THEN
      v_text := concat_ws(E'\n', p_row ->> 'title', p_row ->> 'rationale');
    WHEN 'lessons' THEN
      v_text := concat_ws(E'\n', p_row ->> 'title', p_row ->> 'description', p_row ->> 'recommendation');
    WHEN 'delays' THEN
      EXECUTE format('SELECT to_jsonb(d) FROM %I.project_delays d WHERE d.id = $1', p_schema) INTO v_base USING p_id;
      v_text := concat_ws(E'\n', p_row ->> 'title', p_row ->> 'description', p_row ->> 'cause',
                          v_base ->> 'impact_scope', p_row ->> 'responsible_party', p_row ->> 'resolution_plan');
    WHEN 'tasks' THEN
      EXECUTE format('SELECT to_jsonb(t) FROM %I.tasks t WHERE t.id = $1', p_schema) INTO v_base USING p_id;
      EXECUTE format($q$
        WITH RECURSIVE up AS (
          SELECT t.id, t.parent_task_id, t.task_name, 0 AS depth FROM %1$I.tasks t WHERE t.id = $1
          UNION ALL
          SELECT t.id, t.parent_task_id, t.task_name, up.depth + 1 FROM %1$I.tasks t JOIN up ON t.id = up.parent_task_id WHERE up.depth < 8
        )
        SELECT string_agg(task_name, ' > ' ORDER BY depth DESC) FROM up$q$, p_schema) INTO v_path USING p_id;
      v_text := concat_ws(E'\n', v_path, p_row ->> 'description', v_base ->> 'notes');
    WHEN 'projects' THEN
      -- v1367: name, description and objectives, so lessons from similar projects can be found by meaning.
      IF p_schema = 'sim' THEN
        v_base := (SELECT to_jsonb(pp) FROM sim.practice_projects pp WHERE pp.id = p_id);
      ELSE
        v_base := (SELECT to_jsonb(p) FROM public.projects p WHERE p.id = p_id);
      END IF;
      v_text := concat_ws(E'\n', COALESCE(v_base ->> 'project_name', p_row ->> 'project_name'),
                          v_base ->> 'project_description', v_base ->> 'project_objectives', v_base ->> 'business_objective');
    ELSE
      RETURN NULL;  -- milestones, change requests, stakeholders: keyword search only
  END CASE;
  v_text := NULLIF(btrim(regexp_replace(COALESCE(v_text, ''), '\s+', ' ', 'g')), '');
  RETURN LEFT(v_text, 4000);
END;
$$;
REVOKE ALL ON FUNCTION public.ai_embed_text(TEXT, TEXT, UUID, JSONB) FROM PUBLIC;

-- Re-index existing project rows so they get embed text (the ai.embed job then makes the vectors).
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT 'public' AS s, si.entity_id FROM public.search_index si WHERE si.entity_type = 'projects' AND NOT si.is_deleted
           UNION ALL
           SELECT 'sim', si.entity_id FROM sim.search_index si WHERE si.entity_type = 'projects' AND NOT si.is_deleted
  LOOP
    PERFORM public.ai_search_touch(r.s, 'projects', r.entity_id);
  END LOOP;
END $$;

-- ── 8. Registry (database_tables) ───────────────────────────────────────────
INSERT INTO database_tables (table_name, table_description, is_system_table, is_active)
VALUES
  ('lesson_suggestion_decisions', 'v1367 Lessons to Risks: accept / dismiss / restore decisions per project and suggested lesson (public and sim)', false, true),
  ('lessons_to_risks_prompts', 'v1367 Lessons to Risks: projects that already saw the one-time suggestions notice (public and sim)', true, true),
  ('lessons_to_risks_settings', 'v1367 Lessons to Risks: Admin defaults and organisation settings (number of suggestions, minimum score, promotion threshold, notice)', true, true),
  ('lesson_library', 'v1367 Simulator: fictional example lessons suggested on practice projects', false, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_system_table = EXCLUDED.is_system_table,
  updated_at = NOW();

DO $$ BEGIN RAISE NOTICE 'v1699_lessons_to_risks_foundation.sql completed — run v1700 next'; END $$;
