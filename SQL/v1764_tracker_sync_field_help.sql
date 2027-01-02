-- =============================================================================
-- v1764 — v1375 Tracker sync — field help (rule 76)
--   Connections (Integrations & Security › Tracker sync), a project's tracker link and its status map.
--   Pages: packages/ui/src/trackerSync. Platform and Planner use the public.* keys; the Simulator's practice link
--   and status map alias them. Examples follow rule 77 (no real names, .example addresses). Idempotent.
--   Run after v1763.
-- =============================================================================

INSERT INTO public.field_help (help_key, title, purpose, examples, format_notes, extra_notes, module_code)
VALUES
  -- ── Connections ───────────────────────────────────────────────────────────
  ('public.tracker_connections.name', 'Connection name',
   'The name project managers see when they choose which tracker a project is linked to.',
   '- Delivery Jira
- Example Freight Ltd — Azure DevOps',
   NULL,
   'Each connection in the organisation needs its own name.', 'tracker_sync'),
  ('public.tracker_connections.provider', 'Tracker',
   'Which delivery tracker this connection reaches. Jira Cloud connects by signing in; Azure DevOps connects with a personal access token.',
   '- Jira Cloud for the product teams
- Azure DevOps for the platform team',
   NULL,
   'After adding a Jira Cloud connection, choose Sign in. After adding Azure DevOps, choose Enter token.', 'tracker_sync'),
  ('public.tracker_connections.site_url', 'Azure DevOps address',
   'The address of your Azure DevOps organisation, as it appears in the browser.',
   '- https://dev.azure.com/example-org',
   'Starts with https://dev.azure.com/ followed by the organisation name.',
   NULL, 'tracker_sync'),
  ('public.tracker_connections.pat_token', 'Personal access token',
   'A token created in Azure DevOps (User settings › Personal access tokens) that lets Nidus read and update work items.',
   '- A token with Work Items (Read & write) access for all projects the teams use',
   NULL,
   'The token is stored encrypted and never shown again. Give it Work Items (Read & write) access.', 'tracker_sync'),
  ('public.tracker_connections.pat_expires_on', 'Token expires on',
   'The expiry date you chose when creating the token. Nidus reminds admins before it runs out.',
   '- The date shown in Azure DevOps next to the token',
   'Date in your organisation''s date format ({example_date}).',
   'Admins are reminded 14 and 3 days before. Enter a new token before then to avoid a gap.', 'tracker_sync'),

  -- ── Project link ──────────────────────────────────────────────────────────
  ('public.tracker_project_links.connection_id', 'Connection',
   'Which of your organisation''s tracker connections this project uses.',
   '- Delivery Jira',
   NULL,
   'Connections are added by the account owner or a PMO admin on Integrations & Security › Tracker sync.', 'tracker_sync'),
  ('public.tracker_project_links.target_project_id', 'Tracker project',
   'The project in the tracker where this project''s tasks are created.',
   '- WEB — Website rebuild
- Payments platform',
   NULL,
   'If the project is missing, choose Refresh projects.', 'tracker_sync'),
  ('public.tracker_project_links.item_type', 'Item type',
   'The kind of item each sent task becomes in the tracker.',
   '- Task
- Story (Jira) or User Story (Azure DevOps)',
   NULL,
   'Sub-tasks cannot be used; choose a type that can stand on its own.', 'tracker_sync'),
  ('public.tracker_project_links.area_path', 'Area path',
   'Azure DevOps only: the area new work items are filed under, so they appear on the right team''s board.',
   '- Payments platform\Checkout team',
   NULL,
   'Leave it at the project''s default if you are not sure.', 'tracker_sync'),
  ('public.tracker_project_links.half_step_on', 'Show In progress as 50 %',
   'When ticked, an item in an In progress status shows 50 % complete on its task. Untick it to keep 0 % until the item is done.',
   '- Ticked for most teams
- Unticked if In progress often lasts a long time',
   NULL,
   'Azure DevOps items with Completed and Remaining Work use those hours instead.', 'tracker_sync'),

  -- ── Status map ────────────────────────────────────────────────────────────
  ('public.tracker_status_map.nidus_status_id', 'Nidus status',
   'The status a linked task gets when its tracker item moves to this tracker status.',
   '- In Review → In progress
- Closed → Completed',
   NULL,
   'New statuses found in the tracker start on the Nidus status for their group (To do, In progress or Done).', 'tracker_sync')
ON CONFLICT (help_key, form_key, locale) DO UPDATE SET
  title = EXCLUDED.title, purpose = EXCLUDED.purpose, examples = EXCLUDED.examples, format_notes = EXCLUDED.format_notes,
  extra_notes = EXCLUDED.extra_notes, module_code = EXCLUDED.module_code, is_active = TRUE, updated_at = NOW();

-- The Simulator's practice link and status map read the Platform rows.
INSERT INTO public.field_help_aliases (alias_key, help_key)
SELECT replace(help_key, 'public.', 'sim.'), help_key FROM public.field_help
 WHERE help_key LIKE 'public.tracker_project_links.%' OR help_key LIKE 'public.tracker_status_map.%'
ON CONFLICT (alias_key) DO UPDATE SET help_key = EXCLUDED.help_key;

SELECT count(*) AS help_rows FROM public.field_help WHERE module_code = 'tracker_sync';
SELECT count(*) AS aliases FROM public.field_help_aliases WHERE help_key LIKE 'public.tracker_%';

DO $$ BEGIN RAISE NOTICE 'v1764_tracker_sync_field_help.sql completed'; END $$;
