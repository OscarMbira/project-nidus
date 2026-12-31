-- =============================================================================
-- v1734 — v1371 Client and donor portal: Simulator page address (gate PE-01 fix)
-- Plan: projectplan/v1371_client_donor_portal_evidence_plan.md (§7 gate run, G5)
--
-- Every /simulator/pm/... page sits behind the PM role-scope check, so a learner who also holds a PMO role in their
-- own workspace was sent to the Dashboard, and the Simulator had a route for the portal list only (Create, View and
-- Evidence went nowhere). The practice Client Portal now lives at /simulator/practice-client-portal (all its pages
-- have routes, like practice status updates); the old address redirects there.
-- Idempotent. Run after v1728 / v1731.
-- =============================================================================

UPDATE public.menu_items
   SET route_path = '/simulator/practice-client-portal', updated_at = NOW()
 WHERE menu_code = 'sim_client_portal'
   AND route_path IS DISTINCT FROM '/simulator/practice-client-portal';

-- Check: one row, the new address.
SELECT menu_code, route_path, is_active, module_code FROM public.menu_items WHERE menu_code = 'sim_client_portal';
