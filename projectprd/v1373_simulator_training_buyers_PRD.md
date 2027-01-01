# v1373 — Simulator for training buyers: instructor view and certification path (PRD)

**Programme:** v1363 differentiator modules, module 8 · **Module code:** `sim_training_buyers` (already in the module catalogue, SQL v1684, apps Simulator only) · **Status:** Decisions agreed 2027-01-01 (T1–T15 and T6a, T9a answered by the owner); awaiting owner review of this PRD · **Date:** 2027-01-01

Apps (programme D4): Simulator only (T10: no Platform view in this module). Planner is not in scope. Admin holds system defaults and a team list (T11).

---

## Facts found in the codebase (not decisions)

- **Team seats (live model, SQL v741–v748).** `sim.team_subscriptions` (owner, seat limit 25, status, expiry; no organisation column) and `sim.team_subscription_seats` (invited email, user, invited / claimed / revoked, 14-day token). Only the owner manages seats; no manager or instructor role. Claiming a seat creates a `simulator_subscriptions` row of plan type `team`. Owner page `TeamSeatsDashboard.jsx` (invite, list, revoke — no learner progress) at `/simulator/team/dashboard`, claim page at `/simulator/team/claim`; neither has a menu item. **Nothing in the code creates a team subscription** (no purchase, webhook or Admin path).
- **Collaborative mode** (v743–v748): team sessions with portfolio / programme / project manager roles and a coordination score; needs an active team seat.
- **Corporate licences (older model, SQL v74/v77).** `sim.corporate_licenses`, `corporate_users` (admin / manager / member), `corporate_dashboard` view. No RLS policies; used only by unrouted root `src/` files. Not live.
- **Scores.** `sim.simulation_runs` (total / max score, selected role), `sim.module_scores` (per module or competency, strengths, improvements), `sim.role_competencies` (weights per role, v734), AI Assessor (v1286: `scenario_rubrics`, `ai_assessments` with level 1–4 per criterion and evidence, `ai_run_score(run)` blends rule and assessor scores). Learners read only their own assessments. `saveCompetencyScores` exists but nothing calls it.
- **Certificates.** `sim.certificates` (types: module_completion, role_mastery, methodology_expert, professional, verified; number, verification code, score, grade, pdf/badge url; learners insert their own rows). Rules in `sim.certificate_templates` (five role templates: min score, required modules; plus collaborative practice ≥ 70 coordination). Eligibility = learning path 100% + a run at the minimum score. **Faults:** the issue functions are never called; the client inserts the certificate itself; the collaborative type breaks the type check; `CertificateAdmin.jsx` reads columns that do not exist; the verify page and PDF exist only in unrouted root code and no public read is allowed.
- **Learning paths.** `sim.learning_paths` per role (modules, prerequisites), `sim.learning_path_progress` (own rows), pages `/simulator/learning` and `/simulator/learning/module/:id` (finishing a module records 100).
- **No instructor, trainer, cohort or class views exist** (only marketing text). Leaderboard exists (v70) but is public ranking, not class tracking.
- **Roles:** `simulator_admin`, `sim_pmo_admin`, `sim_project_manager`, `sim_team_member`, `simulator_user`. No instructor role.
- **Module access:** `sim_training_buyers` is Simulator-only; plan key `simulator:team` covers anyone holding a claimed seat on an active team subscription; Simulator checks pass no organisation, so per-organisation overrides do not apply.
- **Platform:** nothing in `public` reads Simulator runs, certificates or progress.
- **Paynow:** Planner already buys seats through `paynow-initiate` with `metadata.product`; `paynow-webhook` re-checks the amount against `subscription_plans` before creating the subscription and is idempotent on the Paynow reference. v741 says a Simulator team plan lives in that catalogue (`plan_type='team'`); whether a priced row exists is to be confirmed in the plan.
- **Rubric ↔ competency:** `sim.scenario_rubrics` criteria (`criterion_key`) have no link to `sim.role_competencies` (`role_id`, `competency_key`, weight).

## a) Problem statement

Companies, universities and training providers buy the Simulator to train project staff. Today they can buy seats and invite people, but after that they are blind:

- the person who bought or runs the training cannot see who has started, how far each learner has got, or how they scored;
- there is no class (cohort) to group learners by intake, team or course date, and no way to set work with a due date;
- certificates prove only that a learner clicked through modules; the award rules exist but are never applied, the learner's own browser writes the certificate, and nobody outside can check a certificate is genuine;
- so a training buyer can show attendance, not competence, and cannot justify renewing seats.

## b) Solution

Turn Simulator team seats into a training workspace a buyer can purchase, run and prove results from:

1. **Buy seats online** with Paynow (per seat, monthly or yearly, pay to renew); the buyer becomes the team owner.
2. **Instructors and cohorts** on top of team subscriptions: the owner names instructors by email; owner and instructors group seat holders into named, dated cohorts.
3. **Invite learners** one at a time or by bulk upload, straight into cohorts; the server sends invites.
4. **Instructor view:** per cohort, each learner's progress, competence level per competency (from AI Assessor levels), runs, evidence and certificates; who is behind.
5. **Assignments** of learning paths or scenarios with due dates and pass marks; reminders and a weekly instructor digest run as background jobs.
6. **Certificates awarded by the server** against published rules, optionally confirmed by an instructor; a public verification page, PDF with QR code, and revoke.
7. **Exports** of cohort results; **Admin** defaults and a team list; existing certificate faults fixed and unused corporate tables locked.

## c) User stories

**Buying and seats**
1. As a training buyer, I choose a number of seats (at least the minimum, default 5) and monthly or yearly, see the price from the catalogue, pay with Paynow, and become the team owner.
2. As a team owner, I am reminded 14 and 3 days before expiry and renew by paying again; after expiry my team is read-only for the grace period (default 14 days), then seats end.
3. As a team owner, I add seats mid-term and pay the remaining months pro rata; I can reduce seats only at renewal.
4. As a team owner, I invite a learner by email and choose their cohort(s).
5. As a team owner or instructor, I bulk-upload learners (CSV / Excel / JSON template with a legend): email, name, cohort(s); I see a check step (seats left, bad emails, duplicates) and confirm before invites go out.
6. As a team owner, I revoke a seat and give it to someone else straight away.

**Instructors and cohorts**
7. As a team owner, I am always an instructor, and I name more instructors by email; an instructor does not use a seat unless also given one.
8. As a team owner or instructor, I create a cohort with a name and optional start / end dates, add learners, and add instructors; a learner can be in several cohorts.
9. As an instructor, I see only the cohorts I teach; the owner sees all.

**Seeing results**
10. As an instructor, I see each cohort's learners: progress on their learning path, last activity, best score, competence level per competency, assignments done / overdue, certificates.
11. As an instructor, I open one learner and see each run, scores by competency, and the AI Assessor's level, reason and evidence per criterion.
12. As an instructor, I see only work the learner did while holding the team seat; after the seat ends I keep a read-only record of that period.
13. As a learner, I am told on the claim page and my dashboard that my team's instructors can see my results.
14. As a learner, I see my level per competency: Not yet / Developing / Competent / Advanced.

**Assignments**
15. As an instructor, I set a learning path or a scenario (with the role to play) for a cohort, with an optional due date and pass mark.
16. As a learner, I see "Set by your instructor" with due dates on my dashboard and in Learning.
17. As a learner, I am reminded a set number of days before an assignment is due and once when it is overdue (in-app and email).
18. As an instructor, I get a weekly digest of who is behind.
19. An assignment is done when the path is complete, or a finished run of that scenario is at or above the pass mark.

**Certificates**
20. As a learner, I receive a certificate from the server when I meet the published rules; I cannot create one myself.
21. As an instructor, I can set a cohort to "instructor confirms"; the certificate then waits until an instructor approves it with a comment (rule 53) or returns it with a comment.
22. As anyone, I open /verify/<certificate number> without signing in and see the title, learner name, issue date, status and competency levels.
23. As a learner, I download my certificate as a PDF with its verify link and QR code.
24. As an instructor or owner, I revoke a certificate with a reason; verification then shows "Revoked".
25. As a learner, I keep my certificates and my own results after my seat ends.

**Exports, Admin, faults**
26. As an instructor or owner, I export a cohort's results (Excel, CSV, PDF, Word, PowerPoint, JSON, XML, Print) and one learner's record.
27. As Admin staff, I set system defaults (minimum seats, reminder days, renewal reminder days, grace days, competence thresholds) with a reason, audited.
28. As Admin staff, I see a list of team subscriptions (owner, seats used / limit, expiry, payments) without learner names or results, and extend expiry or add seats with a reason.
29. As Admin staff, I link each AI Assessor rubric criterion to a role competency in the existing rubric editor.
30. As the system owner, I switch the module on or off from Admin and tie it to plans.

## d) Implementation decisions

- **T1 Base:** team subscriptions (v741–v748). Corporate licences (v74/v77) are not used.
- **T2 Instructors:** the owner is always an instructor; the owner names more by email (any person, signing in with their own account); several per team; instructors do not use a seat unless also given one.
- **T3 Cohorts:** name, optional start / end dates, own instructors (default the creator); many cohorts per learner; owner and instructors create them; an instructor sees only cohorts they teach, the owner sees all.
- **T4 Visibility:** instructors of the learner's cohorts and the owner see progress, runs, scores by competency, AI Assessor levels with reasons and evidence, and certificates — only for work done while the seat was claimed (between claim and revoke / team end). Notice on the claim page and learner dashboard. Nothing from before the seat or other plans.
- **T5 Assignments:** learning path or scenario (+ role) per cohort, optional due date and pass mark. Daily background job (rule 80, `organisation`-style time basis per learner) reminds N days before due (default from settings) and once overdue, in-app + email; weekly instructor digest. Done = path complete or a finished run at / above the pass mark.
- **T6 Competence:** per competency of the learner's role, from AI Assessor levels (1–4) of criteria mapped to that competency over the best recent assessed runs: below 2 Not yet · 2 Developing · 3 Competent · 4 Advanced. Competent overall = every weighted competency at 3 or above. Scenario without a rubric: run score ≥ 70% counts as Competent. Thresholds are Admin defaults.
- **T6a Mapping:** optional `competency_key` on each rubric criterion, set in Admin's rubric editor (reason + audit). This module seeds a mapping for existing rubrics by matching names, for Admin to review. Unmapped criterion → overall level only; competency with no mapped criterion → "Not assessed", left out of Competent overall.
- **T7 Awarding:** the database checks the published rules (learning path complete + Competent overall, or the template's pass mark) when a run or module finishes and issues the certificate; learners lose insert rights. A cohort can require "instructor confirms": the certificate waits for an instructor's Approve / Return with a mandatory comment (rule 53). Non-team learners: automatic.
- **T8 Verification:** public page `/verify/<certificate number>` (no sign-in) through one SECURITY DEFINER function returning only title, learner name, issue date, status, competency levels. Browser PDF via the shared export engine with verify link + QR code. Revoke by instructor or owner with a reason.
- **T9 Purchase:** self-purchase with Paynow, reusing the Planner pattern (browser starts `paynow-initiate` with `metadata.product = 'sim_team'`; `paynow-webhook` re-checks the amount against the catalogue and creates or changes the team; idempotent on the Paynow reference).
- **T9a Terms:** price per seat per month or year from the plan catalogue (Admin sets prices). Minimum seats (default 5). No automatic charging: reminders 14 and 3 days before expiry (background job), renew by paying again; after expiry read-only for the grace period (default 14 days), then seats end. Add seats mid-term = remaining months pro rata; reduce only at renewal.
- **T10 Platform:** no Platform view of Simulator results in this module (needs an organisation ↔ team link and staff consent; later amendment).
- **T11 Admin:** page "Training Teams": system defaults (minimum seats, reminder days before due, renewal reminder days, grace days, competence thresholds) with reason + audit; read-only team list (owner, seats used / limit, expiry, payments; no learner names or results); extend expiry or add seats with a reason. Prices stay in the plan catalogue. Narrow cross-schema exception recorded in CLAUDE.md (both repos).
- **T12 Faults:** widen the certificate type check (add `collaborative_session`); remove learner insert on `sim.certificates`; replace the client issue functions with the server rule; repair `CertificateAdmin.jsx` to real columns (or remove if unreachable); switch on RLS with no client access on the unused v74/v77 corporate / white-label tables (not deleted).
- **T13 Menus:** one Simulator sidebar item "Training team" (owners and instructors only; catalogue + placement per rule 75) opening a tabbed page: Cohorts · Learners · Assignments · Seats · Certificates to confirm. Learners: "Set by your instructor" on the dashboard and in Learning. "Buy team seats" on the plans page and the Team page. `/verify/<number>` has no menu.
- **T14 Seat end:** the learner keeps certificates and own results; the team keeps a read-only record of work done while the seat was held, nothing after; a revoked seat can be reused at once; after the team's grace ends the owner can open and export history for 12 months.
- **T15 Invites:** single invite with cohort choice, plus bulk upload (CSV / Excel / JSON with legend, rule 71) in a multi-step flow (upload → check → confirm); invite emails sent by the server (background job), not the browser.
- **Rules carried as usual:** routed pages (rule 65), Audit tab (rule 63.1), display IDs for cohorts and assignments (rule 16.2, Admin ID rules), field help (rule 76), regional dates (rule 79), exports (rule 38), tenant isolation (rule 81), module check on every RPC (`sim.module_available('sim_training_buyers')`), hold/draft for long forms where relevant (rule 37).

## e) Testing decisions

SQL tests in one rolled-back block (owner, instructor, learner, outsider; certificate issuing and verification); unit tests for services and pages; tenant probe on the new tables; gate scenario TB-01 in Chromium, Firefox and Edge (owner names instructor → cohort → assignment → learner run → certificate issued → public verify).

## f) Out of scope

- Automatic recurring card charging (renewal is a new Paynow payment).
- A Platform competence view for PMOs (T10).
- LMS / SCORM integration, SSO for learners, white-labelling (v77 tables stay untouched).
- Live classroom features (chat, video).

## g) Further notes

- Corporate licence tables (v74/v77) are locked (RLS, no client access), not deleted (T12).
- To confirm in the plan: a priced `subscription_plans` row for the Simulator team plan (monthly and yearly); the Paynow webhook branch for `sim_team`; how seat end limits instructor views by date.
- Module PRDs v1365–v1372 are modules 1–7; this is module 8.
