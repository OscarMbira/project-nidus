-- =============================================================================
-- v1745 — v1373 Simulator for training buyers — map AI Assessor rubric criteria to role competencies (T6a)
-- Each sim.scenario_rubrics row whose competency_key is empty gets one by name: the criterion key or title is
-- matched against the words below (first match wins). Admin › AI › Assessor can change any mapping
-- (admin_sim_ai_upsert_criterion, Admin SQL v291). Only empty mappings are filled, so a re-run never undoes Admin's
-- choices. The last query lists criteria still unmapped for Admin to map by hand.
-- Idempotent. Run after v1741.
-- =============================================================================

WITH words(pattern, competency_key, priority) AS (
  VALUES
    ('(^|_| )(plan|planning|schedul)',        'planning_scheduling',     10),
    ('(^|_| )(risk|issue|threat)',            'risk_management',         20),
    ('(^|_| )(stakeholder|sponsor|engag)',    'stakeholder_management',  30),
    ('(^|_| )(communicat|report|update)',     'communication',           40),
    ('(^|_| )(budget|cost|financ|spend)',     'budget_control',          50),
    ('(^|_| )(change|scope)',                 'change_control',          60),
    ('(^|_| )(quality|test|defect)',          'quality_management',      70),
    ('(^|_| )(resourc|capacity|staff)',       'resource_allocation',     80),
    ('(^|_| )(govern|complian|approv)',       'governance',              90),
    ('(^|_| )(benefit|value)',                'benefits_management',    100),
    ('(^|_| )(team|lead|motivat|conflict)',   'team_leadership',        110),
    ('(^|_| )(depend)',                       'dependency_management',  120),
    ('(^|_| )(document|record)',              'documentation',          130),
    ('(^|_| )(decision|priorit|trade)',       'strategic_prioritisation', 140)
), pick AS (
  SELECT DISTINCT ON (rb.id) rb.id, w.competency_key
    FROM sim.scenario_rubrics rb
    JOIN words w ON lower(rb.criterion_key || ' ' || COALESCE(rb.title, '')) ~ w.pattern
   WHERE rb.competency_key IS NULL
   ORDER BY rb.id, w.priority
)
UPDATE sim.scenario_rubrics rb SET competency_key = pick.competency_key, updated_at = NOW()
  FROM pick WHERE pick.id = rb.id;

-- Still unmapped (map these in Admin › AI › Assessor):
SELECT s.name AS scenario, rb.criterion_key, rb.title
  FROM sim.scenario_rubrics rb JOIN sim.scenarios s ON s.id = rb.scenario_id
 WHERE rb.competency_key IS NULL AND rb.is_active
 ORDER BY s.name, rb.sort_order, rb.criterion_key;
