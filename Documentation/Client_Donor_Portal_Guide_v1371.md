# Client and donor portal with evidence — Guide (v1371)

Add-on module `portal_evidence` (module 6 of v1363). PRD `projectprd/v1371_client_donor_portal_evidence_PRD.md`, plan `projectplan/v1371_client_donor_portal_evidence_plan.md`.

## What it does

- **One portal per project, for a client or a donor.** The existing Client Portal (v963) is kept and finished. The audience setting (Client or Donor) changes only the wording guests see.
- **Guests sign in with a personal link and a 6-digit code.** Each visit, the guest opens their link and asks for a code by email. The code works for 10 minutes and allows 5 tries. A visit lasts 8 hours. An invitation lasts 90 days by default (at most 365) and can be renewed or revoked at any time. A portal holds up to 25 guests.
- **What guests see.** The sections the project manager switches on: Overview and milestones, Evidence, Invoices, Risks & issues and Reports. Risks and issues appear only when the team shares one, with a short client summary (up to 500 characters). Guests never see internal records.
- **Evidence.** Team members add evidence to a milestone: uploaded files (up to 25 MB each), or files picked from field-capture photos and register attachments. Evidence stays a draft until the project manager publishes it. Guests open files through links that last 5 minutes.
- **Milestone sign-off.** Only an achieved milestone can be sent for sign-off. The guest must write a comment to Accept or Reject. Accept marks the milestone **Client accepted**. Reject marks it **Client rejected**, reopens the milestone and tells the project manager. The evidence shown at that moment is kept with the decision. The milestone page shows the sign-off badge, the decider and the comment.
- **Reports.** The project manager publishes a highlight report snapshot or a PDF. Guests can read and export the highlight report.
- **Emails.** Guests are emailed when a sign-off is requested and when a report is published. If a sign-off is still waiting after 5 working days, they get one reminder. The project manager is told about decisions in the app and by email.
- **Activity.** Every sign-in, view, download and decision is recorded on the portal's Activity tab (newest first). Activity is cleared after 12 months.

## Who can do what

| Person | Can |
|---|---|
| Project manager, PMO admin | Everything: portal settings, sections, guests, publish evidence and reports, send for sign-off, share risks and issues |
| Other project members | Add evidence drafts |
| Guest | View published content, download files, accept or reject a milestone with a comment |

If an invited email belongs to someone in the organisation's own staff, the inviter is warned (the invite still goes ahead if they confirm).

## Where people find it

| Page | Who | Where |
|---|---|---|
| Client Portal | Project manager, team | Project Setup › Project Settings › Client Portal — `/pm/settings/client-portal` |
| Portal page (tabs: Evidence · Sign-off · Reports · Risks & issues · Activity · Audit details) | Project manager, team | Open a portal from the list |
| Guests | Project manager, PMO admin | **Guests** button on the portal page |
| Client Portals | PMO admin | PMO Administration — `/pmo/admin/client-portals` |
| Portal settings | PMO admin | **Portal settings** button on the PMO Client Portals list — `/pmo/admin/client-portals/settings` |
| Guest portal | Guests (no Nidus account) | `/portal/<portal name>` from the emailed link |
| Portal Defaults | Admin super / system admin | Admin › System — `/system/portal-defaults` |

The menus show only when the organisation has the module (Admin › System › Modules).

## Limits and who sets them

Admin sets the system defaults (Portal Defaults). A PMO admin can set their own organisation's values within the system's maximums, or go back to the system defaults.

| Setting | Default |
|---|---|
| Invitation lasts | 90 days (maximum 365) |
| Code lasts | 10 minutes |
| Code tries | 5 |
| Visit lasts | 8 hours |
| Guests per portal | 25 |
| Sign-off reminder | after 5 working days, once |

Activity is always kept for 12 months; this is not a setting.

## Owner setup (one time)

1. Run SQL in order: `SQL/v1724` → `v1725` → `v1726` → `v1727` → `v1728` → `v1729`, then Admin `E:\project-nidus-admin\SQL\v289_portal_evidence_admin.sql`, then re-run `SQL/v1251_planner_table_wall.sql` (walls the new public tables for Planner sessions), then `SQL/v1730_portal_evidence_tests.sql` (runs inside BEGIN … ROLLBACK; every test should print PASS).
2. Deploy the file function: `supabase functions deploy portal-file --no-verify-jwt`. Guests have no Supabase sign-in; the function checks the visit token instead.
3. Re-deploy `background-job-worker` (new handler `portal.email`). It uses the existing `SITE_URL` secret to build the portal link, so no new secret is needed.
4. Switch the module on for an organisation in Admin › System › Modules.

Background jobs (rule 80): `portal.remind` (weekdays 09:00, organisation time), `portal.activity_cleanup` (daily 02:30 UTC) and `portal.email` (handler, queued).

Files are stored in the private Storage bucket `portal-evidence`, under `<platform|simulator>/<project id>/<item id>/<file>`.

## Simulator

- No emails are sent. The guests page and the success messages say so.
- **View as client** on the portal page shows the guest view inside the app, read-only. Files show by name only.
- A rule-based **practice client** decides a milestone sent for sign-off straight away, with a comment, so the learner sees the full flow. The decision appears in the success message, on the Sign-off tab and as a notification that opens the milestone.

## Technical notes

- Logic lives in `public.pe_*_impl(p_schema, …)` (SECURITY DEFINER), with `public.portal_*` and `sim.portal_*` wrappers. Functions return `{ ok: false, reason }` rather than raising.
- Shared pages are in `packages/ui/src/portalEvidence/`, and services in `packages/shared/src/portalEvidence/`. Both apps render them.
- Guest pages never use the team's Supabase session. They call the `portal_guest_*` functions with the visit token, which is kept in the browser tab's session storage.
- The personal link is removed from the address bar after the first visit and remembered on that device. Later emails link to `/portal/<name>`. A guest on a new device needs the original email or a re-invite.
- Tenant isolation (rule 81): every new table has RLS, and `e2e/tools/tenant-probe.mjs` lists them.
