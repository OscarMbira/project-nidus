-- =============================================================================
-- v1671 — v1361 Migration Centre menus + placements (Platform + Simulator + Planner)
-- Rules 70 / 75. Idempotent.
-- =============================================================================

INSERT INTO public.menu_items (
  id, menu_code, menu_label, menu_description, route_path, parent_menu_id, menu_level,
  sort_order, methodology, menu_icon, is_active, is_visible, created_at, updated_at
)
SELECT gen_random_uuid(), v.menu_code, v.label, v.description, v.route_path,
       (SELECT p.parent_menu_id FROM public.menu_items p WHERE p.menu_code = v.beside_code AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1),
       COALESCE((SELECT p.menu_level FROM public.menu_items p WHERE p.menu_code = v.beside_code AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1), 2),
       v.sort_order, 'universal', v.icon, TRUE, v.visible, NOW(), NOW()
FROM (VALUES
  ('plat_pm_migration_centre', 'Migration Centre', 'Bulk import people, projects, RAID, schedule, documents and fill structured PM documents from files (v1361).',
   '/platform/migration-centre', 'plat_pm_project_contacts', 42, 'upload', TRUE),
  ('sim_pm_migration_centre', 'Migration Centre', 'Practice bulk import and fill-from-file for initiation documents (v1361).',
   '/simulator/practice-projects/migration-centre', NULL, 42, 'upload', FALSE),
  ('planner_migration_centre', 'Migration Centre', 'Import projects and schedule tasks for Planner (v1361).',
   '/app/migration-centre', NULL, 55, 'upload', TRUE)
) AS v(menu_code, label, description, route_path, beside_code, sort_order, icon, visible)
WHERE NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.menu_code = v.menu_code);

UPDATE public.menu_items
SET default_section_code = CASE
      WHEN menu_code = 'planner_migration_centre' THEN 'home'
      ELSE 'setup'
    END,
    updated_at = NOW()
WHERE menu_code IN ('plat_pm_migration_centre', 'sim_pm_migration_centre', 'planner_migration_centre')
  AND default_section_code IS NULL;

-- Grants: roles that can open Project Contacts (or My Tasks fallback) get Migration Centre
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT DISTINCT ON (g.role_id, n.id) gen_random_uuid(), g.role_id, n.id, TRUE, TRUE, TRUE, NOW(), NOW()
FROM public.role_menu_items g
JOIN public.menu_items src ON src.id = g.menu_item_id
JOIN (VALUES
  ('plat_pm_project_contacts', 'plat_pm_migration_centre'),
  ('plat_pm_my_tasks', 'plat_pm_migration_centre'),
  ('plat_pm_project_contacts', 'sim_pm_migration_centre'),
  ('plat_pm_my_tasks', 'sim_pm_migration_centre')
) AS m(source_code, new_code) ON m.source_code = src.menu_code
JOIN public.menu_items n ON n.menu_code = m.new_code AND COALESCE(n.is_deleted, FALSE) = FALSE
WHERE g.can_view = TRUE AND g.is_active = TRUE AND COALESCE(g.is_deleted, FALSE) = FALSE
ORDER BY g.role_id, n.id
ON CONFLICT (role_id, menu_item_id) DO UPDATE
SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- Platform placements beside Project Contacts / setup
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order, scope)
SELECT n.id, p.placement_key, COALESCE(p.section_code, 'setup'), p.parent_menu_item_id, NULL, COALESCE(p.sort_order, 40) + 1, p.scope
FROM public.menu_item_placements p
JOIN public.menu_items src ON src.id = p.menu_item_id AND src.menu_code IN ('plat_pm_project_contacts', 'plat_pm_my_tasks')
JOIN public.menu_items n ON n.menu_code = 'plat_pm_migration_centre' AND COALESCE(n.is_deleted, FALSE) = FALSE
WHERE p.is_active = TRUE
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- Simulator placements
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order, scope)
SELECT n.id, k.placement_key, 'setup', NULL, NULL, 42, 'project'
FROM (SELECT DISTINCT p.placement_key
        FROM public.menu_item_placements p
        JOIN public.menu_items src ON src.id = p.menu_item_id
       WHERE src.menu_code LIKE 'sim_%' AND p.is_active = TRUE) k
JOIN public.menu_items n ON n.menu_code = 'sim_pm_migration_centre' AND COALESCE(n.is_deleted, FALSE) = FALSE
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

DO $$ BEGIN RAISE NOTICE 'v1671_migration_centre_menu.sql completed'; END $$;
