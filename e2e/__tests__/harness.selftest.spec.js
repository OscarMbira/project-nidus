// v1360 S0 — the evidence fixture in a real browser, against a local page (no app, no sign-in).
// Run: node e2e/run.mjs -- --project=harness-selftest   (with E2E_SERVE=dev, so no apps are built or served)
import { test, expect } from '../fixtures/evidence.js'
import { mustSee, mustClick, extractReference } from '../helpers/strict.js'

const PAGE = `<!doctype html><html lang="en"><head><title>Self-test</title></head><body><main>
  <h1>Harness self-test</h1>
  <label for="t">Title</label><input id="t">
  <button id="save" type="button">Save</button>
  <div id="ok" role="dialog" aria-label="Saved" hidden>Record RSK-0042 was created. <button type="button">OK</button></div>
  <script>document.getElementById('save').onclick = () => { document.getElementById('ok').hidden = false }</script>
</main></body></html>`

test.beforeEach(async ({ page }) => {
  await page.route('https://selftest.example/**', (route) => route.request().url().endsWith('/missing')
    ? route.fulfill({ status: 404, body: 'missing' })
    : route.fulfill({ status: 200, contentType: 'text/html', body: PAGE }))
})

test('a clean step passes and records screenshot, timing, page measurements and accessibility', async ({ page, evidence }) => {
  const step = await evidence.step('open and save', async () => {
    await page.goto('https://selftest.example/')
    await page.getByLabel('Title').fill('Port delay')
    await mustClick(page.getByRole('button', { name: 'Save' }), 'the save button')
    const dialog = await mustSee(page.getByRole('dialog'), 'the success message')
    expect(extractReference(await dialog.innerText())).toBe('RSK-0042')
  })
  expect(step.status).toBe('pass')
  expect(step.screenshot).toMatch(/01-open_and_save-pass\.png$/)
  expect(step.a11y.blocking).toEqual([])
  expect(step.consoleErrors).toEqual([])
  expect(typeof step.ms).toBe('number')
})

test('a console error, a failed request and an unlabelled input each fail their step', async ({ page, evidence }) => {
  await page.goto('https://selftest.example/')
  await expect(evidence.step('console error', () => page.evaluate(() => console.error('boom')))).rejects.toThrow(/Console error: boom/)
  await expect(evidence.step('failed request', () => page.evaluate(() => fetch('https://selftest.example/missing')))).rejects.toThrow(/Failed request: 404/)
  await expect(evidence.step('unlabelled input', () => page.evaluate(() => {
    document.querySelector('main').insertAdjacentHTML('beforeend', '<input id="nolabel">')
  }))).rejects.toThrow(/Accessibility \((serious|critical)\): label/)
  expect(evidence.steps.map((s) => s.name)).toEqual(['console error', 'failed request', 'unlabelled input'])
})

test('a missing element fails with a clear message instead of passing silently', async ({ page, evidence }) => {
  await page.goto('https://selftest.example/')
  await expect(evidence.step('missing button', () => mustClick(page.getByRole('button', { name: 'Approve' }), 'the Approve button', 1_000)))
    .rejects.toThrow(/Expected to see the Approve button/)
  expect(evidence.steps[0].status).toBe('fail')
})
