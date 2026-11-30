-- =====================================================================================
-- v1626 — Unified approvals / governance actions views: apply the reader's own access rules
--         (v1360 finding F28, security)
-- =====================================================================================
-- Problem: public.unified_approvals_v (v964a), public.unified_governance_actions_v (v966z),
-- sim.unified_approvals_v (v964b) and sim.unified_governance_actions_v (v966aa) were created without
-- security_invoker, so they run with their owner's rights and skip the RLS of the tables they read.
-- Every signed-in user could read every organisation's approvals and governance actions:
-- a learner who belongs to no Platform organisation read 31 Platform approvals, 4 Platform governance
-- actions and 5 Simulator approvals, all from other organisations (probe 2026-11-30).
--
-- Fix (owner decision 2026-11-30: own organisation only): security_invoker = true, so each view reads
-- with the signed-in user's rights and the source tables' own rules decide what they see — the same
-- setting the newer views use (v1274, v1569). The view definitions are unchanged. Only narrows access.
--
-- Safe to re-run.
-- =====================================================================================

ALTER VIEW public.unified_approvals_v SET (security_invoker = true);
ALTER VIEW public.unified_governance_actions_v SET (security_invoker = true);
ALTER VIEW sim.unified_approvals_v SET (security_invoker = true);
ALTER VIEW sim.unified_governance_actions_v SET (security_invoker = true);

-- Check 1 (read-only): the four views now use the reader's rights.
SELECT n.nspname || '.' || c.relname AS view_name,
       coalesce(c.reloptions::text, '') LIKE '%security_invoker=true%' AS reader_rights
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind = 'v'
  AND (n.nspname, c.relname) IN (('public', 'unified_approvals_v'), ('public', 'unified_governance_actions_v'),
                                 ('sim', 'unified_approvals_v'), ('sim', 'unified_governance_actions_v'))
ORDER BY 1;

-- Check 2 (read-only, for follow-up): every other view signed-in users can read that still runs with its
-- owner's rights (may skip the source tables' RLS).
SELECT n.nspname || '.' || c.relname AS view_name
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind = 'v'
  AND n.nspname IN ('public', 'sim')
  AND coalesce(c.reloptions::text, '') NOT LIKE '%security_invoker=true%'
  AND has_table_privilege('authenticated', c.oid, 'SELECT')
ORDER BY 1;
