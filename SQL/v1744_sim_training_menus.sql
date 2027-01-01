-- =============================================================================
-- v1744 — v1373 Simulator for training buyers — menu, grants and placements (rules 70 / 75; plan §4)
-- The row carries module_code = 'sim_training_buyers': hidden until the module is on (v1684 Step 0).
--
--   Training team (Simulator, beside Certificates; consolidated menu: Home section)
--     sim_training_team        /simulator/practice-training-team
-- Granted to every Simulator role (plan §5 decision 1): people without a team see "Buy team seats".
-- Cohort, assignment, learner, buy, bulk invite, instructor and My training pages are routed pages; the public
-- /verify/:number page has no menu item.
-- Idempotent. Run after v1743.
-- =============================================================================

-- ── 1. Catalogue row ─────────────────────────────────────────────────────────
INSERT INTO public.menu_items (
  id, menu_code, menu_label, menu_description, route_path, parent_menu_id, menu_level,
  sort_order, methodology, menu_icon, is_active, is_visible, default_section_code, created_at, updated_at
)
SELECT gen_random_uuid(), 'sim_training_team', 'Training team',
       'Run a training team: instructors, cohorts, assignments with due dates, learners'' results by competency and certificates; or buy team seats (v1373).',
       '/simulator/practice-training-team',
       (SELECT p.parent_menu_id FROM public.menu_items p WHERE p.menu_code = 'sim_learner_certs' AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1),
       COALESCE((SELECT p.menu_level FROM public.menu_items p WHERE p.menu_code = 'sim_learner_certs' AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1), 2),
       COALESCE((SELECT p.sort_order FROM public.menu_items p WHERE p.menu_code = 'sim_learner_certs' AND COALESCE(p.is_deleted, FALSE) = FALSE LIMIT 1), 40) + 1,
       'universal', 'graduation-cap', TRUE, TRUE, 'home', NOW(), NOW()
WHERE NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.menu_code = 'sim_training_team');

UPDATE public.menu_items
   SET module_code = 'sim_training_buyers', updated_at = NOW()
 WHERE menu_code = 'sim_training_team' AND module_code IS DISTINCT FROM 'sim_training_buyers';

-- ── 2. Grants: whoever can open Certificates, plus the five Simulator roles by name ──
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT DISTINCT ON (g.role_id, n.id) gen_random_uuid(), g.role_id, n.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.role_menu_items g
  JOIN public.menu_items src ON src.id = g.menu_item_id AND src.menu_code IN ('sim_learner_certs', 'sim_pm_xf_certificates', 'sim_tm_certificates')
  JOIN public.menu_items n ON n.menu_code = 'sim_training_team' AND COALESCE(n.is_deleted, FALSE) = FALSE
 WHERE g.can_view = TRUE AND g.is_active = TRUE AND COALESCE(g.is_deleted, FALSE) = FALSE
 ORDER BY g.role_id, n.id
ON CONFLICT (role_id, menu_item_id) DO UPDATE
  SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT gen_random_uuid(), r.id, mi.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.roles r
  JOIN public.menu_items mi ON mi.menu_code = 'sim_training_team' AND COALESCE(mi.is_deleted, FALSE) = FALSE
 WHERE r.account_id IS NULL AND COALESCE(r.is_deleted, FALSE) = FALSE
   AND r.role_name IN ('sim_project_manager', 'sim_team_member', 'sim_pmo_admin', 'simulator_user', 'simulator_admin')
ON CONFLICT (role_id, menu_item_id) DO UPDATE SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- ── 3. Placements (rule 75): Home section, for every placement key the Simulator's Donor Reports uses ──
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order)
SELECT n.id, k.placement_key, 'home', NULL, NULL, 90
  FROM public.menu_items n
  CROSS JOIN (SELECT DISTINCT p.placement_key FROM public.menu_item_placements p
                JOIN public.menu_items src ON src.id = p.menu_item_id AND src.menu_code = 'sim_donor_reports'
               WHERE p.is_active
              UNION SELECT 'pm' UNION SELECT 'team') k
 WHERE n.menu_code = 'sim_training_team' AND COALESCE(n.is_deleted, FALSE) = FALSE
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- ── 3b. Retire old paths (T12) ──────────────────────────────────────────────
-- The old Certificate Administration page (/simulator/admin/certificates) wrote columns that do not exist and its
-- direct writes are blocked since v1741; its route now redirects to the Training team page. Hide its menu row.
UPDATE public.menu_items SET is_visible = FALSE, updated_at = NOW()
 WHERE menu_code = 'sim_sys_cert_admin' AND is_visible IS DISTINCT FROM FALSE;

-- Seats are invited only through sim.tb_invite / sim.tb_invite_bulk (seat limit, team active, names, cohorts,
-- e-mail through the job queue). The old invite RPC (v742) skipped those checks: take it away from clients.
DO $do$
BEGIN
  IF to_regprocedure('sim.invite_team_seat(uuid, text, uuid)') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION sim.invite_team_seat(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
  END IF;
  IF to_regprocedure('public.invite_team_seat(uuid, text, uuid)') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.invite_team_seat(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
  END IF;
END
$do$;

-- ── 4. Check ─────────────────────────────────────────────────────────────────
SELECT mi.menu_code, mi.route_path, mi.module_code, mi.default_section_code,
       (SELECT COUNT(*) FROM public.role_menu_items g WHERE g.menu_item_id = mi.id AND g.is_active) AS grants,
       (SELECT COUNT(*) FROM public.menu_item_placements p WHERE p.menu_item_id = mi.id AND p.is_active) AS placements
  FROM public.menu_items mi
 WHERE mi.menu_code = 'sim_training_team';

DO $$ BEGIN RAISE NOTICE 'v1744_sim_training_menus.sql completed'; END $$;
