# PS-05 — Example Consulting Ltd: organisation setup, people, integrations and data rights (Platform, Simulator, Planner, Admin)

**Gate:** v1360 production-readiness gate · **Apps:** Platform, Simulator, Planner, Admin · **Browsers:** Chromium,
Firefox · **Spec:** `e2e/scenarios/PS-05-organisation-setup-integrations.spec.js`

## 1. Story

The Account Owner of Example Consulting Ltd sets the organisation up: regional settings, branding, roles, people and
integrations (API key, webhook, SSO domain). A learner uses the Simulator, a small team uses the Planner edition, and
the owner exercises the organisation's data rights (export, then a deletion request that support handles and cancels).
This case study proves the SaaS foundations and the Admin flows behind them.

## 2. Personas

| Persona | Role / app | Test user |
|---|---|---|
| Owner | Account Owner (Platform) | `e2e.owner@company.example` |
| Invitee | Invited Team Member | `e2e.invitee@company.example` |
| Learner | Simulator learner | `e2e.learner@company.example` |
| Planner | Planner edition owner | `e2e.planner@company.example` |
| Support | Admin app system admin (two-factor) | `e2e.admin@company.example` |

## 3. Starting point

Reset test organisation (Platform edition) and a separate reset Planner test workspace. No webhooks, keys or SSO
connections. Outbound email suppressed for both.

## 4. Steps

Screenshots `PS05-<nn>-<name>`; PS-01 form checks a–f on every form.

| # | Persona | App | Action | Checks |
|---|---|---|---|---|
| 01 | Owner | Platform | Account › Regional & Format Settings: currency AED, date D MMM YYYY, time zone Asia/Dubai, week starts Sunday | Currency and time-zone pickers searchable (rule 69); dates across the app switch format |
| 02 | Owner | Platform | Organisation › Branding: colours and logo | Buttons take the brand colour; table reference text does not (rule 72) |
| 03 | Owner | Platform | Manage roles › New custom role *Delivery Lead* with menu bundle | Routed page; URL carries the role name (rule 16.3); Audit tab |
| 04 | Owner | Platform | Invite *e2e.invitee* as Team Member | Duplicate invite refused; seat limit message when at the limit |
| 05 | Invitee | Platform | Accept the invitation (link from the suppressed email record) and sign in | Lands in the organisation with the Team Member sidebar |
| 06 | Owner | Platform | Integrations › API keys: service account, key with `projects:read`; call `/v1/ping` and `/v1/me` from the test | Key shown once; calls return 200; Revoke asks first; revoked key → 401 |
| 07 | Owner | Platform | Integrations › Webhooks: endpoint `https://hooks.company.example/nidus` | `http://` refused; Deliveries list shows queued delivery; private address refused by the worker |
| 08 | Owner | Platform | Integrations › Single sign-on: connection for `company.example`, Verify domain | TXT record shown; verification fails (no record) with a reason; Require SSO not offered until verified |
| 09 | Invitee | Platform | Open Integrations directly | Refused (admins only) |
| 10 | Owner | Platform | Data export & deletion › Request export | Ready within the run (job run on demand); ZIP downloads; README and dictionary present |
| 11 | Owner | Platform | Request deletion with a reason | Waiting for approval |
| 12 | Support | Admin | Sign in with two-factor code; Organisation detail › Data & compliance: place legal hold → approve refused; lift hold; approve with reason; then Cancel | Every action needs a reason; organisation never locked |
| 13 | Support | Admin | Background jobs › Run now on *Organisation deletion lifecycle* | Run recorded with a result |
| 14 | Learner | Simulator | New practice project, 5 tasks, 1 risk, 1 change | Same form checks as Platform; Simulator data never appears in Platform |
| 15 | Planner | Planner | Sign in; workspace; project; tasks with dates; members page | Planner sidebar only; Planner limits enforced; regional date input |
| 16 | Owner | Platform | Sign out everywhere; sign back in | Session restored; no console errors |

## 5. Pass criteria

All steps pass in both browsers; security refusals hold (non-admin, unverified domain, revoked key, private webhook
address); no organisation is locked or deleted; no console / page errors; D7 limits.

## 6. Features covered

Regional & Format Settings, branding, custom roles, invitations, public API keys and calls, webhooks, SSO domain
verification, organisation data export and deletion request, Admin two-factor sign-in, legal hold, deletion approval /
cancel, background jobs Run now, Simulator separation, Planner edition.
