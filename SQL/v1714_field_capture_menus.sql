-- =============================================================================
-- v1714 — v1369 Offline field capture — menus, grants and placements (rules 70 / 75; plan §4)
-- Every row carries module_code = 'field_capture': hidden until the module is on (Step 0).
--
--   Offline & sync (everyone who works on projects)
--     plat_offline_sync         /platform/offline-sync        beside My Tasks (plat_pm_my_tasks), §1 Home
--     sim_offline_sync          /simulator/offline-sync       beside Practice Tasks (sim_pm_tasks), §1 Home
--     pln_settings_offline_sync /app/offline-sync             Planner Settings (the page is also always reachable,
--                                                             because the menu cannot load without a connection)
--   Field capture (PMO page: Settings / Registers / Offline devices)
--     plat_pmo_field_capture    /pmo/oversight/field-capture             beside Benefits after closure
--     sim_pmo_field_capture     /simulator/pmo/oversight/field-capture   beside Benefits after closure
-- Making a project available offline is a switch on the Offline & sync page: no menu item.
-- Idempotent. Run after v1713.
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
  ('plat_offline_sync', 'Offline & sync',
   'Keep projects on this device for working without a signal, see what is waiting to sync, sync now and resolve clashes (v1369).',
   '/platform/offline-sync', 'plat_pm_my_tasks', 'wifi-off', 'home'),
  ('sim_offline_sync', 'Offline & sync',
   'Practise working without a signal: keep practice projects on this device, queue changes, sync and resolve clashes (v1369).',
   '/simulator/offline-sync', 'sim_pm_tasks', 'wifi-off', 'home'),
  ('plat_pmo_field_capture', 'Field capture',
   'Offline field capture for the organisation: limits, which registers work offline and record location, and who has changes waiting to sync (v1369).',
   '/pmo/oversight/field-capture', 'plat_pmo_benefits_after_closure', 'wifi-off', 'risks_governance'),
  ('sim_pmo_field_capture', 'Field capture',
   'Your practice devices and what is waiting to sync (v1369).',
   '/simulator/pmo/oversight/field-capture', 'sim_pmo_benefits_after_closure', 'wifi-off', 'risks_governance')
) AS v(menu_code, label, description, route_path, beside_code, icon, section_code)
WHERE NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.menu_code = v.menu_code);

-- Planner: under Settings.
INSERT INTO public.menu_items (menu_code, menu_label, menu_description, route_path, parent_menu_id, menu_level, sort_order, menu_icon, is_active, is_visible)
SELECT 'pln_settings_offline_sync', 'Offline & sync',
       'Project Planner (v1369): keep projects on this device, update your tasks without a signal and sync later.',
       '/app/offline-sync', p.id, 2, 15, 'wifi-off', TRUE, TRUE
  FROM public.menu_items p
 WHERE p.menu_code = 'pln_settings'
   AND NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.menu_code = 'pln_settings_offline_sync');

UPDATE public.menu_items
   SET module_code = 'field_capture', updated_at = NOW()
 WHERE menu_code IN ('plat_offline_sync', 'sim_offline_sync', 'pln_settings_offline_sync',
                     'plat_pmo_field_capture', 'sim_pmo_field_capture')
   AND module_code IS DISTINCT FROM 'field_capture';

INSERT INTO public.planner_menu_allowlist (menu_item_id, menu_code)
SELECT id, menu_code FROM public.menu_items WHERE menu_code = 'pln_settings_offline_sync'
ON CONFLICT (menu_code) DO NOTHING;

-- ── 2. Grants: the roles that can open the pages beside each item ────────────
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT DISTINCT ON (g.role_id, n.id) gen_random_uuid(), g.role_id, n.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.role_menu_items g
  JOIN public.menu_items src ON src.id = g.menu_item_id
  JOIN (VALUES ('plat_pm_my_tasks',                'plat_offline_sync'),
               ('tm_my_tasks',                     'plat_offline_sync'),
               ('plat_pmo_benefits_after_closure', 'plat_offline_sync'),
               ('sim_pm_tasks',                    'sim_offline_sync'),
               ('sim_tm_sprint_tasks',             'sim_offline_sync'),
               ('sim_pmo_benefits_after_closure',  'sim_offline_sync'),
               ('pln_projects',                    'pln_settings_offline_sync'),
               ('plat_pmo_benefits_after_closure', 'plat_pmo_field_capture'),
               ('sim_pmo_benefits_after_closure',  'sim_pmo_field_capture')
       ) AS m(source_code, new_code) ON m.source_code = src.menu_code
  JOIN public.menu_items n ON n.menu_code = m.new_code AND COALESCE(n.is_deleted, FALSE) = FALSE
 WHERE g.can_view = TRUE AND g.is_active = TRUE AND COALESCE(g.is_deleted, FALSE) = FALSE
 ORDER BY g.role_id, n.id
ON CONFLICT (role_id, menu_item_id) DO UPDATE
  SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- The PMO page's Settings and Registers tabs are for PMO admins; programme / portfolio managers who can open
-- Benefits after closure see the page, but the server refuses them those tabs (v1713).
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT gen_random_uuid(), r.id, mi.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.roles r
  JOIN (VALUES ('plat_offline_sync', 'project_manager'), ('plat_offline_sync', 'pm_team_member'),
               ('plat_offline_sync', 'pm_team_manager'), ('plat_offline_sync', 'pmo_admin'),
               ('plat_offline_sync', 'account_owner'),
               ('plat_pmo_field_capture', 'pmo_admin'), ('plat_pmo_field_capture', 'account_owner'),
               ('sim_offline_sync', 'sim_project_manager'), ('sim_offline_sync', 'sim_team_member'),
               ('sim_offline_sync', 'sim_pmo_admin'), ('sim_offline_sync', 'simulator_user'),
               ('sim_pmo_field_capture', 'sim_pmo_admin'), ('sim_pmo_field_capture', 'sim_project_manager')
       ) AS x(menu_code, role_key)
    ON lower(regexp_replace(trim(COALESCE(r.role_name, '')), '[[:space:]-]+', '_', 'g')) = x.role_key
  JOIN public.menu_items mi ON mi.menu_code = x.menu_code AND COALESCE(mi.is_deleted, FALSE) = FALSE
 WHERE r.account_id IS NULL AND COALESCE(r.is_deleted, FALSE) = FALSE
ON CONFLICT (role_id, menu_item_id) DO UPDATE SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- ── 3. Placements (rule 75) ──────────────────────────────────────────────────
-- Offline & sync in §1 Home for every project layout; the PMO page beside Benefits after closure.
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order)
SELECT mi.id, p.placement_key, 'home', NULL, NULL, 90
  FROM public.menu_items mi
  CROSS JOIN (VALUES ('pm'), ('team'), ('team_member'), ('programme'), ('portfolio'), ('pmo_oversight')) AS p(placement_key)
 WHERE mi.menu_code IN ('plat_offline_sync', 'sim_offline_sync') AND COALESCE(mi.is_deleted, FALSE) = FALSE
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order)
SELECT mi.id, p.placement_key, 'risks_governance', NULL, NULL, 43
  FROM public.menu_items mi
  CROSS JOIN (VALUES ('pmo_oversight'), ('portfolio')) AS p(placement_key)
 WHERE mi.menu_code IN ('plat_pmo_field_capture', 'sim_pmo_field_capture') AND COALESCE(mi.is_deleted, FALSE) = FALSE
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- ── 4. Check ─────────────────────────────────────────────────────────────────
SELECT mi.menu_code, mi.route_path, mi.module_code, mi.parent_menu_id IS NOT NULL AS has_parent,
       (SELECT COUNT(*) FROM public.role_menu_items g WHERE g.menu_item_id = mi.id AND g.is_active) AS grants,
       (SELECT COUNT(*) FROM public.menu_item_placements p WHERE p.menu_item_id = mi.id AND p.is_active) AS placements
  FROM public.menu_items mi
 WHERE mi.menu_code IN ('plat_offline_sync', 'sim_offline_sync', 'pln_settings_offline_sync',
                        'plat_pmo_field_capture', 'sim_pmo_field_capture')
 ORDER BY mi.menu_code;

DO $$ BEGIN RAISE NOTICE 'v1714_field_capture_menus.sql completed'; END $$;
