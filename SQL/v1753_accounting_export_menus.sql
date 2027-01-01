-- =============================================================================
-- v1753 — v1374 Accounting export — menus, grants and placements (rules 70 / 75; plan §4, A14)
-- Both rows carry module_code = 'accounting_export': hidden until the module is on (v1363 Step 0).
--
--   Accounting (Money & Resources, after Revenue and margin)
--     plat_fin_accounting   /platform/billing/accounting    tabs: Records · Files · Connections · Mapping · Settings
--     sim_fin_accounting    /simulator/billing/accounting   tabs: Records · Files · Practice ledger · Mapping
-- A project's ledger and tracking code sit on its billing settings page; ledger status on the invoice page; the
-- ledger contact on the client page; From-ledger costs on the Actual costs page — no extra menu items.
-- Idempotent. Run after v1752.
-- =============================================================================

-- ── 1. Catalogue rows ────────────────────────────────────────────────────────
INSERT INTO public.menu_items (id, menu_code, menu_label, menu_description, route_path, menu_level, sort_order, methodology,
                               menu_icon, is_active, is_visible, default_section_code, created_at, updated_at)
SELECT gen_random_uuid(), v.code, v.label, v.description, v.route, 3, 85, 'universal', 'book-open', TRUE, TRUE, 'money_resources', NOW(), NOW()
FROM (VALUES
  ('plat_fin_accounting', 'Accounting',
   'Send issued invoices and credit notes to Xero or Sage, read payments and actual costs back, or download an accounting file for any other ledger (v1374).',
   '/platform/billing/accounting'),
  ('sim_fin_accounting', 'Accounting',
   'Practise sending invoices to a practice ledger, recording payments and reading actual costs back, and download an accounting file (v1374).',
   '/simulator/billing/accounting')
) AS v(code, label, description, route)
WHERE NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.menu_code = v.code);

UPDATE public.menu_items
   SET module_code = 'accounting_export', updated_at = NOW()
 WHERE menu_code IN ('plat_fin_accounting', 'sim_fin_accounting')
   AND module_code IS DISTINCT FROM 'accounting_export';

-- ── 2. Grants (A6b: PMO admin and Finance / Billing; all five Simulator roles — plan decision 2) ──
INSERT INTO public.role_menu_items (id, role_id, menu_item_id, can_view, can_use, is_active, created_at, updated_at)
SELECT gen_random_uuid(), r.id, mi.id, TRUE, TRUE, TRUE, NOW(), NOW()
  FROM public.roles r
  JOIN (VALUES ('plat_fin_accounting', 'finance_billing'), ('plat_fin_accounting', 'finance'),
               ('plat_fin_accounting', 'pmo_admin'), ('plat_fin_accounting', 'account_owner'),
               ('sim_fin_accounting', 'sim_project_manager'), ('sim_fin_accounting', 'sim_team_member'),
               ('sim_fin_accounting', 'sim_pmo_admin'), ('sim_fin_accounting', 'simulator_user'),
               ('sim_fin_accounting', 'simulator_admin')
       ) AS x(menu_code, role_key)
    ON r.role_name = x.role_key
  JOIN public.menu_items mi ON mi.menu_code = x.menu_code AND COALESCE(mi.is_deleted, FALSE) = FALSE
 WHERE r.account_id IS NULL AND COALESCE(r.is_deleted, FALSE) = FALSE
ON CONFLICT (role_id, menu_item_id) DO UPDATE SET can_view = TRUE, can_use = TRUE, is_active = TRUE, updated_at = NOW();

-- ── 3. Placements (rule 75): Money & Resources, as the other finance pages (v1577) ──
INSERT INTO public.menu_item_placements (menu_item_id, placement_key, section_code, sort_order)
SELECT mi.id, v.placement_key, 'money_resources', 85
  FROM public.menu_items mi
 CROSS JOIN (VALUES ('pm'), ('pmo_oversight'), ('programme'), ('portfolio')) AS v(placement_key)
 WHERE mi.menu_code IN ('plat_fin_accounting', 'sim_fin_accounting') AND COALESCE(mi.is_deleted, FALSE) = FALSE
ON CONFLICT (menu_item_id, placement_key) DO UPDATE
  SET section_code = EXCLUDED.section_code, sort_order = EXCLUDED.sort_order, is_active = TRUE, updated_at = NOW();

-- ── 4. Check ─────────────────────────────────────────────────────────────────
SELECT mi.menu_code, mi.route_path, mi.module_code, mi.default_section_code,
       (SELECT COUNT(*) FROM public.role_menu_items g WHERE g.menu_item_id = mi.id AND g.is_active) AS grants,
       (SELECT COUNT(*) FROM public.menu_item_placements p WHERE p.menu_item_id = mi.id AND p.is_active) AS placements
  FROM public.menu_items mi
 WHERE mi.menu_code IN ('plat_fin_accounting', 'sim_fin_accounting')
 ORDER BY mi.menu_code;

DO $$ BEGIN RAISE NOTICE 'v1753_accounting_export_menus.sql completed'; END $$;
