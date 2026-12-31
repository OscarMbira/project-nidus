-- =============================================================================
-- v1736 — v1372 Donor and grant reporting pack — menus, grants and placements (rules 70 / 75; plan §4)
-- Every row carries module_code = 'donor_reporting': hidden until the module is on (Step 0).
--
--   Donor Reports (project, Reports & Documents footer, after Status updates)
--     pm_donor_reports                /pm/reporting/donor-reports
--     sim_donor_reports               /simulator/practice-donor-reports
--   Donor Report Templates (PMO admin, Organisation zone, beside Client Portals)
--     pmo_donor_report_templates      /pmo/admin/donor-report-templates
--   Donor Reporting Overview (PMO oversight, programme, portfolio — §9 Money & Resources; settings card on the page)
--     pmo_donor_reporting_overview    /pmo/oversight/donor-reporting
-- Grant set-up, Calendar and report pages are tabs / routed pages; the Simulator's templates open from a button
-- on its Donor Reports page — no menu items.
-- Idempotent. Run after v1735.
-- =============================================================================

-- ── 1. Catalogue rows ────────────────────────────────────────────────────────
INSERT INTO public.menu_items (
  id, menu_code, menu_label, menu_description, route_path, parent_menu_id, menu_level,
  sort_order, methodology, menu_icon, is_active, is_visible, default_section_code, created_at, updated_at
)
SELECT gen_random_uuid(), v.menu_code, v.label, v.description, v.route_path,
       (SELECT p.parent_menu_id FROM public.menu_items p WHERE p.menu_code = v.beside_code AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1),
       COALESCE((SELECT p.menu_level FROM public.menu_items p WHERE p.menu_code = v.beside_code AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1), 2),
       COALESCE((SELECT p.sort_order FROM public.menu_items p WHERE p.menu_code = v.beside_code AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1), 40) + 1,
       'universal', v.icon, TRUE, TRUE, v.section_code, NOW(), NOW()
FROM (VALUES
  ('pm_donor_reports', 'Donor Reports',
   'Periodic donor reports per grant: results, spending by budget line, people reached and narrative; two sign-offs update the Grant Register and Results Framework (v1372).',
   '/pm/reporting/donor-reports', 'plat_status_updates', 'landmark', 'footer'),
  ('sim_donor_reports', 'Donor Reports',
   'Practise writing a donor report for a practice grant; a practice donor checks it at once (v1372).',
   '/simulator/practice-donor-reports', 'sim_status_updates', 'landmark', 'footer'),
  ('pmo_donor_report_templates', 'Donor Report Templates',
   'The organisation''s donor report formats: sections, reporting frequency and due days (v1372).',
   '/pmo/admin/donor-report-templates', 'pmo_client_portals', 'layout-template', 'organisation'),
  ('pmo_donor_reporting_overview', 'Donor Reporting Overview',
   'Every grant across the projects you can see: reports due soon, overdue, waiting for sign-off and approved this quarter (v1372).',
   '/pmo/oversight/donor-reporting', 'plat_pmo_field_capture', 'landmark', 'money_resources')
) AS v(menu_code, label, description, route_path, beside_code, icon, section_code)
WHERE NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.menu_code = v.menu_code);

UPDATE public.menu_items
   SET module_code = 'donor_reporting', updated_at = NOW()
 WHERE menu_code IN ('pm_donor_reports', 'sim_donor_reports', 'pmo_donor_report_templates', 'pmo_donor_reporting_overview')
   AND module_code IS DISTINCT FROM 'donor_reporting';

-- ── 2. Grants ────────────────────────────────────────────────────────────────
-- Donor Reports: whoever can open Status updates (project people; the functions decide who may do what).
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT DISTINCT ON (g.role_id, n.id) gen_random_uuid(), g.role_id, n.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.role_menu_items g
  JOIN public.menu_items src ON src.id = g.menu_item_id
  JOIN (VALUES ('plat_status_updates', 'pm_donor_reports'),
               ('sim_status_updates',  'sim_donor_reports'),
               ('pmo_client_portals',  'pmo_donor_report_templates')
       ) AS m(source_code, new_code) ON m.source_code = src.menu_code
  JOIN public.menu_items n ON n.menu_code = m.new_code AND COALESCE(n.is_deleted, FALSE) = FALSE
 WHERE g.can_view = TRUE AND g.is_active = TRUE AND COALESCE(g.is_deleted, FALSE) = FALSE
 ORDER BY g.role_id, n.id
ON CONFLICT (role_id, menu_item_id) DO UPDATE
  SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- Named roles as well, so a fresh database without the source grants still works (v1731 lesson: the Simulator
-- learner can hold any of the five Simulator roles).
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT gen_random_uuid(), r.id, mi.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.roles r
  JOIN (VALUES ('pm_donor_reports', 'project_manager'), ('pm_donor_reports', 'pm_team_manager'),
               ('pm_donor_reports', 'pm_team_member'), ('pm_donor_reports', 'pmo_admin'),
               ('pm_donor_reports', 'executive'), ('pm_donor_reports', 'project_sponsor'),
               ('sim_donor_reports', 'sim_project_manager'), ('sim_donor_reports', 'sim_team_member'),
               ('sim_donor_reports', 'sim_pmo_admin'), ('sim_donor_reports', 'simulator_user'),
               ('sim_donor_reports', 'simulator_admin'),
               ('pmo_donor_report_templates', 'pmo_admin'), ('pmo_donor_report_templates', 'system_admin'),
               ('pmo_donor_reporting_overview', 'pmo_admin'), ('pmo_donor_reporting_overview', 'account_owner'),
               ('pmo_donor_reporting_overview', 'programme_manager'), ('pmo_donor_reporting_overview', 'portfolio_manager'),
               ('pmo_donor_reporting_overview', 'executive')
       ) AS x(menu_code, role_key)
    ON r.role_name = x.role_key
  JOIN public.menu_items mi ON mi.menu_code = x.menu_code AND COALESCE(mi.is_deleted, FALSE) = FALSE
 WHERE r.account_id IS NULL AND COALESCE(r.is_deleted, FALSE) = FALSE
ON CONFLICT (role_id, menu_item_id) DO UPDATE SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- ── 3. Placements (rule 75) ──────────────────────────────────────────────────
-- Donor Reports: wherever Status updates is placed, one place after it.
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order)
SELECT n.id, p.placement_key, p.section_code, p.parent_menu_item_id, p.slot_key, p.sort_order + 1
  FROM public.menu_item_placements p
  JOIN public.menu_items src ON src.id = p.menu_item_id
  JOIN (VALUES ('plat_status_updates', 'pm_donor_reports'), ('sim_status_updates', 'sim_donor_reports')) AS m(source_code, new_code)
    ON m.source_code = src.menu_code
  JOIN public.menu_items n ON n.menu_code = m.new_code AND COALESCE(n.is_deleted, FALSE) = FALSE
 WHERE p.is_active
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- Fallback when Status updates has no placement: the PM layout footer.
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order)
SELECT n.id, 'pm', 'footer', NULL, NULL, 43
  FROM public.menu_items n
 WHERE n.menu_code IN ('pm_donor_reports', 'sim_donor_reports') AND COALESCE(n.is_deleted, FALSE) = FALSE
   AND NOT EXISTS (SELECT 1 FROM public.menu_item_placements x WHERE x.menu_item_id = n.id)
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- Overview: §9 Money & Resources for PMO oversight, programme and portfolio.
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order)
SELECT mi.id, p.placement_key, 'money_resources', NULL, NULL, 60
  FROM public.menu_items mi
  CROSS JOIN (VALUES ('pmo_oversight'), ('programme'), ('portfolio')) AS p(placement_key)
 WHERE mi.menu_code = 'pmo_donor_reporting_overview' AND COALESCE(mi.is_deleted, FALSE) = FALSE
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;
-- Templates: the Organisation zone through default_section_code, as Client Portals (no placement row).

-- ── 4. Check ─────────────────────────────────────────────────────────────────
SELECT mi.menu_code, mi.route_path, mi.module_code, mi.default_section_code,
       (SELECT COUNT(*) FROM public.role_menu_items g WHERE g.menu_item_id = mi.id AND g.is_active) AS grants,
       (SELECT COUNT(*) FROM public.menu_item_placements p WHERE p.menu_item_id = mi.id AND p.is_active) AS placements
  FROM public.menu_items mi
 WHERE mi.menu_code IN ('pm_donor_reports', 'sim_donor_reports', 'pmo_donor_report_templates', 'pmo_donor_reporting_overview')
 ORDER BY mi.menu_code;

DO $$ BEGIN RAISE NOTICE 'v1736_donor_reporting_menus.sql completed'; END $$;
