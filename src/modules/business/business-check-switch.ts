/**
 * Owner, 27 Dec 2026 ("I don't want anyone to be involved in checking a business"): with the business check off (the default), no
 * field visit, no Team Lead / Manager / CEO approval and no ₹499 is needed before a business is shown candidates or has
 * interviews booked. The only gate is the signed business agreement (businessCandidateAccess).
 * BUSINESS_CHECK_REQUIRED=on brings the earlier rules back exactly. This is the only place the variable is read.
 */
export const BUSINESS_CHECK_REQUIRED_ENV = 'BUSINESS_CHECK_REQUIRED';

export function businessCheckRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env[BUSINESS_CHECK_REQUIRED_ENV] ?? '').trim().toLowerCase() === 'on';
}
