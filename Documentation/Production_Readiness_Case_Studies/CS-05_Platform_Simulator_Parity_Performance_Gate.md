# CS-05 — Platform ↔ Simulator parity & performance gate

**Suite:** Production-readiness browser gate (final gate file)  
**Apps:** Platform **and** Simulator (Planner optional smoke)  
**Primary roles:** PM-equivalent on both apps  
**Priority:** P0 — this file is the deploy go/no-go aggregator  
**Automation key (planned):** `e2e-cs05-parity-performance-gate`  
**Spec path (planned):** `e2e/case-studies/CS-05-parity-performance-gate.spec.js`

---

## 1. Business story

Before production deploy, the release captain runs one unattended gate that (a) re-checks a thin vertical slice on **both** Platform and Simulator, (b) enforces performance budgets, (c) fails on console/page errors, and (d) writes a single **evidence index** linking every screenshot from CS-01…CS-05.

This encodes CLAUDE.md **rule 34.1** (parity) and treats the five case studies as the minimum production pack — not a full regression of every industry pack.

---

## 2. Preconditions

| # | Precondition |
|---|--------------|
| P1 | Platform preview URL + Simulator preview URL available in CI. |
| P2 | CS-01…CS-04 specs exist or this gate embeds equivalent mini-flows. |
| P3 | Simulator practice project seeded (not a dead copy of Platform pages — rule 78). |
| P4 | Budgets agreed (defaults below until owner overrides). |
| P5 | Evidence output directory writable (`test-results/prod-gate/<runId>/`). |

---

## 3. Default performance budgets (override in Playwright config)

| Probe | Budget (staging) | How measured |
|-------|------------------|--------------|
| Auth shell ready | ≤ 5 000 ms | Login submit → main nav visible |
| Register list ready | ≤ 4 000 ms | Navigation → first data row or empty state |
| Create save → success modal | ≤ 6 000 ms | Click Save → modal heading visible |
| Decide/approve save | ≤ 6 000 ms | Confirm → status change |
| Soft navigation (in-app) | ≤ 3 000 ms | Click sidebar → destination heading |

Budgets are **fail-the-gate** in CS-05 (hard). CS-01…04 only record timings.

---

## 4. Parity slice (same intent both apps)

Run a **short** shared journey on each app (not the full CS-01–04 length):

1. Login  
2. Open RAID/Risk list (Platform risk register / Simulator practice risk)  
3. Open create form  
4. Trigger empty-field validation  
5. Create one minimal valid risk (or practice equivalent)  
6. Confirm success modal + friendly id when present  
7. Open Audit tab  

| Step | Platform 📷 | Simulator 📷 |
|------|-------------|--------------|
| Login shell | `CS05-P-01-login` | `CS05-S-01-login` |
| Risk list | `CS05-P-02-list` | `CS05-S-02-list` |
| Validation | `CS05-P-03-val` | `CS05-S-03-val` |
| Created | `CS05-P-04-created` | `CS05-S-04-created` |
| Audit | `CS05-P-05-audit` | `CS05-S-05-audit` |

**Parity pass rule:** Both sides pass functionally. UI copy may differ (Practice* naming) but behaviours (validation, success modal, audit tab) must match.

---

## 5. Cross-cutting quality probes

| Probe | Pass criteria | 📷 / artifact |
|-------|---------------|---------------|
| Console | No `pageerror`; no unexpected `console.error` from app bundles | `console-platform.json`, `console-simulator.json` |
| Network | No 5xx on save/list RPCs during slice | `network-errors.json` |
| Theme smoke | Toggle dark/light once per app on list page; text readable | `CS05-P-theme-*`, `CS05-S-theme-*` |
| Header chrome | Platform `/app/*` first-class routes show PlatformAppHeader when applicable | `CS05-P-header` |
| Dead route | Spot-check one known route resolves (no blank module federation error boundary) | `CS05-P-module`, `CS05-S-module` |

---

## 6. Evidence index (mandatory output)

After the gate, write:

`test-results/prod-gate/<runId>/EVIDENCE_INDEX.md`

Containing:

- Run id, git SHA, environment URLs, start/end UTC  
- Pass/fail per CS-01…CS-05  
- Table of every screenshot path + step name + status  
- Links to `trace.zip` / video per failed test  
- Performance table vs budgets  
- Top 20 console/network errors if any  

This is the artifact a human reviews for “are we ready to deploy?” without re-running the browser.

---

## 7. Aggregated exit criteria (production ready)

| # | Criterion |
|---|-----------|
| G1 | CS-01 PASS |
| G2 | CS-02 PASS |
| G3 | CS-03 PASS |
| G4 | CS-04 PASS |
| G5 | CS-05 parity slice PASS on Platform **and** Simulator |
| G6 | All hard performance budgets met |
| G7 | Zero `pageerror` across the gate |
| G8 | `EVIDENCE_INDEX.md` published as CI artifact |

**Any G* fail ⇒ not production ready.**

---

## 8. Optional Planner smoke (release includes planning)

If the release touches `packages/planning` or Planner app:

| Step | Action | 📷 |
|------|--------|-----|
| 1 | Open Planner login/shell | `CS05-L-01` |
| 2 | Open schedule tasks entry | `CS05-L-02` |
| 3 | Confirm RegionalDateInput present on new task | `CS05-L-03` |

Does not replace CS-04 on Platform.

---

## 9. Out of scope

- Exhaustive industry-pack coverage (Banking SIT/UAT, Health, etc.) — separate packs later.  
- Admin app 2FA flows (separate Admin repo gate).  
- Load/stress testing (k6) — different tool; link from ROADMAP if needed.  
- Visual pixel diffs across browsers (optional Phase 2 with Playwright screenshots + snapshot thresholds).

---

## 10. Suggested CI wiring

```yaml
# sketch only — implement after owner approval
prod-readiness-gate:
  steps:
    - run: pnpm exec playwright test e2e/case-studies --project=platform --project=simulator
    - uses: actions/upload-artifact@v4
      with:
        name: prod-gate-evidence
        path: |
          test-results/prod-gate/
          playwright-report/
```

Nightly + manual `workflow_dispatch` before production deploy. PR CI may run a subset (auth + one create validation) to stay fast.
