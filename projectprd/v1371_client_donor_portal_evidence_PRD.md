# v1371 — Client and donor portal with evidence (PRD)

**Programme:** v1363 differentiator modules, module 6 · **Module code:** `portal_evidence` · **Status:** Decisions agreed 2026-12-31 (P1–P15); awaiting owner review of this PRD · **Date:** 2026-12-31

Apps (programme D4): Platform and Simulator. In Simulator nothing leaves Nidus: the guest view opens in-app and a practice client decides sign-offs. Planner is not in scope. Admin holds the system-wide guest-access defaults (reason required, audited).

---

## a) Problem statement

Clients and donors want to see how their project is going and want proof that work was done before they accept a milestone or release the next payment. Today that happens outside Nidus: the project manager emails PDFs, photos and spreadsheets, and the acceptance is an email reply that nobody can find later.

- **The client portal is only half built.** v963 (SQL v644, sim mirror v963h) lets a project manager or PMO admin create a portal for a project (`client_portal_configs`), choose sections (Overview, Milestones, Risks & Issues, Documents, Invoices — `client_portal_sections`) and invite guests by email with a hashed token (`client_portal_guests`). But there is **no page a guest can open**: nothing reads the token, so the invite leads nowhere.
- **No evidence.** There is no way to publish proof of work (site photos, test results, delivered documents) to an outside party. Files sit in separate places: register record attachments, field-capture photos (module 4), test-case evidence and others.
- **No outside sign-off.** A milestone (`milestones`) has a status (planned … achieved), but nothing records that the client accepted it, who did, when, or on what evidence.
- **Donors are not served.** NGO projects report to donors (grants registers, SQL v1429–v1431), and module 7 (donor reporting) needs somewhere to publish its reports.
- **Outsiders don't fit normal accounts.** Every Nidus account must create and own an organisation (conventions 31–33), so a client or donor cannot simply be given a normal login.

## b) Solution

Finish the v963 client portal and put it behind the `portal_evidence` module switch:

1. **A guest page** at the Platform address `/portal/<portal-name>`, branded with the organisation's logo and colours, phone-friendly, with no Nidus menus. A guest opens their personal link and confirms a 6-digit code emailed to them on each visit; no Nidus account is needed.
2. **Five sections**, each switched on per portal by the PM: Overview + milestones, Evidence, Invoices, Risks & issues (shared items only), Reports.
3. **Evidence items** the team prepares and the PM publishes: uploaded files or files already in the project (field-capture photos, register record attachments), grouped by milestone.
4. **Milestone sign-off by the guest**: the PM sends a completed milestone with its evidence; the guest accepts or rejects it with a required comment; reject reopens the milestone; the record keeps exactly what the guest saw.
5. **Client or Donor audience** per portal (wording), and a Reports section for highlight reports now and donor packs from module 7.
6. **Emails, a reminder and an activity log** for the team.
7. **Simulator practice version**: same set-up, "View as client" in-app, and a practice client who decides sign-offs by simple rules.

## c) User stories

**Setting up (project manager / PMO admin)**
1. As a PM, when the module is on for my organisation, I see the Client portal page in Project Settings; when it is off I see nothing of it (programme story 4).
2. As a PM, I create a portal for my project with a name (which forms its address), an audience (Client or Donor) and the sections to show.
3. As a PM, I switch each section on or off at any time; a switched-off section disappears from the guest page at once.
4. As a PM, I invite a guest by picking a person from the project's stakeholders or the client's contacts (name and email filled in), or by typing any name and email.
5. As a PM, if the email belongs to someone in my own organisation, I am warned they should use their normal sign-in instead.
6. As a PM, I choose how long an invite lasts (default 90 days, up to 1 year) and can renew or revoke it; revoking stops access at once, including an open visit.
7. As a PM, I cannot have more than the allowed number of active guests per portal (default 25); I am told the limit when I reach it.
8. As a PMO admin, I can do everything a PM can for any project in my organisation.
9. As a PMO admin, I can change my organisation's guest-access limits (invite length, visit length, guests per portal, reminder days) within the Admin-set bounds.

**Evidence**
10. As a project member, I add an evidence item (title, short note, milestone) with uploaded files or files picked from the project; it stays a draft until the PM publishes it.
11. As a PM, I publish or unpublish evidence items; only published items show to guests.
12. As a PM, I can pick field-capture photos (module 4) and register record attachments without uploading them again; the files stay where they are.
13. As a guest, I see published evidence grouped by milestone and can view or download each file through a short-lived link.

**Sign-off**
14. As a PM, I send a completed milestone to the portal's guests for sign-off; a milestone that is not completed cannot be sent.
15. As a guest, I get an email when a milestone is sent to me for sign-off, with my personal link.
16. As a guest, I open the milestone, see its evidence, and accept or reject it; a comment is required for both.
17. As a PM, when a guest accepts, the milestone shows "Client accepted" (or "Donor accepted") with who and when, and I am told in-app and by email.
18. As a PM, when a guest rejects, the milestone is set back to not completed, shows "Client rejected" with the reasons, and I am told in-app and by email; I fix it and send it again.
19. As anyone looking at a sign-off later, I can see exactly which evidence items and files the guest was shown when they decided.
20. As a guest, if a sign-off is still waiting after the organisation's reminder days (default 5 working days), I get one reminder email.
21. As a guest, a milestone that has already been decided by another guest of the same portal shows that decision and cannot be decided again.

**What the guest sees**
22. As a guest, the Overview shows the project name, stage, overall RAG and note from the latest status update (module 5), key dates and milestone progress.
23. As a guest, Invoices shows the project's client invoices: reference, dates, amounts, paid / unpaid and the PDF.
24. As a guest, Risks & issues shows only items the team marked "share with portal", with the short summary written for the client, never the full register.
25. As a guest, Reports shows report PDFs the PM published (highlight reports now; donor packs from module 7), and I get an email when a new one is published.
26. As a guest of a Donor portal, the wording says Donor / Grant instead of Client / Contract.
27. As a guest, the portal shows the PM's name and email for questions; I cannot post messages in the portal.
28. As a guest, my sign-in code works for 10 minutes and 5 tries; my visit lasts 8 hours; after my invite expires or is revoked I cannot get in.
29. As a guest, I never see anything from another project or another organisation, and I can only reach the portal I was invited to.

**Activity**
30. As a PM, the portal's Activity tab lists sign-ins, files opened or downloaded, reports opened and sign-off decisions, per guest, with date and time.
31. As a PM, activity older than 12 months is cleared automatically; sign-off records stay with the milestone.

**Simulator**
32. As a learner, I set up a practice portal, publish evidence and send milestones exactly as in Platform; no email is sent.
33. As a learner, "View as client" shows me the guest page in-app.
34. As a learner, the practice client (the scenario's client or donor character) accepts a milestone sent to it when the milestone is completed and has published evidence, and otherwise rejects it with a reason, so I learn to attach proof.

**Admin**
35. As the owner, I set the system defaults and bounds for guest access (invite length, code life and tries, visit length, guests per portal, reminder days) in Admin, with a reason, audited.

## d) Implementation decisions

| # | Decision | Answer |
|---|---|---|
| P1 | Foundation | Extend the v963 client portal (portals, sections, guests tables and set-up screens) and put it behind `portal_evidence`. The older Guest Collaborators feature (`guest_collaborators`) is left unchanged (owner 2026-12-31). |
| P2 | How a guest signs in | Personal link from the invite email, then a 6-digit code emailed to the guest on each visit. No password and no Nidus account, so no organisation is needed. Revoking the guest or passing the expiry stops access at once (owner 2026-12-31). |
| P3 | Sections | Overview + milestones, Evidence, Invoices, and Risks & issues limited to items the team marks "share with portal" with a short client-facing summary (owner 2026-12-31). Reports added by P7. |
| P4 | What a guest signs off | Milestones with their evidence. Accept or reject, comment required for both. Who, when and the exact evidence shown are kept; the team is told (owner 2026-12-31). |
| P5 | Effect on the milestone | Only a completed milestone can be sent. Accept stamps it "Client accepted" (who, when). Reject stamps it "Client rejected" with the reasons, **sets it back to not completed**, and tells the PM; the team sends it again after fixing (owner 2026-12-31). |
| P6 | Where evidence comes from | The team adds an evidence item (title, note, milestone) and uploads files or picks files already in the project: field-capture photos (module 4) and register record attachments. Each item is published on purpose; unpublishing hides it. Picked files stay in their own place; guests get short-lived download links (owner 2026-12-31). |
| P7 | Donors | Each portal has an audience, Client or Donor, which changes wording only. A fifth section, Reports, holds published report PDFs: highlight reports now, donor / grant packs from module 7 (owner 2026-12-31). |
| P8 | Guest limits | Defaults: invite 90 days (PM may choose up to 1 year and renew), code valid 10 minutes with 5 tries, visit 8 hours, 25 active guests per portal; guests may view and download published files. Admin sets system defaults; a PMO admin may change them for the organisation (owner 2026-12-31). |
| P9 | Notifications | Guests are emailed when a milestone is sent to them for sign-off and when a report is published (not for each evidence file). One reminder when a sign-off still waits after the organisation's reminder days (default 5 working days). The PM is told of each accept / reject in-app and by email (owner 2026-12-31). |
| P10 | Team roles | PM and PMO admin: set up the portal, invite / revoke guests, publish / unpublish evidence and reports, send milestones for sign-off, mark risks / issues as shared. Any project member: add evidence items as drafts (owner 2026-12-31). |
| P11 | Simulator | Same set-up and publishing. No emails: "View as client" opens the guest view in-app; a practice client decides each sign-off by rule — accept when the milestone is completed and has published evidence, otherwise reject with a reason (owner 2026-12-31). |
| P12 | Guest page | `/portal/<portal-name>` on the Platform address; the organisation's logo and brand colours from its existing branding settings; no Nidus menus or sidebar; a small "powered by Nidus" footer; phone-friendly; light and dark mode (owner 2026-12-31). |
| P13 | Activity | An Activity tab per portal: sign-ins, files opened / downloaded, reports opened, sign-off decisions, per guest, with date and time. Cleared after 12 months by a background job; sign-off records stay with the milestone (owner 2026-12-31). |
| P14 | Guest input | Sign-off comments only. The portal shows the PM's name and email for anything else (owner 2026-12-31). |
| P15 | Who can be invited | Pick from the project's stakeholders or the client's contacts, or type any email; no domain restriction; a warning when the email belongs to the organisation's own staff (owner 2026-12-31). |

**Settled by the facts / programme rules (not owner questions):**
- Module switch and plans: `portal_evidence` is already in the module catalogue (SQL v1684) for Platform and Simulator; every menu, page and server function checks `module_available` (programme step 0).
- Guests never use the Supabase sign-in. Every guest call goes through SECURITY DEFINER functions that check the guest's visit token; guests get no table grants (rule 81). Guest codes and visit tokens are stored hashed.
- The v963 guest tokens were never usable (no guest page existed), so no one loses access: guests invited before this module are re-invited.
- Files are served from private Storage through short-lived signed links created by a server function after the visit token is checked.
- Emails, the reminder and the 12-month clean-up go through the job catalogue and the single tick (rule 80).
- New reference columns (evidence items, sign-offs) get Admin ID generation rules and display-ID triggers (rule 16.2); URLs use them (rule 16.1).
- Set-up and team pages follow the UI rules (routed pages, audit tab, field help, exports, table / card toggle, back button, success modal, unsaved-changes guard). The guest page is the exception to the app chrome: it is a stand-alone page.

## e) Testing decisions

- **SQL tests (rolled back):** module off → refused; guest code flow (right / wrong / expired / too many tries); visit token expiry and revoke; a guest can only read their own portal and only published items and switched-on sections; shared risks / issues only; send-for-sign-off refuses a not-completed milestone; accept stamps; reject stamps and reopens; the evidence snapshot is kept; a second decision on the same milestone is refused; team roles (member drafts, PM publishes); guest limits enforced; reminder once; activity clean-up keeps sign-offs; Simulator practice client accepts / rejects by rule; another organisation is refused.
- **Unit tests:** guest-page service (code, visit, section loading), evidence picker, sign-off form (comment required), wording by audience, practice-client rule.
- **Tenant probe:** every new table (public and sim) read as an outsider must return 0 rows; guest-only tables refuse every client read.
- **End-to-end:** programme D5 — tests first; one test, PE-01, in Chromium, Firefox and Edge, run on its own with the module on: the PM sets up a portal and invites a guest; a member adds evidence, the PM publishes it; the PM sends a completed milestone; the guest opens the link, confirms the emailed code (read through the service role in the test), sees only published evidence and switched-on sections, rejects with a comment → the milestone is reopened and the PM is told; the PM completes and sends it again; the guest accepts → "Client accepted"; revoke → the guest is shut out. Simulator: "View as client" and the practice client's decision.

## f) Out of scope

- Guest messages, questions or comments other than the sign-off comment (P14).
- Sign-off of invoices, evidence items or anything other than milestones (P4).
- Guests editing project data, uploading files, or paying invoices.
- Changes to the Guest Collaborators feature (P1).
- Each portal having its own branding separate from the organisation's (P12).
- Donor report formats themselves (module 7 builds them; this module only publishes PDFs).
- WhatsApp / SMS to guests (module 5 covers team members only).
- Planner (programme D4).
- Custom domains for the portal address.

## g) Further notes

- **Facts found in the codebase (2026-12-31):**
  - Portal tables: `public.client_portal_configs` (project_id, portal_name, portal_slug unique, branding_config, is_active), `client_portal_sections` (section_key, is_visible, sort_order), `client_portal_guests` (guest_email, access_token_hash, expires_at), `client_portal_sessions` (pages_viewed) — SQL v644; Simulator mirrors keyed on `practice_project_id` — SQL v963h.
  - Set-up screens: `apps/*/src/modules/pmis-gaps/pages/ClientPortal*.jsx`, service `apps/platform/src/services/clientPortalService.js`; routes under `pm/settings/client-portal` and `pmo/admin/client-portals`. Default sections in `ClientPortalDetailPage.jsx` are a hard-coded list (to move to data, rule 25.1).
  - Milestones: both apps' Milestones register uses `public.milestones` / `sim.milestones` (status `planned` / `at_risk` / `achieved` / `missed` / `slipped`, `actual_date`). `project_milestones` belongs to the Gantt. "Completed" in P5 means status `achieved`; reject sets it back to `planned` (checked 2026-12-31, plan §1).
  - Invoices: `public.client_invoices` (v1578) — invoice_reference, status, dates, currency, net / tax / gross, amount_paid; `sim.client_invoices` exists.
  - Branding: `public.organisation_branding` (logos, colours, per account).
  - Stakeholders: `public.stakeholders` (name, email, organisation); client contacts: `public.client_contacts`.
  - Reports: `public.highlight_reports`, `sim.practice_highlight_reports`.
  - Evidence sources: `local_register_record_attachments` (storage_bucket, storage_path), field-capture photos (bucket `field-capture-photos`, module 4).
  - Status for the Overview: `project_status_updates` / `sim.practice_project_status_updates` (module 5).
- Builds on: module access (step 0), module 4 (photos), module 5 (status updates, job worker email handler), background jobs (v1352). Module 7 publishes into the Reports section.
- Owner actions before switching on: none beyond the usual SQL run and the email sender already used by the job worker.
