-- =============================================================================
-- v1696 — v1366 Help centre foundation
-- PRD projectprd/v1366_saas_documentation_enrichment_PRD.md
-- Plan projectplan/v1366_saas_documentation_enrichment_plan.md
--
-- Reuses help_articles / help_categories / help_feedback (v58). Adds:
--   help_search_synonyms  — words a customer types, mapped to article words
--   help_search_misses    — searches that found nothing (query + app only)
--   help_page_guides      — screen key → article slug for "How to use this page"
-- Also lets documentation_guides list Planner guides.
-- Idempotent. Run before v1697 (article seed) and v1698 (tests).
-- After running: re-run SQL/v1251_planner_table_wall.sql (Planner allow-list).
-- =============================================================================

-- ── 1. Synonyms ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.help_search_synonyms (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  term        TEXT NOT NULL,
  expands_to  TEXT NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (term)
);

ALTER TABLE public.help_search_synonyms ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS help_search_synonyms_read ON public.help_search_synonyms;
CREATE POLICY help_search_synonyms_read ON public.help_search_synonyms
  FOR SELECT TO authenticated
  USING (is_active = TRUE);
GRANT SELECT ON public.help_search_synonyms TO authenticated;
GRANT ALL ON public.help_search_synonyms TO service_role;

INSERT INTO public.help_search_synonyms (term, expands_to) VALUES
  ('cannot log in', 'cannot sign in'),
  ('cant log in', 'cannot sign in'),
  ('can''t log in', 'cannot sign in'),
  ('login', 'sign in'),
  ('log in', 'sign in'),
  ('invite', 'invitation member'),
  ('greyed out', 'module switched off'),
  ('grayed out', 'module switched off'),
  ('module off', 'module switched off'),
  ('no access', 'permission denied'),
  ('forbidden', 'permission denied')
ON CONFLICT (term) DO UPDATE SET expands_to = EXCLUDED.expands_to, is_active = TRUE;

-- ── 2. Failed searches (no record content) ───────────────────────────────────
CREATE TABLE IF NOT EXISTS public.help_search_misses (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  query_text  TEXT NOT NULL CHECK (char_length(query_text) BETWEEN 1 AND 200),
  app         TEXT NOT NULL CHECK (app IN ('platform', 'simulator', 'planner')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_help_search_misses_created
  ON public.help_search_misses (created_at DESC);

ALTER TABLE public.help_search_misses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS help_search_misses_insert ON public.help_search_misses;
CREATE POLICY help_search_misses_insert ON public.help_search_misses
  FOR INSERT TO authenticated
  WITH CHECK (TRUE);
GRANT INSERT ON public.help_search_misses TO authenticated;
GRANT ALL ON public.help_search_misses TO service_role;

COMMENT ON TABLE public.help_search_misses IS
  'v1366: Help searches that returned no article. Stores the query text and app only.';

-- ── 3. Page-level help map ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.help_page_guides (
  screen_key    TEXT PRIMARY KEY,
  article_slug  TEXT NOT NULL,
  label         TEXT NOT NULL DEFAULT 'How to use this page',
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.help_page_guides ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS help_page_guides_read ON public.help_page_guides;
CREATE POLICY help_page_guides_read ON public.help_page_guides
  FOR SELECT TO authenticated
  USING (is_active = TRUE);
GRANT SELECT ON public.help_page_guides TO authenticated;
GRANT ALL ON public.help_page_guides TO service_role;

-- ── 4. Extra Help centre categories ──────────────────────────────────────────
INSERT INTO public.help_categories (category_name, description, slug, icon, color, sort_order)
VALUES
  ('How-to', 'Task guides for everyday work', 'how-to', 'check-square', '#10B981', 10),
  ('Role guides', 'What each role does in the product', 'role-guides', 'users', '#6366F1', 11),
  ('FAQ', 'Short answers to common questions', 'faq', 'help-circle', '#F59E0B', 12)
ON CONFLICT (category_name) DO UPDATE SET
  description = EXCLUDED.description,
  slug = EXCLUDED.slug,
  sort_order = EXCLUDED.sort_order,
  is_active = TRUE,
  is_deleted = FALSE;

-- ── 5. Planner guides in the public documentation index ──────────────────────
-- v100 used an inline CHECK, so the live constraint name may be auto-generated.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'documentation_guides'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%system%'
  LOOP
    EXECUTE format('ALTER TABLE public.documentation_guides DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;
ALTER TABLE public.documentation_guides
  ADD CONSTRAINT documentation_guides_system_check
  CHECK (system IN ('platform', 'simulator', 'planner'));

-- ── 6. Register new tables ───────────────────────────────────────────────────
INSERT INTO public.database_tables (table_name, table_description, is_system_table, is_active)
VALUES
  ('help_search_synonyms', 'Help centre search synonyms (v1366).', FALSE, TRUE),
  ('help_search_misses', 'Help centre searches that found no article (v1366).', FALSE, TRUE),
  ('help_page_guides', 'Screen-to-article map for page-level Help (v1366).', FALSE, TRUE)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_active = TRUE,
  updated_at = NOW();

GRANT SELECT ON public.help_articles TO authenticated;
GRANT SELECT ON public.help_categories TO authenticated;
GRANT INSERT ON public.help_feedback TO authenticated;

DO $$ BEGIN RAISE NOTICE 'v1696_help_centre_foundation.sql completed'; END $$;
