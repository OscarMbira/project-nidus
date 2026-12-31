/**
 * v1370 — Message delivery status from the message provider (Twilio StatusCallback, M4).
 * POST application/x-www-form-urlencoded with MessageSid, MessageStatus, ErrorCode, ErrorMessage.
 * The X-Twilio-Signature header is checked with TWILIO_AUTH_TOKEN against MESSAGING_STATUS_URL (the public URL set
 * as the callback in Admin; falls back to the request URL). Updates go only through the service-role function
 * public.ma_message_status (SQL v1719), which also queues the one-time SMS fallback for a failed WhatsApp message.
 * Deploy with --no-verify-jwt: the provider cannot send a Supabase token; the signature is the check.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { verifyTwilioSignature } from '../_shared/messaging/twilioSignature.js'

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const token = Deno.env.get('TWILIO_AUTH_TOKEN') ?? ''
  if (!token) return new Response('Not configured', { status: 503 })

  const raw = await req.text()
  const params = new URLSearchParams(raw)
  const url = Deno.env.get('MESSAGING_STATUS_URL') || req.url
  const ok = await verifyTwilioSignature(token, url, params, req.headers.get('X-Twilio-Signature'))
  if (!ok) return new Response('Bad signature', { status: 403 })

  const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { persistSession: false },
  })
  const error = [params.get('ErrorCode'), params.get('ErrorMessage')].filter(Boolean).join(' ') || null
  const { error: rpcError } = await supabase.rpc('ma_message_status', {
    p_provider_id: params.get('MessageSid') || params.get('SmsSid'),
    p_status: params.get('MessageStatus') || params.get('SmsStatus'),
    p_error: error,
  })
  if (rpcError) {
    console.error('ma_message_status failed', rpcError.message)
    return new Response('Retry later', { status: 500 })
  }
  return new Response('', { status: 204 })
})
