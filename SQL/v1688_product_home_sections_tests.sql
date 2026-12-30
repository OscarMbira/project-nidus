-- ============================================================================
-- v1688 tests: product homepage sections (v1686 / v1687).
-- Read-only in effect: probe rows are removed before the end.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.site_sections') IS NULL THEN
    RAISE EXCEPTION 'v1688 tests cannot run yet: run SQL/v1262_site_sections.sql first.';
  END IF;
END $$;

CREATE TEMP TABLE IF NOT EXISTS v1688_results (test TEXT PRIMARY KEY, passed BOOLEAN, detail TEXT);
TRUNCATE v1688_results;

DO $$
DECLARE
  v_count INT;
  v_hidden INT;
  v_price INT;
BEGIN
  SELECT COUNT(*) INTO v_count
    FROM public.site_sections
   WHERE page_slug IN ('platform-home', 'simulator-home', 'planner-home');
  INSERT INTO v1688_results VALUES (
    'T1 seed rows exist for the three product homes',
    v_count >= 27,
    'rows=' || v_count
  );

  SELECT COUNT(*) INTO v_hidden
    FROM public.site_sections
   WHERE page_slug IN ('platform-home', 'simulator-home', 'planner-home')
     AND section_type IN ('trust_strip', 'testimonials')
     AND COALESCE((draft->>'is_active')::boolean, is_active) = FALSE;
  INSERT INTO v1688_results VALUES (
    'T2 proof sections stay hidden in the draft',
    v_hidden = 6,
    'hidden_proof=' || v_hidden
  );

  SELECT COUNT(*) INTO v_price
    FROM public.site_sections
   WHERE page_slug IN ('platform-home', 'simulator-home', 'planner-home')
     AND (
       COALESCE(draft::text, '') ~ '\$[0-9]'
       OR COALESCE(heading, '') ~ '\$[0-9]'
     );
  INSERT INTO v1688_results VALUES (
    'T3 seed copy contains no hard-coded prices',
    v_price = 0,
    'price_hits=' || v_price
  );

  INSERT INTO public.site_sections (page_slug, section_key, section_type, heading, is_active, sort_order, draft)
  VALUES ('platform-home', 'v1688-probe', 'hero', 'Published probe', TRUE, 999, '{"heading": "Draft probe"}');

  SET ROLE anon;
  SELECT COUNT(*) INTO v_count FROM public.site_sections WHERE page_slug = 'platform-home' AND section_key = 'v1688-probe';
  RESET ROLE;
  INSERT INTO v1688_results VALUES (
    'T4 anon sees a published product-home row',
    v_count = 1,
    'anon_published=' || v_count
  );

  UPDATE public.site_sections SET is_active = FALSE WHERE page_slug = 'platform-home' AND section_key = 'v1688-probe';
  SET ROLE anon;
  SELECT COUNT(*) INTO v_count FROM public.site_sections WHERE page_slug = 'platform-home' AND section_key = 'v1688-probe';
  RESET ROLE;
  INSERT INTO v1688_results VALUES (
    'T5 anon cannot see a draft-only product-home row',
    v_count = 0,
    'anon_draft=' || v_count
  );

  DELETE FROM public.site_sections WHERE page_slug = 'platform-home' AND section_key = 'v1688-probe';
END $$;

SELECT test, passed, detail FROM v1688_results ORDER BY test;
SELECT COUNT(*) FILTER (WHERE passed) AS passed, COUNT(*) AS total FROM v1688_results;
