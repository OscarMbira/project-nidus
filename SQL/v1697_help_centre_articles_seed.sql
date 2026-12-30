-- =============================================================================
-- v1697 — v1366 Help centre article seed (companion to v1696)
-- Customer articles for Platform, Simulator and Planner. Idempotent on slug.
-- Rule 77 examples. Run after v1696. Then run v1698 tests.
-- =============================================================================

INSERT INTO public.help_categories (category_name, description, slug, icon, color, sort_order)
VALUES ('Reference', 'Limits, roles and status meanings', 'reference', 'book-open', '#64748B', 13)
ON CONFLICT (category_name) DO UPDATE SET
  description = EXCLUDED.description,
  slug = EXCLUDED.slug,
  is_active = TRUE,
  is_deleted = FALSE;

-- Helper: upsert one published article by category slug.
CREATE OR REPLACE FUNCTION public._v1697_upsert_help_article(
  p_slug TEXT, p_title TEXT, p_excerpt TEXT, p_content TEXT,
  p_category_slug TEXT, p_tags TEXT[], p_role TEXT, p_sort INTEGER, p_featured BOOLEAN
) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  v_category UUID;
BEGIN
  SELECT id INTO v_category FROM public.help_categories WHERE slug = p_category_slug AND COALESCE(is_deleted, FALSE) = FALSE LIMIT 1;
  INSERT INTO public.help_articles (
    title, content, excerpt, slug, category_id, tags, role, methodology,
    featured, is_published, is_active, sort_order, is_deleted
  ) VALUES (
    p_title, p_content, p_excerpt, p_slug, v_category, p_tags, COALESCE(p_role, 'all'), 'all',
    COALESCE(p_featured, FALSE), TRUE, TRUE, COALESCE(p_sort, 0), FALSE
  )
  ON CONFLICT (slug) DO UPDATE SET
    title = EXCLUDED.title,
    content = EXCLUDED.content,
    excerpt = EXCLUDED.excerpt,
    category_id = EXCLUDED.category_id,
    tags = EXCLUDED.tags,
    role = EXCLUDED.role,
    featured = EXCLUDED.featured,
    is_published = TRUE,
    is_active = TRUE,
    is_deleted = FALSE,
    sort_order = EXCLUDED.sort_order,
    updated_at = NOW();
END;
$$;

SELECT public._v1697_upsert_help_article(
  'getting-started-platform',
  'Getting started on Platform',
  'From sign-in to the first project, invitation and Help.',
  $c$Who this is for: a new Account Owner or anyone opening Platform for the first time.

When to use it: after the confirmation email, before the first project is planned.

1. Sign in and finish organisation setup if the product asks for it.
2. Open Help from the Help button at the bottom right. Search for the task you want to finish.
3. Invite the people who will work with you. Open the members or invitations screen for your organisation and send an invitation to a work email such as head.of.delivery@examplecorp.example.
4. Create the first project. Give it a clear name, a start date, and the delivery approach the team will use.
5. Open the project schedule and add the first tasks or import a schedule you already have.
6. Ask each invited person to sign in and open their assigned work.

You are done when the organisation exists, at least one project is listed, and invited people can sign in.

Related: Invite a member · Create a project · I cannot sign in$c$,
  'getting-started', ARRAY['app:platform','kind:getting-started'], 'all', 10, TRUE
);

SELECT public._v1697_upsert_help_article(
  'getting-started-simulator',
  'Getting started on Simulator',
  'Open a scenario, choose a role, and finish a first run.',
  $c$Who this is for: a learner using Simulator.

When to use it: the first time you sign in to Simulator.

1. Sign in to Simulator.
2. Open Help and read this article if you need the first-run steps again.
3. Open Scenarios and pick a beginner scenario.
4. Read the learning objective, choose a role, and start the run.
5. Read each event, choose a response, and read the feedback.
6. Finish the run and open the score. Resume later from the same scenario if the run is unfinished.

You are done when a run is started and you can see feedback on a decision.

Related: Start a scenario · Resume a scenario · What a score means$c$,
  'getting-started', ARRAY['app:simulator','kind:getting-started'], 'all', 20, TRUE
);

SELECT public._v1697_upsert_help_article(
  'getting-started-planner',
  'Getting started on Planner',
  'Create a workspace project, add a schedule, and invite members.',
  $c$Who this is for: a Planner workspace owner or member.

When to use it: after Planner signup, or when a trial workspace is empty.

1. Sign in to Planner and open Home.
2. Choose Create your first project, or Import a schedule if you already have XML, Excel or CSV.
3. Open Schedule and add tasks, dates and owners.
4. Open Members and invite the people who will update progress. Use a work email such as planner.lead@examplecorp.example.
5. Save a baseline once the dates are agreed, so later variance is visible.
6. Open Help from the Help button when a screen is unfamiliar.

You are done when a project is listed and its schedule has at least one task.

Related: Import a schedule · Planner trial limits · Invite a member$c$,
  'getting-started', ARRAY['app:planner','kind:getting-started'], 'all', 30, TRUE
);

SELECT public._v1697_upsert_help_article(
  'role-account-owner',
  'Account Owner journey',
  'Organisation, billing, members and ownership.',
  $c$Who this is for: the Account Owner.

1. Confirm organisation details and the plan.
2. Invite a PMO Admin and the first Project Managers.
3. Check billing and seats before the trial ends.
4. Keep ownership transfer and data export with the owner screens.

Related: Trial and upgrade · Invite a member · FAQ: plans and seats$c$,
  'role-guides', ARRAY['app:platform','app:planner','kind:role'], 'admin', 40, FALSE
);

SELECT public._v1697_upsert_help_article(
  'role-pmo-admin',
  'PMO Admin journey',
  'People, roles, modules and organisation reports.',
  $c$Who this is for: a PMO Admin.

1. Invite members and give each person the role they need.
2. Check which add-on modules the plan includes.
3. Open organisation reports and Early Warning overview when that module is on.
4. Keep thresholds and organisation settings with PMO screens, not with a single project.

Related: Invite a member · A module is switched off · Early Warning$c$,
  'role-guides', ARRAY['app:platform','app:simulator','kind:role'], 'admin', 50, FALSE
);

SELECT public._v1697_upsert_help_article(
  'role-project-manager',
  'Project Manager journey',
  'Plan, assign, watch risks and issues, and report.',
  $c$Who this is for: a Project Manager.

1. Open the project and confirm the schedule and baseline.
2. Assign work and keep RAID items current.
3. Approve or reject records that wait for you, with a justification.
4. Use reports and Early Warning to see drift before a date is missed.

Related: Schedule and baseline · Manage risks and issues · Approve a record$c$,
  'role-guides', ARRAY['app:platform','app:simulator','kind:role'], 'project_manager', 60, FALSE
);

SELECT public._v1697_upsert_help_article(
  'role-team-lead',
  'Team Lead journey',
  'Team work, board flow and reviews.',
  $c$Who this is for: a Team Lead.

1. Open the team board or schedule for the current work.
2. Keep owners and dates current.
3. Review completed work and raise issues that block the team.

Related: Assign work · Log time$c$,
  'role-guides', ARRAY['app:platform','app:simulator','kind:role'], 'team_lead', 70, FALSE
);

SELECT public._v1697_upsert_help_article(
  'role-team-member',
  'Team Member journey',
  'Assigned work, time and updates.',
  $c$Who this is for: a Team Member.

1. Open My work or the project schedule and find tasks assigned to you.
2. Update progress on those tasks.
3. Log time and submit the week if timesheets are used.
4. Raise a risk or issue when something blocks the work.

Related: Log time · Permission denied$c$,
  'role-guides', ARRAY['app:platform','app:simulator','app:planner','kind:role'], 'team_member', 80, FALSE
);

SELECT public._v1697_upsert_help_article(
  'role-simulator-learner',
  'Simulator learner journey',
  'Scenarios, decisions, scores and another run.',
  $c$Who this is for: a Simulator learner.

1. Start with a beginner scenario.
2. Read feedback after each decision.
3. Compare the score with the learning objective.
4. Run the scenario again to try a different choice.

Related: Start a scenario · What a score means$c$,
  'role-guides', ARRAY['app:simulator','kind:role'], 'all', 90, FALSE
);

SELECT public._v1697_upsert_help_article(
  'role-planner-user',
  'Planner user journey',
  'Schedule, progress, members and trial limits.',
  $c$Who this is for: anyone working in Planner.

1. Open the project schedule and keep dates current.
2. Update progress on tasks assigned to you.
3. Ask the workspace owner to invite anyone who is missing.
4. Watch trial limits on Home and Upgrade.

Related: Getting started on Planner · Planner trial limits$c$,
  'role-guides', ARRAY['app:planner','kind:role'], 'all', 100, FALSE
);

SELECT public._v1697_upsert_help_article(
  'invite-a-member',
  'Invite a member',
  'Send an invitation so someone can join the organisation or workspace.',
  $c$Who this is for: an Account Owner, PMO Admin, or Planner owner.

When to use it: a colleague needs to sign in and see work.

1. Open the members or invitations screen for the organisation or Planner workspace.
2. Choose Invite.
3. Enter the person's work email, for example delivery.lead@examplecorp.example.
4. Choose the role they need.
5. Send the invitation and ask them to open the email and accept it.

You are done when the invitation is listed as sent, and later as accepted.

Related: Accept an invitation · Invitation not received$c$,
  'how-to', ARRAY['app:platform','app:planner','app:simulator','kind:howto'], 'admin', 110, TRUE
);

SELECT public._v1697_upsert_help_article(
  'accept-an-invite',
  'Accept an invitation',
  'Join from the invitation email and open the organisation.',
  $c$Who this is for: a person who received an invitation.

1. Open the invitation email.
2. Follow the link and sign in, or create the account if asked.
3. Accept the invitation.
4. Open Home or the project you were added to.

If the link has expired, ask the person who invited you to send a new invitation.

Related: Invite a member · I cannot sign in$c$,
  'how-to', ARRAY['app:all','kind:howto'], 'all', 120, FALSE
);

SELECT public._v1697_upsert_help_article(
  'switch-organisation',
  'Switch organisation',
  'Move between organisations you belong to.',
  $c$Who this is for: a person who belongs to more than one organisation.

1. Open the organisation switcher in the header.
2. Choose the organisation you need.
3. Confirm that the project list now belongs to that organisation.

If a module looks switched off after you switch, read A module is switched off.

Related: A module is switched off$c$,
  'how-to', ARRAY['app:platform','app:simulator','kind:howto'], 'all', 130, FALSE
);

SELECT public._v1697_upsert_help_article(
  'create-a-project',
  'Create a project',
  'Add a project and open its schedule.',
  $c$Who this is for: a Project Manager, Account Owner or Planner owner.

1. Open Projects.
2. Choose Create or New project.
3. Enter the name, start date and any required setup fields.
4. Save. Open the project, then open Schedule.

You are done when the project appears in the list and its schedule opens.

Related: Schedule and baseline · Getting started on Platform$c$,
  'how-to', ARRAY['app:platform','app:simulator','app:planner','kind:howto'], 'project_manager', 140, TRUE
);

SELECT public._v1697_upsert_help_article(
  'schedule-and-baseline',
  'Schedule and baseline',
  'Build the plan, then save a baseline to measure later change.',
  $c$Who this is for: a Project Manager or Planner user who can edit the plan.

1. Open the project Schedule.
2. Add tasks, dates, durations and dependencies.
3. Check the critical path and milestones.
4. When the dates are agreed, save a baseline.
5. Later, open Variance to compare current dates with the baseline.

Related: Create a project · Assign work$c$,
  'how-to', ARRAY['app:platform','app:simulator','app:planner','kind:howto'], 'project_manager', 150, FALSE
);

SELECT public._v1697_upsert_help_article(
  'assign-work',
  'Assign work',
  'Give a task an owner so it appears in their work.',
  $c$Who this is for: a Project Manager or Team Lead.

1. Open the task.
2. Choose the owner from the people on the project.
3. Save. Ask the owner to open their assigned work and confirm they can see it.

Related: Team Member journey · Permission denied$c$,
  'how-to', ARRAY['app:platform','app:simulator','app:planner','kind:howto'], 'project_manager', 160, FALSE
);

SELECT public._v1697_upsert_help_article(
  'manage-risks-and-issues',
  'Manage risks and issues',
  'Record a risk or issue, give it an owner, and keep the status current.',
  $c$Who this is for: a Project Manager or anyone asked to raise RAID items.

1. Open the Risk Register or Issue Register for the project.
2. Create the record with a clear title, owner and dates.
3. Review high risks on the agreed cycle.
4. Close the record when the work is done.

Related: Project Manager journey · Early Warning$c$,
  'how-to', ARRAY['app:platform','app:simulator','kind:howto'], 'project_manager', 170, FALSE
);

SELECT public._v1697_upsert_help_article(
  'approve-a-record',
  'Approve a record',
  'Approve or reject a waiting record with a justification.',
  $c$Who this is for: the person named as approver.

1. Open the waiting record or the approvals list.
2. Read the change.
3. Enter a justification. Approve and Reject stay unavailable until the justification is filled.
4. Confirm the decision.

Related: FAQ: who can approve$c$,
  'how-to', ARRAY['app:platform','app:simulator','kind:howto'], 'all', 180, FALSE
);

SELECT public._v1697_upsert_help_article(
  'log-time',
  'Log time',
  'Record hours against assigned work and submit the week.',
  $c$Who this is for: a person who fills a timesheet.

1. Open My time or Timesheets.
2. Enter hours against the tasks you worked on.
3. Submit the week.
4. If a week is rejected, correct the hours and submit again.

Related: Team Member journey$c$,
  'how-to', ARRAY['app:platform','app:simulator','app:planner','kind:howto'], 'team_member', 190, FALSE
);

SELECT public._v1697_upsert_help_article(
  'export-a-list',
  'Export a list',
  'Download the rows that match the current search and filters.',
  $c$Who this is for: anyone who can open the list.

1. Open the list and set search or filters if needed.
2. Open Export and choose the format.
3. Download the file. List exports include the rows that match the current criteria.

Related: Empty list$c$,
  'how-to', ARRAY['app:all','kind:howto'], 'all', 200, FALSE
);

SELECT public._v1697_upsert_help_article(
  'trial-and-upgrade',
  'Trial and upgrade',
  'See trial days left and upgrade before the workspace becomes read-only.',
  $c$Who this is for: an Account Owner or Planner owner.

1. Read the trial days on Home or Billing.
2. Open Upgrade or Billing before the trial ends.
3. Choose the plan and complete payment if asked.
4. Confirm that create and edit actions work again after upgrade.

Related: Trial ended · FAQ: plans and seats$c$,
  'how-to', ARRAY['app:platform','app:planner','kind:howto'], 'admin', 210, FALSE
);

SELECT public._v1697_upsert_help_article(
  'module-switched-off',
  'A module is switched off',
  'Why an add-on menu is missing or a page says the module is not available.',
  $c$Who this is for: anyone who cannot open an add-on such as Early Warning.

1. Confirm you are in the organisation that bought the plan.
2. Ask a PMO Admin or Account Owner whether the plan includes the module.
3. If the plan includes it, ask Admin whether the module is switched off for this organisation.
4. After the module is on, refresh and open the menu again.

Related: Switch organisation · Missing menu$c$,
  'troubleshooting', ARRAY['app:all','kind:troubleshoot'], 'all', 220, TRUE
);

SELECT public._v1697_upsert_help_article(
  'early-warning-read',
  'Read Early Warning',
  'See the project level, open a warning, and acknowledge it.',
  $c$Who this is for: a Project Manager or PMO when Early Warning is on.

1. Open the project Early Warning page, or the PMO overview.
2. Read the level: On track, Watch, At risk, or Not checked yet.
3. Open a warning and read the reason and next step.
4. Acknowledge it with a note that says what is being done.
5. Use Check now after a re-plan if you need a fresh reading.

Related: A module is switched off · Project Manager journey$c$,
  'how-to', ARRAY['app:platform','app:simulator','app:planner','kind:howto'], 'project_manager', 230, FALSE
);

SELECT public._v1697_upsert_help_article(
  'start-a-scenario',
  'Start a scenario',
  'Choose a Simulator scenario and begin a run.',
  $c$Who this is for: a Simulator learner.

1. Open Scenarios.
2. Read the objective and difficulty.
3. Choose a role and start.
4. Work through the events until the run ends or you pause.

Related: Getting started on Simulator$c$,
  'how-to', ARRAY['app:simulator','kind:howto'], 'all', 240, FALSE
);

SELECT public._v1697_upsert_help_article(
  'resume-a-scenario',
  'Resume a scenario',
  'Continue an unfinished Simulator run.',
  $c$Who this is for: a Simulator learner.

1. Open your runs or the scenario you started.
2. Choose Resume.
3. Continue from the last event.

Related: Start a scenario$c$,
  'how-to', ARRAY['app:simulator','kind:howto'], 'all', 250, FALSE
);

SELECT public._v1697_upsert_help_article(
  'what-a-score-means',
  'What a score means',
  'Read a Simulator score against the learning objective.',
  $c$Who this is for: a Simulator learner.

1. Open the finished run.
2. Read the score and the feedback on each decision.
3. Compare the result with the scenario objective.
4. Run again if you want to try a different choice.

Related: Start a scenario$c$,
  'how-to', ARRAY['app:simulator','kind:howto'], 'all', 260, FALSE
);

SELECT public._v1697_upsert_help_article(
  'import-a-schedule',
  'Import a schedule',
  'Bring in XML, Excel or CSV and check the preview before save.',
  $c$Who this is for: a Project Manager or Planner user who can edit the plan.

1. Open the project and the Import screen.
2. Download the template if you need the column list.
3. Upload the file and read the preview.
4. Fix any rows the preview rejects.
5. Confirm the import and open Schedule to check the tasks.

Related: Import failed · Create a project$c$,
  'how-to', ARRAY['app:platform','app:simulator','app:planner','kind:howto'], 'project_manager', 270, FALSE
);

SELECT public._v1697_upsert_help_article(
  'planner-trial-limits',
  'Planner trial limits',
  'What the Planner trial allows, and what happens when it ends.',
  $c$Who this is for: a Planner workspace owner.

The trial lasts 14 days. Typical limits are 3 projects, 5 members, 500 tasks per project and 20 AI plan drafts. Home shows the days left. When the trial ends the workspace becomes read-only until you upgrade. Nothing is deleted.

Related: Trial and upgrade · Trial ended$c$,
  'reference', ARRAY['app:planner','kind:reference'], 'admin', 280, FALSE
);

SELECT public._v1697_upsert_help_article(
  'cannot-sign-in',
  'I cannot sign in',
  'Checks to make when sign-in fails.',
  $c$Who this is for: anyone who cannot open the product.

1. Confirm the email address is the one that was invited or used at signup.
2. Use the password reset link if the password is wrong.
3. Open the confirmation or invitation email if the account is not verified yet.
4. Try a private browser window if an old session is stuck.
5. If the organisation invitation is still pending, accept it first.

Do not send your password to support.

Related: Accept an invitation · Invitation not received$c$,
  'troubleshooting', ARRAY['app:all','kind:troubleshoot'], 'all', 290, TRUE
);

SELECT public._v1697_upsert_help_article(
  'invite-not-received',
  'Invitation not received',
  'What to check when the invitation email does not arrive.',
  $c$Who this is for: the invited person or the person who sent the invite.

1. Check the spam or junk folder.
2. Confirm the email address on the invitation.
3. Ask the sender to resend the invitation.
4. If a company mail filter holds external mail, ask the mail administrator to allow the invitation message.

Related: Invite a member$c$,
  'troubleshooting', ARRAY['app:all','kind:troubleshoot'], 'all', 300, FALSE
);

SELECT public._v1697_upsert_help_article(
  'missing-menu',
  'A menu is missing',
  'Why a page you expect is not in the sidebar.',
  $c$Who this is for: anyone who cannot see a menu they used before.

1. Confirm you are in the correct organisation and project.
2. Ask a PMO Admin whether your role is granted that page.
3. If the page belongs to an add-on, read A module is switched off.
4. Refresh after a role or module change.

Related: Permission denied · A module is switched off$c$,
  'troubleshooting', ARRAY['app:all','kind:troubleshoot'], 'all', 310, FALSE
);

SELECT public._v1697_upsert_help_article(
  'empty-list',
  'An empty list',
  'What an empty register or project list usually means.',
  $c$Who this is for: anyone who opens a list and sees no rows.

1. Clear search and filters.
2. Confirm you are in the correct project.
3. If you should see other people's records, ask whether your role can read them.
4. If you are allowed to create, use New or Create on that page.

Related: Permission denied · Export a list$c$,
  'troubleshooting', ARRAY['app:all','kind:troubleshoot'], 'all', 320, FALSE
);

SELECT public._v1697_upsert_help_article(
  'permission-denied',
  'Permission denied',
  'What to do when a page or action is refused.',
  $c$Who this is for: anyone who sees a permission or access message.

1. Confirm you are signed in as the invited account.
2. Confirm the organisation and project.
3. Ask a PMO Admin or Project Manager whether your role allows the action.
4. Team Members can usually update their own assigned work, not the whole plan.

Related: A menu is missing$c$,
  'troubleshooting', ARRAY['app:all','kind:troubleshoot'], 'all', 330, FALSE
);

SELECT public._v1697_upsert_help_article(
  'import-failed',
  'Import failed',
  'Fix a schedule or list import that the preview rejects.',
  $c$Who this is for: a person importing a file.

1. Open the preview and read the rejected rows.
2. Download the template and match the column names.
3. Use the date format shown for the organisation.
4. Import again after the rejected rows are fixed.

Related: Import a schedule$c$,
  'troubleshooting', ARRAY['app:all','kind:troubleshoot'], 'all', 340, FALSE
);

SELECT public._v1697_upsert_help_article(
  'trial-ended',
  'Trial ended',
  'The workspace is read-only until the owner upgrades.',
  $c$Who this is for: anyone in a workspace whose trial has ended.

1. You can still open records.
2. Create and edit stay unavailable until the owner upgrades.
3. Ask the Account Owner or Planner owner to open Upgrade or Billing.

Related: Trial and upgrade$c$,
  'troubleshooting', ARRAY['app:platform','app:planner','kind:troubleshoot'], 'all', 350, FALSE
);

SELECT public._v1697_upsert_help_article(
  'faq-plans-and-seats',
  'FAQ: plans and seats',
  'Who pays, and what a seat is.',
  $c$The Account Owner or billing delegate manages the plan and seats. A seat is a person who can sign in to the organisation. Invite people from the members screen. Prices and limits come from the live catalogue on the pricing page.

Related: Trial and upgrade$c$,
  'faq', ARRAY['app:platform','app:planner','kind:faq'], 'all', 360, FALSE
);

SELECT public._v1697_upsert_help_article(
  'faq-who-can-approve',
  'FAQ: who can approve',
  'Approvals follow the role and the record workflow.',
  $c$The person named on the approval step can approve or reject. A justification is required. A Team Member does not approve organisation settings. Ask a PMO Admin if the wrong person is named.

Related: Approve a record$c$,
  'faq', ARRAY['app:platform','app:simulator','kind:faq'], 'all', 370, FALSE
);

SELECT public._v1697_upsert_help_article(
  'faq-data-export',
  'FAQ: data export',
  'The organisation owner can export organisation data.',
  $c$Organisation data export is an owner self-service action. Open the organisation data screen, start the export, and download the ZIP while the link is valid. Members who are not the owner ask the owner to run it.

Related: Account Owner journey$c$,
  'faq', ARRAY['app:platform','app:planner','kind:faq'], 'admin', 380, FALSE
);

SELECT public._v1697_upsert_help_article(
  'faq-planner-vs-platform',
  'FAQ: Planner and Platform',
  'Planner is the scheduling edition. Platform is the full PMIS.',
  $c$Planner covers projects, schedule, members and related planning screens. Platform adds the wider delivery registers, PMO views and organisation configuration. A Planner workspace can upgrade to Platform and keep its data.

Related: Getting started on Planner · Getting started on Platform$c$,
  'faq', ARRAY['app:all','kind:faq'], 'all', 390, FALSE
);

-- Page-level help map
INSERT INTO public.help_page_guides (screen_key, article_slug, label) VALUES
  ('platform.dashboard', 'getting-started-platform', 'How to use this page'),
  ('platform.projects', 'create-a-project', 'How to use this page'),
  ('platform.schedule', 'schedule-and-baseline', 'How to use this page'),
  ('platform.risks', 'manage-risks-and-issues', 'How to use this page'),
  ('platform.issues', 'manage-risks-and-issues', 'How to use this page'),
  ('platform.members', 'invite-a-member', 'How to use this page'),
  ('platform.organisation-settings', 'role-account-owner', 'How to use this page'),
  ('simulator.home', 'getting-started-simulator', 'How to use this page'),
  ('simulator.scenarios', 'start-a-scenario', 'How to use this page'),
  ('simulator.risks', 'manage-risks-and-issues', 'How to use this page'),
  ('simulator.issues', 'manage-risks-and-issues', 'How to use this page'),
  ('simulator.schedule', 'schedule-and-baseline', 'How to use this page'),
  ('planner.home', 'getting-started-planner', 'How to use this page'),
  ('planner.projects', 'create-a-project', 'How to use this page'),
  ('planner.schedule', 'schedule-and-baseline', 'How to use this page'),
  ('planner.members', 'invite-a-member', 'How to use this page'),
  ('planner.settings', 'trial-and-upgrade', 'How to use this page')
ON CONFLICT (screen_key) DO UPDATE SET
  article_slug = EXCLUDED.article_slug,
  label = EXCLUDED.label,
  is_active = TRUE,
  updated_at = NOW();

-- Public documentation index: rewritten customer guides
INSERT INTO public.documentation_guides (guide_id, title, file_name, category, module, system, sort_order)
VALUES
  ('getting-started', 'Getting Started', 'Platform_Getting_Started.md', 'Getting Started', 'general', 'platform', 10),
  ('project-manager-guide', 'Project Manager Guide', 'Project_Manager_Guide.md', 'Role Guides', 'general', 'platform', 20),
  ('team-lead-guide', 'Team Lead Guide', 'Team_Lead_Guide.md', 'Role Guides', 'general', 'platform', 30),
  ('team-member-guide', 'Team Member Guide', 'Team_Member_Guide.md', 'Role Guides', 'general', 'platform', 40),
  ('getting-started', 'Getting Started', 'User_Guide.md', 'Getting Started', 'general', 'simulator', 10),
  ('help-content', 'FAQ & Help', 'Help_Content.md', 'Help', 'general', 'simulator', 20),
  ('scenario-guide', 'Scenario Guide', 'Simulator_Scenario_Guide.md', 'Guides', 'general', 'simulator', 30),
  ('getting-started', 'Getting Started', 'Planner_Getting_Started.md', 'Getting Started', 'general', 'planner', 10)
ON CONFLICT (guide_id, system) DO UPDATE SET
  title = EXCLUDED.title,
  file_name = EXCLUDED.file_name,
  category = EXCLUDED.category,
  module = EXCLUDED.module,
  sort_order = EXCLUDED.sort_order,
  is_active = TRUE,
  updated_at = NOW();

-- Point a few high-traffic fields at the matching how-to (Learn more).
UPDATE public.field_help SET learn_more_kind = 'article', learn_more_key = 'invite-a-member', updated_at = NOW()
WHERE help_key IN ('public.organisation_invitations.email', 'public.organisation_invitations.role_id')
  AND COALESCE(learn_more_key, '') = '';

UPDATE public.field_help SET learn_more_kind = 'article', learn_more_key = 'early-warning-read', updated_at = NOW()
WHERE help_key = 'public.early_warning_warnings.acknowledgement_note';

DROP FUNCTION IF EXISTS public._v1697_upsert_help_article(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], TEXT, INTEGER, BOOLEAN);

DO $$ BEGIN RAISE NOTICE 'v1697_help_centre_articles_seed.sql completed'; END $$;
