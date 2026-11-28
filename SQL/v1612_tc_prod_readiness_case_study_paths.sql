-- ============================================================================
-- v1612 — Production-readiness browser gate: Testing Centre modules, cases, paths, whitelist
-- Seeds public (+ sim when present) tc_test_modules / tc_test_cases / tc_automation_scripts /
-- tc_allowed_script_directories for CS-01…CS-05, industry first wave, PR + Planner smoke.
-- Idempotent. Renumbered from v1604 (number already used) under v1360 S0. Apply after v493–v495 Testing Centre foundation/automation.
-- ============================================================================

-- Directory whitelist (Playwright specs under e2e/ only)
INSERT INTO public.tc_allowed_script_directories (directory_path, description, is_active)
SELECT 'e2e/', 'Production-readiness Playwright specs (v1357)', TRUE
WHERE NOT EXISTS (
  SELECT 1 FROM public.tc_allowed_script_directories d WHERE d.directory_path = 'e2e/'
);

INSERT INTO public.tc_allowed_script_directories (directory_path, description, is_active)
SELECT 'e2e/case-studies/', 'Core + industry case-study specs', TRUE
WHERE NOT EXISTS (
  SELECT 1 FROM public.tc_allowed_script_directories d WHERE d.directory_path = 'e2e/case-studies/'
);

INSERT INTO public.tc_allowed_script_directories (directory_path, description, is_active)
SELECT 'e2e/smoke/', 'PR and Planner smoke specs', TRUE
WHERE NOT EXISTS (
  SELECT 1 FROM public.tc_allowed_script_directories d WHERE d.directory_path = 'e2e/smoke/'
);

-- Module
INSERT INTO public.tc_test_modules (id, name, code, description, methodology_type, is_active)
VALUES (
  'a1604000-0001-4000-8000-000000000001',
  'Production readiness gate',
  'prod_readiness_gate',
  'Unattended Playwright production-readiness case studies (v1357)',
  'system',
  TRUE
)
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    description = EXCLUDED.description,
    is_active = TRUE,
    updated_at = NOW();

-- Helper: upsert test case by code
-- Cases
WITH module AS (
  SELECT id FROM public.tc_test_modules WHERE code = 'prod_readiness_gate' LIMIT 1
),
seed(test_case_code, title, automation_key, playwright_spec_path, priority, tags) AS (
  VALUES
    ('TC-PRD-CS01', 'CS-01 Project setup & governance baseline', 'e2e-cs01-project-setup', 'e2e/case-studies/CS-01-project-setup.spec.js', 'critical', ARRAY['prod-gate','core']::text[]),
    ('TC-PRD-CS02', 'CS-02 Risk register lifecycle', 'e2e-cs02-risk-lifecycle', 'e2e/case-studies/CS-02-risk-lifecycle.spec.js', 'critical', ARRAY['prod-gate','core','raid']::text[]),
    ('TC-PRD-CS03', 'CS-03 Change control list CRUD export', 'e2e-cs03-change-control', 'e2e/case-studies/CS-03-change-control.spec.js', 'critical', ARRAY['prod-gate','core','change']::text[]),
    ('TC-PRD-CS04', 'CS-04 Schedule task routed form', 'e2e-cs04-schedule-task', 'e2e/case-studies/CS-04-schedule-task.spec.js', 'critical', ARRAY['prod-gate','core','schedule']::text[]),
    ('TC-PRD-CS05', 'CS-05 Parity & performance gate', 'e2e-cs05-parity-performance-gate', 'e2e/case-studies/CS-05-parity-performance-gate.spec.js', 'critical', ARRAY['prod-gate','core','parity']::text[]),
    ('TC-PRD-FIN', 'CS-IND-FIN Banking & Financial Services', 'e2e-cs-ind-fin', 'e2e/case-studies/industry/CS-IND-FIN.spec.js', 'high', ARRAY['prod-gate','industry','FIN']::text[]),
    ('TC-PRD-ICT', 'CS-IND-ICT Information Technology', 'e2e-cs-ind-ict', 'e2e/case-studies/industry/CS-IND-ICT.spec.js', 'high', ARRAY['prod-gate','industry','ICT']::text[]),
    ('TC-PRD-CON', 'CS-IND-CON Construction & Engineering', 'e2e-cs-ind-con', 'e2e/case-studies/industry/CS-IND-CON.spec.js', 'high', ARRAY['prod-gate','industry','CON']::text[]),
    ('TC-PRD-COMP', 'CS-IND-COMPOSITE FIN+ICT', 'e2e-cs-ind-composite-fin-ict', 'e2e/case-studies/industry/CS-IND-COMPOSITE-FIN-ICT.spec.js', 'high', ARRAY['prod-gate','industry','composite']::text[]),
    ('TC-PRD-SMOKE', 'PR smoke login + validation', 'e2e-pr-smoke', 'e2e/smoke/pr-smoke.spec.js', 'high', ARRAY['prod-gate','smoke','pr']::text[]),
    ('TC-PRD-PLANNER', 'Planner smoke (full gate)', 'e2e-planner-smoke', 'e2e/smoke/planner-smoke.spec.js', 'high', ARRAY['prod-gate','smoke','planner']::text[])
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
  'Pass assertions and evidence screenshots per case-study markdown',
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

-- Automation script registry
INSERT INTO public.tc_automation_scripts (script_key, script_type, script_path, tc_test_case_id, description, is_active)
SELECT
  c.automation_key,
  'playwright',
  c.playwright_spec_path,
  c.id,
  c.title,
  TRUE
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
    SELECT 'e2e/', 'Production-readiness Playwright specs (v1357)', TRUE
    WHERE NOT EXISTS (SELECT 1 FROM sim.tc_allowed_script_directories d WHERE d.directory_path = 'e2e/');
  END IF;

  IF to_regclass('sim.tc_test_modules') IS NOT NULL THEN
    INSERT INTO sim.tc_test_modules (id, name, code, description, methodology_type, is_active)
    VALUES (
      'a1604000-0001-4000-8000-000000000001',
      'Production readiness gate',
      'prod_readiness_gate',
      'Unattended Playwright production-readiness case studies (v1357)',
      'system',
      TRUE
    )
    ON CONFLICT (code) DO UPDATE
    SET name = EXCLUDED.name, description = EXCLUDED.description, is_active = TRUE, updated_at = NOW();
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
    SELECT
      c.automation_key, 'playwright', c.playwright_spec_path, c.id, c.title, TRUE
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
