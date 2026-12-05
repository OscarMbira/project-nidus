-- =====================================================================================
-- v1677 — Finance / Billing role uses the project sidebar (v1360 F34, owner decision 2026-12-04)
-- =====================================================================================
-- The Finance / Billing role (finance_billing, v1577) had no sidebar layout of its own, so the consolidated menu
-- fell back to the project layout without saying so. A finance user who was not on any project saw only Home,
-- Ask Nidus and Calendar — none of the finance pages granted to the role.
--
-- Owner decision: finance users work inside projects and get the PROJECT sidebar (placement key 'pm'). They are
-- added to each project they bill (a project role, like any other team member); with that project open, the
-- sidebar's Money & Resources section shows the finance pages granted to the role (clients, rate cards, tax codes,
-- client invoices, revenue and margin, cost actuals, financial reports, expense approvals …). Grants are
-- unchanged (v1577): the project layout only decides WHERE the granted pages sit, not which pages they see.
--
-- Set as data (roles.menu_layout_key, SQL v1456 D25 — the same switch custom roles use), not in React.
-- Idempotent.
-- =====================================================================================

UPDATE public.roles
SET menu_layout_key = 'pm', updated_at = NOW()
WHERE role_name IN ('finance_billing', 'finance')
  AND account_id IS NULL
  AND menu_layout_key IS DISTINCT FROM 'pm';

-- A project role template so a Project Manager can add a finance person to any project through Add Team Member
-- (the only finance templates were industry-specific: Financial Analyst / Financial Programme Manager).
INSERT INTO public.project_roles (
  project_id, role_name, role_display_name, role_description, is_system_default, is_template, role_level,
  permissions, is_active, account_id, is_governance_only, industry_category_id, role_skills, menu_layout_key
)
SELECT NULL, 'finance_billing', 'Finance / Billing',
       'Bills the project: clients, rate cards, tax codes, client invoices, revenue and margin, cost actuals. Cannot approve an invoice.',
       TRUE, TRUE, 2,
       '["project.view", "tasks.view", "reports.view"]'::jsonb,
       TRUE, NULL, FALSE, NULL,
       'Client billing' || chr(10) || 'Rate cards and tax codes' || chr(10) || 'Revenue and margin reporting',
       'pm'
WHERE NOT EXISTS (
  SELECT 1 FROM public.project_roles
  WHERE role_name = 'finance_billing' AND is_template = TRUE AND project_id IS NULL AND account_id IS NULL
);

-- Check (read-only)
SELECT 'role' AS kind, role_name, menu_layout_key
FROM public.roles
WHERE role_name IN ('finance_billing', 'finance') AND account_id IS NULL
UNION ALL
SELECT 'project role template', role_name, menu_layout_key
FROM public.project_roles
WHERE role_name = 'finance_billing' AND is_template = TRUE AND project_id IS NULL;
