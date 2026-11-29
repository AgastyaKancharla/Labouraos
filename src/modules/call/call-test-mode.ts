import { testModeLinkEnabled } from '../../common/test-mode-link';

/**
 * Call test mode (29 Nov browser test): with the pretend phone system nothing
 * ever reports "answered" or "no answer", so the call screen waited at
 * "Calling…" forever and outcomes, follow-ups and hits could not be tested.
 * In test mode the agent's call screen offers "Pretend they answered / didn't
 * answer / the call ended", fed through the same path as a phone-system report.
 *
 * ON only under the same rule as the test-mode "Open link" (testModeLinkEnabled):
 * the setup is explicitly the test setup (LABOURA_SETUP=test), the yellow test
 * codes are on, and NO vendor is live (phone system included). A live or unset
 * LABOURA_SETUP, or any real vendor (even WhatsApp alone), turns it off — so an
 * agent can never fake "no answer" (a hit) on a real job seeker (#203 review).
 */
export function callTestModeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return testModeLinkEnabled(env);
}

export const CALL_TEST_OUTCOMES = ['answered', 'no_answer', 'ended'] as const;
export type CallTestOutcome = (typeof CALL_TEST_OUTCOMES)[number];
