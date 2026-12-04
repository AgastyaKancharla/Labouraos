import { BadRequestException } from '@nestjs/common';
import { AadhaarDecisionInput, parseRejectKind } from './other-id.service';

/**
 * The body of a registration decision (T-Verify, and the Manager / CEO fallback), read the same way
 * in both places:
 *
 *   - ok: "Looks right" (for a partly verified Aadhaar also samePerson, and for classes B and C
 *     spokeToHim + reason; checked in OtherIdService.recordDecision);
 *   - fake: "Fake · flag it" (a flag the Manager sees; for an Aadhaar: someone else's ID on purpose);
 *   - not_same: a partly verified Aadhaar is not him, with rejectKind 'mistake' (the normal
 *     ID-not-verified path, no flag) or 'on_purpose' (the "fake" path);
 *   - another_id: ask him for another ID (the Aadhaar keeps waiting; not a registration check).
 */
export type RegistrationVerdict = 'ok' | 'fake' | 'not_same' | 'another_id';

export interface RegistrationDecision {
  verdict: RegistrationVerdict;
  note: string;
  input: AadhaarDecisionInput;
  /** Opens the Manager's flag and records the check as "fake". */
  flagged: boolean;
  /** What the general check row records: ok, fake, or not_verified (a mistake, no flag). */
  checkVerdict: 'ok' | 'fake' | 'not_verified';
}

export function parseRegistrationDecision(body: Record<string, unknown> | null | undefined): RegistrationDecision {
  const raw = body?.verdict;
  const verdict: RegistrationVerdict | null = raw === 'ok' || raw === 'fake' || raw === 'not_same' || raw === 'another_id' ? raw : null;
  if (!verdict) throw new BadRequestException('verdict is ok, fake, not_same or another_id');
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
  if (verdict === 'fake' && !note) throw new BadRequestException('Say what looks fake');
  const rejectKind = verdict === 'not_same' ? parseRejectKind(body?.rejectKind) : undefined;
  if (verdict === 'not_same' && !note) throw new BadRequestException('Say why it is not him');
  const flagged = verdict === 'fake' || rejectKind === 'on_purpose';
  return {
    verdict,
    note,
    input: { samePerson: body?.samePerson, spokeToHim: body?.spokeToHim, reason: note || undefined, rejectKind },
    flagged,
    checkVerdict: verdict === 'ok' ? 'ok' : flagged ? 'fake' : 'not_verified',
  };
}
