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
import { ORGANISATION, PERSONAS } from './personas.js'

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

async function registerOrganisation(page, evidence) {
  const owner = PERSONAS.owner

  await evidence.step('Owner signs in (no organisation yet)', async () => {
    await page.goto('/platform/login')
    await page.locator('#email').fill(owner.email)
    await page.locator('#password').fill(passwordFor(owner.email))
    await mustClick(page.getByRole('button', { name: /Sign in to Platform/i }), 'Sign in to Platform')
    await page.waitForURL(/\/onboarding\//, { timeout: 45_000 })
    if (!/organisation-setup/.test(page.url())) await page.goto('/onboarding/organisation-setup')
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
  setup.setTimeout(15 * 60_000)
  let state = await provision({ reset: true })
  if (state.needsOnboarding) {
    await registerOrganisation(page, evidence)
    state = await provision({ reset: true })
  }
  expect(state.needsOnboarding, 'the test organisation exists').toBe(false)
  expect(state.accountId, 'the test organisation id').toBeTruthy()
})
