# Production-readiness browser automation — approach & gate

**Status:** Recommendations accepted (see §7 Locked decisions). Automation harness not yet implemented — remaining interview questions still open.  
**Audience:** Owner / release gate for Platform, Simulator, Planner.  
**Related:** `projectplan/v493_PMIS_Testing_Diagnostics_Centre_Implementation_Plan.md`, `Documentation/Testing_Diagnostics_Centre_Runbook.md`, Core CS-01…CS-05 and industry `industry/CS-IND-*` in this folder.

---

## 1. Verdict (what to use)

**Best fit for this codebase without user intervention:** **Playwright Test** as the sole browser driver, run headless in CI (and optionally overnight locally), with a **production-readiness gate suite** that executes the five case studies below.

Why Playwright (not Cypress, Selenium, or ad-hoc Cursor browser clicks):

| Need | Playwright |
|------|------------|
| Unattended (no human at the keyboard) | Headless Chromium/Firefox/WebKit in CI |
| Save/Update + form validation | Auto-waiting locators + assert on UI text / disabled buttons / success modal |
| Performance | Built-in timing + custom budgets (navigation, save round-trip) |
| UX / user flows | Multi-page journeys with storageState auth reuse |
| Record every screen + errors | Screenshot per step + video + **trace** (DOM, network, console) |
| Already planned here | Testing Centre (`tc_*`, `playwright_spec_path`) and stub `test-runner/runner.mjs` |

**Different opinion (important):** Do **not** treat “screenshot every page” alone as the production gate. Screenshots prove *what was seen*; they do not prove *the record was saved correctly*. The gate must combine:

1. **Hard assertions** (validation messages, success confirmation modal with display ID, URL friendly ID, audit tab visible, row in list after create).  
2. **Evidence pack** (step screenshots + trace.zip + video on failure + console/pageerror log).  
3. **Performance budgets** (fail the gate if a critical save or first paint exceeds agreed limits).  
4. **Parity** (same journey on Platform and Simulator where the feature exists — CLAUDE.md rule 34.1).

Cursor’s in-IDE browser tools are excellent for **exploratory** debugging; they are **not** a repeatable, unattended release gate.

---

## 2. Recommended architecture

```
e2e/
  playwright.config.js          # projects: platform, simulator, planner (optional)
  auth.setup.js                 # one login → storageState/*.json (no UI login every test)
  fixtures/
    evidence.js                 # stepScreenshot(), captureConsole(), assertNoPageErrors()
    budgets.js                  # navigation / save latency thresholds
  case-studies/
    CS-01-project-setup.spec.js
    CS-02-risk-lifecycle.spec.js
    CS-03-change-control.spec.js
    CS-04-schedule-task.spec.js
    CS-05-parity-performance-gate.spec.js
  helpers/
    forms.js                    # fillField, expectValidation, clickSave, expectSuccessModal
    theme.js                    # light/dark toggle spot-check
test-results/                     # gitignored — screenshots, videos, traces
playwright-report/                # HTML report for humans
```

Wire later into the existing Testing Centre:

- Seed `tc_test_cases.playwright_spec_path` for each CS.  
- Extend `test-runner/runner.mjs` with a real `playwright-adapter` that uploads evidence to bucket `testing-centre-evidence` (already named in the runbook).

---

## 3. Evidence policy (recording)

For a **production-readiness gate run** (not every PR flake):

| Artifact | Policy |
|----------|--------|
| Screenshot | **On every named step** of CS-01…CS-05 (`fullPage: true`), named `{cs}-{step}-{status}.png` |
| Trace | `retain-on-failure` for PR CI; **`on`** for the nightly / pre-release gate |
| Video | `retain-on-failure` always; `on` for the pre-release gate |
| Console / pageerror / failed requests | Always collected; **any uncaught pageerror fails the gate** |
| HTML report | Always published as CI artifact |

PR CI can stay lighter (`screenshot: only-on-failure`, `trace: on-first-retry`) so day-to-day runs stay fast. The **pre-deploy gate** is the heavy evidence pack.

---

## 4. What each case study must prove

| ID | Theme | Must cover |
|----|--------|------------|
| CS-01 | Project setup | Auth, create/update, success modal, friendly URL, Audit tab, back button, theme |
| CS-02 | Risk (RAID) | Required-field validation, field help ⓘ, hold/draft, authorisation lock, approve justification |
| CS-03 | Change control | List Card/Table toggle, `#` row numbers, sort, export menu, create/update/delete confirm |
| CS-04 | Schedule task | Routed (non-modal) form, RegionalDateInput, unsaved-changes guard, save/update |
| CS-05 | Gate & parity | Same critical path Platform + Simulator, performance budgets, zero console errors, evidence index |

---

## 5. Environments & secrets (unattended)

- Run against a **dedicated staging / preview** Supabase project (never production writes).  
- Credentials via CI secrets: `E2E_PLATFORM_USER`, `E2E_PLATFORM_PASSWORD`, optional role users (PM, Approver, Viewer).  
- Prefer **storageState** after one login setup project — avoids fragile login in every spec.  
- Seed a known org + project via SQL seed (idempotent) so journeys are deterministic (CLAUDE.md rule 18.2 / 26 — no mock UI data; DB seed is fine for test tenants).

---

## 6. Production-ready definition (exit criteria)

### 6.1 Core gate (Phase 1 — CS-01…CS-05)

The **shared PM engine** is ready to deploy only when:

1. All five **Core PM** case studies **PASS** on Platform (and Simulator slices in CS-05).  
2. Evidence pack attached (screenshots index + HTML report).  
3. No uncaught `pageerror`; no failed critical XHR/fetch for save RPCs.  
4. Performance budgets met (values to be agreed — see Decision).  
5. Optional: Planner smoke if the release includes planning-hub changes.

Industry packs are **not** in Phase 1. A Core PASS does **not** claim Banking/ICT/Construction readiness.

### 6.2 Industry gate (Phase 2 — CS-IND-*)

An **industry pack** (or a release that touches that pack) is production-ready only when its industry case study (or studies) PASS in addition to the Core gate. See §8.

---

## 7. Locked decisions & remaining interview

| # | Topic | Owner choice | Locked |
|---|--------|--------------|--------|
| D1 | Where the unattended gate runs | **C** — local first to prove the harness, then CI staging as the real deploy gate | 2026-11-27 |
| D2 | Industry case studies first wave | **A** — FIN + ICT + CON + composite FIN–ICT (markdown now; automate with harness) | 2026-11-27 |
| D3 | Process before coding | **A** — PRD + plan → owner approve → implement (`projectprd/v1357_*`) | 2026-11-27 |
| D4 | Delivery slices | **A** — tracer bullets (amended by D8) | 2026-11-27 |
| D5 | Performance budgets | **A** — Auth≤5s · list≤4s · save≤6s · soft nav≤3s (staging, tunable) | 2026-11-27 |
| D6 | Browsers | **B** — Chromium + Firefox (WebKit later) | 2026-11-27 |
| D7 | Test users / data | **A** — Env secrets only; hand-prepared accounts (no seed SQL v1) | 2026-11-27 |
| D8 | Testing Centre wiring | **C** — adapter + `tc_*` paths **before** case-study specs | 2026-11-27 |
| D9 | PR vs gate CI | **A** — PR smoke; nightly/manual = full gate + evidence | 2026-11-27 |
| D10 | Planner | **B** — Planner smoke in every full gate run | 2026-11-27 |

Interview complete. Implementation landed under `e2e/`, `test-runner/`, `SQL/v1612_tc_prod_readiness_case_study_paths.sql`, and `.github/workflows/*e2e*`.

## 9. How to run (local)

1. Apply `SQL/v1612_tc_prod_readiness_case_study_paths.sql` on staging (owner).
2. Copy `e2e/.env.example` values into your shell (or `e2e/.env.local` loaded by your process manager).
3. Start Platform / Simulator / Planner as needed.
4. `pnpm exec playwright install chromium firefox` (once).
5. `pnpm test:e2e:smoke` — PR-style smoke.
6. `pnpm test:e2e:gate` — full gate (Chromium + Firefox + Planner smoke + industry when env paths set).
7. `node test-runner/runner.mjs --run e2e-cs01-project-setup` — Testing Centre–style single spec.
8. Evidence: `test-results/prod-gate/<runId>/` (+ `EVIDENCE_INDEX.md` from CS-05).

---

## 8. Industry-specific case studies — plan (Phase 2)

### 8.1 Why they are not in CS-01…CS-05

CS-01…CS-05 deliberately exercise **Core PM** behaviours that every project uses (setup, RAID, change, schedule, parity/performance). Industry menus are **project-scoped** (`project_industries`): they only appear when the project is tagged with that pack. Mixing FIN/CON/ICT into the Core gate would:

- Require many seeded industry projects and org pack entitlements up front  
- Inflate the minimum deploy gate far beyond shared-engine risk  
- Duplicate coverage where industry pages are only **tabs/filters on a core page** (taxonomy §16 / consolidated menus D14)

So: **Core gate first**, then **one vertical industry case study per pack** (or per priority pack).

### 8.2 Catalogue (aligned to taxonomy §2)

| Code | Industry | Planned case study id | Focus of the journey (pack-unique + merged slots) |
|------|----------|----------------------|---------------------------------------------------|
| FIN | Banking & Financial Services | `CS-IND-FIN` | Enable FIN on project → Delivery Overview → Core Banking Configuration / Products → Testing filters (SIT/UAT/…) → Operational Readiness / Go-Live smoke → composite note with ICT if tagged |
| CON | Construction & Engineering | `CS-IND-CON` | Construction Overview / Packages / Milestones → Design & Engineering slot → HSE risk classification on shared Risk engine → Handover & Commissioning |
| ICT | Information Technology | `CS-IND-ICT` | Technology Delivery Overview → Requirements (v1338) → Environments (merged register) → Development / Releases → Testing + Defects → Production Readiness / Hypercare |
| HLT | Healthcare | `CS-IND-HLT` | Healthcare Projects overview → Clinical Requirements / Systems / Interfaces → Patient Safety (shared risk pattern) → Clinical / Operational Readiness |
| GOV | Government & Public Sector | `CS-IND-GOV` | Public Sector Programme overview → pack-only governance/compliance pages in consolidated sections |
| TEL | Telecommunications | `CS-IND-TEL` | Telecom Programme → Network Planning → OSS/BSS Interfaces → Network Testing filter → Launch & Operations |
| ENR | Energy & Utilities | `CS-IND-ENR` | Energy/Utility Programme → Operations Readiness → pack commercial/HSE as applicable |
| MFG | Manufacturing | `CS-IND-MFG` | Manufacturing Programme → Product Industrialisation → Production Readiness / Ramp-Up |
| EDU | Education | `CS-IND-EDU` | Education Programme → Curriculum & Academic Programmes slot → pack readiness pages |
| NGO | NGO / Development | `CS-IND-NGO` | Development Programme → Beneficiaries / Donors & Grants money pages |
| RET | Retail | `CS-IND-RET` | Retail Programme → Customer Experience → Retail Operations / Launch & Stabilisation |
| GEN | General Project Management | — | Covered by Core CS-01…CS-05 (no separate industry CS) |

Each `CS-IND-*` file will follow the same template as CS-01…CS-05: preconditions, data pack (fictional org, rule 77), step table with 📷 names, validation, UX rules, performance probes, out of scope.

### 8.3 Composite projects (FIN + ICT, etc.)

At least one case study must cover a **composite** project (several `project_industries` on one project) — recommended: **`CS-IND-COMPOSITE-FIN-ICT`** (Core Banking replacement = Banking + IT):

- One sidebar (no duplicate Testing / Environments menu items)  
- Shared slots merge to tabs/filters  
- Primary industry leads naming/tab order  
- PM can switch off unused industry items (project menu switch-off)

### 8.4 How industry CS relate to the deploy gate

| Release type | Required PASS |
|--------------|---------------|
| Core / shared engine only | CS-01…CS-05 |
| Touches one industry pack | Core + that pack’s `CS-IND-*` |
| Touches consolidated menu / shared slots | Core + `CS-IND-COMPOSITE-FIN-ICT` (or affected composite) |
| “All industries production ready” claim | Core + every active pack’s `CS-IND-*` |

Simulator: each industry CS includes a **parity note** — run the live Practice/Sim route for that pack when it exists (rule 78: do not copy dead Platform pages into Simulator).

### 8.5 Delivery sequence (recommended)

1. Finish Core harness + CS-01…CS-05.  
2. **Done (D2):** detailed markdown for **FIN, ICT, CON** + **composite FIN–ICT** under `industry/`.  
3. Automate those four with the Playwright harness after remaining interview decisions.  
4. Add remaining packs (HLT, GOV, TEL, ENR, MFG, EDU, NGO, RET) opportunistically when that pack is next developed or before it is sold/enabled for customers.  

Files:

`Documentation/Production_Readiness_Case_Studies/industry/CS-IND-*.md`

