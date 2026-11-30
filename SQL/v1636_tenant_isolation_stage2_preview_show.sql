-- =====================================================================================
-- v1636 — Tenant isolation, stage 2 preview, part 2 of 2: proposed text (v1362 plan, stage 2)
-- =====================================================================================
-- Run after v1635. Changes NO access rule: it only fills in the proposed text in the staging table
-- public.rls_rewrite_preview (stage 'stage2-inline') and shows every staged rule.
--
--   action = 'rewrite'                 every inline admin check in the rule gets the organisation scope
--            'rewrite (partly)'        some checks scoped; others in the rule were not safe to change
--            'manual: …'               left for individual review
--
-- Export → Download CSV; save as CSV Files/stage2_inline_role_preview.csv
-- =====================================================================================

-- Safety: stop after 60 s rather than run on in the background if the database is busy.
SET statement_timeout = '60s';

UPDATE public.rls_rewrite_preview
SET new_using = public.rls_scope_inline_admin_checks(old_using, scoped),
    new_check = public.rls_scope_inline_admin_checks(old_check, scoped)
WHERE stage = 'stage2-inline';

UPDATE public.rls_rewrite_preview
SET action = CASE
    WHEN scoped IS NULL THEN 'manual: no project / organisation column'
    WHEN new_using IS NOT DISTINCT FROM old_using AND new_check IS NOT DISTINCT FROM old_check THEN 'manual: check not safe to rewrite'
    WHEN (coalesce(new_using, '') || coalesce(new_check, '')) ~* 'role_name.*(pmo_admin|pmo admin|system admin|system_admin|org_admin|super_admin)' THEN 'rewrite (partly)'
    ELSE 'rewrite'
  END
WHERE stage = 'stage2-inline';

SELECT action,
       schemaname || '.' || tablename AS table_name,
       policyname,
       cmd,
       left(regexp_replace(coalesce(old_using, ''), '\s+', ' ', 'g'), 600) AS current_using,
       left(regexp_replace(coalesce(new_using, ''), '\s+', ' ', 'g'), 600) AS proposed_using,
       left(regexp_replace(coalesce(old_check, ''), '\s+', ' ', 'g'), 400) AS current_check,
       left(regexp_replace(coalesce(new_check, ''), '\s+', ' ', 'g'), 400) AS proposed_check
FROM public.rls_rewrite_preview
WHERE stage = 'stage2-inline'
ORDER BY action, table_name, policyname;
