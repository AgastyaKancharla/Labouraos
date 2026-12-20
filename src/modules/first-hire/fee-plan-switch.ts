/**
 * Server switch for the third first-hire plan, "15% at selection (nothing now)" (owner, 21 Dec 2026).
 * FEE_PLAN_AT_SELECTION: unset or `on` = the plan can be chosen (the default); `off` (also `false`, `0`, `no`) =
 * the plan is hidden: the server refuses choosing it with 409 and `GET /health` says `feePlanAtSelection: false`,
 * which the web and Laboura Field use to hide the button. It is not retroactive: a business already on the plan
 * keeps it. A name, not a secret.
 */
export const FEE_PLAN_AT_SELECTION_ENV = 'FEE_PLAN_AT_SELECTION';

export function feePlanAtSelectionOn(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = (env[FEE_PLAN_AT_SELECTION_ENV] ?? '').trim().toLowerCase();
  return !['off', 'false', '0', 'no'].includes(value);
}

export const FEE_PLAN_AT_SELECTION_OFF_MESSAGE = 'The "15% at selection (nothing now)" plan is not available right now. Choose another plan.';
