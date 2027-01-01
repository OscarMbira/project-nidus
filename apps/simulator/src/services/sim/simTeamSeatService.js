/**
 * Simulator Team seats — claim and seat check.
 * @see projectplan/v736_Simulator_Team_And_Collaborative_Mode_Plan.md (Phase B)
 *
 * v1373: inviting, listing and revoking seats moved to the Training team page, which calls the server functions
 * sim.tb_invite / sim.tb_invite_bulk / sim.tb_seat_revoke (@nidus/shared/simTraining/trainingService.js). Invitation
 * e-mails go through the background job queue (sim_training.email), not from the browser.
 */
import { simDb } from '../supabase/supabaseClient'
import { getSimAuthUserId } from './simAuth'

/**
 * Claim an invited seat by token. Synthesizes the linked
 * simulator_subscriptions row server-side (see claim_team_seat RPC) — the
 * caller doesn't need to do anything else for the claimed user to be
 * treated as a paid subscriber everywhere else in the app.
 */
export async function claimTeamSeat(token) {
  try {
    const authUserId = await getSimAuthUserId()
    const { data, error } = await simDb.rpc('claim_team_seat', {
      p_token: token,
      p_user_id: authUserId,
    })
    if (error) return { success: false, error: error.message }
    if (!data.success) return { success: false, error: data.error }
    return { success: true, seatId: data.seatId, teamSubscriptionId: data.teamSubscriptionId }
  } catch (err) {
    console.error('claimTeamSeat', err)
    return { success: false, error: err.message || 'Failed to claim seat' }
  }
}

/** Whether this user currently holds a claimed Team seat — gates Collaborative mode (v736 Phase H). */
export async function hasActiveTeamSeat(userId) {
  const { data, error } = await simDb
    .from('team_subscription_seats')
    .select('id')
    .eq('user_id', userId)
    .eq('status', 'claimed')
    .limit(1)
    .maybeSingle()
  if (error) return false
  return Boolean(data)
}

export default {
  claimTeamSeat,
  hasActiveTeamSeat,
}
