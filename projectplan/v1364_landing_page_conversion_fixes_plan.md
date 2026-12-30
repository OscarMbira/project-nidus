# v1364 — Landing page conversion fixes (plan)

**PRD:** `projectprd/v1364_landing_page_conversion_fixes_PRD.md`  
**Admin plan:** `E:\project-nidus-admin\projectplans\v221_admin_login_sign_in_plan.md`  
**Status:** Implemented · Owner SQL apply and Admin publish still required · **Date:** 2026-12-30  
PRD decisions D1–D10 confirmed and the plan approved on 2026-12-30.

SQL numbers are **not** reserved here. Immediately before each new `SQL/v{N}_*.sql`, list `SQL/` and take max+1 (rule 18.0). The same check applies in the Admin repo.

---

## 1. Goal

Fix every landing-page issue from the 2026-12-29 audit so Platform, Simulator and Planner can receive sales traffic without fake proof, stale prices, or broken CTAs, and so Admin sign-in looks like an official operator page.

Confirmed architecture (PRD D1): product homepages render `public.site_sections`, the same draft/publish store as the brand site. Confirmed D2–D10 are recorded in the PRD.

---

## 2. Current files

| App | Live page | Source |
|---|---|---|
| Platform | `/` | `apps/platform/src/pages/PlatformHomepage.jsx` |
| Platform pricing | `/platform/pricing` | `apps/platform/src/pages/PlatformPricing.jsx` (already reads the catalogue) |
| Platform demo | `/platform/request-demo` | `apps/platform/src/pages/PlatformRequestDemoPage.jsx` |
| Simulator | `/` | `apps/simulator/src/pages/SimulatorHomepage.jsx` |
| Simulator CTA bug | `/simulator` | `SimulatorRootRedirect` in `apps/simulator/src/routes/publicRoutes.jsx` sends visitors back to `/` |
| Planner | `/` | `apps/planner/src/pages/public/LandingPage.jsx` |
| Planner pricing | `/pricing` | `apps/planner/src/pages/public/PricingPage.jsx` (already reads the catalogue) |
| Admin | `/login` | `E:\project-nidus-admin\shell\src\pages\auth\AdminLogin.jsx` |
| Shared sections | brand site only | `apps/site/src/sections/SectionPage.jsx`, `packages/shared/src/site/siteSections.js` |
| Header CTA | all public product pages | `public.site_header_settings` (seed `SQL/v1264_site_header_settings_seed.sql`) |

---

## 3. Files this plan will add or change

| Area | Change |
|---|---|
| SQL (monorepo) | Allow page slugs `platform-home`, `simulator-home`, `planner-home` if the current check needs it; seed sections as **drafts**; update header CTA seed only with `ON CONFLICT` rules that do not clobber owner edits; add `site_sections` to the Planner allow-list; companion tests |
| Shared UI | Move the section renderer from `apps/site` to `packages/ui` (rule 34.3). Brand site keeps working. |
| Platform | `PlatformHomepage.jsx` becomes a section page loader. Remove hard-coded stats, testimonials and prices. |
| Simulator | Same. Primary CTA → `/simulator/register`. |
| Planner | Same. Keep signup kill switch. Add `site_sections` to Planner reads. |
| Header | Seed / Admin: Platform CTA **Start a free project** → `/platform/register`; Simulator **Start practising** → `/simulator/register`; Planner **Start free trial** → signup URL |
| Admin | Login branding, theme, 2FA hint, support path — see Admin plan v221 |
| Tests | Homepage integrity tests; Simulator CTA test; brand-site section tests after the move; Admin login tests |
| Docs | `Documentation/Landing_Page_Conversion_v1364_Guide.md` |

No new application tables. No menu catalogue change.

---

## 4. Slices

Each slice is end to end. Tick when done. Tests first where the slice changes behaviour.

### S0 — Stop the trust and CTA breaks (even if later slices wait)

- [x] Write failing tests: Platform/Simulator homepage source has no `10K+`, `Jane Doe`, `Sarah Johnson`, `$19`, `$49`, `$29`; Simulator primary CTA is not `/simulator`.
- [x] Remove invented stats and testimonials from Platform and Simulator homepages.
- [x] Point Simulator **Start free simulation** (and any remaining public start button) at `/simulator/register`.
- [x] Remove public labels `NPC live simulation (v505)` and `Now | Project Management Simulator included`.
- [x] Point Platform homepage **Contact Sales** at `/platform/request-demo`.
- [x] Re-run the new tests.

This slice can ship on the current homepage files if the owner wants the trust fixes before the section rebuild.

### S1 — Shared section renderer

- [x] Move `SectionPage` rendering into `packages/ui` (keep helpers in `packages/shared/src/site/siteSections.js`).
- [x] Brand site imports the shared renderer. Existing brand-site tests stay green.
- [x] Product apps can load sections by `page_slug` without importing `apps/site`.

### S2 — SQL and seed (drafts only)

- [x] Confirm next SQL versions from `SQL/` (rule 18.0).
- [x] Migration: product page slugs allowed; public read unchanged (published active rows, no `draft` column).
- [x] Seed draft sections for `platform-home`, `simulator-home`, `planner-home`: hero, value_points, steps, feature_grid or outcomes, pricing_teaser, faq, cta_band. `trust_strip` and `testimonials` seeded **inactive**.
- [x] Copy from the sales brief. No invented customers. No prices in the teaser.
- [x] Header CTA seed for the three products matching PRD D3, without overwriting an owner-edited row unless the owner asks.
- [x] Planner allow-list includes `site_sections`. Re-run planner table wall after the owner applies SQL.
- [x] SQL tests: anon can read published product sections; anon cannot read drafts; hidden proof sections stay hidden.

### S3 — Platform homepage from sections

- [x] `PlatformHomepage.jsx` loads `platform-home` sections and renders the shared renderer.
- [x] Query failure shows an error, not dummy copy (rule 26).
- [x] Pricing teaser links to `/platform/pricing`.
- [x] Theme, phone layout, header/footer unchanged in structure.
- [x] Unit tests for load + empty/error.

### S4 — Simulator homepage from sections

- [x] Same as S3 for `simulator-home`.
- [x] Primary CTA `/simulator/register`; secondary `/simulator/tutorial`.
- [x] Pricing teaser links to `/simulator/pricing`.
- [x] Training-buyer copy: who it is for, what a run looks like, scoring, seats.

### S5 — Planner homepage from sections

- [x] Same as S3 for `planner-home`.
- [x] Keep `planner_signup_open()` kill switch on the primary CTA.
- [x] Upgrade story: Platform keeps every project.
- [x] Pricing teaser links to `/pricing`.
- [x] Dark-mode body text at least `dark:text-gray-200`.

### S6 — Admin sign-in (Admin repo)

- [x] Follow `E:\project-nidus-admin\projectplans\v221_admin_login_sign_in_plan.md`.
- [x] No marketing sections on Admin.

### S7 — Review and owner publish

- [x] Browser-check all four public pages: CTA destination, no fake proof, pricing teaser, phone, light/dark.
- [x] `node scripts/check-shared-drift.mjs --enforce` if packages changed.
- [x] Planner allow-list `--check`.
- [x] Write `Documentation/Landing_Page_Conversion_v1364_Guide.md`.
- [x] REVIEW.md checks. Add the review section to this plan.
- [ ] Owner: run SQL → Admin Site Sections → Preview → Publish the three product homes → confirm header CTAs.

---

## 5. Owner run order (when built)

1. Apply the monorepo SQL files in the order written on those files.
2. Re-run `SQL/v1251_planner_table_wall.sql`.
3. Apply any Admin SQL the Admin plan produces.
4. Admin → Site Sections → Preview → Publish `platform-home`, `simulator-home`, `planner-home`.
5. Admin → Header settings: confirm the three product CTAs.
6. Upload real screenshots when ready. Leave proof sections hidden until real proof exists.
7. Activate Planner paid plans in Admin only when the price is decided (PRD D9). This plan does not set that price.

---

## 6. Risks

- If product homepages go live before Publish, visitors could see an empty section page. Mitigation: keep the current homepage until published sections exist, or seed published rows only after owner preview. Decide at S2.
- Moving the renderer can regress the brand site. Mitigation: brand-site tests in S1 before any product page switches.
- Header seed `ON CONFLICT DO NOTHING` will not change a live “Request a demo” CTA. Owner must confirm the header change in Admin.
- Planner `/pricing` stays trial-only until paid plans are activated. The landing page must not invent a price.

---

## 7. Out of scope

See PRD §f. Do not start v1363 modules in this plan.

---

## 8. Review

**Date:** 2026-12-30

Until the owner applies SQL and publishes, visitors see the interim homepages. Those pages have no invented proof or hard-coded catalogue prices. Simulator **Start practising** opens `/simulator/register`. Platform **Request a demo** and **Contact Sales** open `/platform/request-demo`. Planner landing honours the signup kill switch.

Published product homes will render `site_sections` after Admin publish. Draft seed is in `SQL/v1687`. Admin Site Sections can pick the three product homes; preview opens the product landing URL.

Admin `/login` shows Nidus Admin, the 2FA hint, light and dark layouts, and a locked-out path. No trial CTA.

**Tests run:** homepage integrity (Platform, Simulator, Planner); Simulator tutorial route; ProductHomeSections load/empty/error; productHome fetch; brand-site sections; header `hideCta`; Admin sitePreviewUrl; Admin login integrity. Shared drift clean. Planner allow-list includes `site_sections`. Tutorial page is reachable.

**Not done by this change:** applying SQL on the live database; owner preview/publish; uploading screenshots; activating Planner paid plans.

**Follow-up in the same change:** Simulator **Watch how it works** now opens `/simulator/tutorial` (the previous catch-all sent visitors back to `/`). Planner header, landing and pricing hide **Start free trial** when the signup kill switch is off.
