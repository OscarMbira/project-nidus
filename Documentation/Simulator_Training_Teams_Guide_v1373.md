# Simulator for training buyers — Guide (v1373)

Add-on module `sim_training_buyers` (module 8 of v1363), Simulator only. PRD `projectprd/v1373_simulator_training_buyers_PRD.md`, plan `projectplan/v1373_simulator_training_buyers_plan.md`.

## What it does

- **Team seats.** A training provider, employer or college buys seats for a group of learners through Paynow, monthly or yearly, priced per seat. They can renew, or add seats part-way through a period (charged pro rata for the days left). The buyer owns the team.
- **Instructors.** The owner invites instructors by email (any email address). An instructor accepts the invitation from the link and then sees the cohorts they are named on.
- **Cohorts.** Dated groups of learners (start and end date), each with its own instructors. A cohort can ask an instructor to confirm each certificate before it is issued.
- **Assignments.** A learning path or a scenario (with a role and an optional pass mark), with a due date and instructions. Learners are reminded before the due date (3 days by default) and once when it is overdue. Instructors get a weekly digest.
- **Results by competency.** For each learner, the owner and instructors see runs, scores and the AI Assessor's level for each competency (Not rated, Developing, Competent, Advanced). They only see results from the day the learner joined until the seat was revoked. Learners are told this before they join.
- **Certificates.** Only the server awards them (job `sim_training.certificate_check`), when a learner finishes the role's learning path and is competent overall, or passes the template's scenario. When the cohort needs confirmation, the instructor approves or returns the request with a comment (rule 53). The owner or an instructor can revoke a certificate, with a reason. Learners keep their certificates after a team ends.
- **Public certificate check.** Anyone can open `/verify/<number>` without signing in. It shows the title, learner name, issue date, status (Valid / Revoked) and competency levels. The printable certificate carries a QR code to this page.
- **Inviting learners.** One at a time (with cohorts), or in bulk from an Excel, CSV or JSON template with a legend (rule 71). Bulk invites run in two steps: check the file (seats left, bad or duplicate emails, unknown cohorts), then send.
- **Expiry.** When the paid period ends, the team goes into grace for 14 days by default. During grace it is read-only: no new invites, assignments or team runs. After that the team ends and history is kept for 12 months. The owner is reminded 14 and 3 days before the end.

## Who can do what

| Person | Can |
|---|---|
| Team owner (the buyer) | Everything on the team: seats, instructors, cohorts, assignments, results, certificate confirmations and revokes, renew / add seats, payment history |
| Instructor | Cohorts they are named on: assignments, learners' results, confirm / return / revoke certificates |
| Learner (claimed seat) | My training: assignments, competencies, certificate requests, certificates |
| Anyone | Certificate check page |
| Admin (system) | System defaults, team list (no learner data), extend a team or add free seats with a reason, map Assessor criteria to competencies |

## Where people find it

| Page | Who | Where |
|---|---|---|
| Training team (tabs: Cohorts · Learners · Assignments · Seats and instructors · Certificates to confirm) | Owner, instructors; everyone else sees **Buy team seats** | Simulator sidebar, Home, after Certificates — `/simulator/practice-training-team` |
| Cohort / assignment (Audit details) | Owner, instructors | From the tabs — `…/cohorts/<ref>`, `…/assignments/<ref>` |
| Learner | Owner, instructors | Learners tab — `…/learners/<seat>` |
| Buy, renew, add seats | Anyone / owner | `…/buy` |
| Invite many | Owner | Seats tab — `…/invite` |
| My training + printable certificate | Learner | `…/my`, `…/my/certificates/<number>`; a "Set by your instructor" card on the Simulator dashboard and Learning page |
| Join a team | Invited learner | Invitation link (claim page, with the results notice) |
| Certificate check | Anyone | `/verify`, `/verify/<number>` |
| Training Teams | Admin | Admin › System — `/system/training-teams` |

The menu shows only when the module is switched on in Admin (the `module.sim_training_buyers` flag). The old Team Seats dashboard (`/simulator/team/dashboard`) and Certificate Administration (`/simulator/admin/certificates`) now redirect to Training team.

## Settings and who sets them

Admin sets the system defaults (Training Teams › Defaults).

| Setting | Default | Range |
|---|---|---|
| Minimum seats to buy | 5 | 1–500 |
| Remind learners before due | 3 days | 1–30 |
| Renewal reminders | 14 and 3 days | list of days |
| Grace after the paid period | 14 days | 0–60 |
| History kept after the team ends | 12 months | 1–60 |
| Assessor level for Developing / Competent / Advanced | 2 / 3 / 4 | 1–4, in order |
| Score used when a run has no Assessor rating | 70% | 1–100 |

## Owner setup (one time)

1. Run the SQL in this order: `SQL/v1741_sim_training_foundation.sql` → `v1742_sim_training_functions.sql` → `v1743_sim_training_jobs.sql` → `v1744_sim_training_menus.sql` → `v1746_sim_training_field_help.sql`. Then run Admin `E:\project-nidus-admin\SQL\v291_training_teams_admin.sql`. Then `SQL/v1745_sim_training_rubric_mapping.sql`, then `v1747_sim_training_seed.sql` (a sample team on the oldest user; skipped when there are no users). Last, `v1748_sim_training_tests.sql`: it runs inside BEGIN … ROLLBACK, and every test should print PASS.
2. Set the Edge Function secret `SIMULATOR_SITE_URL` (the Simulator's public address, used for links in emails). Redeploy `background-job-worker` and `paynow-webhook`.
3. In Admin's plan catalogue, set the per-seat prices on the two `sim_team` rows (monthly, yearly) and make them active.
4. Check `/verify/<number>` opens without signing in. Then switch the module on in Admin › System › Modules.
5. Run the tenant probe (`node e2e/tools/tenant-probe.mjs`), the v1452 menu audit, and the TB-01 gate in Chromium, Firefox and Edge.

## Security notes

- The training tables have no client grants and row-level security is on. The Simulator reaches them only through `sim.tb_*` SECURITY DEFINER functions, which check the caller's team role.
- Certificates can no longer be inserted from the browser. `issueCertificateIfEligible` is gone, and only the server job issues them.
- `sim.tb_verify_certificate` is the only function granted to `anon`. It returns no email or user ID.
- The old v74/v77 corporate licence / white-label tables are locked (RLS on, no client access).
- The old `invite_team_seat` RPC is revoked from clients. Invites go through `sim.tb_invite` / `sim.tb_invite_bulk`.
