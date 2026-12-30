-- =============================================================================
-- v1701 — v1367 Lessons to Risks — menus, grants and placements (rules 70 / 75; plan §4)
-- Every row carries module_code = 'lessons_to_risks': hidden until the module is on (Step 0).
--
--   The suggestions panel sits inside the existing risk registers: no menu item.
--   Lesson Reuse (PMO page, with a Settings tab)
--     plat_pmo_lesson_reuse  /pmo/oversight/lesson-reuse            beside Lessons Log (plat_oversight_lessons)
--     sim_pmo_lesson_reuse   /simulator/pmo/oversight/lesson-reuse  beside Practice Lessons (sim_pmo_lessons)
--     Same parent and the same role grants as the Lessons Log item it sits beside; portfolio managers too
--     (Platform), plus the portfolio placement (§6 Risks, Changes & Governance).
--
-- Also repairs module 1 (v1692): its PMO "Early Warning Overview" items were hung under PMO category codes
-- that do not exist in the live menu, so they had no parent, and the Simulator one had no grants at all.
-- They now sit beside the Lessons Log items with the same grants (only when still without a parent).
-- Idempotent. Run after v1700.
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
       'universal', 'recycle', TRUE, TRUE, 'risks_governance', NOW(), NOW()
FROM (VALUES
  ('plat_pmo_lesson_reuse', 'Lesson Reuse',
   'How often each lesson became a risk on another project, how often it was dismissed and why, and which lessons are worth promoting (v1367).',
   '/pmo/oversight/lesson-reuse', 'plat_oversight_lessons'),
  ('sim_pmo_lesson_reuse', 'Lesson Reuse',
   'How often your practice lessons and the example lessons became risks on your practice projects (v1367).',
   '/simulator/pmo/oversight/lesson-reuse', 'sim_pmo_lessons')
) AS v(menu_code, label, description, route_path, beside_code)
WHERE NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.menu_code = v.menu_code);

UPDATE public.menu_items
   SET module_code = 'lessons_to_risks', updated_at = NOW()
 WHERE menu_code IN ('plat_pmo_lesson_reuse', 'sim_pmo_lesson_reuse')
   AND module_code IS DISTINCT FROM 'lessons_to_risks';

-- ── 2. Module 1 repair: Early Warning Overview beside the Lessons Log items ──
UPDATE public.menu_items n
   SET parent_menu_id = s.parent_menu_id, menu_level = s.menu_level, updated_at = NOW()
  FROM public.menu_items s
 WHERE (n.menu_code, s.menu_code) IN (('plat_pmo_early_warning', 'plat_oversight_lessons'),
                                      ('sim_pmo_early_warning', 'sim_pmo_lessons'))
   AND n.parent_menu_id IS NULL
   AND s.parent_menu_id IS NOT NULL
   AND COALESCE(s.is_deleted, FALSE) = FALSE;

-- ── 3. Grants: the roles that can open the Lessons Log item beside each page ─
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT DISTINCT ON (g.role_id, n.id) gen_random_uuid(), g.role_id, n.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.role_menu_items g
  JOIN public.menu_items src ON src.id = g.menu_item_id
  JOIN (VALUES ('plat_oversight_lessons', 'plat_pmo_lesson_reuse'),
               ('sim_pmo_lessons',        'sim_pmo_lesson_reuse'),
               ('sim_pmo_lessons',        'sim_pmo_early_warning')
       ) AS m(source_code, new_code) ON m.source_code = src.menu_code
  JOIN public.menu_items n ON n.menu_code = m.new_code AND COALESCE(n.is_deleted, FALSE) = FALSE
 WHERE g.can_view = TRUE AND g.is_active = TRUE AND COALESCE(g.is_deleted, FALSE) = FALSE
 ORDER BY g.role_id, n.id
ON CONFLICT (role_id, menu_item_id) DO UPDATE
  SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- Platform: PMO admin, account owner and portfolio manager (the server function allows these).
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT gen_random_uuid(), r.id, mi.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.roles r
  JOIN public.menu_items mi ON mi.menu_code = 'plat_pmo_lesson_reuse' AND COALESCE(mi.is_deleted, FALSE) = FALSE
 WHERE r.account_id IS NULL AND COALESCE(r.is_deleted, FALSE) = FALSE
   AND lower(regexp_replace(trim(COALESCE(r.role_name, '')), '[[:space:]-]+', '_', 'g')) IN ('pmo_admin', 'account_owner', 'portfolio_manager')
ON CONFLICT (role_id, menu_item_id) DO UPDATE SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- ── 4. Placements (rule 75): the portfolio layout's §6 Risks, Changes & Governance ──
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, parent_menu_item_id, slot_key, sort_order)
SELECT mi.id, 'portfolio', 'risks_governance', NULL, NULL, 41
  FROM public.menu_items mi
 WHERE mi.menu_code = 'plat_pmo_lesson_reuse' AND COALESCE(mi.is_deleted, FALSE) = FALSE
ON CONFLICT (menu_item_id, placement_key) DO NOTHING;

-- ── 5. Check ─────────────────────────────────────────────────────────────────
SELECT mi.menu_code, mi.route_path, mi.module_code, mi.parent_menu_id IS NOT NULL AS has_parent,
       (SELECT COUNT(*) FROM public.role_menu_items g WHERE g.menu_item_id = mi.id AND g.is_active) AS grants,
       (SELECT COUNT(*) FROM public.menu_item_placements p WHERE p.menu_item_id = mi.id AND p.is_active) AS placements
  FROM public.menu_items mi
 WHERE mi.menu_code IN ('plat_pmo_lesson_reuse', 'sim_pmo_lesson_reuse', 'plat_pmo_early_warning', 'sim_pmo_early_warning')
 ORDER BY mi.menu_code;

DO $$ BEGIN RAISE NOTICE 'v1701_lessons_to_risks_menus.sql completed'; END $$;
