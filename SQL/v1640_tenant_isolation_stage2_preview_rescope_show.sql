-- =====================================================================================
-- v1640 — Tenant isolation, stage 2 preview, part 4b: personal tables, proposed text, listing
--         (v1362 plan, stage 2)
-- =====================================================================================
-- Run after v1639 (part 4a). Changes NO access rule: fills in the scope for personal tables (through a
-- user_id-type column only), recomputes the proposed text and action of every staged rule, and lists them.
-- No function is created here, so the API does not reload its schema cache.
--
-- Export → Download CSV; save as CSV Files/stage2_preview_final.csv
-- =====================================================================================

SET statement_timeout = '60s';

-- 4. Person: personal tables, through a user_id-type column only
WITH targets AS (
  SELECT r.id, r.schemaname, r.tablename, format('%I.%I', r.schemaname, r.tablename)::regclass AS rel
  FROM public.rls_rewrite_preview r
  WHERE r.stage = 'stage2-inline' AND r.scoped IS NULL
    AND r.schemaname = 'public'
    AND r.tablename IN ('mfa_backup_codes', 'mfa_devices', 'mfa_verification_logs', 'user_menu_preferences',
                        'user_preferences', 'user_tour_completions', 'help_article_views', 'survey_responses',
                        'feature_request_votes', 'session_logs', 'data_access_logs', 'audit_trails', 'audit_events',
                        'gdpr_export_registry')
),
person AS (
  SELECT DISTINCT ON (t.id) t.id,
         CASE WHEN pn.nspname = 'auth'
              THEN format('(%I.%I.%I IN (SELECT public.auth_user_pmo_admin_colleague_auth_ids()))', t.schemaname, t.tablename, ca.attname)
              ELSE format('(%I.%I.%I IN (SELECT public.auth_user_pmo_admin_colleague_ids()))', t.schemaname, t.tablename, ca.attname)
         END AS scoped
  FROM targets t
  JOIN pg_constraint con ON con.conrelid = t.rel AND con.contype = 'f' AND array_length(con.conkey, 1) = 1
  JOIN pg_attribute ca ON ca.attrelid = con.conrelid AND ca.attnum = con.conkey[1]
  JOIN pg_class pc ON pc.oid = con.confrelid AND pc.relname = 'users'
  JOIN pg_namespace pn ON pn.oid = pc.relnamespace AND pn.nspname IN ('public', 'auth')
  WHERE ca.attname IN ('user_id', 'owner_user_id', 'admin_user_id', 'requested_by_user_id', 'actor_user_id')
  ORDER BY t.id, (ca.attname = 'user_id') DESC
)
UPDATE public.rls_rewrite_preview r
SET scoped = p.scoped
FROM person p
WHERE r.id = p.id;

-- Recompute proposed text and action.
UPDATE public.rls_rewrite_preview
SET new_using = public.rls_scope_inline_admin_checks(old_using, scoped),
    new_check = public.rls_scope_inline_admin_checks(old_check, scoped)
WHERE stage = 'stage2-inline';

UPDATE public.rls_rewrite_preview
SET action = CASE
    WHEN scoped IS NULL THEN 'manual: no project / organisation link'
    WHEN new_using IS NOT DISTINCT FROM old_using AND new_check IS NOT DISTINCT FROM old_check THEN 'manual: check not safe to rewrite'
    WHEN (coalesce(new_using, '') || coalesce(new_check, '')) ~* 'role_name.*(pmo_admin|pmo admin|system admin|system_admin|org_admin|super_admin)' THEN 'rewrite (partly)'
    WHEN scoped = 'false' THEN 'rewrite: Admin app only'
    WHEN scoped LIKE 'EXISTS (SELECT 1 FROM % y JOIN %' THEN 'rewrite: via grandparent'
    WHEN scoped LIKE 'EXISTS (SELECT 1 FROM %' THEN 'rewrite: via parent'
    WHEN scoped LIKE '%colleague%' THEN 'rewrite: via person'
    ELSE 'rewrite'
  END
WHERE stage = 'stage2-inline';

SELECT action,
       schemaname || '.' || tablename AS table_name,
       policyname,
       cmd,
       scoped,
       left(regexp_replace(coalesce(old_using, ''), '\s+', ' ', 'g'), 500) AS current_using,
       left(regexp_replace(coalesce(new_using, ''), '\s+', ' ', 'g'), 500) AS proposed_using,
       left(regexp_replace(coalesce(old_check, ''), '\s+', ' ', 'g'), 300) AS current_check,
       left(regexp_replace(coalesce(new_check, ''), '\s+', ' ', 'g'), 300) AS proposed_check
FROM public.rls_rewrite_preview
WHERE stage = 'stage2-inline'
ORDER BY action, table_name, policyname;
