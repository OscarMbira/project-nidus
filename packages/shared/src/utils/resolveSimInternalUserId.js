import { simDb } from '@nidus/supabase'

/** Resolves sim schema users.id for the current auth session. */
export async function resolveSimInternalUserId() {
  const {
    data: { user },
    error: aErr,
  } = await simDb.auth.getUser()
  if (aErr || !user) return null
  // limit(1) avoids PostgREST object-shape 406/404 on an empty result (same as internalUserId.js).
  const { data } = await simDb.from('users').select('id').eq('auth_user_id', user.id).limit(1)
  return data?.[0]?.id ?? null
}
