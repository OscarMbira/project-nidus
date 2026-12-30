-- ============================================================================
-- v1687 (seed): draft sections for the three product homepages
-- Run after SQL/v1686_product_home_sections.sql. Idempotent (ON CONFLICT DO NOTHING).
--
-- Everything is seeded as a DRAFT (published columns empty, is_active = FALSE). Visitors keep
-- seeing the interim homepage until the owner previews and publishes in Admin → Site Sections.
-- trust_strip and testimonials are seeded empty and hidden. No prices. No invented customers.
-- Copy is drafted from Documentation/Nidus_Sales_Funnel_Slide_Brief.md.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.site_sections') IS NULL THEN
    RAISE EXCEPTION 'v1687 seed cannot run yet: run SQL/v1262_site_sections.sql and v1686 first.';
  END IF;
END $$;

INSERT INTO public.site_sections (page_slug, section_key, section_type, sort_order, is_active, draft)
SELECT v.page_slug, v.section_key, v.section_type, v.sort_order, FALSE,
       v.draft || jsonb_build_object('is_active', v.visible, 'sort_order', v.sort_order)
FROM (VALUES

-- ── Platform home ───────────────────────────────────────────────────────────
('platform-home', 'hero', 'hero', 10, TRUE, '{
  "heading": "Stop reconstructing the project. Run live delivery in one system.",
  "subheading": "Platform is for PMOs, sponsors and programme leads who cannot trust a picture assembled from spreadsheets, email and chat.",
  "body": "Start with a free project. Upgrade when the organisation needs more.",
  "primary_cta": {"label": "Start a free project", "href": "/platform/register"},
  "secondary_cta": {"label": "Request a demo", "href": "/platform/request-demo"}
}'::jsonb),
('platform-home', 'trust', 'trust_strip', 20, FALSE, '{
  "heading": "Trusted by project teams and PMOs",
  "items": []
}'::jsonb),
('platform-home', 'why', 'value_points', 30, TRUE, '{
  "heading": "The problems Platform is built to solve",
  "subheading": "Most tools help a team track tasks. A PMIS has to help a sponsor decide: continue, change, or stop.",
  "items": [
    {"title": "Nobody has one trusted status", "text": "Dashboards drill to the records. Sponsors see the registers, not a rebuilt slide.", "icon": "layout-dashboard"},
    {"title": "The finish date is a hope", "text": "Calendar-aware critical path, baselines, look-ahead and variance sit on the same plan.", "icon": "calendar-range"},
    {"title": "Change happens in the corridor", "text": "Change requests carry scope, schedule, cost and risk impact, then an approval with a recorded justification.", "icon": "shield-check"},
    {"title": "Leaving a tool means starting over", "text": "Migration Centre: template with legend, column match, mandatory dry-run, then commit.", "icon": "repeat"}
  ]
}'::jsonb),
('platform-home', 'how', 'steps', 40, TRUE, '{
  "heading": "How it works",
  "items": [
    {"title": "Start a project", "text": "Set the brief, roles and controls on one record."},
    {"title": "Bring current files", "text": "Use Migration Centre to dry-run the import before anything is committed."},
    {"title": "Govern delivery", "text": "RAID, change, cost and approvals stay on the same project."}
  ]
}'::jsonb),
('platform-home', 'industries', 'feature_grid', 50, TRUE, '{
  "heading": "Industry work that does not fit a generic task card",
  "subheading": "Deep packs add the registers that industry actually runs, on the same project core.",
  "items": [
    {"title": "Banking and financial services", "text": "Cutover, data migration, go-live and hypercare sit beside the plan.", "icon": "briefcase"},
    {"title": "Construction and engineering", "text": "Sites, permits, contractors, safety and measured progress stay on the project.", "icon": "clipboard-check"},
    {"title": "Information technology", "text": "Requirements, tests, defects and go-live evidence stay traceable.", "icon": "layers"},
    {"title": "NGO and development", "text": "Donors, grants, logframe results and field evidence sit with delivery.", "icon": "users"}
  ]
}'::jsonb),
('platform-home', 'pricing', 'pricing_teaser', 60, TRUE, '{
  "heading": "Compare plans",
  "subheading": "Prices and limits come from the live catalogue.",
  "primary_cta": {"label": "Compare plans", "href": "/platform/pricing"},
  "secondary_cta": {"label": "Contact Sales", "href": "/platform/request-demo"}
}'::jsonb),
('platform-home', 'faq', 'faq', 70, TRUE, '{
  "heading": "Questions before you start",
  "items": [
    {"title": "Is there a free start?", "text": "Yes. Start a free project, then move to a paid plan when the organisation needs more."},
    {"title": "Can we bring current files?", "text": "Yes. Migration Centre uses a template with a legend, a mandatory dry-run, then commit."},
    {"title": "Where do prices live?", "text": "On the pricing page, which reads the live catalogue. This homepage does not hard-code a price."},
    {"title": "Do staff need a long course?", "text": "Capture fields carry help. Role menus hide what a person does not need."},
    {"title": "How is approval recorded?", "text": "Approve and reject require a justification. Unauthorised records stay locked for edit."}
  ]
}'::jsonb),
('platform-home', 'quotes', 'testimonials', 80, FALSE, '{
  "heading": "What customers say",
  "items": []
}'::jsonb),
('platform-home', 'cta', 'cta_band', 90, TRUE, '{
  "heading": "Start a free project",
  "subheading": "Put the plan, the risks, the money and the decisions on one record.",
  "primary_cta": {"label": "Start a free project", "href": "/platform/register"},
  "secondary_cta": {"label": "Request a demo", "href": "/platform/request-demo"}
}'::jsonb),

-- ── Simulator home ──────────────────────────────────────────────────────────
('simulator-home', 'hero', 'hero', 10, TRUE, '{
  "heading": "Practise the same project system you will run. Keep mistakes in training.",
  "subheading": "Simulator is for training firms, universities and PMOs onboarding staff. People learn on the same kind of screens used for live delivery.",
  "primary_cta": {"label": "Start practising", "href": "/simulator/register"},
  "secondary_cta": {"label": "Watch how it works", "href": "/simulator/tutorial"}
}'::jsonb),
('simulator-home', 'trust', 'trust_strip', 20, FALSE, '{
  "heading": "Trusted by training teams",
  "items": []
}'::jsonb),
('simulator-home', 'why', 'value_points', 30, TRUE, '{
  "heading": "Who the Simulator is for",
  "items": [
    {"title": "Learners", "text": "Practise decisions on realistic scenarios before managing live projects.", "icon": "graduation-cap"},
    {"title": "Trainers", "text": "Run cohorts on the same screens the organisation will use for delivery.", "icon": "users"},
    {"title": "PMOs", "text": "Onboard staff without putting live dates, money or stakeholders at risk.", "icon": "shield-check"}
  ]
}'::jsonb),
('simulator-home', 'how', 'steps', 40, TRUE, '{
  "heading": "What a run looks like",
  "items": [
    {"title": "Choose a role", "text": "Practise as Programme Manager, Project Manager, Team Lead or Team Member."},
    {"title": "Run a scenario", "text": "Make decisions on a simulated project from startup to closure."},
    {"title": "Review the score", "text": "See what the decisions cost, then try a different approach."}
  ]
}'::jsonb),
('simulator-home', 'features', 'feature_grid', 50, TRUE, '{
  "heading": "Practice that looks like the job",
  "items": [
    {"title": "Stakeholders remember", "text": "Earlier decisions change later conversations.", "icon": "users"},
    {"title": "Difficulty adapts", "text": "The run responds to how the learner is deciding.", "icon": "trending-up"},
    {"title": "Assessor explains the score", "text": "The debrief says why the score moved, not only the number.", "icon": "clipboard-check"},
    {"title": "Seats for a cohort", "text": "Training buyers can place a group on the same Simulator.", "icon": "layers"}
  ]
}'::jsonb),
('simulator-home', 'pricing', 'pricing_teaser', 60, TRUE, '{
  "heading": "Compare plans",
  "subheading": "Prices and seat limits come from the live catalogue.",
  "primary_cta": {"label": "Compare plans", "href": "/simulator/pricing"}
}'::jsonb),
('simulator-home', 'faq', 'faq', 70, TRUE, '{
  "heading": "Questions about practice",
  "items": [
    {"title": "Is this a classroom game?", "text": "No. Learners practise the same kind of screens used for live delivery, without risk to live work."},
    {"title": "Who is it for?", "text": "Learners building project skills, trainers running courses, and organisations preparing people before they manage live projects."},
    {"title": "Where do prices live?", "text": "On the Simulator pricing page, which reads the live catalogue."}
  ]
}'::jsonb),
('simulator-home', 'quotes', 'testimonials', 80, FALSE, '{
  "heading": "What learners say",
  "items": []
}'::jsonb),
('simulator-home', 'cta', 'cta_band', 90, TRUE, '{
  "heading": "Start practising",
  "subheading": "Keep mistakes in training. Take the skill into live delivery.",
  "primary_cta": {"label": "Start practising", "href": "/simulator/register"},
  "secondary_cta": {"label": "Watch how it works", "href": "/simulator/tutorial"}
}'::jsonb),

-- ── Planner home ────────────────────────────────────────────────────────────
('planner-home', 'hero', 'hero', 10, TRUE, '{
  "heading": "A real schedule for a small team. Keep every project if you later need governance.",
  "subheading": "Planner gives you scheduling, Gantt charts, workload and time tracking in the browser. Start free for 14 days. No card needed.",
  "primary_cta": {"label": "Start free trial", "href": "/signup"},
  "secondary_cta": {"label": "See pricing", "href": "/pricing"}
}'::jsonb),
('planner-home', 'trust', 'trust_strip', 20, FALSE, '{
  "heading": "Trusted by planning teams",
  "items": []
}'::jsonb),
('planner-home', 'why', 'value_points', 30, TRUE, '{
  "heading": "Start with planning. Do not start again later.",
  "items": [
    {"title": "A real schedule", "text": "Dependencies, critical path, holidays, baselines and hours sit on one plan.", "icon": "calendar-range"},
    {"title": "Bring your plan", "text": "Import XML, Excel or CSV from the current planning tool, and export any time.", "icon": "repeat"},
    {"title": "Upgrade keeps every project", "text": "Move to Platform when the organisation needs governance. The projects stay where they are.", "icon": "layers"}
  ]
}'::jsonb),
('planner-home', 'how', 'steps', 40, TRUE, '{
  "heading": "How it works",
  "items": [
    {"title": "Start the trial", "text": "Fourteen days, no card. When the trial ends the workspace is read-only, not deleted."},
    {"title": "Build the plan", "text": "Link tasks, set working days, and watch dates and the critical path follow."},
    {"title": "Grow when needed", "text": "Upgrade to Platform without re-keying a single project."}
  ]
}'::jsonb),
('planner-home', 'features', 'feature_grid', 50, TRUE, '{
  "heading": "What a small team gets",
  "items": [
    {"title": "Gantt, board and calendar", "text": "See the same plan as a timeline, a task board or by due date.", "icon": "calendar-range"},
    {"title": "Team workload", "text": "Spot over-allocated people week by week before it becomes a problem.", "icon": "users"},
    {"title": "Time against tasks", "text": "Log hours against tasks and compare with the estimate.", "icon": "clock"},
    {"title": "Baselines and variance", "text": "Save a baseline and see which tasks are slipping and by how much.", "icon": "bar-chart"}
  ]
}'::jsonb),
('planner-home', 'pricing', 'pricing_teaser', 60, TRUE, '{
  "heading": "See pricing",
  "subheading": "The pricing page reads the live catalogue. This homepage does not invent a paid price.",
  "primary_cta": {"label": "See pricing", "href": "/pricing"}
}'::jsonb),
('planner-home', 'faq', 'faq', 70, TRUE, '{
  "heading": "Questions about the trial",
  "items": [
    {"title": "Is a card required?", "text": "No. The trial is 14 days and does not ask for a card."},
    {"title": "What happens when the trial ends?", "text": "The workspace becomes read-only. Projects are not deleted."},
    {"title": "Can we import a current plan?", "text": "Yes. Import XML, Excel or CSV, and export any time."},
    {"title": "What if we later need a full PMIS?", "text": "Upgrade to Platform and keep every project."}
  ]
}'::jsonb),
('planner-home', 'quotes', 'testimonials', 80, FALSE, '{
  "heading": "What teams say",
  "items": []
}'::jsonb),
('planner-home', 'cta', 'cta_band', 90, TRUE, '{
  "heading": "Start free trial",
  "subheading": "Fourteen days. No card. Keep the projects if you later move to Platform.",
  "primary_cta": {"label": "Start free trial", "href": "/signup"},
  "secondary_cta": {"label": "See pricing", "href": "/pricing"}
}'::jsonb)

) AS v(page_slug, section_key, section_type, sort_order, visible, draft)
ON CONFLICT (page_slug, section_key) DO NOTHING;

SELECT page_slug,
       COUNT(*) AS sections,
       COUNT(*) FILTER (WHERE draft IS NOT NULL) AS with_draft,
       COUNT(*) FILTER (WHERE is_active) AS published_and_shown
FROM public.site_sections
WHERE page_slug IN ('platform-home', 'simulator-home', 'planner-home')
GROUP BY page_slug
ORDER BY page_slug;
