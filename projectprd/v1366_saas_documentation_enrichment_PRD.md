# v1366 — SaaS documentation enrichment (PRD)

**Status:** Implemented 2026-12-30 (D1–D16) · SQL v1696–v1698 applied · **Date:** 2026-12-30  
**Plan:** `projectplan/v1366_saas_documentation_enrichment_plan.md`  
**Sources:** Codebase audit 2026-12-30 of `Documentation/`, `public/Documentation/`, help routes, Help button, `help_articles`, `documentation_guides`, field help (v1345), Planner and Admin docs. SaaS support-deflection practice: task-first help, searchable knowledge base, in-product answers, troubleshooting, and a last-resort contact path.

This PRD covers customer and operator self-serve documentation. It does not rewrite the engineering runbooks in `Documentation/`.

---

## a) Problem statement

Users raise queries when they cannot finish a task from what the product shows them. Project Nidus already has a large documentation folder, field-level ⓘ help, a Help button, and a public documentation page. Those pieces do not yet form a SaaS knowledge base a customer can use without asking.

Facts from the 2026-12-30 audit:

| Existing piece | What it does today | Why users still ask |
|---|---|---|
| `Documentation/` (421 `.md` files) | Engineering and feature guides written as each change shipped (rules 21–22) | Most files are for builders: SQL, RLS, menus, implementation. Customers never see this catalogue. |
| Public docs UI `/documentation/:platform/:guideId` (`Documentation.jsx` + hardcoded `documentationService.js`) | Lists **13 Platform** guides and **3 Simulator** guides | Search matches title and category only. Planner has no docs route. The page chrome is a public marketing shell, not the signed-in app. |
| `public.documentation_guides` (SQL v100) | Index of those same 16 guides; content intended for Storage | Platform app code does not read this table. The live docs page uses the hardcoded map. |
| User guides that already exist (`*_User_Guide.md`, ~38 files, plus Getting Started / role guides) | Written for earlier product shapes | Many are dated January 2025, describe menus that no longer match the consolidated sidebar, and are **not listed** in the docs UI. |
| Field help (`public.field_help`, v1345, coverage check) | ⓘ on capture fields: purpose, examples, format | Answers “what is this field?”. Does not answer “how do I invite a member?” or “why is this module off?”. `learn_more_key` is almost unused (5 SQL files mention it). |
| Help button (Platform and Simulator `Layout`) | Search `help_articles`; links to User Guides, Help Center, Video Tutorials, FAQ, Contact Support | `/help`, `/help/faq`, `/help/tutorials`, `/help/contact` are **not routed** in the current Platform or Simulator apps. The legacy `src/pages/HelpCenter.jsx` is unreachable (rule 78). |
| `help_articles` / `help_categories` (SQL v58) | Tables, RLS, nine categories | Categories were seeded. **No article rows** were seeded. Search therefore returns nothing. |
| Help article page `help/articles/:slug` | Learn-more target | No menu item, no index, no related articles. |
| Planner | Field help on some forms; Ask Nidus widget | No Help button, no documentation route, no help centre. |
| Admin docs centre | Operator CMS; CI syncs module `docs/` to Storage | Starter files are placeholders (“Describe workflows… here.”). |
| `Documentation/Troubleshooting_Guide.md` | Common-issue list | Written for operators (session timeout settings, browser console), not for a customer finishing a task. |
| Guided tours (`guided_tours`, v58) | Schema exists | No productised first-run tour tied to current menus. |

SaaS products that keep support volume down do four things this product does not yet do together:

1. **Answer the job**, not the schema: getting started, role journeys, how-to tasks, troubleshooting.
2. **Put the answer where the user is stuck**: page help, empty states, error text, field Learn more.
3. **Make search find the body of the article**, including synonyms a customer would type (“can’t log in”, “invite”, “module greyed out”).
4. **Offer contact only after self-serve**, and record which articles failed so the knowledge base can be improved.

Rule 62 already requires a SaaS that needs little training. Rule 25.1 requires live help copy to come from the database. Rule 77 forbids real-looking names in examples.

---

## b) Solution

Build one customer knowledge base and one operator knowledge base, both driven by data, both reachable from inside the product.

**Customer knowledge base (Platform, Simulator, Planner)**

- A Help centre inside each signed-in app: search, categories, role filter, article page, FAQ, troubleshooting.
- Getting-started and role journeys rewritten against the **current** menus and screens.
- How-to articles for the tasks that generate the most first-week queries.
- Page-level “How to use this page” on the main screens, linking to the matching article.
- Field-help Learn more pointed at those articles where a longer explanation is needed.
- Public `/documentation/...` kept as the shareable, logged-out copy of the same customer guides.

**Operator knowledge base (Admin)**

- Replace placeholder Admin docs with task guides for organisation support, modules, billing, and documentation CMS.

**Keep engineering docs where they are**

- `Documentation/` remains the builder and operator runbook store. Customer articles may cite a guide; they do not dump SQL or internal version history on the customer.

**Support deflection loop**

- Article “Was this helpful?”
- Failed searches stored (query text, app, timestamp; no record content).
- Contact path only after search, with the last query attached so a human is not asked to start from zero.

Content is written in plain language, current UI labels, and rule 77 examples. Live labels and article text are database (or Storage) content, not hardcoded React copy (rule 25.1).

---

## c) User stories

1. As a new Account Owner, I open Help and follow Getting started from signup to first project without asking support.
2. As a Project Manager, I open Help for my role and see the tasks I actually do this week: plan, assign, risks, issues, reports.
3. As a Team Member, I find how to update my tasks, log time, and submit a week, without reading a Project Manager guide.
4. As a PMO Admin, I find how to invite people, set roles, switch modules, and read organisation reports.
5. As a Simulator learner, I find how to start a scenario, what a score means, and how to resume a run.
6. As a Planner user, I open Help from the Planner shell and find schedule, import, baseline, and trial/upgrade answers.
7. As an Admin operator, I open Admin docs and follow a real task (early access for a module, ownership transfer, publish a site section).
8. As any signed-in user, I press the Help button, type the words I would say to support, and get matching articles from the article body.
9. As a user on a main screen, I open “How to use this page” and land on the article for that screen.
10. As a user filling a field, Learn more opens the article that explains the surrounding task, and my unsaved form stays open.
11. As a user who hits an empty list or a permission error, the screen tells me the next step and links to the article.
12. As a user who cannot find an answer, I use Contact Support after search, and the form already knows what I searched for.
13. As a user, I mark an article helpful or not, so weak articles can be rewritten.
14. As a visitor who is not signed in, I can still read Getting started and pricing/trial answers on the public documentation pages.
15. As a support owner, I see failed searches and unhelpful votes, so I know which article to write next.
16. As a builder of a later feature, I ship the customer how-to with the feature, so the knowledge base does not go stale.

---

## d) Implementation decisions (approved 2026-12-30)

| ID | Decision | Recommendation |
|---|---|---|
| D1 | Audience split | Three stores: **customer** articles and guides; **Admin operator** guides; **engineering** files stay in `Documentation/` and are not listed in the customer Help centre. |
| D2 | Customer content source of truth | `public.help_articles` + `help_categories` for task articles, FAQ, and troubleshooting. Longer guides stay markdown, indexed by `public.documentation_guides`, served from the existing public/Storage path. The Help centre reads the database, not a hardcoded React list (rule 25.1). |
| D3 | Where Help lives | Signed-in Help centre at `/platform/help`, `/simulator/help`, `/planner/app/help`. Public guides stay at `/documentation/:platform/:guideId`. Repair the Help button so every link it shows has a live route. |
| D4 | Apps in this change | Platform, Simulator, Planner, and Admin operator docs. Platform–Simulator parity (rule 34.1). Planner gets the same Help centre pattern with Planner-only articles. |
| D5 | Content model | Diátaxis-style set: Getting started (tutorial), How-to (task), Reference (statuses, roles, limits), Troubleshooting / FAQ. Each article: who it is for, when to use it, numbered steps with current menu labels, what success looks like, related articles. |
| D6 | First content wave | Getting started per product; role journeys (Owner, PMO Admin, Project Manager, Team Lead, Team Member, Simulator learner, Planner user); top how-tos (invite, create project, schedule, baseline, RAID, approvals, time, export, billing/trial, module switched off, early warning); troubleshooting for login, invite, permission, empty module, import failure. |
| D7 | Search | Search title, excerpt, body, tags, and a synonym list. Failed queries are stored. Title-only filter on the old docs page is replaced for signed-in users by the Help centre search. |
| D8 | In-product placement | Help button on Platform, Simulator, and Planner. Page-level help on the main list/dashboard screens in wave 1. Field Learn more filled for the fields that belong to those wave-1 tasks. Empty states and the most common permission errors link to an article. |
| D9 | Videos | Wave 1 is written help. The Help button stops offering Video Tutorials until real videos exist. |
| D10 | Contact | Keep Contact Support as the last step. Prefill the last search. Do not add a new ticket product in this change; use the existing support/contact path. |
| D11 | Feedback | Reuse `help_feedback` / article helpful counts. Add a failed-search table. No customer record text in those rows. |
| D12 | Authoring | Wave 1 articles seeded by SQL (idempotent). Admin CMS remains the later edit path. Engineering `Documentation/` files are updated only when a customer article needs a matching operator note. |
| D13 | Stale user guides | Rewrite the guides the Help centre lists. Leave unlisted historical `*_User_Guide.md` files in place until a later clean-up; do not show them to customers. |
| D14 | Maintenance rule | After this change, a new customer-facing feature ships with its how-to article (or an update to an existing one) in the same change, the same way field help already ships with a field. |
| D15 | Examples | Rule 77: role titles, Example organisations, `.example` emails, familiar cities. |
| D16 | Language | English only in this change. |

---

## e) Testing decisions

Done means a signed-in user in each app can open Help, search a first-week task, open the article, and follow steps that match the live UI.

- Unit tests: Help centre search ranking, synonym match, Help button links resolve, page-help mapping, Learn more URLs.
- SQL tests: article seed idempotency; unpublished articles hidden; Planner can read published help rows through the existing allow-list pattern; failed-search insert is tenant-safe and stores no record payload.
- UI tests: Help centre loads; empty search; no-results state offers Contact; article helpful vote.
- Browser check: Platform, Simulator, Planner Help button → search → article; public Getting started still loads logged out; Admin operator Getting started is no longer a placeholder.
- Coverage check: every wave-1 main screen has a page-help article slug that exists and is published.
- REVIEW.md gates: no hardcoded live article bodies in React; no unreachable Help centre pages; theme-aware Help centre; Platform–Simulator parity.

---

## f) Out of scope

- Rewriting all 421 engineering files in `Documentation/`.
- Producing video tutorials.
- A new support-ticket product, live chat, or community forum.
- Using Ask Nidus as the documentation system (it may later cite articles; this change makes the articles exist).
- Translating the knowledge base.
- Publishing internal runbooks, SQL notes, or RLS design to customers.
- A full first-run guided tour of every menu (a short Getting started checklist is in scope; a tour engine revival is later).
- Cleaning unreachable legacy `src/pages/HelpCenter.jsx` except as needed so the new Help centre is the live page.

---

## g) Further notes

- The public documentation page currently uses `min-h-screen` with its own shell. The signed-in Help centre must sit in the app Layout and follow the theme-surface rule (inherit Layout grey).
- `documentationService.js` still lists a Simulator scenario guide whose file is a PRD (`PRD_Project_Management_Simulator.md`). Wave 1 replaces that customer entry with a learner how-to.
- Admin documentation CMS already exists; operator content is the gap, not the editor.
- After approval, implementation follows the plan slices. SQL numbers are chosen immediately before each file is created (rule 18.0). Current highest monorepo SQL is v1695; current highest plan/PRD is v1365, so this work is v1366.
