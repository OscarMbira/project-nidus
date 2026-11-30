-- =====================================================================================
-- v1642 — Tenant isolation, stage 2: result of v1641 (READ-ONLY)
-- =====================================================================================
-- Shows how many staged rules v1641 applied per kind, how many are still waiting, and every refused rule
-- with its reason. Nothing is changed. If any are refused for a lock timeout, run v1641 again — it only
-- picks up what is left.
-- =====================================================================================

SELECT CASE
         WHEN action LIKE 'applied:%' THEN 'applied'
         WHEN action LIKE 'failed:%'  THEN 'refused'
         WHEN action LIKE 'rewrite%'  THEN 'not yet applied'
         ELSE 'left for later (manual)'
       END AS result,
       CASE WHEN action LIKE 'failed:%' THEN schemaname || '.' || tablename || ' · ' || policyname || ' — ' || action
            ELSE regexp_replace(action, '^applied: ', '') END AS detail,
       count(*) AS n
FROM public.rls_rewrite_preview
WHERE stage = 'stage2-inline'
GROUP BY 1, 2
ORDER BY 1, 2;
