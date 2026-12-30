-- =============================================================================
-- v1692 — v1365 Early warning — menus, grants and placements (rules 70 / 75; plan §4)
-- Every row carries module_code = 'early_warning' (D6): hidden until the module is on.
--
--   Early Warning (project page)   plat_pm_early_warning · sim_pm_early_warning · pln_hub_early_warning
--     §6 Risks, Changes & Governance, beside the Risk Register: same parent, same roles, same placements
--     (pm, team, governance profiles, programme, portfolio). Planner: under Planning Hub.
--   Early Warning overview         plat_pmo_early_warning · sim_pmo_early_warning
--     PMO Oversight §6 (under the Risk / Governance category, which carries its pages), plus the
--     programme and portfolio placements.
--   Early Warning thresholds       plat_org_early_warning_settings · sim_org_early_warning_settings
--     Organisation zone (under the PMO Administration category); PMO admin / account owner.
-- Idempotent. Run after v1691.
-- =============================================================================

-- ── 1. Catalogue rows ────────────────────────────────────────────────────────
INSERT INTO public.menu_items (
  id, menu_code, menu_label, menu_description, route_path, parent_menu_id, menu_level,
  sort_order, methodology, menu_icon, is_active, is_visible, default_section_code, created_at, updated_at
)
SELECT gen_random_uuid(), v.menu_code, v.label, v.description, v.route_path,
       (SELECT p.parent_menu_id FROM public.menu_items p WHERE p.menu_code = v.beside_code AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1),
       COALESCE((SELECT p.menu_level FROM public.menu_items p WHERE p.menu_code = v.beside_code AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1), 2),
       COALESCE((SELECT p.sort_order FROM public.menu_items p WHERE p.menu_code = v.beside_code AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1), 10) + 1,
       'universal', v.icon, TRUE, TRUE, 'risks_governance', NOW(), NOW()
FROM (VALUES
  ('plat_pm_early_warning', 'Early Warning', 'Signals that a project is drifting: float, slippage, milestones, risks, cost and activity (v1365).',
   '/pm/planning/early-warning', 'plat_pm_risk_reg', 'alert-triangle'),
  ('sim_pm_early_warning', 'Early Warning', 'Practice early warnings with "What a PM would do" tips (v1365).',
   '/simulator/pm/planning/early-warning', 'sim_pm_risk_reg', 'alert-triangle')
) AS v(menu_code, label, description, route_path, beside_code, icon)
WHERE NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.menu_code = v.menu_code);

-- PMO overview and organisation thresholds: children of the PMO categories (the category carries its pages).
INSERT INTO public.menu_items (
  id, menu_code, menu_label, menu_description, route_path, parent_menu_id, menu_level,
  sort_order, methodology, menu_icon, is_active, is_visible, default_section_code, created_at, updated_at
)
SELECT gen_random_uuid(), v.menu_code, v.label, v.description, v.route_path,
       (SELECT p.id FROM public.menu_items p WHERE p.menu_code = v.parent_code AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1),
       COALESCE((SELECT p.menu_level FROM public.menu_items p WHERE p.menu_code = v.parent_code AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1), 1) + 1,
       v.sort_order, 'universal', v.icon, TRUE, TRUE, v.section_code, NOW(), NOW()
FROM (VALUES
  ('plat_pmo_early_warning', 'Early Warning Overview', 'Every project by early-warning level, with counts that open the matching list (v1365).',
   '/pmo/planning/early-warning/overview', 'pmo-cat-risk-issues-quality', 'risks_governance', 5, 'alert-triangle'),
  ('sim_pmo_early_warning', 'Early Warning Overview', 'Practice projects by early-warning level (v1365).',
   '/simulator/pmo/planning/early-warning/overview', 'sim_pmo_cat_governance', 'risks_governance', 5, 'alert-triangle'),
  ('plat_org_early_warning_settings', 'Early Warning Thresholds', 'Organisation thresholds for the early-warning signals (v1365).',
   '/pmo/planning/early-warning/settings', 'pmo-cat-admin', 'organisation', 80, 'settings'),
  ('sim_org_early_warning_settings', 'Early Warning Thresholds', 'Organisation thresholds for practice early warnings (v1365).',
   '/simulator/pmo/planning/early-warning/settings', 'sim_pmo_cat_admin', 'organisation', 80, 'settings')
) AS v(menu_code, label, description, route_path, parent_code, section_code, sort_order, icon)
WHERE NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.menu_code = v.menu_code);

-- Planner: under Planning Hub (Planner has no PMO overview or organisation page, plan §4).
INSERT INTO public.menu_items (menu_code, menu_label, menu_description, route_path, parent_menu_id, menu_level, sort_order, menu_icon, is_active, is_visible)
SELECT 'pln_hub_early_warning', 'Early warning', 'Project Planner (v1365): schedule and activity early warnings.',
       '/app/planning/early-warning', p.id, 2, 55, 'alert-triangle', TRUE, TRUE
  FROM public.menu_items p
 WHERE p.menu_code = 'pln_hub'
   AND NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.menu_code = 'pln_hub_early_warning');

UPDATE public.menu_items
   SET module_code = 'early_warning', updated_at = NOW()
 WHERE menu_code IN ('plat_pm_early_warning', 'sim_pm_early_warning', 'pln_hub_early_warning',
                     'plat_pmo_early_warning', 'sim_pmo_early_warning',
                     'plat_org_early_warning_settings', 'sim_org_early_warning_settings')
   AND module_code IS DISTINCT FROM 'early_warning';

INSERT INTO public.planner_menu_allowlist (menu_item_id, menu_code)
SELECT id, menu_code FROM public.menu_items WHERE menu_code = 'pln_hub_early_warning'
ON CONFLICT (menu_code) DO NOTHING;

-- ── 2. Grants ────────────────────────────────────────────────────────────────
-- Project page: every role that can open the Risk Register.
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT DISTINCT ON (g.role_id, n.id) gen_random_uuid(), g.role_id, n.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.role_menu_items g
  JOIN public.menu_items src ON src.id = g.menu_item_id
  JOIN (VALUES ('plat_pm_risk_reg', 'plat_pm_early_warning'),
               ('sim_pm_risk_reg',  'sim_pm_early_warning'),
               ('pln_hub_health',   'pln_hub_early_warning'),
               ('pmo-cat-risk-issues-quality', 'plat_pmo_early_warning'),
               ('sim_pmo_cat_governance', 'sim_pmo_early_warning'),
               ('sim_pmo_cat_admin', 'sim_org_early_warning_settings')
       ) AS m(source_code, new_code) ON m.source_code = src.menu_code
  JOIN public.menu_items n ON n.menu_code = m.new_code AND COALESCE(n.is_deleted, FALSE) = FALSE
 WHERE g.can_view = TRUE AND g.is_active = TRUE AND COALESCE(g.is_deleted, FALSE) = FALSE
 ORDER BY g.role_id, n.id
ON CONFLICT (role_id, menu_item_id) DO UPDATE
  SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- Overview: also portfolio and programme managers. Organisation thresholds: PMO admin and account owner.
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT gen_random_uuid(), r.id, mi.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.roles r
  JOIN public.menu_items mi ON COALESCE(mi.is_deleted, FALSE) = FALSE AND (
         (mi.menu_code = 'plat_pmo_early_warning'
          AND lower(regexp_replace(trim(COALESCE(r.role_name, '')), '[[:space:]-]+', '_', 'g'))
              IN ('pmo_admin', 'account_owner', 'portfolio_manager', 'programme_manager', 'program_manager'))
      OR (mi.menu_code = 'plat_org_early_warning_settings'
          AND lower(regexp_replace(trim(COALESCE(r.role_name, '')), '[[:space:]-]+', '_', 'g')) IN ('pmo_admin', 'account_owner')))
 WHERE r.account_id IS NULL AND COALESCE(r.is_deleted, FALSE) = FALSE
ON CONFLICT (role_id, menu_item_id) DO UPDATE SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- ── 3. Placements (rule 75) ──────────────────────────────────────────────────
-- Project page: wherever the Risk Register is placed, just after it.
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order, scope)
SELECT n.id, p.placement_key, p.section_code, p.parent_menu_item_id, NULL, COALESCE(p.sort_order, 10) + 1, p.scope
  FROM public.menu_item_placements p
  JOIN public.menu_items src ON src.id = p.menu_item_id
  JOIN (VALUES ('plat_pm_risk_reg', 'plat_pm_early_warning'), ('sim_pm_risk_reg', 'sim_pm_early_warning')) AS m(source_code, new_code)
    ON m.source_code = src.menu_code
  JOIN public.menu_items n ON n.menu_code = m.new_code AND COALESCE(n.is_deleted, FALSE) = FALSE
 WHERE p.is_active = TRUE
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- Overview: programme and portfolio placements (§6 Risks, Changes & Governance). The PMO oversight sidebar
-- shows it through its Risk / Governance category.
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order)
SELECT mi.id, k.placement_key, 'risks_governance', NULL, NULL, 5
  FROM public.menu_items mi
 CROSS JOIN (VALUES ('programme'), ('portfolio')) AS k(placement_key)
 WHERE mi.menu_code = 'plat_pmo_early_warning' AND COALESCE(mi.is_deleted, FALSE) = FALSE
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- ── 4. Check ─────────────────────────────────────────────────────────────────
SELECT mi.menu_code, mi.route_path, mi.module_code, mi.parent_menu_id IS NOT NULL AS has_parent,
       (SELECT COUNT(*) FROM public.role_menu_items g WHERE g.menu_item_id = mi.id AND g.is_active) AS grants,
       (SELECT COUNT(*) FROM public.menu_item_placements p WHERE p.menu_item_id = mi.id AND p.is_active) AS placements
  FROM public.menu_items mi
 WHERE mi.module_code = 'early_warning'
 ORDER BY mi.menu_code;

DO $$ BEGIN RAISE NOTICE 'v1692_early_warning_menus.sql completed'; END $$;
