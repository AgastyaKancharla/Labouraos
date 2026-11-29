import { otpTestModeEnabled } from '../../common/otp/otp-test-mode';

/**
 * Call test mode (29 Nov browser test): with the pretend phone system nothing
 * ever reports "answered" or "no answer", so the call screen waited at
 * "Calling…" forever and outcomes, follow-ups and hits could not be tested.
 * In test mode the agent's call screen offers "Pretend they answered / didn't
 * answer / the call ended", fed through the same path as a phone-system report.
 *
 * ON only when the yellow test codes are on (otpTestModeEnabled: every vendor
 * pretend, not the automated suite unless OTP_TEST_MODE=on) AND the phone
 * system itself is pretend (TELEPHONY_PROVIDER_MODE mock or unset).
 */
export function callTestModeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.TELEPHONY_PROVIDER_MODE?.trim().toLowerCase();
  const telephony = raw && raw !== 'undefined' ? raw : 'mock';
  return telephony === 'mock' && otpTestModeEnabled(env);
}

export const CALL_TEST_OUTCOMES = ['answered', 'no_answer', 'ended'] as const;
export type CallTestOutcome = (typeof CALL_TEST_OUTCOMES)[number];
