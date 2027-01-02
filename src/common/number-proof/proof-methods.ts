/**
 * How a phone number was proved (owner decision, 13 Dec 2026). The value is stored on the proof, the consent, the legal
 * acceptance and the business agreement; the words staff and the signed copy show come only from PROOF_LABELS.
 * Nothing may say "verified by code" or "OTP" unless a code was typed (`code`).
 */
export const PROOF_METHODS = ['code', 'whatsapp_inbound', 'recorded_call', 'paper', 'app_pin', 'link_opened', 'app_session'] as const;
export type ProofMethod = (typeof PROOF_METHODS)[number];

/** The two methods the server can find for itself, stored as a PhoneProof row. */
export const SERVER_PROOF_METHODS = ['whatsapp_inbound', 'recorded_call'] as const;
export type ServerProofMethod = (typeof SERVER_PROOF_METHODS)[number];

/** The honest label of each method (staff screens, the signed agreement copy, the audit trail text). */
export const PROOF_LABELS: Readonly<Record<ProofMethod, string>> = {
  code: 'Code typed',
  whatsapp_inbound: 'Number proved: they messaged us on WhatsApp',
  recorded_call: 'Number proved: answered our recorded call',
  paper: 'Signed on paper, photo on file',
  app_pin: 'App PIN, number not proved',
  // NUMBER_CHECK=off (17 Dec 2026): the page was opened from the link sent to the number; nothing else was checked.
  link_opened: 'Opened from the link sent to their number, number not checked',
  // The new Laboura app (switch app_blue_terms): agreed while signed in on a number a code has proven.
  app_session: 'Signed in the Laboura app, number proved by a code',
};

/** Methods that prove the phone itself (a PIN or paper does not). */
export const NUMBER_PROVING_METHODS: readonly ProofMethod[] = ['code', 'whatsapp_inbound', 'recorded_call'];

export function isProofMethod(value: unknown): value is ProofMethod {
  return typeof value === 'string' && (PROOF_METHODS as readonly string[]).includes(value);
}

export function proofLabel(method: string | null | undefined): string {
  return isProofMethod(method) ? PROOF_LABELS[method] : 'Not recorded';
}

/** True when the method proves the phone number itself. */
export function provesNumber(method: string | null | undefined): boolean {
  return isProofMethod(method) && NUMBER_PROVING_METHODS.includes(method);
}
