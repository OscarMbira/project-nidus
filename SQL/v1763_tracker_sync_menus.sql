-- =============================================================================
-- v1763 — v1375 Tracker sync — menus, grants and placements (rules 70 / 75; plan §4)
-- Every row carries module_code = 'tracker_sync': hidden until the module is on (v1363 Step 0).
--
--   plat_org_tracker_sync   /platform/organisation/integrations/tracker-sync   Integrations & Security tab (PMO admin, account owner)
--   plat_pm_tracker_sync    /pm/tracker-sync                                   §4 Plan & Schedule (project roles)
--   sim_tracker_sync        /simulator/practice-tracker-sync                   §4 Plan & Schedule (all Simulator roles, plan decision 3)
--   pln_settings_tracker_sync  /app/settings/integrations/tracker-sync         Planner Settings (account owner, PMO admin)
--   pln_schedule_tracker_sync  /app/schedule/tracker-sync                      Planner Schedule (anyone on the plan, T10)
-- The Jira sign-in return page (…/tracker-sync/connected) has no menu item.
-- Idempotent. Run after v1762.
-- =============================================================================

-- ── 1. Catalogue rows ────────────────────────────────────────────────────────
INSERT INTO public.menu_items (id, menu_code, menu_label, menu_description, route_path, menu_level, sort_order, methodology,
                               menu_icon, is_active, is_visible, default_section_code, created_at, updated_at)
SELECT gen_random_uuid(), v.code, 'Tracker sync', v.description, v.route, 3, v.sort_order, 'universal', 'refresh-cw',
       TRUE, TRUE, v.section_code, NOW(), NOW()
FROM (VALUES
  ('plat_org_tracker_sync',
   'Connect the organisation''s Jira Cloud site or Azure DevOps organisation so project managers can link projects to it (v1375).',
   '/platform/organisation/integrations/tracker-sync', 73, 'project_setup'),
  ('plat_pm_tracker_sync',
   'Link this project to a Jira or Azure DevOps project, send tasks and see the sync log; status, progress and assignee come back from the tracker (v1375).',
   '/pm/tracker-sync', 86, 'plan_schedule'),
  ('sim_tracker_sync',
   'Practise linking a project to a practice tracker board: send tasks, move cards and see the plan update (v1375).',
   '/simulator/practice-tracker-sync', 86, 'plan_schedule')
) AS v(code, description, route, sort_order, section_code)
WHERE NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.menu_code = v.code);

-- Planner: under Settings and under Schedule.
INSERT INTO public.menu_items (menu_code, menu_label, menu_description, route_path, parent_menu_id, menu_level, sort_order, menu_icon, is_active, is_visible)
SELECT v.code, 'Tracker sync', v.description, v.route, p.id, 2, v.sort_order, 'refresh-cw', TRUE, TRUE
  FROM (VALUES
    ('pln_settings_tracker_sync', 'pln_settings',
     'Project Planner (v1375): connect a Jira Cloud site or Azure DevOps organisation.', '/app/settings/integrations/tracker-sync', 26),
    ('pln_schedule_tracker_sync', 'pln_schedule',
     'Project Planner (v1375): link a plan to a Jira or Azure DevOps project and send tasks.', '/app/schedule/tracker-sync', 95)
  ) AS v(code, parent_code, description, route, sort_order)
  JOIN public.menu_items p ON p.menu_code = v.parent_code AND COALESCE(p.is_deleted, FALSE) = FALSE
 WHERE NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.menu_code = v.code);

UPDATE public.menu_items
   SET module_code = 'tracker_sync', updated_at = NOW()
 WHERE menu_code IN ('plat_org_tracker_sync', 'plat_pm_tracker_sync', 'sim_tracker_sync',
                     'pln_settings_tracker_sync', 'pln_schedule_tracker_sync')
   AND module_code IS DISTINCT FROM 'tracker_sync';

INSERT INTO public.planner_menu_allowlist (menu_item_id, menu_code)
SELECT id, menu_code FROM public.menu_items WHERE menu_code IN ('pln_settings_tracker_sync', 'pln_schedule_tracker_sync')
ON CONFLICT (menu_code) DO NOTHING;

-- ── 2. Grants ────────────────────────────────────────────────────────────────
-- Planner plan page: everyone who can open Projects (T10: anyone on the plan links and sends).
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT DISTINCT ON (g.role_id, n.id) gen_random_uuid(), g.role_id, n.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.role_menu_items g
  JOIN public.menu_items src ON src.id = g.menu_item_id AND src.menu_code = 'pln_projects'
  JOIN public.menu_items n ON n.menu_code = 'pln_schedule_tracker_sync' AND COALESCE(n.is_deleted, FALSE) = FALSE
 WHERE g.can_view = TRUE AND g.is_active = TRUE AND COALESCE(g.is_deleted, FALSE) = FALSE
 ORDER BY g.role_id, n.id
ON CONFLICT (role_id, menu_item_id) DO UPDATE SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT gen_random_uuid(), r.id, mi.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.roles r
  JOIN (VALUES ('plat_org_tracker_sync', 'pmo_admin'), ('plat_org_tracker_sync', 'account_owner'),
               ('pln_settings_tracker_sync', 'pmo_admin'), ('pln_settings_tracker_sync', 'account_owner'),
               ('plat_pm_tracker_sync', 'project_manager'), ('plat_pm_tracker_sync', 'pm_team_manager'),
               ('plat_pm_tracker_sync', 'pm_team_member'), ('plat_pm_tracker_sync', 'pmo_admin'),
               ('sim_tracker_sync', 'sim_project_manager'), ('sim_tracker_sync', 'sim_team_member'),
               ('sim_tracker_sync', 'sim_pmo_admin'), ('sim_tracker_sync', 'simulator_user'),
               ('sim_tracker_sync', 'simulator_admin')
       ) AS x(menu_code, role_key)
    ON r.role_name = x.role_key
  JOIN public.menu_items mi ON mi.menu_code = x.menu_code AND COALESCE(mi.is_deleted, FALSE) = FALSE
 WHERE r.account_id IS NULL AND COALESCE(r.is_deleted, FALSE) = FALSE
ON CONFLICT (role_id, menu_item_id) DO UPDATE SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- ── 3. Placements (rule 75) ──────────────────────────────────────────────────
-- Organisation page: same placement keys as API keys (v1585 / v1589).
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, sort_order, scope)
SELECT mi.id, v.placement_key, 'project_setup', 73, v.scope
  FROM public.menu_items mi
 CROSS JOIN (VALUES ('pm', 'project'), ('pmo_oversight', 'project'), ('pmo_organisation', 'organisation')) AS v(placement_key, scope)
 WHERE mi.menu_code = 'plat_org_tracker_sync' AND COALESCE(mi.is_deleted, FALSE) = FALSE
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- Project page: §4 Plan & Schedule, beside Risk analysis (QRA).
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, sort_order)
SELECT mi.id, v.placement_key, 'plan_schedule', 86
  FROM public.menu_items mi
 CROSS JOIN (VALUES ('pm'), ('team'), ('team_member')) AS v(placement_key)
 WHERE mi.menu_code IN ('plat_pm_tracker_sync', 'sim_tracker_sync') AND COALESCE(mi.is_deleted, FALSE) = FALSE
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- ── 4. Check ─────────────────────────────────────────────────────────────────
SELECT mi.menu_code, mi.route_path, mi.module_code, mi.parent_menu_id IS NOT NULL AS has_parent,
       (SELECT COUNT(*) FROM public.role_menu_items g WHERE g.menu_item_id = mi.id AND g.is_active) AS grants,
       (SELECT COUNT(*) FROM public.menu_item_placements p WHERE p.menu_item_id = mi.id AND p.is_active) AS placements
  FROM public.menu_items mi
 WHERE mi.menu_code IN ('plat_org_tracker_sync', 'plat_pm_tracker_sync', 'sim_tracker_sync',
                        'pln_settings_tracker_sync', 'pln_schedule_tracker_sync')
 ORDER BY mi.menu_code;

DO $$ BEGIN RAISE NOTICE 'v1763_tracker_sync_menus.sql completed'; END $$;
