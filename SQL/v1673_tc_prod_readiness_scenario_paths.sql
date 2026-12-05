-- ============================================================================
-- v1673 — Production-readiness gate (v1360 S9 / G11): Testing Centre cases and script paths for the
-- scenarios PS-01…PS-05, the Option B exploratory run, the sidebar crawlers (Platform/Simulator and Admin),
-- tenant isolation and the G4 robustness checks. Same shape as v1612 (CS-01…CS-05, industry, smoke).
-- Seeds public (+ sim when the Testing Centre sim tables exist). Idempotent. Apply after v1612.
-- ============================================================================

-- Directory whitelist for the new spec folders
INSERT INTO public.tc_allowed_script_directories (directory_path, description, is_active)
SELECT v.directory_path, v.description, TRUE
FROM (VALUES
  ('e2e/scenarios/', 'Production-readiness scenarios PS-01…PS-05 and Option B (v1360)'),
  ('e2e/crawler/', 'Sidebar crawlers: Platform, Simulator, Admin (v1360)'),
  ('e2e/security/', 'Tenant isolation browser probe (v1362)'),
  ('e2e/robustness/', 'Robustness checks: double-click, edit conflict, ended session, access removed, errors, keyboard, phone (v1360 G4)')
) AS v(directory_path, description)
WHERE NOT EXISTS (
  SELECT 1 FROM public.tc_allowed_script_directories d WHERE d.directory_path = v.directory_path
);

-- Cases (module prod_readiness_gate from v1612)
WITH module AS (
  SELECT id FROM public.tc_test_modules WHERE code = 'prod_readiness_gate' LIMIT 1
),
seed(test_case_code, title, automation_key, playwright_spec_path, priority, tags) AS (
  VALUES
    ('TC-PRD-PS01', 'PS-01 Example Freight warehouse rollout (Core PM life)', 'e2e-ps01-freight-warehouse', 'e2e/scenarios/PS-01-freight-warehouse-rollout.spec.js', 'critical', ARRAY['prod-gate','scenario','core']::text[]),
    ('TC-PRD-PS02', 'PS-02 Example Bank core banking replacement', 'e2e-ps02-bank-core-banking', 'e2e/scenarios/PS-02-bank-core-banking.spec.js', 'critical', ARRAY['prod-gate','scenario','FIN']::text[]),
    ('TC-PRD-PS03', 'PS-03 Example Roads Authority interchange', 'e2e-ps03-roads-interchange', 'e2e/scenarios/PS-03-roads-interchange.spec.js', 'critical', ARRAY['prod-gate','scenario','CON']::text[]),
    ('TC-PRD-PS04', 'PS-04 Example Group annual portfolio selection', 'e2e-ps04-portfolio-selection', 'e2e/scenarios/PS-04-portfolio-selection.spec.js', 'critical', ARRAY['prod-gate','scenario','portfolio']::text[]),
    ('TC-PRD-PS05', 'PS-05 Organisation setup and integrations', 'e2e-ps05-organisation-setup', 'e2e/scenarios/PS-05-organisation-setup-integrations.spec.js', 'critical', ARRAY['prod-gate','scenario','organisation']::text[]),
    ('TC-PRD-OPTB', 'Option B exploratory run (two sessions, roles)', 'e2e-option-b-exploratory', 'e2e/scenarios/option-b-exploratory.spec.js', 'high', ARRAY['prod-gate','scenario','exploratory']::text[]),
    ('TC-PRD-CRAWL', 'Sidebar crawl: every page per role, light and dark', 'e2e-crawl-sidebar', 'e2e/crawler/crawl.spec.js', 'critical', ARRAY['prod-gate','crawler']::text[]),
    ('TC-PRD-ADMCRAWL', 'Admin crawl with two-factor sign-in', 'e2e-crawl-admin', 'e2e/crawler/admin-crawl.spec.js', 'high', ARRAY['prod-gate','crawler','admin']::text[]),
    ('TC-PRD-TENANT', 'Tenant isolation: another organisation reads none of the rows', 'e2e-tenant-isolation', 'e2e/security/tenant-isolation.spec.js', 'critical', ARRAY['prod-gate','security','rls']::text[]),
    ('TC-PRD-ROBUST', 'Robustness: double-click, edit conflict, ended session, access removed, errors, keyboard, phone', 'e2e-robustness-g4', 'e2e/robustness/G4-robustness.spec.js', 'critical', ARRAY['prod-gate','robustness','security','a11y']::text[])
)
INSERT INTO public.tc_test_cases (
  test_case_code, title, description, module_id, feature_name, methodology_type,
  test_type, scenario_type, priority, severity_if_failed, expected_result,
  automation_key, playwright_spec_path, tags, status, is_reusable, is_active
)
SELECT
  s.test_case_code,
  s.title,
  s.title,
  m.id,
  'production_readiness_gate',
  'hybrid',
  'automated',
  'positive',
  s.priority,
  'high',
  'Every step passes; persisted data checked; evidence screenshots per the scenario markdown',
  s.automation_key,
  s.playwright_spec_path,
  s.tags,
  'ready',
  TRUE,
  TRUE
FROM seed s
CROSS JOIN module m
ON CONFLICT (test_case_code) DO UPDATE
SET title = EXCLUDED.title,
    module_id = EXCLUDED.module_id,
    automation_key = EXCLUDED.automation_key,
    playwright_spec_path = EXCLUDED.playwright_spec_path,
    tags = EXCLUDED.tags,
    status = 'ready',
    test_type = 'automated',
    is_active = TRUE,
    updated_at = NOW();

-- Automation script registry (all e2e cases; the v1612 rows are refreshed too)
INSERT INTO public.tc_automation_scripts (script_key, script_type, script_path, tc_test_case_id, description, is_active)
SELECT c.automation_key, 'playwright', c.playwright_spec_path, c.id, c.title, TRUE
FROM public.tc_test_cases c
WHERE c.automation_key LIKE 'e2e-%'
  AND c.playwright_spec_path IS NOT NULL
ON CONFLICT (script_key) DO UPDATE
SET script_path = EXCLUDED.script_path,
    tc_test_case_id = EXCLUDED.tc_test_case_id,
    description = EXCLUDED.description,
    is_active = TRUE,
    updated_at = NOW();

-- ---------------------------------------------------------------------------
-- sim schema mirrors (when Testing Centre sim tables exist)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('sim.tc_allowed_script_directories') IS NOT NULL THEN
    INSERT INTO sim.tc_allowed_script_directories (directory_path, description, is_active)
    SELECT d.directory_path, d.description, TRUE
    FROM public.tc_allowed_script_directories d
    WHERE d.directory_path IN ('e2e/scenarios/', 'e2e/crawler/', 'e2e/security/', 'e2e/robustness/')
      AND NOT EXISTS (SELECT 1 FROM sim.tc_allowed_script_directories s WHERE s.directory_path = d.directory_path);
  END IF;

  IF to_regclass('sim.tc_test_cases') IS NOT NULL THEN
    INSERT INTO sim.tc_test_cases (
      test_case_code, title, description, module_id, feature_name, methodology_type,
      test_type, scenario_type, priority, severity_if_failed, expected_result,
      automation_key, playwright_spec_path, tags, status, is_reusable, is_active
    )
    SELECT
      c.test_case_code, c.title, c.description,
      (SELECT id FROM sim.tc_test_modules WHERE code = 'prod_readiness_gate' LIMIT 1),
      c.feature_name, c.methodology_type, c.test_type, c.scenario_type, c.priority,
      c.severity_if_failed, c.expected_result, c.automation_key, c.playwright_spec_path,
      c.tags, c.status, c.is_reusable, c.is_active
    FROM public.tc_test_cases c
    WHERE c.automation_key LIKE 'e2e-%'
    ON CONFLICT (test_case_code) DO UPDATE
    SET playwright_spec_path = EXCLUDED.playwright_spec_path,
        automation_key = EXCLUDED.automation_key,
        status = 'ready',
        is_active = TRUE,
        updated_at = NOW();
  END IF;

  IF to_regclass('sim.tc_automation_scripts') IS NOT NULL THEN
    INSERT INTO sim.tc_automation_scripts (script_key, script_type, script_path, tc_test_case_id, description, is_active)
    SELECT c.automation_key, 'playwright', c.playwright_spec_path, c.id, c.title, TRUE
    FROM sim.tc_test_cases c
    WHERE c.automation_key LIKE 'e2e-%'
    ON CONFLICT (script_key) DO UPDATE
    SET script_path = EXCLUDED.script_path,
        tc_test_case_id = EXCLUDED.tc_test_case_id,
        is_active = TRUE,
        updated_at = NOW();
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
