# Nidus sales funnel slide brief

**Purpose:** Source document for Claude (or any slide tool) to build a PowerPoint sales deck for the YouTube funnel covering **Platform**, **Simulator**, and **Planner**.

**Audience of the deck:** Project sponsors, PMOs, training buyers, and small teams who currently run delivery in spreadsheets, boards, or a scheduler.

**Source of product facts:** Project Nidus codebase, `ROADMAP.md`, `Documentation/Core_PM_and_Industry_Menu_Taxonomy.md`, and the PRDs named in this file. Competitor notes come from public 2026 product pages.

**Date of analysis:** 29 December 2026.

**Pitch rule:** Name the buyer’s pain first. Show the screen that removes it second. Feature lists lose to a sponsor who cannot answer “will we finish on time, and how sure are we?”

---

## Instructions for Claude (slide creation)

Create a PowerPoint deck from this file. Follow these rules:

1. Build **one master sales deck** of about 18–22 slides, using the slide-by-slide specification in Section 8. Do not invent extra product claims.
2. Keep **on-slide text short**. Put the longer explanation in speaker notes.
3. Pitch **problems**, then the change Nidus makes. Do not open with a feature dump.
4. Use the **three products** as three rooms of one story: Simulator (practise), Planner (schedule), Platform (govern live delivery).
5. Use **tables** where this brief already has a comparison. Do not turn tabular comparison into a run of “Label: value” lines.
6. Apply the **Do not claim** list in Section 7 on every slide. If a claim is not in this brief, leave it out.
7. Do **not** put the production-gate warning on a customer-facing slide. Keep it in speaker notes for the presenter, or on an internal appendix slide marked “Presenter only”.
8. Use fictional example organisations only if a sample is needed (for example “Example Freight Ltd”). Do not invent customer logos or real company names as Nidus customers.
9. Suggested visual style: clean, dark-capable, high contrast. One idea per slide. Prefer a short headline, three bullets, and one screenshot placeholder.
10. End with a clear call to action: Planner 14-day trial, Simulator cohort, or Platform organisation setup.

**Suggested deck title:** Stop reconstructing the project. Run it.

**Suggested subtitle:** Platform, Simulator, and Planner — one delivery system, three ways to start.

---

## 1. One-line pitch

Organisations lose control of delivery because the plan, the risks, the money, the people, and the decisions live in different files. Nidus puts that control in one governed system, lets teams practise before they touch live work, and lets a planning-only team start without buying a full PMIS.

**Spoken line:** If your finish date lives in a spreadsheet, your risks live in email, and your invoice lives in another system, you do not have a project. You have a reconstruction.

---

## 2. Three products, three buyer problems

| Product | Buyer | Problem to pitch | What the product is |
|---|---|---|---|
| **Platform** | PMO, sponsor, programme and portfolio leads | The PMO cannot trust the picture of live delivery. | Live projects, programmes, and portfolios. Governance, RAID, change, cost, time, quality, testing, billing, and industry registers on one tenant. |
| **Simulator** | Training firms, universities, PMOs onboarding staff | People learn on live projects, which is expensive. | Practice runs on the same screens as Platform, isolated in the `sim` schema. Mistakes stay in training. AI stakeholders, adaptive difficulty, and an assessor score the decisions. |
| **Planner** | Small teams and planners | A schedule tool becomes a dead end when the organisation later needs governance. | Full planning hub: critical path, baselines, workload, timesheets, levelling. Same database as Platform. Upgrade keeps every project. |

**Spoken line:** Most tools help a team track tasks. A PMIS has to help a sponsor decide: continue, change, or stop.

**Spoken line:** We do not train people on a toy and then hand them a different system. Simulator is the same job, without the live consequences.

**Spoken line:** Start with Planner if all you need is a schedule. If you later need governance, the projects stay where they are.

---

## 3. Problems Platform is built to solve

Use this table as the core of the “why buy” section. Each row can become one problem slide or one bullet on a grouped slide.

| Buyer pain | What goes wrong today | What Nidus changes | Screen to show |
|---|---|---|---|
| Nobody has one trusted status | Excel, email, and chat disagree. Sponsors get a slide, not the registers. | Dashboards drill to the records. Ask Nidus answers from the same data the user can already see. | Project dashboard with drill-through |
| The finish date is a hope | A Gantt exists, but float, holidays, and baselines are informal. | Calendar-aware critical path, baselines, look-ahead, variance, and what-if scenarios. | Plan Sheet with critical path |
| We do not know how sure we are | Risk is a 1–5 heat map. Contingency is a guess. | Probability, three-point ranges, Monte Carlo P50/P80/P90, tornado of drivers, recommended contingency. | Quantitative analysis P80 |
| People are double-booked | Overload is noticed after dates slip. | Workload vs capacity, then levelling proposals the PM can preview, apply, and reverse. | Workload, then levelling proposal |
| The portfolio funds the loudest project | Scores sit in a spreadsheet. Budget and capacity limits are applied by hand. | Score candidates, then pick the best set under budget, capacity, and must-do rules. | Portfolio optimisation scenario |
| Change happens in the corridor | Scope moves. The baseline does not. Impact is argued after the fact. | Change requests with scope, schedule, cost, resource, risk, quality, and benefits impact, then approval. | Change request with impact fields |
| Meetings create work that never lands | Minutes sit in Word. Risks and actions are retyped, or forgotten. | File to registers proposes RAID items from the transcript. Nothing saves until a person confirms. | File to registers |
| Hours are logged, invoices are elsewhere | Consultancies re-key timesheets into a billing tool. Margin is late. | Clients, rate cards, invoices, credit notes, revenue and margin on the same project. | Rate card and client invoice |
| Audit asks who approved this | Approvals are a forwarded email. Records have no human ID. | Justification required to approve or reject. Display IDs. Audit tab. Record lifecycle lock while unauthorised. | Approval with mandatory justification |
| Leaving a tool means starting over | Onboarding is re-keying. Old exports do not match the new template. | Migration Centre: template with legend, AI column match, mandatory dry-run, then commit. | Migration Centre dry-run |
| Staff cannot use the system without a course | PMIS roll-outs stall because every field is unexplained. | Field help on capture fields. Regional dates and money. Role menus that hide what a person does not need. | Field help on a capture form |
| Industry work is forced into generic tasks | A bank cutover, a site permit, or a donor grant does not fit a Kanban card. | Industry packs add the registers that industry actually runs, on the same PM core. | One deep industry pack |

---

## 4. Industry pains worth a dedicated video

FIN, CON, ICT, and NGO received later deep register builds. Healthcare, government, telecoms, energy, manufacturing, education, and retail have catalogue registers from the v950–v957 seeds. Lead YouTube with the four deep packs, then the others.

| Industry | Real-life problem | What to show on camera |
|---|---|---|
| Banking and financial services | Core replacement fails at cutover, data migration, and hypercare, not in the Gantt. | Migration runbook, cutover, go-live, hypercare, training, operational readiness. |
| Construction and engineering | Sites, permits, contractors, safety, and measured progress live outside the PM tool. Claims follow. | Site diary, permits with expiry, contractor performance, progress earned value, handover. |
| Information technology | Requirements, tests, defects, and go-live evidence are in four tools. Traceability breaks. | Requirements specification, architecture reviews, environments, cybersecurity, production readiness. |
| NGO and development | Donors want logframe results, grant conditions, and field evidence. A generic RAID log is not enough. | Donors, grants, field operations, logframe, M&E indicators, partners, impact. |
| Healthcare | Clinical readiness, accreditation, and workforce readiness decide whether a facility can open. | Clinical workstreams, accreditation, facilities, workforce and operational readiness. |
| Government | Public investment needs mandate, appraisal, appropriation, and procurement audit. | Policy alignment, investment proposal, budget appropriation, procurement audit. |

Industry catalogue in the product: Banking and Financial Services; Construction and Engineering; Information Technology; Healthcare; Government and Public Sector; Telecommunications; Energy and Utilities; Manufacturing; Education; NGO / Development; Retail; General Project Management.

---

## 5. Problems Simulator and Planner solve

### Simulator

Training firms and universities need practice that looks like the job. Classroom games last a day. Live projects are too expensive to learn on.

**Pitch:** Practise the same PMIS the organisation will run. Stakeholders remember earlier decisions. Difficulty adapts. The assessor explains the score. Certificates and leaderboards make the learning visible.

**On camera:** A Simulator run with an AI stakeholder, then the debrief.

### Planner

Small teams need a real schedule: dependencies, critical path, holidays, baselines, and hours. They do not want benefits, procurement, or industry packs on day one.

**Pitch:** Start with planning. Keep the data if you later need the full PMIS. Trial is 14 days, no card. When the trial ends the workspace is read-only, not deleted.

**Planner trial limits (from the product guide):** 3 projects, 5 members, 500 tasks per project, 20 AI plan drafts.

**On camera:** Planner trial, then the upgrade path to Platform.

---

## 6. Differentiation versus current PMIS tools

### Where Nidus sits

The market splits into four camps.

- Work boards (Monday, Asana, Smartsheet) win on ease.
- Desktop and enterprise schedulers (Microsoft Project, Primavera P6) win on CPM depth.
- Portfolio suites (Planview, Clarity) win on enterprise funding.
- Training simulators (SimulTrain) win on a one-day classroom game.

Nidus combines a governed PMIS, a practice twin of that PMIS, and a planning edition that upgrades without a data move.

### Differentiators that can be defended from the product

| Differentiator | Why a buyer cares | Who usually lacks it |
|---|---|---|
| Practice twin of the live PMIS | Staff learn the screens they will use on Monday. Live data stays untouched. | Monday, Smartsheet, MS Project, P6, Planview. SimulTrain is a game, not the operating system. |
| Planner to Platform with no re-key | A team can start small. The PMO can grow into governance later. | Most vendors force a product switch and a migration project. |
| Industry registers on one core | A bank, a contractor, and an NGO do not share the same control objects. | Generic work tools. P6 is strong on construction schedules, weaker as a full industry PMIS. |
| Local Register Engine | A PMO can add a standing register without waiting for a vendor release. | Closed PMIS products. Spreadsheet tools can add a sheet, without lifecycle or tenant isolation. |
| Quantitative risk on the live schedule | Sponsors get a confidence date and a contingency figure, not a RAG colour. | Monday and Smartsheet. MS Project needs add-ons. P6 Risk Analysis is a separate, heavy buy. |
| Levelling plus portfolio choice | The tool proposes how to fix overload, and which projects fit the budget. | Work boards show overload. Choice under constraints is usually Planview-class. |
| Client billing on the project | Time, rates, invoices, and margin stay with the work. | MS Project and P6. Monday needs another app. Clarizen / AdaptiveWork is the PSA specialist. |
| Governed AI drafts | Ask questions, draft highlight reports, file meetings, map import columns. A person still confirms. | Many tools now add chat. Few tie answers to row-level security, display IDs, and a confirm-before-write rule. |
| Low-training design | Field help, regional dates, searchable long lists, role menus. | P6 and Planview assume trained planners and a long implementation. |
| Paynow billing | Organisations that cannot pay by international card can still subscribe. | Most global PMIS vendors bill through Stripe or invoice in USD. |
| Tenant exit built in | Owner can export the organisation. Deletion is approved, delayed, and certificated. | Buyers in regulated sectors ask this in procurement. Many SaaS tools treat it as a support ticket. |

### Honest comparison by camp

| Camp | They win when | Nidus wins when | Do not claim |
|---|---|---|---|
| Monday / Asana / Smartsheet | The buyer wants a board this afternoon and light collaboration. | The buyer needs baselines, RAID, stage gates, audit, cost, and industry control. | That Nidus is simpler than a board for a five-person marketing team. |
| Microsoft Project | A planner lives in MPP files and Microsoft 365. Project Online retirement in 2026 is creating switchers. | The organisation needs the rest of the PMIS around the schedule, plus SaaS tenancy. | Desktop MPP fidelity or decades of planner muscle memory. |
| Primavera P6 | A megaproject contract requires a forensic CPM schedule and delay analysis. | The buyer wants usable governance, industry registers, learning, and a faster start. | P6-level delay analysis, multi-baseline forensics, or EPC planner depth. |
| Planview / Clarity | A large PMO already funds hundreds of initiatives and needs ERP connectors. | A mid-market PMO wants portfolio choice without a quote-only enterprise programme. | SAP / ServiceNow / Workday connector breadth, or Gartner SPM scale. |
| Clarizen / AdaptiveWork | A professional-services firm wants PSA first. | The firm also needs structured PM, industry packs, and a practice environment. | That billing alone beats a dedicated PSA suite. |
| SimulTrain and classroom games | A trainer wants a 4–10 hour team game with a facilitator. | The buyer wants ongoing practice on the same system used for real delivery. | That Simulator replaces a facilitated team-building workshop. |

**YouTube angle competitors cannot copy easily:** Film one story three ways. A learner runs a practice project in Simulator. A planner builds the same kind of schedule in Planner. A PMO governs the live project in Platform. Most vendors can show only one of those three rooms.

---

## 7. Presenter-only: claims, gaps, and next modules

### Do not pitch these as finished strengths

| Topic | What the repo shows | Safe sales language |
|---|---|---|
| Production gate | 13 Dec 2026 runs: NOT READY. Failures include page-load limits, menu payload time, double-save, session-end save, and several scenarios. | In controlled rollout / early production, after a later gate run says READY. |
| Traceability | ROADMAP RTD-004: cross-domain traceability is not yet one mature system-wide capability. | Requirements, tests, and defects exist. Do not claim a single end-to-end thread as complete. |
| Cost and performance (R6) | Roadmap still marks R6 NOT STARTED as a whole, even though billing, EVM snapshots, and levelling shipped. | Show the screens you can demo. Avoid “full enterprise EVM suite” language. |
| Integrations | Public API, webhooks, SCIM, and SSO exist for Platform and Planner. No Planview-style hub of 60 connectors. | API and SSO for IT. Do not list SAP, Jira, or ServiceNow as native connectors unless they are built. |
| Industry depth | FIN, CON, ICT, NGO are deep. Other packs are earlier register catalogues. | Name the deep packs in the headline. Treat the rest as available, with a lighter demo. |
| Planner and AI | ROADMAP still lists Planner and AI agents as IN REVIEW pending owner checks. | Demo them. Confirm SQL, deploy, and pricing before paid ads. |
| Email sending (security) | The `send-email` Edge Function sends any subject and body to any address for any caller with a valid key; it does not check who is calling or limit recipients. | Not a slide topic. Fix before go-live: an open sender can be used for spam or phishing in the Nidus name. |

### Modules that would add a sharper differentiator

These are real operating problems the current product only partly covers. Each one can become a later YouTube series. Build only after the production gate is clean. **Do not put these on the customer deck as if they already exist.**

| Suggested module | Problem it solves | Why it differentiates |
|---|---|---|
| Forensic delay and claims | Construction and EPC disputes need a time-impact story the contract will accept. | This is the remaining P6 gap. A usable claims pack would win contractors who currently keep P6 beside Nidus. |
| Offline site and field capture | Site diaries, NGO field reports, and plant checks happen where the network fails. | Generic PMIS tools assume a desk. Field industries will pay for capture that syncs later. A shared offline queue already holds new risks, issues, and tasks without signal and sends them later (`useOfflineQueue`): extend that to site diaries, inspections, and monitoring visits with photos. |
| Early-warning project health | Sponsors learn a project is late when the date has already moved. | Today's dashboard insights are simple rules (risk with no owner, approval waiting 7 days, issue open 21 days). A forecast of "likely to slip in the next 4 weeks" from schedule float, open risks, and cost trend turns the dashboard into a warning system. |
| Updates and approvals by WhatsApp / SMS | Managers in many target markets work from WhatsApp, not email or a web app. | Approve a change or update a task from the message itself. Nothing in the product does this yet; strong in Africa and Asia. |
| Instructor dashboard for Simulator | Universities and training firms need to follow a whole class, not one learner. | Team mode and certificates exist; a cohort view of progress and scores per class does not. Turns Simulator into a course product. |
| Donor and grant reporting pack | NGOs rebuild donor reports from registers every quarter. | A one-click donor pack from logframe, grants, and finance is a buying reason a board tool cannot match. |
| Accounting export (Xero, Sage, local ledgers) | Invoices and actuals still get re-keyed into the books. | Billing inside Nidus only finishes the job when the ledger receives it. |
| Jira / Azure DevOps work sync | ICT teams refuse a PMIS that ignores the tracker engineers already live in. | Planview sells this as Hub. A narrow, reliable sync is enough for mid-market ICT. |
| Benefits that survive closure | Projects close. The promised benefit is never measured. | A benefits module exists. A post-closure owner, measure, and review cadence would make the business-case story true. |
| Lessons that seed the next risk register | Lessons are written at closure and never reused. | If a new project inherits relevant lessons as candidate risks, the PMO finally gets organisational memory. |
| Certification path from Simulator scores | Training buyers need proof a person can run a project, not only that they attended. | SimulTrain ends at the workshop. A scored path into Platform seats is a funnel competitors do not have. |
| Client and donor portal with evidence | External parties chase status by email. | A client portal already exists in the core gap work. Make evidence, invoices, and grant reports the reason they log in. |
| Mobile approvals for sponsors | Stage gates stall because the sponsor is travelling. | A phone-first approve / reject with mandatory justification unblocks governance without a full mobile PMIS. |

**What not to build next for sales:** Another generic Kanban, another chat clone, or a second scheduling engine. Buyers already have those. The open problems are field capture, contract claims, donor reporting, ledger hand-off, and proof of competence.

---

## 8. Slide-by-slide specification (master sales deck)

Use this as the PowerPoint outline. Each slide has: title, on-slide copy, speaker notes, and a screenshot placeholder.

### Slide 1 — Title

- **Title:** Stop reconstructing the project. Run it.
- **Subtitle:** Nidus Platform, Simulator, and Planner
- **On-slide:** One delivery system. Three ways to start.
- **Speaker notes:** Open with the reconstruction line from Section 1. Promise that the next slides are about control, practice, and a safe way to start.
- **Visual:** Product wordmark and three product names.

### Slide 2 — The problem

- **Title:** Delivery is running on files
- **On-slide:**
  - The finish date lives in a spreadsheet
  - The risks live in email
  - The invoice lives in another system
- **Speaker notes:** Sponsors cannot see one truth. Status meetings become reconstruction work.
- **Visual:** Three messy sources pointing at a confused sponsor. Placeholder for Project dashboard.

### Slide 3 — Who this is for

- **Title:** Three buyers. Three starting points.
- **On-slide:**
  - Platform — the PMO cannot trust the picture
  - Simulator — people learn on live projects
  - Planner — a schedule tool that becomes a dead end
- **Speaker notes:** Use the table in Section 2. Stress that the three products share the same planning screens and, for Planner and Platform, the same data.
- **Visual:** Three columns.

### Slide 4 — One trusted status

- **Title:** Nobody has one trusted status
- **On-slide:** Dashboards drill to the records. Ask Nidus answers from the same data you can already see.
- **Speaker notes:** Excel, email, and chat disagree. A sponsor should click a number and land on the records behind it.
- **Visual:** Project dashboard with drill-through.

### Slide 5 — The finish date

- **Title:** The date is a hope
- **On-slide:** Calendar-aware critical path, baselines, look-ahead, and variance.
- **Speaker notes:** A Gantt without float, holidays, and a baseline is a drawing, not a plan.
- **Visual:** Plan Sheet with critical path.

### Slide 6 — Confidence

- **Title:** How sure are we?
- **On-slide:** P50 / P80 / P90 finish and cost. Recommended contingency.
- **Speaker notes:** A 1–5 heat map cannot answer a sponsor. Quantitative analysis uses probability and three-point ranges.
- **Visual:** Quantitative analysis P80.

### Slide 7 — People

- **Title:** People are the constraint
- **On-slide:** See overload. Preview a levelling proposal. Apply it, or reverse it.
- **Speaker notes:** The same engineer is often on three projects. Overload is usually noticed after dates slip.
- **Visual:** Workload, then levelling proposal.

### Slide 8 — Change

- **Title:** Change without a baseline
- **On-slide:** Scope, schedule, cost, resource, risk, quality, and benefits impact — then approval.
- **Speaker notes:** Scope moved in the corridor. The plan did not. Impact is argued after the fact.
- **Visual:** Change request with impact fields.

### Slide 9 — Meetings

- **Title:** The meeting that never landed
- **On-slide:** File to registers. A person confirms. Nothing saves itself.
- **Speaker notes:** Minutes sit in Word. Risks and actions are retyped, or forgotten.
- **Visual:** File to registers.

### Slide 10 — Money

- **Title:** Hours without margin
- **On-slide:** Clients, rate cards, invoices, revenue and margin on the same project.
- **Speaker notes:** Consultancies log time in one tool and invoice in another. Margin arrives late.
- **Visual:** Rate card and client invoice.

### Slide 11 — Portfolio

- **Title:** Which projects do we fund?
- **On-slide:** Score the candidates. Fit them to budget and capacity.
- **Speaker notes:** Today the loudest bid often wins. Scores sit in a spreadsheet.
- **Visual:** Portfolio optimisation scenario.

### Slide 12 — Industry

- **Title:** This industry is not a Kanban
- **On-slide:**
  - Banking: cutover, migration, hypercare
  - Construction: sites, permits, contractors
  - ICT: requirements, tests, go-live
  - NGO: donors, grants, logframe
- **Speaker notes:** Lead with the four deep packs. Other industry catalogues exist; demo them lightly.
- **Visual:** One deep industry pack screen.

### Slide 13 — Simulator

- **Title:** Practise before Monday
- **On-slide:** Same screens as live delivery. Isolated practice data. AI stakeholders and an assessor.
- **Speaker notes:** Juniors currently learn on live work. Classroom games last a day and do not look like the job.
- **Visual:** Simulator run with AI stakeholder.

### Slide 14 — Planner

- **Title:** Start with the schedule
- **On-slide:** 14-day trial. No card. Upgrade keeps every project.
- **Speaker notes:** Small teams need critical path, baselines, workload, and timesheets. They do not need the full PMIS on day one. When the trial ends the workspace is read-only, not deleted.
- **Visual:** Planner trial, then upgrade path.

### Slide 15 — Switching cost

- **Title:** Bring your current files
- **On-slide:** Template with a legend. AI column match. Dry-run. Then commit.
- **Speaker notes:** Switching cost kills deals. Migration Centre is the conversion demo.
- **Visual:** Migration Centre dry-run.

### Slide 16 — Differentiation

- **Title:** Why Nidus, not another board or scheduler
- **On-slide:**
  - Practice twin of the live PMIS
  - Planner to Platform with no re-key
  - Industry registers on one core
  - Confidence dates, not only RAG colours
- **Speaker notes:** Use Section 6. Be honest: boards win on ease; P6 wins on forensic CPM; Planview wins on enterprise connector breadth.
- **Visual:** Four differentiator tiles.

### Slide 17 — Comparison

- **Title:** Where each camp wins
- **On-slide:** Short table — Boards / Microsoft Project / Primavera P6 / Planview / SimulTrain / Nidus
- **Speaker notes:** Read the “Do not claim” column from Section 6. Microsoft Project Online retirement in 2026 is a switcher moment for scheduling buyers.
- **Visual:** Comparison table.

### Slide 18 — Governance and trust

- **Title:** Audit asks who approved this
- **On-slide:** Justification to approve or reject. Human record IDs. Audit tab. Tenant export when you leave.
- **Speaker notes:** Approvals as forwarded email will not survive a serious buyer. Paynow matters for organisations that cannot pay by international card.
- **Visual:** Approval with mandatory justification.

### Slide 19 — Call to action

- **Title:** Choose your starting room
- **On-slide:**
  - Planner — start the 14-day trial
  - Simulator — book a practice cohort
  - Platform — set up the organisation and bring your files
- **Speaker notes:** Match the CTA to the video. Awareness videos should not hard-sell Platform on the first watch.
- **Visual:** Three CTAs.

### Optional appendix slides (presenter or deep-dive)

- A1. Full problem table (Section 3)
- A2. Full differentiator table (Section 6)
- A3. Industry video list (Section 4)
- A4. Presenter-only: do not claim (Section 7) — **internal, not for the public YouTube cut**

---

## 9. YouTube funnel

| Stage | Video job | Call to action |
|---|---|---|
| Awareness | Name one pain: no trusted finish date, double-booked people, cutover chaos, donor reporting, learning on live projects. | Watch the 8-minute walkthrough. |
| Consideration | Show the same story in Simulator, Planner, and Platform. Compare with a board tool and with a heavy scheduler. | Start the 14-day Planner trial, or book a Simulator cohort. |
| Conversion | Migration Centre: bring the Excel RAID and the old schedule. Show dry-run, then the dashboard. | Create the organisation. Invite the PMO. |
| Expansion | Industry pack film: bank cutover, construction permits, ICT go-live, NGO logframe. | Upgrade Planner to Platform. Add the industry pack. |

### Twelve recording beats (if the deck is cut into short videos)

| # | Slide title | Spoken problem | Screen to show |
|---|---|---|---|
| 1 | Delivery is running on files | The sponsor cannot see one truth. | Project dashboard with drill-through |
| 2 | The date is a hope | Nobody can say what is critical. | Plan Sheet with critical path |
| 3 | How sure are we? | Contingency is a guess. | Quantitative analysis P80 |
| 4 | People are the constraint | The same engineer is on three projects. | Workload, then levelling proposal |
| 5 | Change without a baseline | Scope moved. The plan did not. | Change request with impact fields |
| 6 | The meeting that never landed | Actions died in the minutes. | File to registers |
| 7 | Hours without margin | The invoice is in another system. | Rate card and client invoice |
| 8 | Which projects do we fund? | The loudest bid wins. | Portfolio optimisation scenario |
| 9 | This industry is not a Kanban | Cutover, permits, or grants need their own control. | One deep industry pack |
| 10 | Practise before Monday | Juniors learn on live work. | Simulator run with AI stakeholder |
| 11 | Start with the schedule | We are not ready for a full PMIS. | Planner trial, then upgrade path |
| 12 | Bring your current files | Switching cost kills the deal. | Migration Centre dry-run |

---

## 10. Lines to say on camera

1. If your finish date lives in a spreadsheet, your risks live in email, and your invoice lives in another system, you do not have a project. You have a reconstruction.
2. Most tools help a team track tasks. A PMIS has to help a sponsor decide: continue, change, or stop.
3. We do not train people on a toy and then hand them a different system. Simulator is the same job, without the live consequences.
4. Start with Planner if all you need is a schedule. If you later need governance, the projects stay where they are.

---

## 11. Product facts Claude may use

- Product name: **Project Nidus** / **Nidus**.
- Applications in this sales story: **Platform**, **Simulator**, **Planner**. Admin is the operator console; do not put Admin on the customer sales deck unless the buyer is an enterprise IT owner asking about configuration.
- Planner trial: 14 days, no card; read-only after trial; data kept.
- Quantitative risk: Platform and Simulator full analysis; Planner schedule-only (task ranges; no risks, cost lines, or exposure).
- Public API, webhooks, SCIM, SSO: Platform and Planner. Simulator is out of scope for the public API.
- Payment provider in the product: Paynow.
- Ask Nidus: natural-language questions over records the user can already access; answers can be saved as reports. AI drafts require a person to confirm before governed records are written.

---

## 12. Output checklist for Claude

When the deck is done, confirm:

- [ ] Every customer slide pitches a problem or a decision, not a menu tour
- [ ] Platform, Simulator, and Planner each have a clear buyer problem
- [ ] Industry slides lead with banking, construction, ICT, and NGO
- [ ] Comparison slide includes “they win when” as well as “Nidus wins when”
- [ ] No claim of P6 delay analysis, Planview connector breadth, or native Jira/SAP/ServiceNow
- [ ] No claim that the production-readiness gate has passed
- [ ] Suggested future modules are absent from the customer deck, or clearly marked as roadmap
- [ ] Final slide has three CTAs, one per product
