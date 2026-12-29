# Module Access Foundation (v1363 Step 0)

How Project Nidus decides whether an organisation, or a Simulator learner, can use an add-on module. The add-on modules are the twelve differentiator modules in the v1363 programme. This guide is for developers building those modules and for the Admin team running them.

- PRD: `projectprd/v1363_differentiator_modules_programme_PRD.md` (D6, D7, D8)
- Plan: `projectplan/v1363_differentiator_modules_programme_plan.md` (Step 0)
- SQL: `SQL/v1684_module_access_foundation.sql`. Tests: `SQL/v1685_module_access_foundation_tests.sql`.
- Admin SQL: `E:\project-nidus-admin\SQL\v280_module_access_admin.sql`

## 1. The rule

A module is **on** for a person in an app when **all** of these hold:

1. The module is offered in that app (`module_access_modules.apps`: `platform`, `simulator`, `planner`).
2. One of these is true:
   - The organisation has an **early-access setting** in Admin (`module_access_overrides`). A setting of *On* gives the module even while it is switched off or not in the plan. A setting of *Off* hides it even when it is on.
   - There is no setting for the organisation, the module's **switch** (the Admin feature flag `module.<code>`) is on, **and** the person's **plan** includes the module (`module_access_plan_settings.included`).

Anything missing counts as off: no flag, no plan row, an unknown app, signed out, or the SQL not yet run.

### Which plan applies

| App | Plan keys |
|---|---|
| Platform | Each active paid subscription of the current organisation: `platform:starter`, `platform:professional`, `platform:enterprise`, `platform:lifetime`. A lifetime subscription such as `lifetime_enterprise` counts as both `platform:lifetime` and `platform:enterprise`. With no paid subscription the key is `platform:trial`. |
| Project Planner | `planner:paid` or `planner:trial` (from `account_planner_status`) |
| Simulator | The learner's own active plans (`simulator:basic`, `simulator:professional`, …), plus `simulator:team` for a claimed seat on an active team subscription. With none of these the key is `simulator:free`. |

Only keys listed in `module_access_plan_keys` count. Starting setting (D7): every module is included in every **paid** plan of the apps it is offered in, and in no trial or free plan. Admin can change this per plan.

## 2. Server functions (SQL v1684)

| Function | Use |
|---|---|
| `public.module_access_for_me(p_app)` | One call per page load. Returns `{ app, modules: {code: bool}, allowances: {code: int or null}, hidden_menu_item_ids: [uuid] }`. |
| `public.module_available(p_module_code, p_app)` | A module's own RPCs call this **before doing any work** and refuse when it returns false. |
| `sim.module_available(p_module_code)` | The same check for the Simulator. |

The four tables have row-level security switched on and no client policies. Clients never read them directly.

## 3. Client code

```js
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess.js'

const { available, allowance, loading } = useModuleAccess('early_warning')
if (!available) return null // hidden while loading and when off
```

- `loadModuleAccess(app)` is in `@nidus/shared/services/moduleAccessService.js`. It caches for 5 minutes per app and signed-in user, in sessionStorage. `clearModuleAccessCache()` forces a fresh read.
- The hook is only for deciding what to show. The server check in each RPC is what protects the data.

### Menus

Set `menu_items.module_code = '<code>'` on every menu row a module adds. The row is then hidden in:

- the Platform and Simulator sidebars (`apps/*/src/lib/useMenu.js` → `fetchAllActiveMenuItemRows`)
- the consolidated sidebar's extra rows (`packages/shared/src/utils/consolidatedMenuData.js`)
- the Planner sidebar (`apps/planner/src/lib/plannerApi.js` → `getMenu`)

The menu is still added to the catalogue and placements as usual (CLAUDE.md rules 70 and 75).

## 4. Admin: System › Modules

- **Modules** (`/system/modules`) lists the twelve modules with their switch, how many plans include each one, and how many organisations have early access.
- A module's page (`/system/modules/:code`) has:
  - **Switch on / off**: the `module.<code>` flag.
  - **Plans**: included or not, and the monthly allowance. A blank allowance means no limit.
  - **Early access**: add or remove an organisation's setting (On or Off).
  - **Audit details**.

Every change asks for a reason and is written to the admin audit log. Permissions: `system.modules.view` (super admin, system admin) and `system.modules.edit` (super admin).

A change reaches users within about 5 minutes (the client cache), or at once after they sign in again.

## 5. Checklist for a new module

1. Its code already exists in `module_access_modules` (all twelve are seeded). For a new code, add a catalogue row and plan settings in versioned SQL, and its `module.<code>` flag in Admin SQL.
2. Every RPC of the module starts with `IF NOT public.module_available('<code>', '<app>') THEN RAISE EXCEPTION …`. Simulator RPCs use `sim.module_available('<code>')`.
3. Every menu row of the module sets `module_code`.
4. Pages use `useModuleAccess('<code>')` to hide entry points.
5. Usage-limited modules (for example WhatsApp / SMS) read `allowances[code]` and enforce the allowance on the server.
6. The module ships with its flag **off** (D6). Test it with an early-access organisation.

## 6. Run order

1. Monorepo `SQL/v1684_module_access_foundation.sql`. It is safe to run again.
2. Monorepo `SQL/v1251_planner_table_wall.sql` again, because v1684 adds new public tables.
3. Admin `SQL/v280_module_access_admin.sql`.
4. Optional: monorepo `SQL/v1685_module_access_foundation_tests.sql`. It rolls back. Success with no error means all checks passed.
