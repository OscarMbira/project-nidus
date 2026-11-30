-- =====================================================================================
-- v1666 — Tenant isolation, stage 6 preview (READ-ONLY): who is PMO admin of an organisation only because
--         they are an admin SOMEWHERE (v1362 plan; found 2026-11-30 while fixing user_roles writes)
-- =====================================================================================
-- public.auth_user_pmo_admin_account_ids() = every organisation the reader belongs to, when
-- public.is_user_pmo_admin(auth.uid()) is true — and that is true for an admin role held anywhere (organisation-
-- level role rows carry no organisation). So a PMO admin of one organisation who is a member (or Team Member) of
-- another is treated as PMO admin of both. Every rule that uses the "PMO admin of the organisation" helpers
-- inherits this.
--
-- This file changes NOTHING. It lists each (person, organisation) pair the helper treats as "PMO admin" today and
-- says whether there is direct evidence of that for THIS organisation:
--   owner              the person owns the organisation
--   invited as admin   an accepted organisation invitation to this organisation with an admin role
--   project admin      an admin role on one of this organisation's projects
--   granted here       an organisation-level admin role assigned by the owner / an evidenced admin of this
--                      organisation (or self-assigned while owning it)
-- Rows with evidence = 'NONE' would lose PMO-admin rights here under a stricter helper — review them before any
-- change. Export → Download CSV as CSV Files/pmo_admin_anywhere_preview.csv
-- =====================================================================================

SET statement_timeout = '60s';

WITH admin_names(n) AS (VALUES ('pmo_admin'), ('org_admin'), ('system_admin'), ('super_admin')),
role_norm AS (
  SELECT r.id, lower(regexp_replace(regexp_replace(trim(coalesce(r.role_name, '')), '[[:space:]]+', '_', 'g'), '-', '_', 'g')) AS n
  FROM public.roles r
  WHERE COALESCE(r.is_deleted, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = TRUE
),
admin_roles AS (SELECT id FROM role_norm WHERE n IN (SELECT n FROM admin_names)),
admins_anywhere AS (  -- = is_user_pmo_admin()
  SELECT DISTINCT ur.user_id FROM public.user_roles ur
  WHERE ur.role_id IN (SELECT id FROM admin_roles) AND ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE
),
membership AS (       -- = auth_user_account_ids(), per person
  SELECT a.owner_user_id AS user_id, a.id AS account_id, 'owner' AS how FROM public.accounts a
  WHERE COALESCE(a.is_deleted, FALSE) = FALSE AND a.owner_user_id IS NOT NULL
  UNION
  SELECT x, oi.organisation_id, 'invitation' FROM public.organisation_invitations oi
  CROSS JOIN LATERAL (VALUES (oi.accepted_by_user_id), (oi.invited_user_id)) v(x)
  WHERE oi.invitation_status = 'accepted' AND COALESCE(oi.is_deleted, FALSE) = FALSE AND x IS NOT NULL
  UNION
  SELECT ur.user_id, p.account_id, 'project role' FROM public.user_roles ur JOIN public.projects p ON p.id = ur.project_id
  WHERE ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE AND COALESCE(p.is_deleted, FALSE) = FALSE AND p.account_id IS NOT NULL
  UNION
  SELECT pm.user_id, p.account_id, 'project member' FROM public.project_memberships pm JOIN public.projects p ON p.id = pm.project_id
  WHERE pm.is_active = TRUE AND COALESCE(p.is_deleted, FALSE) = FALSE AND p.account_id IS NOT NULL
),
treated_as_admin AS (
  SELECT m.user_id, m.account_id, string_agg(DISTINCT m.how, ', ') AS member_via
  FROM membership m WHERE m.user_id IN (SELECT user_id FROM admins_anywhere)
  GROUP BY m.user_id, m.account_id
),
ev_owner AS (SELECT owner_user_id AS user_id, id AS account_id FROM public.accounts WHERE COALESCE(is_deleted, FALSE) = FALSE),
ev_invite AS (
  SELECT x AS user_id, oi.organisation_id AS account_id FROM public.organisation_invitations oi
  CROSS JOIN LATERAL (VALUES (oi.accepted_by_user_id), (oi.invited_user_id)) v(x)
  WHERE oi.invitation_status = 'accepted' AND COALESCE(oi.is_deleted, FALSE) = FALSE AND x IS NOT NULL
    AND oi.role_id IN (SELECT id FROM admin_roles)
),
ev_project AS (
  SELECT ur.user_id, p.account_id FROM public.user_roles ur JOIN public.projects p ON p.id = ur.project_id
  WHERE ur.role_id IN (SELECT id FROM admin_roles) AND ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE
),
evidenced AS (SELECT * FROM ev_owner UNION SELECT * FROM ev_invite UNION SELECT * FROM ev_project),
ev_granted AS (  -- organisation-level admin role assigned by the owner / an evidenced admin of that organisation
  SELECT ur.user_id, e.account_id FROM public.user_roles ur
  JOIN evidenced e ON e.user_id = ur.assigned_by
  WHERE ur.project_id IS NULL AND ur.role_id IN (SELECT id FROM admin_roles)
    AND ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE
)
, report AS (
SELECT acc.account_name AS organisation,
       u.email AS person,
       t.member_via,
       concat_ws(', ',
         CASE WHEN EXISTS (SELECT 1 FROM ev_owner e WHERE e.user_id = t.user_id AND e.account_id = t.account_id) THEN 'owner' END,
         CASE WHEN EXISTS (SELECT 1 FROM ev_invite e WHERE e.user_id = t.user_id AND e.account_id = t.account_id) THEN 'invited as admin' END,
         CASE WHEN EXISTS (SELECT 1 FROM ev_project e WHERE e.user_id = t.user_id AND e.account_id = t.account_id) THEN 'project admin' END,
         CASE WHEN EXISTS (SELECT 1 FROM ev_granted e WHERE e.user_id = t.user_id AND e.account_id = t.account_id) THEN 'granted here' END
       ) AS evidence_raw,
       (SELECT string_agg(DISTINCT a2.account_name, '; ') FROM evidenced e2 JOIN public.accounts a2 ON a2.id = e2.account_id
         WHERE e2.user_id = t.user_id) AS admin_evidence_elsewhere
FROM treated_as_admin t
JOIN public.accounts acc ON acc.id = t.account_id
LEFT JOIN public.users u ON u.id = t.user_id
)
SELECT organisation, person, member_via, coalesce(nullif(evidence_raw, ''), 'NONE') AS evidence, admin_evidence_elsewhere
FROM report
ORDER BY (coalesce(nullif(evidence_raw, ''), 'NONE') = 'NONE') DESC, organisation, person;
