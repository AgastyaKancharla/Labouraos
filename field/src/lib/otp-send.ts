import type { MessageKey } from '@/i18n';

/**
 * What a staff "Send OTP" (POST /otp/send) answered, read one way everywhere
 * in Laboura Field. The server answers either a request (`requestId`) or,
 * when the number already belongs to a job seeker, a business or a referral
 * partner, `{ alreadyRegistered: true, type, code }` (type and code only when
 * the agent may see that record). Anything else is an empty answer, shown as
 * an error rather than doing nothing.
 */
export type OtpSendOutcome =
  | { kind: 'sent'; requestId: string; resendAvailableAt?: string }
  | { kind: 'duplicate'; type: 'job_seeker' | 'business' | 'referral' | null; code: string | null }
  | { kind: 'empty' };

export function readOtpSend(answer: unknown): OtpSendOutcome {
  const body = answer && typeof answer === 'object' ? (answer as Record<string, unknown>) : {};
  if (body.alreadyRegistered === true) {
    const type = body.type === 'job_seeker' || body.type === 'business' || body.type === 'referral' ? body.type : null;
    // `code` is the API's field; `existingCode` is accepted from older answers.
    const raw = typeof body.code === 'string' && body.code ? body.code : typeof body.existingCode === 'string' && body.existingCode ? body.existingCode : null;
    return { kind: 'duplicate', type, code: raw };
  }
  if (typeof body.requestId === 'string' && body.requestId) {
    return { kind: 'sent', requestId: body.requestId, resendAvailableAt: typeof body.resendAvailableAt === 'string' ? body.resendAvailableAt : undefined };
  }
  return { kind: 'empty' };
}

/** The message for an "already registered" answer: which kind of record, and its code when visible. */
export function duplicateMessage(
  outcome: { type: 'job_seeker' | 'business' | 'referral' | null; code: string | null },
  t: (key: MessageKey, params?: Record<string, string | number>) => string,
): string {
  if (!outcome.code) return t('otp.alreadyRegistered.hidden');
  const key: MessageKey =
    outcome.type === 'business' ? 'otp.alreadyRegistered.business' : outcome.type === 'referral' ? 'otp.alreadyRegistered.referral' : outcome.type === 'job_seeker' ? 'otp.alreadyRegistered.jobSeeker' : 'otp.alreadyRegistered.record';
  return t(key, { code: outcome.code });
}

/**
 * NO_CODE_PROOF (13 Dec 2026): a number proved by a WhatsApp "Hi" has no code request. The forms keep
 * a marker where they kept `otpRequestId` ("proof:whatsapp_inbound"), so "checked" reads the same;
 * when the form is saved the marker becomes `proofMethod` and no `otpRequestId` goes. The server
 * checks the proof again itself (it never trusts the screen). A real request id never starts "proof:".
 */
export const PROOF_REQUEST_PREFIX = 'proof:';
export type ProofKind = 'whatsapp_inbound' | 'recorded_call';

/** NUMBER_CHECK=off (owner, 17 Dec 2026): no check at all; on save neither `otpRequestId` nor `proofMethod` goes. */
export const UNCHECKED_PROOF = `${PROOF_REQUEST_PREFIX}unchecked`;

export function proofRequestId(kind: ProofKind): string {
  return `${PROOF_REQUEST_PREFIX}${kind}`;
}

export function isProofRequestId(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(PROOF_REQUEST_PREFIX);
}

function proofKindOf(value: string): ProofKind | null {
  const kind = value.slice(PROOF_REQUEST_PREFIX.length);
  return kind === 'whatsapp_inbound' || kind === 'recorded_call' ? kind : null;
}

/** Turns a proof marker in `otpRequestId` into `proofMethod` (also inside `branches`). Anything else is returned as it is. */
export function withProofBody(body: Record<string, unknown>): Record<string, unknown> {
  const swap = (row: Record<string, unknown>): Record<string, unknown> => {
    const id = row.otpRequestId;
    if (!isProofRequestId(id)) return row;
    const kind = proofKindOf(id);
    const rest: Record<string, unknown> = { ...row };
    delete rest.otpRequestId;
    if (kind) rest.proofMethod = kind;
    return rest;
  };
  const top = swap(body);
  const branches = top.branches;
  if (!Array.isArray(branches)) return top;
  return { ...top, branches: branches.map((b) => (b && typeof b === 'object' ? swap(b as Record<string, unknown>) : b)) };
}
