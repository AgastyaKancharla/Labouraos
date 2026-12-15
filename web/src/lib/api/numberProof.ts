import { api } from './client';

/**
 * NO_CODE_PROOF (13 Dec 2026): the agent's side of "prove the number without a code".
 *
 * The server holds the facts (an inbound WhatsApp message from that number, or the agent's own
 * answered recorded call); these calls only ask it. Nothing here ever sends a code, and the screen
 * never ticks anything for the person. The shapes mirror `ProofCheckAnswer` in
 * `src/common/number-proof/number-proof.types.ts` (no number, no ids): the server re-checks the proof
 * itself when the form is saved (`resolveForSave`), so Save sends only which kind of proof the agent saw.
 *
 * The route is kept in one place so a change in the shared core touches only this file.
 */
export type ProofMethod = 'whatsapp_inbound' | 'recorded_call';

export interface ProofCheckAnswer {
  proved: boolean;
  method: ProofMethod | null;
  /** The server's own honest label. */
  label: string | null;
  /** ISO time of the message or the answered call. */
  provedAt: string | null;
  reason: 'none' | 'too_old' | null;
}

export interface AgentProofCheck {
  whatsapp: ProofCheckAnswer;
  call: ProofCheckAnswer;
}

export type ProofPurpose = 'job_seeker' | 'business_contact' | 'referral' | 'branch_contact';

export const numberProofApi = {
  /**
   * The Check button: has `linkPhone` (the number the link goes to) sent "Hi" to Laboura's WhatsApp,
   * and has this agent an answered recorded call to `callPhone` (the mobile number) in the last 30 minutes?
   * Never sends anything.
   */
  check: (linkPhone: string, callPhone: string, purpose: ProofPurpose) =>
    api.post<AgentProofCheck>('/number-proof/check', { phone: linkPhone, callPhone, purpose }),
};

/** What goes with Save in place of `otpRequestId`: which proof the agent saw. The server checks it again. */
export function proofSaveFields(method: ProofMethod | null | undefined): { proofMethod: ProofMethod } | Record<string, never> {
  return method ? { proofMethod: method } : {};
}

/** Laboura's WhatsApp number from /health (91 and 10 digits) as "+91 98450 12345", or null when it is not known. */
export function displayWhatsappNumber(raw: string | undefined): string | null {
  const digits = (raw ?? '').replace(/\D/g, '');
  const m = /^91(\d{5})(\d{5})$/.exec(digits);
  return m ? `+91 ${m[1]} ${m[2]}` : null;
}

/** The tap-to-open link that starts a WhatsApp message "Hi" to Laboura; null when the number is not known. */
export function whatsappHiLink(raw: string | undefined): string | null {
  const shown = displayWhatsappNumber(raw);
  return shown ? `https://wa.me/${shown.replace(/\D/g, '')}?text=Hi` : null;
}
