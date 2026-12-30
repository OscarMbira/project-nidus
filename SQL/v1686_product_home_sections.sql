-- ============================================================================
-- v1686: Product homepage sections (Platform, Simulator, Planner)
-- PRD:  projectprd/v1364_landing_page_conversion_fixes_PRD.md
-- Plan: projectplan/v1364_landing_page_conversion_fixes_plan.md
-- Admin: E:\project-nidus-admin\SQL\v281_product_home_sections_admin.sql
-- Run after v1262 and v1264. Idempotent.
--
-- page_slug values platform-home, simulator-home and planner-home already match the v1262
-- check. This file records the product-home use, allow-lists site_sections for Planner,
-- and updates header CTAs only when they still match the original v1264 seed.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.site_sections') IS NULL THEN
    RAISE EXCEPTION 'v1686 cannot run yet: run SQL/v1262_site_sections.sql first.';
  END IF;
END $$;

COMMENT ON TABLE public.site_sections IS
  'v1262/v1364: Marketing sections of brand-site pages and product homepages (platform-home, simulator-home, planner-home). Published columns are public; draft is admin-only until published.';

DO $$
BEGIN
  IF to_regclass('public.planner_table_allowlist') IS NOT NULL THEN
    INSERT INTO public.planner_table_allowlist (table_name)
    VALUES ('site_sections')
    ON CONFLICT (table_name) DO NOTHING;
  END IF;
END $$;

-- Header CTAs (D3 / D10). Do not overwrite a row the owner has already changed.
UPDATE public.site_header_settings
   SET cta_label = 'Start a free project',
       cta_url = '/platform/register',
       updated_at = NOW()
 WHERE scope_slug = 'platform'
   AND cta_label = 'Request a demo'
   AND cta_url = '/platform/request-demo';

UPDATE public.site_header_settings
   SET cta_label = 'Start practising',
       cta_url = '/simulator/register',
       updated_at = NOW()
 WHERE scope_slug = 'simulator'
   AND cta_label = 'Start practising'
   AND (cta_url IS NULL OR cta_url = '/simulator/register');

UPDATE public.site_header_settings
   SET cta_label = 'Start free trial',
       cta_url = '/signup',
       updated_at = NOW()
 WHERE scope_slug = 'planner'
   AND cta_label = 'Start free trial'
   AND (cta_url IS NULL OR cta_url = '/signup');

NOTIFY pgrst, 'reload schema';
SELECT 'v1686 applied' AS status,
       (SELECT COUNT(*) FROM public.planner_table_allowlist WHERE table_name = 'site_sections') AS planner_site_sections_allowed,
       (SELECT cta_label || ' → ' || COALESCE(cta_url, '(default)') FROM public.site_header_settings WHERE scope_slug = 'platform') AS platform_cta,
       (SELECT cta_label || ' → ' || COALESCE(cta_url, '(default)') FROM public.site_header_settings WHERE scope_slug = 'simulator') AS simulator_cta,
       (SELECT cta_label || ' → ' || COALESCE(cta_url, '(default)') FROM public.site_header_settings WHERE scope_slug = 'planner') AS planner_cta;
