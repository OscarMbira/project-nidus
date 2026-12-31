-- =============================================================================
-- v1731 — v1371 Client and donor portal: Simulator menu grants (gate fix G4)
-- v1728 granted sim_client_portal to sim_project_manager, sim_pmo_admin and simulator_user only. The Simulator
-- account owner (simulator_admin) and team members (sim_team_member: any member can add evidence drafts, P10)
-- were missing, so the page sent them to the dashboard. Same role set as the other Simulator module pages
-- (sim_phone_approvals, sim_offline_sync). Idempotent. Run after v1728.
-- =============================================================================

INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT gen_random_uuid(), r.id, mi.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.roles r
  JOIN public.menu_items mi ON mi.menu_code = 'sim_client_portal' AND COALESCE(mi.is_deleted, FALSE) = FALSE
 WHERE r.account_id IS NULL AND COALESCE(r.is_deleted, FALSE) = FALSE
   AND r.role_name IN ('sim_project_manager', 'sim_pmo_admin', 'simulator_user', 'simulator_admin', 'sim_team_member')
ON CONFLICT (role_id, menu_item_id) DO UPDATE SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- Check: five roles.
SELECT r.role_name
  FROM public.role_menu_items g
  JOIN public.roles r ON r.id = g.role_id
  JOIN public.menu_items mi ON mi.id = g.menu_item_id AND mi.menu_code = 'sim_client_portal'
 WHERE g.is_active
 ORDER BY r.role_name;
