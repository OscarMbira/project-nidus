/**
 * v1370 — handler for `mobile_approvals.push`: one phone (web push) notification about an approval to every device
 * the person switched on (public.push_subscriptions), through public.ma_push_targets (SQL v1719). Expired
 * subscriptions (404 / 410) are removed through public.ma_push_remove.
 * Payload: { auth_user_id, title, body, path, tag }. The service worker opens data.url on click.
 * VAPID keys are Edge Function secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto: or https:).
 * Without them the item is skipped (phone notifications are not set up), not retried.
 */
export function pushPayload(payload) {
  return JSON.stringify({
    title: String(payload?.title || 'Project Nidus'),
    body: String(payload?.body || ''),
    tag: String(payload?.tag || 'nidus-approval'),
    data: { url: payload?.path || '/' },
  })
}

async function loadWebPush() {
  const spec = 'npm:web-push@3.6.7' // Deno npm specifier; tests inject options.webPush
  const mod = await import(/* @vite-ignore */ spec)
  return mod.default || mod
}

export async function handle(payload, ctx, options = {}) {
  const authUser = payload?.auth_user_id
  if (!authUser) return { error: 'auth_user_id is missing from the payload' }
  const publicKey = ctx.env('VAPID_PUBLIC_KEY')
  const privateKey = ctx.env('VAPID_PRIVATE_KEY')
  if (!publicKey || !privateKey) return { processed: 0, skipped: 'phone notifications are not set up (VAPID keys)' }

  const res = await ctx.rpc('ma_push_targets', { p_auth_user: authUser })
  if (res.error) return { error: `ma_push_targets: ${res.error.message}` }
  const targets = Array.isArray(res.data) ? res.data : []
  if (!targets.length) return { processed: 0, skipped: 'no devices' }

  const webPush = options.webPush || await loadWebPush()
  webPush.setVapidDetails(ctx.env('VAPID_SUBJECT') || 'mailto:notifications@nidus.example', publicKey, privateKey)
  const body = pushPayload(payload)
  let sent = 0
  let removed = 0
  let failed = 0
  for (const t of targets) {
    try {
      await webPush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, body, { TTL: 86400 })
      sent += 1
    } catch (err) {
      const status = err?.statusCode || err?.status
      if (status === 404 || status === 410) {
        await ctx.rpc('ma_push_remove', { p_endpoint: t.endpoint })
        removed += 1
      } else {
        failed += 1
        ctx.log?.('warn', `push failed (${status || 'network'})`)
      }
    }
  }
  if (!sent && failed) return { error: `Phone notification failed on ${failed} device(s)` }
  return { processed: sent, removed, failed }
}
