-- =============================================================================
-- v1728 — v1371 Client and donor portal with evidence — menus, grants and placements (rules 70 / 75; plan §4)
-- Every row carries module_code = 'portal_evidence': hidden until the module is on (Step 0).
--
--   Existing Platform items, unchanged place, now gated:
--     pm_client_portal          /pm/settings/client-portal
--     pmo_client_portals        /pmo/admin/client-portals
--     platform_client_portal    /platform/client-portal
--   New Simulator item (it had routes but no menu item):
--     sim_client_portal         /simulator/pm/settings/client-portal   placed in §2 Project Setup
-- Evidence, Sign-off, Reports, Risks & issues and Activity are tabs on the portal page; the PMO portal settings
-- are a button on the PMO Client Portals list; the guest page /portal/<name> is public — no menu items.
-- Idempotent. Run after v1727.
-- =============================================================================

-- ── 1. Gate the existing Platform items ──────────────────────────────────────
UPDATE public.menu_items
   SET module_code = 'portal_evidence', updated_at = NOW()
 WHERE menu_code IN ('pm_client_portal', 'pmo_client_portals', 'platform_client_portal')
   AND module_code IS DISTINCT FROM 'portal_evidence';

-- ── 2. Simulator catalogue row ───────────────────────────────────────────────
-- Placed through menu_item_placements (section 4); the parent / level / sort follow the intake forms page if one exists.
INSERT INTO public.menu_items (
  id, menu_code, menu_label, menu_description, route_path, parent_menu_id, menu_level,
  sort_order, methodology, menu_icon, is_active, is_visible, default_section_code, created_at, updated_at
)
SELECT gen_random_uuid(), 'sim_client_portal', 'Client Portal',
       'Practise sharing progress, evidence and reports with a client or donor; "View as client" shows what they would see, and a practice client signs off milestones (v1371).',
       '/simulator/pm/settings/client-portal',
       (SELECT p.parent_menu_id FROM public.menu_items p WHERE p.route_path = '/simulator/pm/settings/intake-forms' AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1),
       COALESCE((SELECT p.menu_level FROM public.menu_items p WHERE p.route_path = '/simulator/pm/settings/intake-forms' AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1), 2),
       COALESCE((SELECT p.sort_order FROM public.menu_items p WHERE p.route_path = '/simulator/pm/settings/intake-forms' AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1), 40) + 1,
       'universal',
       COALESCE((SELECT p.menu_icon FROM public.menu_items p WHERE p.menu_code = 'pm_client_portal' LIMIT 1), 'globe'),
       TRUE, TRUE,
       (SELECT p.default_section_code FROM public.menu_items p WHERE p.menu_code = 'pm_client_portal' LIMIT 1),
       NOW(), NOW()
 WHERE NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.menu_code = 'sim_client_portal');

UPDATE public.menu_items
   SET module_code = 'portal_evidence', updated_at = NOW()
 WHERE menu_code = 'sim_client_portal' AND module_code IS DISTINCT FROM 'portal_evidence';

-- ── 3. Grants (Simulator: the learner's roles) ───────────────────────────────
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT gen_random_uuid(), r.id, mi.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.roles r
  JOIN public.menu_items mi ON mi.menu_code = 'sim_client_portal' AND COALESCE(mi.is_deleted, FALSE) = FALSE
 WHERE r.account_id IS NULL AND COALESCE(r.is_deleted, FALSE) = FALSE
   AND r.role_name IN ('sim_project_manager', 'sim_pmo_admin', 'simulator_user', 'simulator_admin', 'sim_team_member')
ON CONFLICT (role_id, menu_item_id) DO UPDATE SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- ── 4. Placements (rule 75) ───────────────────────────────────────────────────
-- Found while building: the existing Platform items had no placement and no default section, so with the
-- system-wide consolidated sidebar on they showed nowhere. Place them now, following existing items:
--   pm_client_portal    → §2 Project Setup under Project Settings, same keys as Regional & Format Settings
--   sim_client_portal   → §2 Project Setup, top level (as the other Simulator set-up pages)
--   pmo_client_portals  → organisation zone (default section, as the other PMO admin pages)
UPDATE public.menu_items
   SET default_section_code = 'project_setup', updated_at = NOW()
 WHERE menu_code IN ('pm_client_portal', 'sim_client_portal') AND default_section_code IS NULL;

UPDATE public.menu_items
   SET default_section_code = 'organisation', updated_at = NOW()
 WHERE menu_code = 'pmo_client_portals' AND default_section_code IS NULL;

INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order)
SELECT n.id, rf.placement_key, rf.section_code, rf.parent_menu_item_id, NULL, COALESCE(rf.sort_order, 0) + 5
  FROM public.menu_item_placements rf
  JOIN public.menu_items src ON src.id = rf.menu_item_id AND src.menu_code = 'plat_pm_s_regional_format'
  JOIN public.menu_items n ON n.menu_code = 'pm_client_portal' AND COALESCE(n.is_deleted, FALSE) = FALSE
 WHERE rf.is_active
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- Fallback when Regional & Format has no placement: the PM layout, Project Setup.
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order)
SELECT n.id, 'pm', 'project_setup', NULL, NULL, 900
  FROM public.menu_items n
 WHERE n.menu_code IN ('pm_client_portal', 'sim_client_portal') AND COALESCE(n.is_deleted, FALSE) = FALSE
   AND NOT EXISTS (SELECT 1 FROM public.menu_item_placements x WHERE x.menu_item_id = n.id)
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- ── 5. Check ─────────────────────────────────────────────────────────────────
SELECT mi.menu_code, mi.route_path, mi.module_code, mi.default_section_code,
       (SELECT COUNT(*) FROM public.role_menu_items g WHERE g.menu_item_id = mi.id AND g.is_active) AS grants,
       (SELECT COUNT(*) FROM public.menu_item_placements p WHERE p.menu_item_id = mi.id AND p.is_active) AS placements
  FROM public.menu_items mi
 WHERE mi.menu_code IN ('pm_client_portal', 'pmo_client_portals', 'platform_client_portal', 'sim_client_portal')
 ORDER BY mi.menu_code;
