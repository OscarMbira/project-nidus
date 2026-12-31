-- =============================================================================
-- v1721 — v1370 Approvals and updates on the move — menus, grants and placements (rules 70 / 75; plan §4)
-- Every row carries module_code = 'mobile_approvals': hidden until the module is on (Step 0).
--
--   Phone approvals (every role, personal area §1 Home, beside Notification Preferences)
--     plat_phone_approvals            /platform/phone-approvals
--     sim_phone_approvals             /simulator/phone-approvals
--   Approval alerts (my channels, mobile number, consent — personal area, beside Phone approvals)
--     plat_approval_alerts         /platform/approval-alerts
--     sim_approval_alerts          /simulator/approval-alerts
--   Status updates (project history, Monitor & Report, beside Highlight Reports)
--     plat_status_updates          /pm/reporting/status-updates
--     sim_status_updates           /simulator/practice-status-updates
--   Approvals on the move (PMO settings: WhatsApp / SMS switch, reminder days, allowance)
--     plat_pmo_approvals_on_the_move  /pmo/oversight/approvals-on-the-move   beside Field capture
--   Phone preview (Simulator only, M13)
--     sim_phone_preview            /simulator/phone-preview
-- Quick update is a button on Phone approvals (/…/phone-approvals/update): no menu item.
-- Idempotent. Run after v1720.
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
  ('plat_phone_approvals', 'Phone approvals',
   'Everything waiting for your decision, oldest first: approve or reject from your phone with a justification (v1370).',
   '/platform/phone-approvals', 'plat_xf_notif_prefs', 'check-square', 'home'),
  ('sim_phone_approvals', 'Phone approvals',
   'Practise deciding approvals from your phone: everything waiting for you, oldest first (v1370).',
   '/simulator/phone-approvals', 'sim_pm_xf_notif_prefs', 'check-square', 'home'),
  ('plat_approval_alerts', 'Approval alerts',
   'How you are told about approvals: phone notification, WhatsApp, SMS or email, your mobile number and consent (v1370).',
   '/platform/approval-alerts', 'plat_xf_notif_prefs', 'bell-ring', 'home'),
  ('sim_approval_alerts', 'Approval alerts',
   'Practise choosing how you are told about approvals; messages land in the phone preview (v1370).',
   '/simulator/approval-alerts', 'sim_pm_xf_notif_prefs', 'bell-ring', 'home'),
  ('plat_status_updates', 'Status updates',
   'Quick RAG status updates on the project, newest first; the latest starts the next highlight report (v1370).',
   '/pm/reporting/status-updates', 'plat_pm_s_highlight', 'activity', 'footer'),
  ('sim_status_updates', 'Status updates',
   'Quick RAG status updates on the practice project (v1370).',
   '/simulator/practice-status-updates', 'sim_pm_s_highlight', 'activity', 'footer'),
  ('plat_pmo_approvals_on_the_move', 'Approvals on the move',
   'WhatsApp / SMS for the organisation, reminder days and this month''s message allowance (v1370).',
   '/pmo/oversight/approvals-on-the-move', 'plat_pmo_field_capture', 'smartphone', 'risks_governance'),
  ('sim_phone_preview', 'Phone preview',
   'Every phone notification, WhatsApp, SMS and email the real system would send you — nothing leaves Nidus (v1370).',
   '/simulator/phone-preview', 'sim_pm_xf_notif_prefs', 'smartphone', 'home')
) AS v(menu_code, label, description, route_path, beside_code, icon, section_code)
WHERE NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.menu_code = v.menu_code);

UPDATE public.menu_items
   SET module_code = 'mobile_approvals', updated_at = NOW()
 WHERE menu_code IN ('plat_phone_approvals', 'sim_phone_approvals', 'plat_approval_alerts', 'sim_approval_alerts',
                     'plat_status_updates', 'sim_status_updates', 'plat_pmo_approvals_on_the_move', 'sim_phone_preview')
   AND module_code IS DISTINCT FROM 'mobile_approvals';

-- ── 2. Grants ────────────────────────────────────────────────────────────────
-- Phone approvals / Approval alerts: every system role of the app (approvers can hold any role, M14).
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT gen_random_uuid(), r.id, mi.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.roles r
  JOIN public.menu_items mi ON COALESCE(mi.is_deleted, FALSE) = FALSE
   AND (   (mi.menu_code IN ('plat_phone_approvals', 'plat_approval_alerts')
            AND r.role_name NOT LIKE 'sim\_%' AND r.role_name NOT LIKE 'simulator\_%')
        OR (mi.menu_code IN ('sim_phone_approvals', 'sim_approval_alerts', 'sim_phone_preview')
            AND (r.role_name LIKE 'sim\_%' OR r.role_name LIKE 'simulator\_%')))
 WHERE r.account_id IS NULL AND COALESCE(r.is_deleted, FALSE) = FALSE
ON CONFLICT (role_id, menu_item_id) DO UPDATE SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- Status updates: whoever can open Highlight Reports. PMO page: whoever can open Field capture.
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT DISTINCT ON (g.role_id, n.id) gen_random_uuid(), g.role_id, n.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.role_menu_items g
  JOIN public.menu_items src ON src.id = g.menu_item_id
  JOIN (VALUES ('plat_pm_s_highlight',    'plat_status_updates'),
               ('plat_rep_highlight',     'plat_status_updates'),
               ('sim_pm_s_highlight',     'sim_status_updates'),
               ('plat_pmo_field_capture', 'plat_pmo_approvals_on_the_move')
       ) AS m(source_code, new_code) ON m.source_code = src.menu_code
  JOIN public.menu_items n ON n.menu_code = m.new_code AND COALESCE(n.is_deleted, FALSE) = FALSE
 WHERE g.can_view = TRUE AND g.is_active = TRUE AND COALESCE(g.is_deleted, FALSE) = FALSE
 ORDER BY g.role_id, n.id
ON CONFLICT (role_id, menu_item_id) DO UPDATE
  SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT gen_random_uuid(), r.id, mi.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.roles r
  JOIN (VALUES ('plat_status_updates', 'project_manager'), ('plat_status_updates', 'pm_team_manager'),
               ('plat_status_updates', 'pm_team_member'), ('plat_status_updates', 'pmo_admin'),
               ('plat_status_updates', 'executive'), ('plat_status_updates', 'project_sponsor'),
               ('plat_pmo_approvals_on_the_move', 'pmo_admin'), ('plat_pmo_approvals_on_the_move', 'account_owner'),
               ('sim_status_updates', 'sim_project_manager'), ('sim_status_updates', 'sim_team_member'),
               ('sim_status_updates', 'sim_pmo_admin'), ('sim_status_updates', 'simulator_user')
       ) AS x(menu_code, role_key)
    ON r.role_name = x.role_key
  JOIN public.menu_items mi ON mi.menu_code = x.menu_code AND COALESCE(mi.is_deleted, FALSE) = FALSE
 WHERE r.account_id IS NULL AND COALESCE(r.is_deleted, FALSE) = FALSE
ON CONFLICT (role_id, menu_item_id) DO UPDATE SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- ── 3. Placements (rule 75) ──────────────────────────────────────────────────
-- Personal items in §1 Home for every placement key (Phone approvals first, then Approval alerts, Phone preview).
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order)
SELECT mi.id, p.placement_key, 'home', NULL, NULL,
       CASE WHEN mi.menu_code LIKE '%phone_approvals' THEN 85 WHEN mi.menu_code LIKE '%approval_alerts' THEN 91 ELSE 92 END
  FROM public.menu_items mi
  CROSS JOIN (VALUES ('pm'), ('team'), ('team_member'), ('programme'), ('portfolio'), ('pmo_oversight'),
                     ('executive'), ('sponsor'), ('board'), ('assurance'), ('qa'), ('change_authority'),
                     ('stakeholder'), ('viewer'), ('support')) AS p(placement_key)
 WHERE mi.menu_code IN ('plat_phone_approvals', 'sim_phone_approvals', 'plat_approval_alerts', 'sim_approval_alerts', 'sim_phone_preview')
   AND COALESCE(mi.is_deleted, FALSE) = FALSE
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- Status updates: wherever Highlight Reports is placed, one place after it.
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order)
SELECT n.id, p.placement_key, p.section_code, p.parent_menu_item_id, p.slot_key, p.sort_order + 1
  FROM public.menu_item_placements p
  JOIN public.menu_items src ON src.id = p.menu_item_id
  JOIN (VALUES ('plat_pm_s_highlight', 'plat_status_updates'), ('sim_pm_s_highlight', 'sim_status_updates')) AS m(source_code, new_code)
    ON m.source_code = src.menu_code
  JOIN public.menu_items n ON n.menu_code = m.new_code AND COALESCE(n.is_deleted, FALSE) = FALSE
 WHERE p.is_active
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- PMO page beside Field capture.
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order)
SELECT mi.id, p.placement_key, 'risks_governance', NULL, NULL, 44
  FROM public.menu_items mi
  CROSS JOIN (VALUES ('pmo_oversight'), ('portfolio')) AS p(placement_key)
 WHERE mi.menu_code = 'plat_pmo_approvals_on_the_move' AND COALESCE(mi.is_deleted, FALSE) = FALSE
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- ── 4. Check ─────────────────────────────────────────────────────────────────
SELECT mi.menu_code, mi.route_path, mi.module_code, mi.parent_menu_id IS NOT NULL AS has_parent,
       (SELECT COUNT(*) FROM public.role_menu_items g WHERE g.menu_item_id = mi.id AND g.is_active) AS grants,
       (SELECT COUNT(*) FROM public.menu_item_placements p WHERE p.menu_item_id = mi.id AND p.is_active) AS placements
  FROM public.menu_items mi
 WHERE mi.menu_code IN ('plat_phone_approvals', 'sim_phone_approvals', 'plat_approval_alerts', 'sim_approval_alerts',
                        'plat_status_updates', 'sim_status_updates', 'plat_pmo_approvals_on_the_move', 'sim_phone_preview')
 ORDER BY mi.menu_code;

DO $$ BEGIN RAISE NOTICE 'v1721_mobile_approvals_menus.sql completed'; END $$;
