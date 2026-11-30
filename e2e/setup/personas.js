/**
 * Test users of the production-readiness gate (v1360 S1). Every address is on a reserved test domain, so no
 * email can ever reach a real person (SQL v1613 email suppression). Names are role titles (CLAUDE.md rule 77).
 * Passwords are generated on the first run and kept in e2e/.auth/personas.json (git-ignored).
 */
export const TEST_DOMAIN = 'company.example'

export const ORGANISATION = {
  name: 'Example Consulting Ltd',
  type: 'Company',
  country: 'United Kingdom',
  contactPerson: 'Account Owner',
  address: '1 Example Street, London, EC1A 1AA, United Kingdom',
  industry: null, // first industry offered (S1); case studies add their own
}

/** The Simulator learner's own workspace, created in the Simulator's registration wizard on their first sign-in (S2). */
export const LEARNER_ORGANISATION = {
  name: 'Example Learning Ltd',
  type: 'Company',
  country: 'United Kingdom',
  contactPerson: 'Simulator Learner',
  address: '2 Example Street, London, EC1A 1AB, United Kingdom',
}

/** role: organisation role given through a real invitation (null = founder or not in the organisation). */
export const PERSONAS = {
  owner: { email: `e2e.owner@${TEST_DOMAIN}`, fullName: 'Account Owner', app: 'platform', role: null, founder: true },
  pmo: { email: `e2e.pmo@${TEST_DOMAIN}`, fullName: 'PMO Lead', app: 'platform', role: 'pmo_admin' },
  pm: { email: `e2e.pm@${TEST_DOMAIN}`, fullName: 'Project Manager', app: 'platform', role: 'project_manager' },
  sponsor: { email: `e2e.sponsor@${TEST_DOMAIN}`, fullName: 'Project Sponsor', app: 'platform', role: 'project_sponsor' },
  member: { email: `e2e.member@${TEST_DOMAIN}`, fullName: 'Business Analyst', app: 'platform', role: 'pm_team_member' },
  finance: { email: `e2e.finance@${TEST_DOMAIN}`, fullName: 'Head of Finance', app: 'platform', role: 'finance_billing' },
  portfolio: { email: `e2e.portfolio@${TEST_DOMAIN}`, fullName: 'Portfolio Manager', app: 'platform', role: 'portfolio_manager' },
  learner: { email: `e2e.learner@${TEST_DOMAIN}`, fullName: 'Simulator Learner', app: 'simulator', role: null },
  planner: { email: `e2e.planner@${TEST_DOMAIN}`, fullName: 'Planner Owner', app: 'planner', role: null },
}
