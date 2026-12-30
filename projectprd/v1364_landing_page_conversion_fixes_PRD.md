# v1364 — Landing page conversion fixes (PRD)

**Status:** Implemented · Owner SQL apply and Admin publish still required · **Date:** 2026-12-30
**Plan:** `projectplan/v1364_landing_page_conversion_fixes_plan.md`  
**Admin plan:** `E:\project-nidus-admin\projectplans\v221_admin_login_sign_in_plan.md`  
**Sources:** 2026-12-29 live audit of Platform, Simulator, Planner and Admin public pages; `Documentation/Nidus_Sales_Funnel_Slide_Brief.md`; brand-site pattern in v1262 / v1264.

This PRD covers the public entry pages only. It does not build the v1363 differentiator modules, and it does not claim the production-readiness gate has passed.

---

## a) Problem statement

YouTube and sales traffic will land on four public pages. Today those pages lose trust and clicks:

1. **Platform** (`apps/platform/src/pages/PlatformHomepage.jsx`) uses a generic headline, no product screenshot, invented stats (`10K+` projects, `50K+` users, `99%` success), invented testimonials (Jane Doe / Innovatech Solutions), and hard-coded prices (`$19` / `$49`). The live catalogue at `/platform/pricing` shows Basic `$30/mo` and Professional `$300/mo`, with different project limits. The header CTA is **Request a demo**; the hero CTA is **Start Your Free Project Today**. **Contact Sales** goes to `/platform/register`.
2. **Simulator** (`apps/simulator/src/pages/SimulatorHomepage.jsx`) has a stronger headline, but the primary button **Start free simulation** goes to `/simulator`, which redirects back to `/`. Three hero buttons compete. One label still shows an internal version tag: `NPC live simulation (v505)`. The hero visual is a mock workstation. Stats, testimonials and prices are hard-coded and invented.
3. **Planner** (`apps/planner/src/pages/public/LandingPage.jsx`) is honest and short, but it has no product screenshot, no upgrade story, no FAQ, and a category headline. Live `/pricing` currently shows only the 14-day trial because paid planner plans are still inactive.
4. **Admin** (`E:\project-nidus-admin\shell\src\pages\auth\AdminLogin.jsx`) is a bare email/password form on a dark-only `bg-gray-950` screen, with no product name and no hint that 2FA follows. Admin is invite-only and must stay out of the sales funnel.

High-converting SaaS pages do the opposite: an outcome headline, one primary CTA, a real product visual, honest proof or none, catalogue prices, and answers to the objections that stop a signup.

Rule 25.1 already forbids hard-coded marketing copy as the live source of truth. The brand site solved this in v1262 with `public.site_sections` (draft → preview → publish). The three product homepages did not adopt that pattern.

---

## b) Solution

Rebuild the three product homepages as **section pages**, using the same `site_sections` store and Admin editor the brand site already has. Copy comes from the database. Prices come from `subscription_plans` or from the existing catalogue pricing pages. Fake proof is not published.

Admin stays a sign-in page. It is branded, theme-aware, and clear about 2FA. It does not become a marketing landing.

Shared section rendering moves from `apps/site/src/sections/SectionPage.jsx` into `packages/ui`, because Platform, Simulator and Planner must not import from `apps/site`.

### Decisions (owner confirmed 2026-12-30: “Go with your recommendations”)

| ID | Decision | Confirmed answer |
|---|---|---|
| D1 | Where product homepage copy lives | Reuse `public.site_sections` with page slugs `platform-home`, `simulator-home`, `planner-home`. Admin Site Sections already edits, previews and publishes. |
| D2 | Prices on the homepage | Do **not** hard-code prices. Show a `pricing_teaser` that links to the existing catalogue page (`/platform/pricing`, `/simulator/pricing`, `/pricing`). Same rule as the brand site (v1262: teaser, no prices). |
| D3 | Primary CTA per product | Platform: **Start a free project** → `/platform/register`. Simulator: **Start practising** → `/simulator/register`. Planner: **Start free trial** → `/signup` (honour the signup kill switch). Header CTA and hero CTA use the same primary action. |
| D4 | Secondary CTA | Platform: **Request a demo** → `/platform/request-demo`. Simulator: **Watch how it works** → `/simulator/tutorial`. Planner: **See pricing** → `/pricing`. |
| D5 | Proof | Seed `trust_strip` and `testimonials` **hidden**. Publish them only when real customers and real numbers exist. Remove every invented name, company and usage figure from the product homepages. |
| D6 | Screenshots | Pages must look complete without an image. Owner uploads real product screenshots later through Admin into `site-assets`. No mock dashboards. |
| D7 | Copy source | Seed from `Documentation/Nidus_Sales_Funnel_Slide_Brief.md` problem language. Owner edits in Admin before go-live. Rule 77: no real-looking personal names. |
| D8 | Admin | Brand the sign-in only. Do not add pricing, testimonials, or a trial button. Keep Admin unlisted on the brand site. |
| D9 | Planner paid prices | This change does not invent a Planner price. If Admin has not activated paid planner plans, `/pricing` continues to show the trial only. The landing page still links to `/pricing`. |
| D10 | Header settings | Update `site_header_settings` so each product header CTA matches D3. |

The D1 fallback (rewrite the three homepage files in place) is not used. Live marketing copy stays in the database (rule 25.1).

---

## c) User stories

### Visitor — Platform homepage

1. As a visitor, I see a headline that names the buyer and the outcome, not a generic “master your projects” slogan.
2. As a visitor, I see one primary button, **Start a free project**, and a quieter **Request a demo** link.
3. As a visitor, the header primary button does the same thing as the hero primary button.
4. As a visitor, I see a real product screenshot when one has been published; otherwise the hero still looks complete.
5. As a visitor, I see three buyer problems and the change Nidus makes, in the language of the sales brief.
6. As a visitor, I see how it works in three steps, including bringing current files through Migration Centre.
7. As a visitor, I see industry outcomes for the deep packs (banking, construction, ICT, NGO) without a 12-card feature wall.
8. As a visitor, I do **not** see `10K+`, `50K+`, `99%`, Jane Doe, or any other invented proof.
9. As a visitor, I do **not** see `$19` or `$49` on the homepage. **Compare plans** opens `/platform/pricing`, which reads `subscription_plans`.
10. As a visitor, **Request a demo** and **Contact Sales** open `/platform/request-demo`, not register.
11. As a visitor, I can open FAQ answers about trial, migration, security, training and price.
12. As a visitor, the last band repeats **Start a free project**.
13. As a visitor on a phone, the page stacks to one column with no sideways scrolling.
14. As a visitor, the page works in light and dark mode.

### Visitor — Simulator homepage

15. As a visitor, I see that Simulator is practice on the same kind of screens used for live delivery, without risk to live work.
16. As a visitor, **Start practising** opens `/simulator/register`. It does not return me to the homepage.
17. As a visitor, I do not see `NPC live simulation (v505)` or `Now | Project Management Simulator included`.
18. As a visitor, **Watch how it works** is the secondary action.
19. As a visitor, I do not see invented scenario counts, satisfaction rates, or testimonials.
20. As a visitor, homepage pricing is a teaser to `/simulator/pricing`.
21. As a training buyer, I see who the Simulator is for, what a run looks like, and that scoring and seats exist, without a classroom-game pitch.

### Visitor — Planner homepage

22. As a visitor, I see that Planner is a real schedule for a small team, with a 14-day trial and no card.
23. As a visitor, **Start free trial** still honours the public signup kill switch.
24. As a visitor, I see a Plan Sheet screenshot when one has been published.
25. As a visitor, I see that I can import XML, Excel or CSV, and that upgrading to Platform keeps every project.
26. As a visitor, **See pricing** opens `/pricing`, which continues to read the database.
27. As a visitor, I see FAQ and a repeated **Start free trial** button.
28. As a visitor, feature-card body text stays readable in dark mode (`dark:text-gray-200` or stronger).

### Admin operator

29. As an operator, the sign-in page shows **Nidus Admin**, an “Authorised operators only” line, and the product mark.
30. As an operator, the page works in light and dark mode.
31. As an operator, the first screen says that an authentication code follows.
32. As an operator, I can reach a support path if I am locked out. There is no public signup and no marketing CTA.
33. As a visitor to the brand site, I still never see Admin listed.

### Admin content editor

34. As an admin with `system.public_site.view`, I can open Site Sections and pick Platform home, Simulator home, or Planner home.
35. As an admin with `system.public_site.edit`, I can edit, preview and publish those pages with the existing draft/publish flow.
36. As an admin, I can change each product header CTA in Header settings, and the live header follows.

### Integrity

37. As a reviewer, no product homepage contains hard-coded prices, invented usage figures, or invented testimonials.
38. As a reviewer, Simulator **Start practising** / **Start free simulation** never resolves to `/` via `/simulator`.
39. As a search visitor, product homepages still render a usable first screen if section data is slow; they show an error or empty state if the query fails, never fallback dummy copy (rule 26).

---

## d) Implementation decisions

Settled in the table in §b. The owner confirmed D1–D10 on 2026-12-30. Build starts only after the owner approves the implementation plan.

Further implementation choices that follow from those decisions:

- Promote the v1262 section renderer into `packages/ui` so four apps share one renderer. Keep brand-site-only pieces (`product_cards`, Get started chooser) behind props.
- Extend `site_sections.page_slug` only if the current check rejects the new slugs. `platform-home` already matches `[a-z0-9-]+`.
- Add `site_sections` to the Planner table allow-list and re-run `SQL/v1251_planner_table_wall.sql`.
- Keep existing catalogue pricing pages. Do not rebuild them in this change.
- Contact Sales on the old Platform homepage is remapped to the existing request-demo page.
- Do not add a brand-site rewrite in this change. Product pages may link back to the brand site through the existing header.
- Admin work lives in the Admin repo. The monorepo plan links to it; it does not copy Admin files into the monorepo.

---

## e) Testing decisions

- Unit tests: section fetch/map for the three new page slugs; CTA hrefs; homepage source contains no hard-coded `$19`, `$49`, `$29`, `10K+`, `Jane Doe`, `Sarah Johnson`, or `v505`.
- Simulator route test: primary CTA target is `/simulator/register`.
- Planner tests: signup kill switch still hides the trial button; pricing page still reads the database.
- Admin tests: login page shows product name, 2FA hint, and theme classes.
- Browser check of all four public pages after the change: hero, CTA destination, no fake proof, pricing teaser destination, phone width, light and dark.
- Existing brand-site section tests stay green after the renderer move.

Done means every user story in §c is checkable, the four live pages match the stories, and the owner has previewed the seeded sections in Admin.

---

## f) Out of scope

- v1363 differentiator modules
- Production-readiness gate fixes
- Activating Planner paid plans or choosing a Planner price (owner / Admin action, D9)
- Inventing customer logos or testimonials
- Rewriting `/platform/pricing` or `/simulator/pricing`
- A public Admin marketing site
- Changing Paynow, trials, or registration flows beyond CTA destinations
- Brand-site homepage redesign (already v1262)

---

## g) Further notes

- Copy seed is a draft. The owner should preview and publish in Admin before pointing YouTube traffic at the pages.
- If a screenshot is missing, the hero uses heading, body and buttons only (v1262 story 15).
- Fake proof is a trust and compliance issue, not a visual preference. It is removed even if later slices slip.
- Header CTA labels live in `site_header_settings` and are edited in Admin. The seed updates the starting values; it does not overwrite a row the owner has already changed, unless the owner asks for that.
