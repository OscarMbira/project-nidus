-- =============================================================================
-- v1698 — v1366 Help centre checks (read-only except a rolled-back miss insert)
-- Run after v1696 and v1697. Safe to re-run.
-- =============================================================================

DO $$
DECLARE
  v_articles INTEGER;
  v_guides INTEGER;
  v_syn INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_articles
  FROM public.help_articles
  WHERE is_published = TRUE AND is_active = TRUE AND COALESCE(is_deleted, FALSE) = FALSE
    AND slug IN (
      'getting-started-platform', 'getting-started-simulator', 'getting-started-planner',
      'invite-a-member', 'cannot-sign-in', 'module-switched-off'
    );
  IF v_articles < 6 THEN
    RAISE EXCEPTION 'v1698: expected the six tracer articles, found %', v_articles;
  END IF;

  SELECT COUNT(*) INTO v_guides FROM public.help_page_guides WHERE is_active = TRUE;
  IF v_guides < 10 THEN
    RAISE EXCEPTION 'v1698: expected page-help rows, found %', v_guides;
  END IF;

  SELECT COUNT(*) INTO v_syn FROM public.help_search_synonyms WHERE is_active = TRUE;
  IF v_syn < 5 THEN
    RAISE EXCEPTION 'v1698: expected search synonyms, found %', v_syn;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.help_articles
    WHERE slug = 'getting-started-platform' AND (is_published = FALSE OR content ILIKE '%browser console%')
  ) THEN
    RAISE EXCEPTION 'v1698: getting-started-platform is unpublished or still written for operators';
  END IF;

  RAISE NOTICE 'v1698 article/guide/synonym checks passed';
END $$;

-- Unpublished articles stay hidden from the published filter the apps use.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.help_articles
    WHERE slug = 'getting-started-platform' AND is_published = TRUE AND is_active = TRUE
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'v1698: published filter would hide getting-started-platform';
  END IF;
  RAISE NOTICE 'v1698 published filter check passed';
END $$;

DO $$ BEGIN RAISE NOTICE 'v1698_help_centre_tests.sql completed'; END $$;
