/**
 * LR-01 — Lessons to Risks end to end (v1367 Slice 9). Run on its own in Chromium, Firefox and Edge:
 *   npx playwright test -c e2e/playwright.config.js --project=scenarios-chromium e2e/scenarios/LR-01
 *
 *   1. the test organisation gets early access to the module (service key, as Admin would);
 *   2. a second project with a challenge lesson whose words match the baseline project is added;
 *   3. the PM opens the baseline risk register's "From lessons" tab and sees the lesson;
 *   4. "Add as risk" opens the create form filled from the lesson (title + "Filled from the lesson" banner);
 *   5. the risk is saved and accepted through the PM's own session (lessons_to_risks_accept, real RLS):
 *      the risk carries source_lesson_id and the decision is recorded;
 *   6. the PMO opens Lesson Reuse and sees the lesson used on one project.
 * Step 5 calls the client function directly instead of walking the five-step risk wizard, which other gate
 * specs already cover. Clean-up removes everything it added, so the gate organisation is left as it was.
 */
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import { call, config, signIn, passwordFor } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'
import { signInAs, dismissOverlays, mustSee, mustClick, mustLoadPage, expectSaved, gateState } from './helpers.js'

const RUN = Date.now().toString().slice(-6)
const LESSON_TITLE = `Example gate lesson ${RUN}`
const REASON = 'v1367 gate LR-01'
const NO_PAGE = { a11y: false, screenshot: false }

/** Wait until the page has had no request running for `quietMs` (see EW-01 for why). */
function trackRequests(page) {
  const running = new Set()
  let lastChange = Date.now()
  page.on('request', (r) => { running.add(r); lastChange = Date.now() })
  const done = (r) => { if (running.delete(r)) lastChange = Date.now() }
  page.on('requestfinished', done)
  page.on('requestfailed', done)
  return async (quietMs = 1500, maxMs = 30_000) => {
    const end = Date.now() + maxMs
    while (Date.now() < end) {
      if (running.size === 0 && Date.now() - lastChange >= quietMs) return
      await page.waitForTimeout(250)
    }
  }
}

test.describe('LR-01 Lessons to Risks', () => {
  test('suggestion, filled form, accept, Lesson Reuse', async ({ page, evidence }) => {
    test.setTimeout(15 * 60_000)
    const cfg = config()
    const { accountId, baselineProjectId } = gateState()
    expect(accountId, 'the gate organisation (setup-provision)').toBeTruthy()
    expect(baselineProjectId, 'the gate baseline project (setup-provision)').toBeTruthy()
    const settle = trackRequests(page)
    let sourceProjectId = null
    let lessonId = null
    let lessonRef = null
    let riskId = null

    try {
      await evidence.step('LR01-01 early access for the test organisation', async () => {
        await call(cfg, '/rest/v1/module_access_overrides?on_conflict=module_code,account_id', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=minimal',
          body: { module_code: 'lessons_to_risks', account_id: accountId, is_enabled: true, reason: REASON },
        })
      }, NO_PAGE)

      await evidence.step('LR01-02 a second project with a matching challenge lesson', async () => {
        const base = (await call(cfg, `/rest/v1/projects?id=eq.${baselineProjectId}&select=owner_user_id,created_by,project_type_id,status_id`))?.[0]
        const projects = await call(cfg, '/rest/v1/projects', {
          method: 'POST',
          prefer: 'return=representation',
          body: {
            account_id: accountId,
            project_name: `Example gate source project ${RUN}`,
            project_code: `LRG-${RUN}`,
            project_description: 'Earlier project used as the source of lessons for gate LR-01.',
            project_type_id: base?.project_type_id ?? null,
            status_id: base?.status_id ?? null,
            owner_user_id: base?.owner_user_id ?? null,
            created_by: base?.created_by ?? base?.owner_user_id ?? null,
            intake_status: 'draft',
          },
        })
        sourceProjectId = projects?.[0]?.id
        expect(sourceProjectId, 'the source project').toBeTruthy()
        const lessons = await call(cfg, '/rest/v1/lessons_learned', {
          method: 'POST',
          prefer: 'return=representation',
          body: {
            project_id: sourceProjectId,
            lesson_title: LESSON_TITLE,
            lesson_type: 'challenge',
            lesson_date: new Date().toISOString().slice(0, 10),
            situation_description: 'Gate LR-01 test lesson.',
            lesson_learned: 'Gate LR-01 test lesson.',
            // Words shared with the baseline project's description and objective, so the keyword match finds it.
            what_happened: 'The automated production-readiness gate on the baseline platform release ran late on every run.',
            recommendations: 'Prove the platform end to end well before release.',
          },
        })
        lessonId = lessons?.[0]?.id
        lessonRef = lessons?.[0]?.lesson_reference || lessonId
        expect(lessonId, 'the lesson').toBeTruthy()
      }, NO_PAGE)

      await evidence.step('LR01-03 PM sees the lesson under From lessons', async () => {
        await signInAs(page, 'pm')
        await dismissOverlays(page)
        await settle()
        await page.goto(`/pm/controls/risk-register?projectId=${baselineProjectId}&view=lessons`)
        await mustSee(page.getByRole('heading', { name: 'Lessons from similar projects' }).first(), 'the lessons panel')
        await mustSee(page.locator('main').getByText(LESSON_TITLE).first(), 'the matching lesson')
      }, { a11y: 'advisory', limitMs: LIMITS.navMs })

      await evidence.step('LR01-04 Add as risk opens the filled form', async () => {
        const row = page.locator('main tr', { hasText: LESSON_TITLE }).first()
        await mustClick(row.getByRole('button', { name: 'Add as risk' }).first(), 'Add as risk')
        await mustSee(page.getByText(/Filled from the lesson/).first(), 'the "Filled from the lesson" banner')
        await expect(page.locator('input[value*="Example gate lesson"]').first()).toBeVisible({ timeout: 20_000 })
      }, { a11y: 'advisory' })

      await evidence.step('LR01-05 accept links the risk to the lesson (PM session)', async () => {
        const pm = await signIn(cfg, PERSONAS.pm.email, passwordFor(PERSONAS.pm.email))
        const pmUserId = (await call(cfg, `/rest/v1/users?email=eq.${encodeURIComponent(PERSONAS.pm.email)}&select=id`))?.[0]?.id
        expect(pmUserId, 'the PM user').toBeTruthy()
        const risks = await call(cfg, '/rest/v1/risks', {
          method: 'POST',
          prefer: 'return=representation',
          body: { project_id: baselineProjectId, risk_title: LESSON_TITLE, risk_description: 'Gate LR-01', probability: 3, impact: 3, status: 'assessed', identified_by_user_id: pmUserId },
        })
        riskId = risks?.[0]?.id
        expect(riskId, 'the risk').toBeTruthy()
        await call(cfg, '/rest/v1/rpc/lessons_to_risks_accept', {
          method: 'POST', apikey: cfg.anonKey, token: pm.token,
          body: { p_project: baselineProjectId, p_lesson: lessonRef, p_risk: riskId },
        })
        await expectSaved('risks', `id=eq.${riskId}&source_lesson_id=eq.${lessonId}&select=id`, 'the link to the lesson')
        await expectSaved('lesson_suggestion_decisions', `project_id=eq.${baselineProjectId}&lesson_id=eq.${lessonId}&decision=eq.accepted&select=id`, 'the accepted decision')
      }, NO_PAGE)

      await evidence.step('LR01-06 PMO sees the lesson on Lesson Reuse', async () => {
        await settle()
        await page.evaluate(() => globalThis.sessionStorage.clear())
        await signInAs(page, 'pmo')
        await dismissOverlays(page)
        await settle()
        await page.goto('/pmo/oversight/lesson-reuse?filter=reused')
        await mustLoadPage(page, /^Lesson Reuse$/, 'Lesson Reuse')
        await mustSee(page.locator('main').getByText(LESSON_TITLE).first(), 'the reused lesson')
      }, { a11y: 'advisory', limitMs: LIMITS.navMs })
    } finally {
      const del = (p) => call(cfg, p, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {})
      await del(`/rest/v1/lesson_suggestion_decisions?project_id=eq.${baselineProjectId}`)
      await del(`/rest/v1/lessons_to_risks_prompts?project_id=eq.${baselineProjectId}`)
      if (riskId) await del(`/rest/v1/risks?id=eq.${riskId}`)
      if (lessonId) await del(`/rest/v1/lessons_learned?id=eq.${lessonId}`)
      if (sourceProjectId) await del(`/rest/v1/projects?id=eq.${sourceProjectId}`)
      await del(`/rest/v1/module_access_overrides?module_code=eq.lessons_to_risks&account_id=eq.${accountId}&reason=eq.${encodeURIComponent(REASON)}`)
    }
  })
})
