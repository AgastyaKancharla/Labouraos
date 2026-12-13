import { api } from './client';

/**
 * NO_CODE_PROOF (13 Dec 2026): the agent's side of "prove the number without a code".
 *
 * The server holds the facts (an inbound WhatsApp message from that number, or the agent's own
 * answered recorded call); these calls only ask it. Nothing here ever sends a code, and the screen
 * never ticks anything for the person. `method` is the server's proof name; `label` is the server's
 * honest wording (shown as it is when present).
 *
 * The routes are kept in one place so a change in the shared core touches only this file.
 */
export type ProofMethod = 'whatsapp_inbound' | 'recorded_call' | 'paper' | 'app_pin' | 'code';

export interface NumberProofResult {
  /** True once the server has the proof for this number. */
  proven: boolean;
  method: ProofMethod | null;
  /** The server's own honest label, when it sends one. */
  label?: string | null;
  /** When the message arrived or the call was answered (ISO). */
  provedAt?: string | null;
  /** The saved proof; forms send this with Save instead of a code. */
  proofId?: string | null;
  /** The last 4 digits the proof is for. */
  last4?: string | null;
}

export type ProofPurpose = 'job_seeker' | 'business_contact' | 'referral' | 'branch_contact';

export const numberProofApi = {
  /** Has this number sent "Hi" to Laboura's WhatsApp? Never sends anything. */
  checkWhatsApp: (phone: string, purpose: ProofPurpose) =>
    api.post<NumberProofResult>('/number-proof/whatsapp/check', { phone, purpose }),
  /**
   * "No WhatsApp: use my call": the agent's own answered recorded call to `callPhone`; the link goes
   * to `linkPhone` (a family member's WhatsApp when one was typed).
   */
  useMyCall: (callPhone: string, linkPhone: string | null, purpose: ProofPurpose) =>
    api.post<NumberProofResult>('/number-proof/call/check', { phone: callPhone, ...(linkPhone && linkPhone !== callPhone ? { linkPhone } : {}), purpose }),
};

/** The fields that go with Save instead of `otpRequestId` once a number is proved. */
export function proofFields(proof: { proofId: string | null; method: ProofMethod | null } | null | undefined): { numberProofId: string } | Record<string, never> {
  return proof && proof.proofId ? { numberProofId: proof.proofId } : {};
}
