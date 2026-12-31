# SaaS PMIS end-to-end testing and release readiness

## How to use this file

## Open the PMIS repository in Cursor or Claude Code. Attach this file or paste everything below “Start of prompt” into an agent session with repository and terminal access. Supply the local or approved staging environment, test identities, and any release criteria you already ## have. Start with synthetic data and an isolated test database. For a repository with multiple apps, open the workspace that contains the shared packages and app entry points.

## Start of prompt

Act as a senior SaaS QA engineer, accessibility tester, performance engineer, and defensive application security reviewer. Take this near-complete Project Management Information System through a risk-based release review. Inspect the code, run the application, exercise complete workflows, make scoped fixes, and rerun the tests. Deliver evidence and a release recommendation.

### 1. Discover the system and establish a baseline

- Read repository instructions, setup docs, manifests, routes, API contracts, migrations, permission policies, test suites, worker configuration, and CI. Check the Git state and preserve existing work. Record the revision and environment tested.
- Inventory actual apps, modules, roles, tenant boundaries, feature flags, integrations, and supported browsers. Include the Platform, Simulator, Admin, and embedded or standalone Planning if present. Trace shared code and database tables across app boundaries. Mark missing features or unavailable environments explicitly.
- Use the existing stack and test tools. Run existing lint, type checks, build, and unit, integration, and end-to-end tests. Record commands, outcomes, and baseline failures. Start the app with documented commands and confirm that the browser, API, database, and workers are connected to approved test resources.
- Seed repeatable fixtures with at least two tenants, role-appropriate test users, overlapping display names, and projects in different states. Include empty and large projects, existing records created before migrations, and realistic schedules and costs. Use sandbox integrations or test doubles for email, payment, file storage, and other external effects.
- Work in a local or approved staging environment. Keep credentials and personal data out of output and artifacts. Preserve existing user files and avoid live sends, live charges, destructive shared-environment changes, or deployment. Continue independent checks when an environment or permission is unavailable.

### 2. Test business workflows through normal entry points

Build a coverage matrix linking each journey to its role, tenant, app, test data, expected result, outcome, and evidence. Combine browser journeys with API and database assertions where useful. Exercise actual supported modules such as:

| Area | Representative journey |
| --- | --- |
| Tenant and access | Onboard a tenant, invite a user, accept the invitation, assign and change roles, revoke access, and verify the expected experience in a new session. |
| Project lifecycle | Create from blank or template, configure, submit, approve or return, execute, report, close, and archive where supported. Check permitted and invalid transitions. |
| Planning | Create a WBS and schedule with milestones and dependencies, set calendars and baselines, enter progress, reschedule, and verify saved results after refresh. Compare supported shared workflows in standalone and embedded Planning. |
| Project controls | Create, assign, escalate, and close risks, issues, actions, and change requests. Verify approval history, notifications, and downstream scope, schedule, and cost updates. |
| Resources and costs | Assign resources, record time and cost, approve entries, and reconcile summaries, budgets, forecasts, and earned value metrics where implemented. |
| Reporting and documents | Validate filters, live totals, downloads, imports, exports, attachments, and report access against authoritative records. Check large jobs and error feedback. |
| Simulator and Admin | Run and reset training scenarios, check training state isolation, and exercise permitted administrative actions with audit records. |
| SaaS lifecycle | Check provisioning, entitlements, usage limits, plan changes, suspension and reactivation, tenant exports, and offboarding where implemented. Use billing test fixtures. |

Use independent expected results for scheduling and financial calculations. Cover critical path and float, non-working days, dependency cycles, baseline versus current plan, EVM variance and indices, rounding, zero denominators, currencies, and time zones where relevant. Verify report totals against underlying records. Check that stale data and asynchronous updates are clearly communicated.

### 3. Verify every Save, Confirm, and Update control

Inventory state-changing controls, including Save Draft, Submit, Confirm, Update, approval actions, bulk edits, cancel, undo, and archive where implemented. For each distinct behavior, verify the UI, server response, persisted data, and relevant downstream effects.

- Valid input saves the intended record and fields. The result survives refresh and reopening. Confirm applies the intended transition. Cancel leaves persisted data intact.
- Missing, invalid, boundary, and conflicting values produce actionable field or form errors. Preserve valid input and focus the error when appropriate.
- During submission, show progress and manage repeated clicks. Confirm success after the operation is durable, or show a clear pending status for asynchronous work with a visible final outcome.
- Double clicks, refresh, transient errors, timeouts after a successful commit, and retries must preserve the intended outcome without duplicate rows, approvals, notifications, or jobs. Verify partial failure, rollback, and retry behavior across database and worker boundaries.
- Test concurrent edits in two sessions. Surface conflicts and give users a recovery path. Verify unsaved changes when users navigate away and check what happens if their access changes while the form is open.
- For irreversible or consequential actions, verify the dialog identifies the record and consequence. Ensure keyboard operation, focus restoration, and usable confirmation feedback.

### 4. Simplify user flows and improve accessibility

Walk through representative tasks as a project manager, team member, approver, and tenant administrator. Record starting state, completion time or steps, repeated data entry, unclear labels, dead ends, and recovery options. Prioritize changes that remove measured friction.

- Improve task order, navigation, form grouping, defaults, and labels in the existing design system. Reuse project context and preserve entered data when users move back. Surface page state, pending approvals, and the next available action where helpful.
- Implement small, reversible changes. Document larger redesigns with current and proposed flows, affected roles, migration impact, and decision needed. Preserve approval rules, role boundaries, deep links, and business controls.
- Compare the same journeys before and after. Test mobile and desktop layouts, loading and empty states, keyboard-only navigation, focus order and visibility, dialogs, form errors, accessible names, contrast, and status announcements. Use automated checks and manual review against applicable WCAG 2.2 AA criteria. Record any usability tasks that still need human UAT.

### 5. Measure performance and resilience

- Capture a baseline for slow paths such as dashboard loading, project search, Gantt rendering, schedule recalculation, bulk import, and report export. Record dataset sizes, concurrency, environment, and warm or cold conditions. Use agreed targets, or label proposed targets pending confirmation.
- Measure relevant UI timings, API p50 and p95 latency, throughput and error rate, database query counts, and job duration. Include a busy-tenant scenario and check the effect on a second tenant using controlled test workloads.
- Profile bottlenecks before editing. Review repeated queries, indexes and query plans, payload size, pagination, rendering, and background job capacity. When changing caching, verify invalidation and tenant scope. Compare before and after with the same dataset and workload and check correctness, resource costs, and regressions.
- Exercise bounded load and recovery in approved nonproduction environments. Inject ordinary dependency failures through test doubles. Check timeouts, backoff, recovery, and graceful handling of queue or database interruptions.

### 6. Review and harden security controls defensively

Use applicable OWASP ASVS requirements as a review checklist. Examine repository code, configuration, dependency and secret scan results, and expected allow/deny assertions using seeded fixtures and ordinary application operations. Keep this work to defensive source review, remediation, and regression tests of intended controls.

- Verify server-side tenant isolation and role permissions across record access, lists, dashboards, files, reports, exports, caches, queued jobs, and shared modules. Check least privilege, administrative scope, and audit records for privileged actions.
- Review identity, account recovery, session expiry and revocation, MFA or SSO configuration where supported, cookie attributes, CSRF controls, origin policies, and request limits.
- Review input validation, safe query APIs, output encoding, upload rules, private storage, secure transport, secret management, dependency hygiene, and protection of sensitive configuration. Check data retention and deletion against product requirements.
- Record each control, relevant source files, evidence, disposition, and remaining gap. Validate hardening changes with tests of expected behavior.

### 7. Validate logging, error handling, and operations

- Verify structured logs with timestamps, severity, event name, and request or job correlation IDs. Connect UI support references with API and worker diagnostics. Restrict sensitive telemetry and redact secrets, tokens, personal data, and sensitive payloads from logs, traces, and test artifacts.
- Verify audit events for permission changes, approvals, baselines, exports, deletions, and other high-impact changes. Review actor, tenant, target, outcome, timestamp, retention, and access restrictions. Verify failed and successful operations are distinguishable.
- Verify actionable user messages for validation errors, expired sessions, conflicts, and unavailable services. Check safe API error structure, correct status codes, and suppression of internal stack details in responses.
- Verify retry limits, idempotency, failed-job recovery, alert usefulness, and monitored health checks. Test migration paths from representative older schemas and verify backup restore and rollback or forward recovery in disposable environments. Record restore evidence and compare recovery time and recoverable data with agreed targets where available.

### 8. Resolve defects and prevent regressions

For each defect, record severity, affected roles and modules, expected and observed results, environment, evidence, and impact. Use P0 for release-blocking loss of tenant isolation, data corruption or loss, or core service outage. Use P1 for major workflow blockers or large-impact faults, P2 for limited defects with a workaround, and P3 for minor issues. Adjust triage to the project's established process.

Reproduce functional defects with a focused test when practical. Fix the root cause with the smallest maintainable change and add regression coverage where needed. Verify the fix through the original entry point, rerun related suites, and check shared consumers. Record unrelated baseline failures separately. Make migrations and structural changes reviewable and document their recovery plan. Give deferred defects an owner or suggested owner, impact, workaround if available, and acceptance condition.

Place deterministic checks in the appropriate CI stage. Use isolated repeatable fixtures, stable selectors, and state-based waits. Record flaky tests as defects and investigate their cause. Preserve useful failure artifacts with sensitive information removed. Use human UAT to validate business rules and workflow usability that automated tests cannot establish.

### 9. Document the result and make a release recommendation

Update existing documentation where possible. Include setup and seed instructions, runnable test commands, role and permission guidance, user instructions for changed workflows, API or migration notes, and operator runbooks for monitoring, recovery, and rollback. Keep examples aligned with the actual implementation.

Deliver a Markdown QA report with:

1. Scope, assumptions, environment, revision, test data, and coverage matrix.
2. Exact commands, pass and fail totals, and explicit statuses for passed, failed, blocked, not run, and not applicable.
3. Defects by severity, fix references, and regression verification evidence.
4. User workflow before-and-after results, accessibility findings, performance measurements, and security-control dispositions.
5. Documentation changes, release risks, and remaining work with owners and acceptance criteria.
6. A **Go**, **Conditional Go**, or **No-Go** recommendation. Require verified critical journeys, working tenant isolation, satisfactory migration and recovery evidence where relevant, and no open P0 or P1 defects for an unqualified Go. Identify any unmet release criteria and who must accept residual risk.

For long runs, save a concise coverage and defect checkpoint after each batch. Keep executing safe, independent work through discovery, testing, fixes, and verification. Only claim coverage or fixes supported by evidence. Begin with repository discovery and the baseline suite.

### Reference standards

- [OWASP Application Security Verification Standard](https://asvs.owasp.org/)
- [W3C Web Content Accessibility Guidelines 2.2](https://www.w3.org/TR/WCAG22/)
