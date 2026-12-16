/**
 * Who signs in how (Master Guide rev 174–175, 15 Nov): the one list every
 * sign-in check uses.
 *
 * - CEO, Manager, Finance, Team Lead and Quality Auditor sign in with their own authenticator
 *   app (no login code from a senior).
 * - Call agents and field agents sign in with a login code revealed by a
 *   senior on the login code screen.
 *
 * Do not widen this list to mean "management": the Team Lead is an
 * authenticator role but not management.
 */
export const AUTHENTICATOR_ROLES: readonly string[] = ['ceo', 'manager', 'finance', 'team_lead', 'hr', 'quality_auditor'];

/** Call agents and field agents: a 6-digit login code from a senior at every sign-in. */
export const LOGIN_CODE_ROLES: readonly string[] = ['call_agent', 'field_agent'];

export function usesAuthenticator(role: string): boolean {
  return AUTHENTICATOR_ROLES.includes(role);
}

export function usesLoginCode(role: string): boolean {
  return LOGIN_CODE_ROLES.includes(role);
}

/**
 * FIELD_AGENT_LOGIN_CODE (owner decision, 16 Dec 2026): field agents work outside and a senior may not answer to give
 * them the code, so with "off" a field agent signs in with staff code and password on an approved phone only.
 * "on" or unset: the login code from a senior, as before. Call agents always keep their code.
 */
export const FIELD_AGENT_LOGIN_CODE_ENV = 'FIELD_AGENT_LOGIN_CODE';

export function fieldAgentLoginCodeOff(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env[FIELD_AGENT_LOGIN_CODE_ENV] ?? '').trim().toLowerCase() === 'off';
}
