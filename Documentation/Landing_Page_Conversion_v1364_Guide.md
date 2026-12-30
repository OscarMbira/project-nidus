# Landing page conversion fixes (v1364)

**PRD:** `projectprd/v1364_landing_page_conversion_fixes_PRD.md`  
**Plan:** `projectplan/v1364_landing_page_conversion_fixes_plan.md`  
**Admin:** `E:\project-nidus-admin\projectplans\v221_admin_login_sign_in_plan.md`

This change makes the four public entry pages fit for sales traffic: honest proof, catalogue prices, working CTAs, and Admin-editable product homepages.

## What visitors see

| App | URL | Primary action |
|---|---|---|
| Platform | `/` | Start a free project → `/platform/register` |
| Simulator | `/` | Start practising → `/simulator/register`. Watch how it works → `/simulator/tutorial`. |
| Planner | `/` | Start free trial → `/signup` (hidden in the header, landing and pricing when the signup kill switch is off) |
| Admin | `/login` | Sign in only. Invite-only. Not listed on the brand site. |

Until Admin publishes the product-home sections, each product homepage shows an interim page with the same CTAs and no invented stats, testimonials or prices.

## Where copy lives

Product homepage copy is in `public.site_sections`:

- `platform-home`
- `simulator-home`
- `planner-home`

Edit, preview and publish in **Admin → Content → Site Sections**. Prices stay on the catalogue pages (`/platform/pricing`, `/simulator/pricing`, `/pricing`).

Trust strips and testimonials are seeded hidden. Publish them only when real customers and real numbers exist.

## Owner run order

1. Apply `SQL/v1686_product_home_sections.sql`
2. Apply `SQL/v1687_product_home_sections_seed.sql`
3. Apply `SQL/v1688_product_home_sections_tests.sql` and confirm every test passed
4. Re-run `SQL/v1251_planner_table_wall.sql`
5. Apply Admin `SQL/v281_product_home_sections_admin.sql`
6. Admin → Site Sections → choose Platform home / Simulator home / Planner home → Preview → Publish
7. Admin → Header settings: confirm the three product CTAs
8. Upload real screenshots later through Admin into `site-assets`. Leave proof sections hidden until real proof exists.

## SQL files

| File | Purpose |
|---|---|
| `SQL/v1686_product_home_sections.sql` | Planner allow-list, header CTA alignment when still at the v1264 seed |
| `SQL/v1687_product_home_sections_seed.sql` | Draft sections for the three product homes |
| `SQL/v1688_product_home_sections_tests.sql` | Anon visibility, hidden proof, no hard-coded prices |
| Admin `SQL/v281_product_home_sections_admin.sql` | Allow adding sections on the three product-home slugs |
