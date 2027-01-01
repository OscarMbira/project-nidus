/**
 * Role-specific certificate eligibility (v734).
 */
import { simDb } from '../supabase/supabaseClient';
import { computePathCompletion, getLearningPathsForRole, getLearningPathProgress } from './learningPathService';

export async function getCertificateTemplatesForRole(roleId) {
  const { data, error } = await simDb
    .from('certificate_templates')
    .select('*')
    .eq('role_id', roleId)
    .eq('is_active', true);
  if (error) throw error;
  return data || [];
}

export async function checkCertificateEligibility(userId, templateCode) {
  const { data: template, error } = await simDb
    .from('certificate_templates')
    .select('*')
    .eq('template_code', templateCode)
    .eq('is_active', true)
    .maybeSingle();
  if (error) throw error;
  if (!template) return { eligible: false, reason: 'Template not found' };

  const paths = await getLearningPathsForRole(template.role_id);
  const path = paths[0];
  if (!path) return { eligible: false, reason: 'No learning path configured' };

  const progress = await getLearningPathProgress(userId, path.id);
  const completion = computePathCompletion(path, progress);
  const requiredModules = template.required_modules || [];
  const modulesDone = requiredModules.every((id) =>
    progress.some((p) => p.module_id === id && p.status === 'completed'),
  );

  if (!modulesDone || completion < 100) {
    return { eligible: false, reason: 'Learning path incomplete', completion };
  }

  const criteria = template.criteria || {};
  if (criteria.scenario_template) {
    const { data: scenarios } = await simDb
      .from('scenarios')
      .select('id')
      .contains('scenario_data', { template_code: criteria.scenario_template });
    const scenarioIds = (scenarios || []).map((s) => s.id);
    if (scenarioIds.length) {
      const minScore = template.min_score || 75;
      const { data: runs } = await simDb
        .from('simulation_runs')
        .select('id, total_score, max_possible_score')
        .eq('user_id', userId)
        .eq('status', 'completed')
        .in('scenario_id', scenarioIds);
      // v1272 Phase 3 (D14): sim.ai_run_score blends in the AI Assessor only for scenarios switched to
      // "counts toward score"; otherwise it is the rule-based percentage.
      const scores = await Promise.all((runs || []).map(async (r) => {
        const { data: s } = await simDb.rpc('ai_run_score', { p_run_id: r.id })
        if (s?.score != null) return Number(s.score)
        return r.max_possible_score ? (r.total_score / r.max_possible_score) * 100 : r.total_score
      }))
      const passed = scores.some((pct) => pct >= minScore);
      if (!passed) return { eligible: false, reason: 'Required scenario score not met' };
    }
  }

  return { eligible: true, template, completion };
}

/**
 * Collaborative Team mode (v736 Phase G) — eligibility for the
 * 'pmo_collaborative_practice' certificate. Deliberately NOT routed through
 * checkCertificateEligibility() above: that function's whole eligibility
 * model is "completed a role's learning path modules + passed a scenario
 * score," which doesn't apply here — this certificate's criteria is a
 * completed session's team coordination_score (computed server-side by
 * complete_collaborative_session_if_ready(), v746).
 */
export async function checkCollaborativeCertificateEligibility(userId, sessionId) {
  const { data: template, error: templateErr } = await simDb
    .from('certificate_templates')
    .select('*')
    .eq('template_code', 'pmo_collaborative_practice')
    .eq('is_active', true)
    .maybeSingle();
  if (templateErr) throw templateErr;
  if (!template) return { eligible: false, reason: 'Template not found' };

  const { data: session, error: sessionErr } = await simDb
    .from('collaborative_sessions')
    .select('status')
    .eq('id', sessionId)
    .single();
  if (sessionErr) throw sessionErr;
  if (session.status !== 'completed') {
    return { eligible: false, reason: 'Session has not finished yet' };
  }

  const { data: participant } = await simDb
    .from('collaborative_session_participants')
    .select('id')
    .eq('session_id', sessionId)
    .eq('user_id', userId)
    .eq('status', 'joined')
    .maybeSingle();
  if (!participant) {
    return { eligible: false, reason: 'You were not a participant in this session' };
  }

  const { data: scoreRow, error: scoreErr } = await simDb
    .from('collaborative_session_scores')
    .select('coordination_score')
    .eq('session_id', sessionId)
    .maybeSingle();
  if (scoreErr) throw scoreErr;

  const minScore = template.criteria?.min_coordination_score ?? template.min_score ?? 70;
  if (scoreRow?.coordination_score == null) {
    return { eligible: false, reason: 'No escalations were coordinated in this session — nothing to score', template };
  }
  if (scoreRow.coordination_score < minScore) {
    return { eligible: false, reason: `Coordination score ${scoreRow.coordination_score} is below the required ${minScore}`, template, coordinationScore: scoreRow.coordination_score };
  }

  return { eligible: true, template, coordinationScore: scoreRow.coordination_score };
}

// v1373: certificates are awarded by the server only (sim.tb_certificate_check, run by the background job
// sim_training.certificate_check after a finished run, assessment, learning path or collaborative session). The old
// client-side issue functions were removed; clients can no longer insert into sim.certificates (SQL v1741).
