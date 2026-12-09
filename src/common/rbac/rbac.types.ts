export type Role =
  | 'ceo'
  | 'manager'
  | 'team_lead'
  | 'call_agent'
  | 'field_agent'
  | 'finance'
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
};

/** Every staff role, for routes any logged-in staff member may use. */
export const ALL_STAFF_ROLES: readonly Role[] = [
  'ceo',
  'manager',
  'team_lead',
  'call_agent',
  'field_agent',
  'finance',
];

/**
 * Every role that can hold a signed-in session: the six staff roles plus the Quality Auditor. Only for the routes
 * every signed-in person needs (token check, refresh, log out, own sessions, the live stream, the bell, own photo).
 * ALL_STAFF_ROLES stays the six operational roles on purpose, so the Quality Auditor is refused by every route that
 * uses it (search, OTP, call work …): a new role starts with no access and gets each route by name.
 */
export const SESSION_ROLES: readonly Role[] = [...ALL_STAFF_ROLES, 'quality_auditor'];
