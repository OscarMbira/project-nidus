# SaaS documentation (v1366)

PRD: `projectprd/v1366_saas_documentation_enrichment_PRD.md` · Plan: `projectplan/v1366_saas_documentation_enrichment_plan.md`

## What customers see

Signed-in Help lives in each product:

- Platform: `/platform/help`
- Simulator: `/simulator/help`
- Planner: `/app/help`

The Help button opens that centre. Search reads published `help_articles` and matches the title, excerpt, body and tags, plus synonyms in `help_search_synonyms`. A search with no hit is stored in `help_search_misses` (the query and the app only).

Article text is seeded by `SQL/v1697_help_centre_articles_seed.sql`. React does not own the copy.

Public markdown guides stay at `/documentation/:platform/:guideId`. The files customers should see are also copied into `public/Documentation/` so the docs page can load them.

## Page help

`PageHelpLink` reads `help_page_guides`. Add a row when a main screen should offer “How to use this page”, and render `<PageHelpLink screenKey="…" />` on that screen.

`node scripts/check-help-centre.mjs` checks that every seeded screen key is used.

## A new customer-facing feature

Ship the how-to in the same change:

1. Add or update a `help_articles` row (idempotent `ON CONFLICT (slug)`).
2. Tag it `app:platform`, `app:simulator`, `app:planner` or `app:all`, and `kind:howto`, `kind:faq` or `kind:troubleshoot`.
3. If the screen is a main list or dashboard, add a `help_page_guides` row and a `PageHelpLink`.
4. Point field-help Learn more at the article when a field needs the longer task.

## Operators

Admin operator guides live in `E:\project-nidus-admin\modules\docs-centre\docs\`. Engineering files in `Documentation/` stay off the customer catalogue.

## SQL order

Run `v1696`, then `v1697`, then `v1698`. Re-run `SQL/v1251_planner_table_wall.sql` so a Planner session can read the Help tables.
