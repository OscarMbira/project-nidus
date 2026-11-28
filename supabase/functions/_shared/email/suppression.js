/**
 * Outbound email suppression for the automated production-readiness gate (v1360 S1, gap G9).
 *
 * An email is NOT sent when it goes to a test address (reserved, undeliverable domains — the same rule as SQL
 * public.e2e_is_test_address) or when public.email_send_suppressed says the person belongs only to flagged test
 * organisations (SQL v1613). It is still recorded in email_logs with delivery_status 'suppressed' and its full
 * body, so a test can read the link in it (e.g. an invitation).
 */

const TEST_DOMAIN = /@([a-z0-9-]+\.)*[a-z0-9-]+\.(example|test|invalid|localhost)$/
const EXAMPLE_DOMAIN = /@([a-z0-9-]+\.)*example\.(com|net|org)$/

export function isTestAddress(email) {
  const e = String(email || '').trim().toLowerCase()
  return Boolean(e) && (TEST_DOMAIN.test(e) || EXAMPLE_DOMAIN.test(e))
}

/**
 * TRUE when the email must not be sent. A failed database check only suppresses test addresses, so a database
 * problem never silently stops real email.
 * @param {string} to
 * @param {(to: string) => Promise<boolean>} checkDatabase  calls public.email_send_suppressed
 */
export async function shouldSuppress(to, checkDatabase) {
  if (isTestAddress(to)) return true
  try {
    return (await checkDatabase(String(to || '').trim())) === true
  } catch {
    return false
  }
}

/** The email_logs row for a suppressed email (nothing was sent). */
export function suppressedLogRow({ to, subject, html, text, template_id }) {
  return {
    to_email: to,
    subject,
    body_html: html,
    body_text: text || String(html || '').replace(/<[^>]*>/g, ''),
    template_id: template_id || null,
    delivery_status: 'suppressed',
    sent_at: null,
    message_id: null,
    error_message: 'Not sent: test recipient (automated test run, v1360)',
  }
}
