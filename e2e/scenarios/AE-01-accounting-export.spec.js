/* global fetch, process, setTimeout, URL, HTMLAnchorElement, window */
/**
 * AE-01 — Accounting export end to end (v1374). Run on its own in Chromium, Firefox and Edge:
 *   npx playwright test -c e2e/playwright.config.js --project=scenarios-chromium e2e/scenarios/AE-01
 *
 * Needs: Platform and Simulator served, and the module switched on in Admin (Module access › accounting_export —
 * the gate cannot change admin.feature_flags). Live Xero / Sage steps need the owner's sandboxes and are checked by
 * hand (see Documentation/Accounting_Export_Guide_v1374.md); this gate notes them as skipped.
 *
 * Platform (Finance persona):
 *   1. Accounting › Connections adds a File export connection, then removes it.
 * Simulator (learner persona, practice ledger):
 *   2. a practice client and a draft invoice with one time line (service key, as drafting from approved work would);
 *      the learner's practice project is created on the Simulator's create page if they have none;
 *   3. the learner finishes the practice ledger mapping on Accounting › Mapping;
 *   4. the learner sets the project's tracking code on Project billing › Ledger;
 *   5. the invoice is issued (service key) → it is in the practice ledger at once; Records shows it Sent;
 *   6. the learner records a part payment and posts project spend on the Practice ledger tab, then Refresh now →
 *      the invoice is part paid and Actual costs has a From ledger row;
 *   7. the learner exports the organisation file (CSV) → the download has its data dictionary and the invoice,
 *      and a batch is kept and listed under Past files.
 *      (The file is read as the page hands it over, not downloaded: see captureFiles.)
 * Clean-up removes everything it added.
 */
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import { call, config } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'
import { randomUUID } from 'node:crypto'
import { newWindow } from '../helpers/window.js'
import { signInAs, dismissOverlays, mustSee, mustClick, mustLoadPage } from './helpers.js'

const RUN = Date.now().toString().slice(-6)
const CLIENT = `Example Gate Client ${RUN}`
const INVOICE_REF = `AE01-${RUN}`
const SPEND_NOTE = `Gate travel ${RUN}`
const CONNECTION = `Example file ledger ${RUN}`
const NO_PAGE = { a11y: false, screenshot: false }
const NAV_ABORT = [/^Error$/, /\[accountResolution\] getAccessibleWorkspaces/, /downloadable font: download failed/]
const SIM_URL = process.env.E2E_SIMULATOR_URL || 'http://localhost:5174'
const PLATFORM_URL = process.env.E2E_PLATFORM_URL || 'http://localhost:5173'
const SIM_PAGE = '/simulator/billing/accounting'
const today = () => new Date().toISOString().slice(0, 10)

/** Pick an option by its label in a SelectField: a plain dropdown below 12 options, a searchable list from 12 (rule 69). */
async function pickOption(p, selector, name, what) {
  const box = await mustSee(p.locator(selector), what)
  if (await box.evaluate((el) => el.tagName === 'SELECT')) {
    const label = await box.locator('option').filter({ hasText: name }).first().textContent()
    await box.selectOption({ label: label.trim() })
  } else {
    await mustClick(box, what)
    await mustClick(p.getByRole('listbox').getByRole('option', { name }).first(), `${what}: ${name}`)
  }
}

/**
 * Runs in the Simulator window: a file the page hands to the browser (blob link with a download name) is kept in
 * window.__aeFiles ({ name, text }) and not downloaded. Edge closes the whole browser a few seconds after a window
 * that downloaded a file is closed, so the gate reads the file this way in every browser.
 */
function captureFiles() {
  const blobs = new Map()
  const create = URL.createObjectURL.bind(URL)
  URL.createObjectURL = (b) => { const u = create(b); blobs.set(u, b); return u }
  const click = HTMLAnchorElement.prototype.click
  HTMLAnchorElement.prototype.click = function captured() {
    if (this.download && blobs.has(this.href)) {
      const entry = { name: this.download, text: null }
      ;(window.__aeFiles = window.__aeFiles || []).push(entry)
      blobs.get(this.href).text().then((t) => { entry.text = t })
      return undefined
    }
    return click.call(this)
  }
}

/** Click the success dialog's OK; if the page shows an error line instead, fail with that text. */
async function okOrError(p, what, timeout = 60_000) {
  const ok = p.getByRole('button', { name: 'OK', exact: true })
  const alert = p.getByRole('alert').filter({ hasText: /\S/ }).first()
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await ok.isVisible().catch(() => false)) return mustClick(ok, `OK (${what})`, 5_000)
    if (await alert.isVisible().catch(() => false)) throw new Error(`${what}: the page says "${(await alert.innerText()).trim()}"`)
    await p.waitForTimeout(500)
  }
  throw new Error(`${what}: no confirmation and no error within ${timeout / 1000} s`)
}

/** Service-key REST call on the sim schema. */
async function simCall(cfg, pathname, { method = 'GET', body, prefer } = {}) {
  const res = await fetch(`${cfg.url}${pathname}`, {
    method,
    headers: {
      apikey: cfg.serviceKey, Authorization: `Bearer ${cfg.serviceKey}`,
      'Content-Type': 'application/json', Accept: 'application/json',
      'Accept-Profile': 'sim', 'Content-Profile': 'sim',
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} sim${pathname.split('?')[0]} → ${res.status}: ${text}`)
  return text ? JSON.parse(text) : null
}

async function simSaved(cfg, pathname, what, timeoutMs = 30_000) {
  const until = Date.now() + timeoutMs
  for (;;) {
    const rows = await simCall(cfg, pathname)
    if (rows?.length) return rows
    if (Date.now() > until) throw new Error(`${what} was not saved`)
    await new Promise((r) => setTimeout(r, 1000))
  }
}

async function served(url) {
  return fetch(url).then((r) => r.ok || r.status < 500).catch(() => false)
}

test.describe('AE-01 Accounting export', () => {
  test('practice ledger: mapping, tracking code, send, payment, spend, file; Platform file connection', async ({ page, browser, evidence }) => {
    test.setTimeout(12 * 60_000)
    const cfg = config()
    if (!(await served(SIM_URL))) {
      if (process.env.E2E_GATE_MODE === 'full') throw new Error(`Simulator is not served at ${SIM_URL}`)
      test.info().annotations.push({ type: 'note', description: `Simulator not served in this smoke run (${SIM_URL}) — checked in the full gate` })
      return
    }
    test.info().annotations.push({ type: 'note', description: 'Live Xero / Sage sign-in, send and read steps need the owner\'s sandboxes — checked by hand (guide v1374).' })

    const clientId = randomUUID()
    const invoiceId = randomUUID()
    const started = new Date(Date.now() - 60_000).toISOString()
    let authId = null
    let projectId = null
    let projectCode = null
    let previousLedger = null
    let recordId = null

    try {
      if (await served(PLATFORM_URL)) {
        // The test's own window (Platform): the evidence screenshots capture it (as DR-01 / PE-01).
        const pp = page
        {
          await evidence.step('AE01-01 Finance adds and removes a File export connection', async () => {
            await signInAs(pp, 'finance')
            await dismissOverlays(pp)
            await pp.goto('/platform/billing/accounting?tab=connections')
            await mustLoadPage(pp, /Accounting/, 'the Accounting page')
            if (await pp.getByText(/Accounting export is not switched on/).count()) {
              throw new Error('Switch module.accounting_export on in Admin (Module access) for the gate organisation before running AE-01')
            }
            await pp.locator('#ae-c-name').fill(CONNECTION)
            await pp.locator('#ae-c-provider').selectOption('file')
            await mustClick(pp.getByRole('button', { name: 'Add connection' }), 'Add connection')
            await mustClick(pp.getByRole('button', { name: 'OK', exact: true }), 'OK', 60_000)
            const card = pp.locator('div', { hasText: CONNECTION }).filter({ has: pp.getByRole('button', { name: 'Remove' }) }).last()
            await mustSee(card, 'the new connection', 30_000)
            await mustClick(card.getByRole('button', { name: 'Remove' }), 'Remove')
            await mustClick(pp.getByRole('button', { name: 'Remove', exact: true }).last(), 'confirm Remove')
            await mustClick(pp.getByRole('button', { name: 'OK', exact: true }), 'OK', 60_000)
            const rows = await call(cfg, `/rest/v1/ledger_connections?name=eq.${encodeURIComponent(CONNECTION)}&select=status`)
            expect(rows?.[0]?.status).toBe('removed')
          }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })
        }
      } else {
        test.info().annotations.push({ type: 'note', description: `Platform not served (${PLATFORM_URL}) — AE01-01 skipped` })
      }

      await evidence.step('AE01-02 a practice client and a draft invoice', async () => {
        const [u] = (await call(cfg, `/rest/v1/users?email=eq.${encodeURIComponent(PERSONAS.learner.email)}&select=id,auth_user_id`)) || []
        authId = u?.auth_user_id
        expect(authId, 'the learner persona (setup-provision)').toBeTruthy()
        const lookup = async () => ((await simCall(cfg, `/rest/v1/practice_projects?user_id=in.(${authId},${u.id})&is_deleted=eq.false&select=id,project_code,practice_code&order=created_at.asc&limit=1`)) || [])[0]
        let pp = await lookup()
        if (!pp) {
          // The gate setup creates no practice project: the learner makes one on the create page (kept for later runs).
          const c = await newWindow(browser, { baseURL: SIM_URL, serviceWorkers: 'block' })
          try {
            const p = await c.newPage()
            await signInAs(p, 'learner', { path: '/simulator/login', button: /Sign in to Simulator/i, requireSidebar: false })
            await dismissOverlays(p)
            await p.goto('/simulator/practice-projects/create')
            await mustSee(p.getByRole('button', { name: 'Create Project' }), 'the practice project form', 60_000)
            await p.locator('form input[type="text"]').first().fill('AE-01 gate practice project')
            let alertText = ''
            p.on('dialog', (d) => { alertText = d.message(); d.dismiss().catch(() => {}) })
            await mustClick(p.getByRole('button', { name: 'Create Project' }), 'Create Project')
            const ok = p.getByRole('button', { name: 'OK', exact: true })
            for (let i = 0; i < 60 && !alertText && !(await ok.isVisible()); i += 1) await p.waitForTimeout(1000)
            if (alertText) throw new Error(`Creating the practice project failed: ${alertText}`)
            await mustClick(ok, 'OK', 5_000)
          } finally { await c.close() }
          for (let i = 0; i < 15 && !pp; i += 1) { pp = await lookup(); if (!pp) await new Promise((r) => setTimeout(r, 2000)) }
        }
        expect(pp, 'the learner has a practice project').toBeTruthy()
        projectId = pp.id
        projectCode = pp.project_code || pp.practice_code
        previousLedger = (await simCall(cfg, `/rest/v1/project_ledger_settings?project_id=eq.${projectId}&select=*`))?.[0] || null
        await simCall(cfg, '/rest/v1/clients', {
          method: 'POST', prefer: 'return=minimal',
          body: { id: clientId, user_id: authId, client_reference: '', name: CLIENT, kind: 'external', currency: 'USD', payment_terms_days: 30, markup_percent: 0 },
        })
        await simCall(cfg, '/rest/v1/client_invoices', {
          method: 'POST', prefer: 'return=minimal',
          body: { id: invoiceId, user_id: authId, client_id: clientId, project_id: projectId, invoice_reference: INVOICE_REF, status: 'draft',
                  invoice_date: today(), due_date: today(), currency: 'USD', exchange_rate: 1, net_amount: 500, tax_amount: 0, gross_amount: 500, amount_paid: 0 },
        })
        await simCall(cfg, '/rest/v1/client_invoice_lines', {
          method: 'POST', prefer: 'return=minimal',
          body: { invoice_id: invoiceId, source: 'time', description: 'Gate practice hours', quantity: 5, unit: 'hour', rate: 100, amount: 500, tax_amount: 0, voided: false },
        })
      }, NO_PAGE)

      const ctx = await newWindow(browser, { baseURL: SIM_URL, serviceWorkers: 'block' })
      await ctx.addInitScript(captureFiles)
      const sp = await ctx.newPage()
      try {
        await evidence.step('AE01-03 the learner finishes the practice ledger mapping', async () => {
          await signInAs(sp, 'learner', { path: '/simulator/login', button: /Sign in to Simulator/i, requireSidebar: false })
          await dismissOverlays(sp)
          await sp.goto(`${SIM_PAGE}?tab=mapping`)
          await mustLoadPage(sp, /Accounting/, 'the Accounting page')
          if (await sp.getByText(/Accounting export is not switched on/).count()) {
            throw new Error('Switch module.accounting_export on in Admin (Module access) before running AE-01')
          }
          await mustSee(sp.getByRole('button', { name: 'Save mapping' }), 'the mapping form', 30_000)
          const rows = await sp.locator('[id^="ae-map-"]').count()
          for (let i = 0; i < rows; i += 1) {
            await mustClick(sp.locator(`#ae-map-${i}`), `mapping row ${i + 1}`)
            await mustClick(sp.getByRole('listbox').getByRole('option').nth(1), `a ledger code for row ${i + 1}`)
          }
          await mustClick(sp.getByRole('button', { name: 'Save mapping' }), 'Save mapping')
          await okOrError(sp, 'save')
          await mustSee(sp.getByText('The mapping is complete.').first(), 'a complete mapping', 30_000)
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

        await evidence.step('AE01-04 the learner sets the project tracking code', async () => {
          await sp.goto(`/simulator/practice-projects/${projectId}/schedule/billing`)
          await mustSee(sp.getByRole('heading', { name: 'Ledger' }), 'the Ledger section', 60_000)
          await pickOption(sp, '#pl-track', projectCode, 'the tracking code list')
          await mustClick(sp.getByRole('button', { name: 'Save ledger' }), 'Save ledger')
          await okOrError(sp, 'save')
          await simSaved(cfg, `/rest/v1/project_ledger_settings?project_id=eq.${projectId}&tracking_code=eq.${encodeURIComponent(projectCode)}&select=project_id`, 'the tracking code')
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

        await evidence.step('AE01-05 issuing sends the invoice to the practice ledger at once', async () => {
          await simCall(cfg, `/rest/v1/client_invoices?id=eq.${invoiceId}`, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'issued', issued_at: new Date().toISOString() } })
          const [rec] = await simSaved(cfg, `/rest/v1/accounting_records?source_id=eq.${invoiceId}&status=eq.sent&select=id,record_reference`, 'the sent record')
          recordId = rec.id
          await sp.goto(`${SIM_PAGE}?tab=records&status=sent`)
          await mustSee(sp.getByText(rec.record_reference).first(), 'the record on the Records tab', 30_000)
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

        await evidence.step('AE01-06 a payment and spend in the practice ledger are read back', async () => {
          await sp.goto(`${SIM_PAGE}?tab=practice`)
          await mustSee(sp.getByText(INVOICE_REF).first(), 'the invoice in the practice ledger', 30_000)
          const row = sp.locator('tr', { hasText: INVOICE_REF })
          await mustClick(row.getByRole('button', { name: 'Record payment' }), 'Record payment')
          // Focus first: the amount box swaps "500.00" for "500" on focus, which would land after a one-step fill.
          await sp.locator('#ae-p-amount').click()
          await sp.locator('#ae-p-amount').fill('200')
          await sp.locator('#ae-p-amount').press('Tab')
          await mustClick(sp.getByRole('button', { name: 'Record payment' }).last(), 'Record payment (save)')
          await okOrError(sp, 'save')

          await pickOption(sp, '#ae-s-track', projectCode, 'the spend tracking code')
          await pickOption(sp, '#ae-s-acc', '5200', 'the cost account')
          await sp.locator('#ae-s-amount').click()
          await sp.locator('#ae-s-amount').fill('80')
          await sp.locator('#ae-s-amount').press('Tab')
          await sp.locator('#ae-s-desc').fill(SPEND_NOTE)
          await mustClick(sp.getByRole('button', { name: 'Post spend' }), 'Post spend')
          await okOrError(sp, 'save')

          await mustClick(sp.getByRole('button', { name: 'Refresh now' }), 'Refresh now')
          await okOrError(sp, 'save')
          await simSaved(cfg, `/rest/v1/client_invoices?id=eq.${invoiceId}&status=eq.part_paid&select=id`, 'the part-paid invoice')
          await simSaved(cfg, `/rest/v1/cost_actuals?project_id=eq.${projectId}&source=eq.ledger&amount=eq.80&is_deleted=eq.false&select=id`, 'the From ledger actual cost')
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

        await evidence.step('AE01-07 the organisation file is exported and kept', async () => {
          await sp.goto(`${SIM_PAGE}?tab=files`)
          await mustSee(sp.getByRole('button', { name: 'Export file' }), 'the export form', 30_000)
          await sp.locator('#ae-format').selectOption('csv')
          await mustClick(sp.locator('#ae-include'), 'Include already exported')
          await mustClick(sp.getByRole('button', { name: 'Export file' }), 'Export file')
          const handle = await sp.waitForFunction(() => (window.__aeFiles || []).find((f) => f.text !== null) || null, null, { timeout: 60_000 })
          const file = await handle.jsonValue()
          expect(file.name).toMatch(/^accounting-.+\.csv$/)
          expect(file.text, 'the file starts with its data dictionary (rule 71)').toMatch(/^# DATA DICTIONARY/m)
          expect(file.text, 'the file has the gate client').toContain(CLIENT)
          await okOrError(sp, 'save')
          const [batch] = await simSaved(cfg, `/rest/v1/accounting_export_batches?scope_id=eq.${authId}&created_at=gte.${encodeURIComponent(started)}&select=batch_reference`, 'the export batch')
          await mustSee(sp.getByText(batch.batch_reference).first(), 'the file under Past files', 30_000)
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })
      } finally {
        await ctx.close()
      }

    } finally {
      const del = (p) => simCall(cfg, p, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {})
      const pdel = (p) => call(cfg, p, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {})
      if (authId) {
        const spend = (await simCall(cfg, `/rest/v1/ae_practice_spend?description=eq.${encodeURIComponent(SPEND_NOTE)}&select=id`).catch(() => [])) || []
        for (const s of spend) {
          await del(`/rest/v1/cost_actuals?ledger_item_id=eq.${s.id}`)
          await del(`/rest/v1/ae_practice_spend?id=eq.${s.id}`)
        }
        await del(`/rest/v1/accounting_export_batches?scope_id=eq.${authId}&created_at=gte.${encodeURIComponent(started)}`)
      }
      if (recordId) {
        const docs = (await simCall(cfg, `/rest/v1/ae_practice_documents?record_id=eq.${recordId}&select=id`).catch(() => [])) || []
        for (const d of docs) {
          await del(`/rest/v1/ae_practice_payments?document_id=eq.${d.id}`)
          await del(`/rest/v1/ae_practice_documents?id=eq.${d.id}`)
        }
        await del(`/rest/v1/accounting_records?id=eq.${recordId}`)
      }
      await del(`/rest/v1/client_payments?invoice_id=eq.${invoiceId}`)
      await del(`/rest/v1/client_invoice_lines?invoice_id=eq.${invoiceId}`)
      await del(`/rest/v1/client_invoices?id=eq.${invoiceId}`)
      await del(`/rest/v1/ae_practice_contacts?name=eq.${encodeURIComponent(CLIENT)}`)
      await del(`/rest/v1/client_ledger_links?client_id=eq.${clientId}`)
      await del(`/rest/v1/clients?id=eq.${clientId}`)
      if (projectId) {
        if (previousLedger) {
          await simCall(cfg, `/rest/v1/project_ledger_settings?project_id=eq.${projectId}`, {
            method: 'PATCH', prefer: 'return=minimal',
            body: { connection_id: previousLedger.connection_id, tracking_code: previousLedger.tracking_code, revenue_account_override: previousLedger.revenue_account_override },
          }).catch(() => {})
        } else {
          await del(`/rest/v1/project_ledger_settings?project_id=eq.${projectId}`)
        }
      }
      await pdel(`/rest/v1/ledger_connections?name=eq.${encodeURIComponent(CONNECTION)}`)
    }
  })
})
