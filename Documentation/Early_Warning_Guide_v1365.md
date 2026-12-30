# Early Warning — Guide (v1365)

Early Warning spots projects that are starting to drift before they are in trouble. Every night, and whenever a project manager presses **Check now**, it measures a small set of signals on each active project and gives the project one level:

| Level | Meaning |
|---|---|
| **On track** | No signal has passed its Watch value. |
| **Watch** | At least one signal has passed its Watch value. Keep an eye on it. |
| **At risk** | At least one signal has passed its At-risk value. Act now. |
| **Not checked yet** | The project has not been checked since the module was switched on. |

Early Warning is an add-on module (`early_warning`, v1363). Its menus and the level badge show only when the organisation's plan includes it, or when Admin has given the organisation early access (System › Modules).

PRD: `projectprd/v1365_early_warning_project_health_PRD.md` · Plan: `projectplan/v1365_early_warning_project_health_plan.md`

---

## 1. The signals

| Group | Signal | Watch / At risk (system defaults) | Apps |
|---|---|---|---|
| Schedule | Float running out | Lower is worse | Platform, Simulator, Planner |
| Schedule | Slipping against baseline | Higher is worse | Platform, Simulator, Planner |
| Schedule | Milestone due, work not started | Higher is worse | Platform, Simulator, Planner |
| Schedule | Overdue milestones | 1 = Watch; 2, or one more than 14 days late = At risk | Platform, Simulator, Planner |
| Schedule | No baseline | Yes / no | Platform, Simulator, Planner |
| Risk | High risks overdue for review | Higher is worse | Platform, Simulator |
| Risk | Risk exposure rising (needs 30 days of history) | Higher is worse | Platform, Simulator |
| Risk | Surge of new high risks | Higher is worse | Platform, Simulator |
| Cost | Cost performance (CPI) | Lower is worse | Platform, Simulator |
| Cost | Schedule performance (SPI) | Lower is worse | Platform, Simulator |
| Cost | Forecast cost over budget (EAC) | Higher is worse | Platform, Simulator |
| Activity | Project gone quiet | Higher is worse | Platform, Simulator, Planner |

A signal that cannot be measured (for example, cost signals on a project with no earned-value data) shows **Not measured** with a hint on what to add. It never raises a warning.

The current default values are in Admin › System › Early Warning Defaults.

## 2. Who can change the values (three layers)

1. **Project** (Project Manager): Early Warning › **Thresholds** tab on the project page. Applies to that project only.
2. **Organisation** (PMO Admin / Account Owner): PMO Admin › **Early Warning Thresholds**. Applies to every project without its own value.
3. **System** (Admin app): System › **Early Warning Defaults**. Applies when neither of the above is set.

The most specific value wins. Choosing **Use the organisation / system value** removes a project or organisation value. A signal switched **off** in Admin is off everywhere, whatever the other layers say.

## 3. Project page

Planning › **Early Warning** (Platform `/pm/planning/early-warning`, Simulator `/simulator/pm/planning/early-warning`, Planner `/app/planning/early-warning`).

- **Header:** the project's level, when it was last checked, and **Check now**. Check now runs the same check as the nightly job, up to 5 times a day per project.
- **Warnings:** the open warnings, plus those closed in the last 30 days. Each shows its reason and a suggested next step. Open one for the detail page.
- **Signals & trends:** every signal with its current value and an 8-week trend. In the Simulator, each signal also shows a "What a PM would do" learning tip.
- **Thresholds:** the project layer (section 2).
- **Explain:** an AI summary of the open warnings, drawn from the organisation's AI credits. The button is hidden when AI is off or the credits are used up.

## 4. Warning detail and acknowledging

Each warning has its own page with the display ID in the address (e.g. `…/early-warning/EW-0003`). It has **Details** and **Audit details** tabs and a record export (PDF, Word, PowerPoint, Excel, CSV, XML, JSON, Print).

**Acknowledge** tells everyone the PM has seen the warning and is acting on it. A short note is required. An acknowledged warning:
- stays open until the signal recovers, and still counts toward the project level;
- sends no more notifications.

## 5. Notifications

- **Project manager:** an in-app notification when the project's level gets worse, or when a new At-risk warning appears. The same change never notifies twice. Email follows the person's notification preferences (daily digest).
- **PMO:** a daily digest of the organisation's projects that changed level (Platform only; practice projects have no PMO).

The nightly check is the background job `early_warning.nightly`. It runs at 02:00 in each organisation's time zone. Admin can see it, run it now, or switch it off under System › Background Jobs.

## 6. PMO overview

PMO › Risk, Issues & Quality › **Early Warning Overview** (also on the programme and portfolio menus). It lists every active project you oversee, with its level, warning counts, main reason and project manager.

- The count cards (At risk / Watch / On track / Not checked yet / All) filter the list.
- A link such as `…/early-warning/overview?level=at_risk` opens the list already filtered.
- The list has Table / Card views, search, sortable columns and exports.

The **level badge** also appears next to each project's status on the Projects list (Platform), on the Practice Projects list (Simulator) and on the Project Manager dashboard (Platform).

## 7. Housekeeping

Measurements and closed warnings are kept for 2 years. Admin can change this under System › Background Jobs › Housekeeping (log retention).

## 8. For administrators — setting it up

Run the SQL in this order (Supabase SQL editor):

1. Monorepo `SQL/v1689_early_warning_foundation.sql` — tables, signal catalogue, module helpers.
2. Monorepo `SQL/v1690_early_warning_engine.sql` — the signal rules, the nightly job.
3. Monorepo `SQL/v1691_early_warning_client_functions.sql` — what the screens call.
4. Monorepo `SQL/v1692_early_warning_menus.sql` — menus, grants, placements, Planner allow-list.
5. Monorepo `SQL/v1694_early_warning_field_help.sql` — field help.
6. Monorepo `SQL/v1251_planner_table_wall.sql` — re-run (Planner wall).
7. Admin `SQL/v282_early_warning_id_generation_seed.sql` — display IDs (EW / SEW).
8. Admin `SQL/v283_early_warning_defaults_admin.sql` — the Admin defaults page.
9. Monorepo `SQL/v1693_early_warning_tests.sql` — checks only; everything rolls back.

Then switch the module on for a plan, or give one organisation early access, in Admin › System › Modules › Early Warning.
