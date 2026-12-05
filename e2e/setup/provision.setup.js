/**
 * Playwright setup project `setup-provision` (v1360 S1): runs before every other project.
 * 1. Provision sign-ins, profiles and members (e2e/setup/provision-lib.mjs).
 * 2. First run only: the owner creates the test organisation through the real registration wizard
 *    (organisation → industry → professional role → email verification → review → workspace setup).
 * 3. Flag it, invite the members, and reset its project data so every run starts clean.
 */
import { test as setup, expect } from '../fixtures/evidence.js'
import { mustClick, mustSee } from '../helpers/strict.js'
import { LIMITS } from '../helpers/vitals.js'
import { provision, passwordFor } from './provision-lib.mjs'
import { ORGANISATION, LEARNER_ORGANISATION, PERSONAS } from './personas.js'

/**
 * A SearchableSelect (@nidus/ui): its button shows the chosen value or the placeholder. Nothing to do when it already
 * shows the wanted option (a default); otherwise open it, search, pick the option.
 */
async function pickSearchable(page, placeholder, searchLabel, option) {
  if (await page.getByRole('button', { name: new RegExp(`^\\s*${option}\\s*$`, 'i') }).first().isVisible()) return
  await mustClick(page.getByRole('button', { name: new RegExp(placeholder, 'i') }).first(), `the "${placeholder}" list`)
  await page.getByPlaceholder(searchLabel).or(page.getByLabel(searchLabel)).first().fill(option)
  await mustClick(page.getByRole('option', { name: new RegExp(`^${option}`, 'i') }).first(), `the option "${option}"`)
}

const PLATFORM_SIGN_IN = { who: 'Owner', base: '', loginPath: '/platform/login', button: /Sign in to Platform/i }
// The Simulator learner registers their own workspace in the Simulator (S2).
const SIMULATOR_SIGN_IN = {
  who: 'Simulator learner',
  base: process.env.E2E_SIMULATOR_URL || 'http://localhost:5174',
  loginPath: '/simulator/login',
  button: /Sign in to Simulator/i,
}

async function registerOrganisation(page, evidence, { persona = PERSONAS.owner, org = ORGANISATION, signIn = PLATFORM_SIGN_IN } = {}) {
  const owner = persona
  const ORGANISATION = org

  await evidence.step(`${signIn.who} signs in (no organisation yet)`, async () => {
    await page.goto(`${signIn.base}${signIn.loginPath}`)
    await page.locator('#email').fill(owner.email)
    await page.locator('#password').fill(passwordFor(owner.email))
    await mustClick(page.getByRole('button', { name: signIn.button }), signIn.button.source)
    await page.waitForURL(/\/onboarding\//, { timeout: 45_000 })
    if (!/organisation-setup/.test(page.url())) await page.goto(`${signIn.base}/onboarding/organisation-setup`)
    await mustSee(page.getByRole('heading', { name: /Create Your Organisation/i }), 'the organisation step')
  }, { limitMs: LIMITS.signInMs, a11y: 'advisory' })

  await evidence.step('Registration — organisation', async () => {
    await page.getByPlaceholder('Acme Corporation').fill(ORGANISATION.name)
    await mustSee(page.getByText(/Organisation name is available/i), 'the name availability check')
    await pickSearchable(page, 'Select organisation type', 'Search organisation type...', ORGANISATION.type)
    const legal = page.getByPlaceholder('Legal company name for invoicing')
    if (await legal.isVisible()) await legal.fill(ORGANISATION.name) // shown for companies only
    await pickSearchable(page, 'Select country', 'Search country...', ORGANISATION.country)
    await page.getByPlaceholder('John Doe').fill(ORGANISATION.contactPerson)
    await page.getByPlaceholder('contact@example.com').fill(owner.email)
    const billing = page.getByPlaceholder('billing@example.com')
    if (await billing.isVisible()) await billing.fill(owner.email) // shown when billing is switched on
    await page.getByPlaceholder('Street address, City, State, Postal Code, Country').fill(ORGANISATION.address)
    await mustClick(page.getByRole('button', { name: /^Continue$/ }), 'Continue')
    await page.waitForURL(/industry-selection/, { timeout: 30_000 })
  }, { a11y: 'advisory' })

  await evidence.step('Registration — industry', async () => {
    await mustSee(page.getByRole('heading', { name: /Which industry/i }), 'the industry step')
    await mustClick(page.getByRole('checkbox').first(), 'the first industry')
    await mustClick(page.getByRole('radio', { name: /Primary industry/i }).first(), 'Primary industry')
    await mustClick(page.getByRole('button', { name: /^Continue$/ }), 'Continue')
    await page.waitForURL(/professional-role/, { timeout: 30_000 })
  }, { a11y: 'advisory' })

  await evidence.step('Registration — professional role', async () => {
    await mustClick(page.getByRole('radio').first(), 'the first professional role')
    await mustClick(page.getByRole('button', { name: /^Continue$/ }), 'Continue')
    await page.waitForURL(/email-verification/, { timeout: 30_000 })
  }, { a11y: 'advisory' })

  await evidence.step('Registration — email verification (continue, verify later)', async () => {
    await mustClick(page.getByRole('button', { name: /^Continue$/ }), 'Continue')
    await page.waitForURL(/\/onboarding\/review/, { timeout: 30_000 })
  }, { a11y: 'advisory' })

  await evidence.step('Registration — review and create the workspace', async () => {
    await mustClick(page.getByRole('button', { name: /Confirm & Create Workspace/i }), 'Confirm & Create Workspace')
    const done = page.getByRole('dialog').filter({ hasText: /created|success|ready/i })
    await mustSee(done, 'the workspace success message', 120_000)
    await mustClick(done.getByRole('button', { name: /^(OK|Continue|Done|Got it)\b/i }).first(), 'OK')
    await expect(page).not.toHaveURL(/\/onboarding\//, { timeout: 45_000 })
  }, { a11y: 'advisory', limitMs: LIMITS.saveMs })
}

setup('provision the test organisation and users', async ({ page, evidence }) => {
  setup.setTimeout(30 * 60_000)
  const doReset = process.env.E2E_SKIP_RESET !== '1'
  let state = await provision({ reset: doReset })
  if (state.needsOnboarding) {
    await registerOrganisation(page, evidence)
    state = await provision({ reset: doReset })
  }
  expect(state.needsOnboarding, 'the test organisation exists').toBe(false)
  expect(state.accountId, 'the test organisation id').toBeTruthy()
  if (state.workspaces && state.workspaces.learner === null) {
    await page.context().clearCookies()
    await registerOrganisation(page, evidence, { persona: PERSONAS.learner, org: LEARNER_ORGANISATION, signIn: SIMULATOR_SIGN_IN })
    state = await provision({ reset: false })
    expect(state.workspaces?.learner, 'the learner workspace exists').toBeTruthy()
  }
})
