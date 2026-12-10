export type Role =
  | 'ceo'
  | 'manager'
  | 'team_lead'
  | 'call_agent'
  | 'field_agent'
  | 'finance'
  | 'hr'
  | 'quality_auditor';

export type Resource =
  | 'job_seeker'
  | 'referral'
  | 'business'
  | 'vacancy'
  | 'placement'
  | 'payment'
  | 'pricing'
  | 'trade'
  | 'staff'
  | 'target';

export type Action = 'read' | 'write';

export type AccessScope = 'all' | 'own_account' | 'own_lead' | 'own_team' | 'own_only' | 'none';

export interface PermissionRule {
  allowed: boolean;
  scope: AccessScope;
}

export const RBAC_MATRIX: Record<Role, Record<Resource, Record<Action, PermissionRule>>> = {
  ceo: {
    job_seeker: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    referral: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    business: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    vacancy: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    placement: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    payment: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    pricing: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    trade: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    staff: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    target: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
  },
  manager: {
    job_seeker: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    referral: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    business: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    vacancy: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    placement: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    // A Manager sees no money at all and no pricing or policy settings
    // (Master Guide, reconfirmed 11 Nov). Money fields are also stripped from
    // every other answer a Manager receives (money-visibility.ts).
    payment: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    pricing: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    trade: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    staff: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    target: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
  },
  team_lead: {
    job_seeker: { read: { allowed: true, scope: 'own_team' }, write: { allowed: true, scope: 'own_team' } },
    referral: { read: { allowed: true, scope: 'own_team' }, write: { allowed: true, scope: 'own_team' } },
    business: { read: { allowed: true, scope: 'own_team' }, write: { allowed: true, scope: 'own_team' } },
    vacancy: { read: { allowed: true, scope: 'own_team' }, write: { allowed: true, scope: 'own_team' } },
    placement: { read: { allowed: true, scope: 'own_team' }, write: { allowed: true, scope: 'own_team' } },
    payment: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    pricing: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    trade: { read: { allowed: true, scope: 'all' }, write: { allowed: false, scope: 'none' } },
    staff: { read: { allowed: true, scope: 'own_team' }, write: { allowed: true, scope: 'own_team' } },
    target: { read: { allowed: true, scope: 'own_team' }, write: { allowed: false, scope: 'none' } },
  },
  call_agent: {
    job_seeker: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    referral: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    business: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'own_lead' } },
    // Call agents need city-wide access to vacancies and placements to match candidates across Bengaluru.
    // Setting scope to 'all' documents existing behaviour (the guard never enforced 'own_captured').
    vacancy: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    placement: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    payment: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    pricing: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    trade: { read: { allowed: true, scope: 'all' }, write: { allowed: false, scope: 'none' } },
    staff: { read: { allowed: true, scope: 'own_only' }, write: { allowed: false, scope: 'none' } },
    target: { read: { allowed: true, scope: 'own_only' }, write: { allowed: false, scope: 'none' } },
  },
  field_agent: {
    job_seeker: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    referral: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    business: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'own_account' } },
    vacancy: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'own_account' } },
    placement: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'own_account' } },
    payment: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    pricing: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    trade: { read: { allowed: true, scope: 'all' }, write: { allowed: false, scope: 'none' } },
    staff: { read: { allowed: true, scope: 'own_only' }, write: { allowed: false, scope: 'none' } },
    target: { read: { allowed: true, scope: 'own_only' }, write: { allowed: false, scope: 'none' } },
  },
  finance: {
    job_seeker: { read: { allowed: true, scope: 'all' }, write: { allowed: false, scope: 'none' } },
    referral: { read: { allowed: true, scope: 'all' }, write: { allowed: false, scope: 'none' } },
    business: { read: { allowed: true, scope: 'all' }, write: { allowed: false, scope: 'none' } },
    vacancy: { read: { allowed: true, scope: 'all' }, write: { allowed: false, scope: 'none' } },
    placement: { read: { allowed: true, scope: 'all' }, write: { allowed: false, scope: 'none' } },
    payment: { read: { allowed: true, scope: 'all' }, write: { allowed: true, scope: 'all' } },
    pricing: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    trade: { read: { allowed: true, scope: 'all' }, write: { allowed: false, scope: 'none' } },
    staff: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    target: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
  },
  // Quality Auditor (9 Dec 2026): listens to and scores calls of the agents and Team Leads under his Manager,
  // and nothing else. Every resource is denied; his /quality routes and the recording route name the role themselves
  // and work out his scope from the reporting line. Default-deny: a new row here must not allow anything.
  quality_auditor: {
    job_seeker: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    referral: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    business: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    vacancy: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    placement: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    payment: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    pricing: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    trade: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    staff: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    target: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
  },
  // HR (HR wave 1c): staff records only, through its own /hr routes. Every customer and money resource
  // is "none", and so are the staff and target resources of this matrix (the HR routes guard by role).
  hr: {
    job_seeker: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    referral: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    business: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    vacancy: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    placement: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    payment: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    pricing: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    trade: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    staff: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
    target: { read: { allowed: false, scope: 'none' }, write: { allowed: false, scope: 'none' } },
  },
};

/**
 * The operational staff roles, for routes any of them may use (search, sending a code to a customer,
 * call work, ...). `hr` is deliberately NOT here: HR sees staff records only, so every route that lists
 * ALL_STAFF_ROLES refuses it. A route HR really needs (its own session, who-am-I, live updates) lists
 * `SIGNED_IN_STAFF_ROLES` instead.
 */
export const ALL_STAFF_ROLES: readonly Role[] = [
  'ceo',
  'manager',
  'team_lead',
  'call_agent',
  'field_agent',
  'finance',
];

/** The HR role (HR wave 1c). A staff role that sees staff records only; it is not an agent or a manager. */
export const HR_ROLE: Role = 'hr';

/**
 * Every role that can hold a staff session, including HR: for the few routes that are about the signed-in person
 * themself (who am I, own sessions, live updates). Not for any route that touches customers or money.
 */
export const SIGNED_IN_STAFF_ROLES: readonly Role[] = [...ALL_STAFF_ROLES, HR_ROLE, 'quality_auditor'];

/**
 * Same list under its older name (the Quality Auditor branch called it SESSION_ROLES). The Quality Auditor can hold a
 * session but is refused by every route that uses ALL_STAFF_ROLES: a new role starts with no access and gets each
 * route by name.
 */
export const SESSION_ROLES: readonly Role[] = SIGNED_IN_STAFF_ROLES;
