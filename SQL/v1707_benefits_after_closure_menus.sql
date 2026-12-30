-- =============================================================================
-- v1707 — v1368 Benefits after closure — menus, grants and placements (rules 70 / 75; plan §4)
-- Every row carries module_code = 'benefits_after_closure': hidden until the module is on (Step 0).
--
--   The handover sits inside the closure form (Platform) and the Practice "Closing a project" page
--   (Simulator): no menu item.
--   My benefits (benefit owners)
--     plat_my_benefits   /platform/benefits/my-benefits    beside Benefits Register (plat_pm_benefits_reg)
--     sim_my_benefits    /simulator/benefits/my-benefits   beside Benefits Register (sim_pm_benefits_reg)
--     Same parent and grants as the register; also placed for team and team-member layouts
--     (§7 Readiness, Benefits & Close, slot benefits_results) so owners outside the PM role find it.
--   Benefits after closure (PMO page, with a Settings tab)
--     plat_pmo_benefits_after_closure  /pmo/oversight/benefits-after-closure            beside Lesson Reuse
--     sim_pmo_benefits_after_closure   /simulator/pmo/oversight/benefits-after-closure  beside Lesson Reuse
--     Same parent and grants as Lesson Reuse; programme and portfolio managers too (Platform, view only
--     on the server), plus the portfolio placement (§6 Risks, Changes & Governance, as Lesson Reuse).
-- Idempotent. Run after v1706.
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
  ('plat_my_benefits', 'My benefits',
   'Benefits you own after their project closed: record measurements when they fall due, end or extend tracking (v1368).',
   '/platform/benefits/my-benefits', 'plat_pm_benefits_reg', 'trending-up', 'readiness_close'),
  ('sim_my_benefits', 'My benefits',
   'Practice benefits you own after their practice project closed: record measurements, end or extend tracking (v1368).',
   '/simulator/benefits/my-benefits', 'sim_pm_benefits_reg', 'trending-up', 'readiness_close'),
  ('plat_pmo_benefits_after_closure', 'Benefits after closure',
   'Every benefit still tracked after its project closed: what is due, overdue or waiting for confirmation, closures with benefits not handed over, and the settings (v1368).',
   '/pmo/oversight/benefits-after-closure', 'plat_pmo_lesson_reuse', 'trending-up', 'risks_governance'),
  ('sim_pmo_benefits_after_closure', 'Benefits after closure',
   'Practice benefits still tracked after their practice project closed (v1368).',
   '/simulator/pmo/oversight/benefits-after-closure', 'sim_pmo_lesson_reuse', 'trending-up', 'risks_governance')
) AS v(menu_code, label, description, route_path, beside_code, icon, section_code)
WHERE NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.menu_code = v.menu_code);

UPDATE public.menu_items
   SET module_code = 'benefits_after_closure', updated_at = NOW()
 WHERE menu_code IN ('plat_my_benefits', 'sim_my_benefits', 'plat_pmo_benefits_after_closure', 'sim_pmo_benefits_after_closure')
   AND module_code IS DISTINCT FROM 'benefits_after_closure';

-- ── 2. Grants: the roles that can open the item beside each page ─────────────
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT DISTINCT ON (g.role_id, n.id) gen_random_uuid(), g.role_id, n.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.role_menu_items g
  JOIN public.menu_items src ON src.id = g.menu_item_id
  JOIN (VALUES ('plat_pm_benefits_reg',  'plat_my_benefits'),
               ('sim_pm_benefits_reg',   'sim_my_benefits'),
               ('plat_pmo_lesson_reuse', 'plat_pmo_benefits_after_closure'),
               ('sim_pmo_lesson_reuse',  'sim_pmo_benefits_after_closure')
       ) AS m(source_code, new_code) ON m.source_code = src.menu_code
  JOIN public.menu_items n ON n.menu_code = m.new_code AND COALESCE(n.is_deleted, FALSE) = FALSE
 WHERE g.can_view = TRUE AND g.is_active = TRUE AND COALESCE(g.is_deleted, FALSE) = FALSE
 ORDER BY g.role_id, n.id
ON CONFLICT (role_id, menu_item_id) DO UPDATE
  SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- Platform: anyone who can own a benefit opens My benefits; PMO, programme and portfolio managers
-- open the PMO page (the server shows managers only the benefits of their programmes / portfolios).
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT gen_random_uuid(), r.id, mi.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.roles r
  JOIN (VALUES ('plat_my_benefits', 'project_manager'), ('plat_my_benefits', 'pm_team_member'),
               ('plat_my_benefits', 'pm_team_manager'), ('plat_my_benefits', 'pmo_admin'),
               ('plat_my_benefits', 'account_owner'), ('plat_my_benefits', 'programme_manager'),
               ('plat_my_benefits', 'portfolio_manager'), ('plat_my_benefits', 'project_sponsor'),
               ('plat_my_benefits', 'executive'), ('plat_my_benefits', 'business_analyst'),
               ('plat_pmo_benefits_after_closure', 'pmo_admin'),
               ('plat_pmo_benefits_after_closure', 'account_owner'),
               ('plat_pmo_benefits_after_closure', 'programme_manager'),
               ('plat_pmo_benefits_after_closure', 'portfolio_manager'),
               ('sim_my_benefits', 'sim_project_manager'), ('sim_my_benefits', 'sim_team_member'),
               ('sim_my_benefits', 'sim_pmo_admin'), ('sim_my_benefits', 'simulator_user'),
               ('sim_pmo_benefits_after_closure', 'sim_pmo_admin'),
               ('sim_pmo_benefits_after_closure', 'sim_project_manager')
       ) AS x(menu_code, role_key)
    ON lower(regexp_replace(trim(COALESCE(r.role_name, '')), '[[:space:]-]+', '_', 'g')) = x.role_key
  JOIN public.menu_items mi ON mi.menu_code = x.menu_code AND COALESCE(mi.is_deleted, FALSE) = FALSE
 WHERE r.account_id IS NULL AND COALESCE(r.is_deleted, FALSE) = FALSE
ON CONFLICT (role_id, menu_item_id) DO UPDATE SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- ── 3. Placements (rule 75) ──────────────────────────────────────────────────
-- My benefits inherits the PM / programme / portfolio / sponsor placements from its Benefits parent.
-- Team layouts have no Benefits parent, so place it there directly.
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order)
SELECT mi.id, p.placement_key, 'readiness_close', NULL, 'benefits_results', 15
  FROM public.menu_items mi
  CROSS JOIN (VALUES ('team'), ('team_member')) AS p(placement_key)
 WHERE mi.menu_code = 'plat_my_benefits' AND COALESCE(mi.is_deleted, FALSE) = FALSE
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- PMO page beside Lesson Reuse in the portfolio layout.
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order)
SELECT mi.id, 'portfolio', 'risks_governance', NULL, NULL, 42
  FROM public.menu_items mi
 WHERE mi.menu_code = 'plat_pmo_benefits_after_closure' AND COALESCE(mi.is_deleted, FALSE) = FALSE
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- ── 4. Check ─────────────────────────────────────────────────────────────────
SELECT mi.menu_code, mi.route_path, mi.module_code, mi.parent_menu_id IS NOT NULL AS has_parent,
       (SELECT COUNT(*) FROM public.role_menu_items g WHERE g.menu_item_id = mi.id AND g.is_active) AS grants,
       (SELECT COUNT(*) FROM public.menu_item_placements p WHERE p.menu_item_id = mi.id AND p.is_active) AS placements
  FROM public.menu_items mi
 WHERE mi.menu_code IN ('plat_my_benefits', 'sim_my_benefits', 'plat_pmo_benefits_after_closure', 'sim_pmo_benefits_after_closure')
 ORDER BY mi.menu_code;

DO $$ BEGIN RAISE NOTICE 'v1707_benefits_after_closure_menus.sql completed'; END $$;
