/**
 * "Ask call team to ring" (owner, 22 Dec 2026). Pure words and limits, kept apart from the database.
 */

/** The person's last chat line kept in the note: the first 200 characters. */
export const NOTE_LINE_MAX = 200;

/** Collapses white space and cuts to the first 200 characters (with an ellipsis mark when cut). */
export function clipChatLine(line: string | null | undefined): string {
  const flat = String(line ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > NOTE_LINE_MAX ? `${flat.slice(0, NOTE_LINE_MAX - 1)}…` : flat;
}

/** The short note on the request: who asked, and the last chat line. */
export function requestNote(askerName: string, line: string | null | undefined): string {
  const clipped = clipChatLine(line);
  return clipped ? `Asked by ${askerName}. Last chat line: "${clipped}"` : `Asked by ${askerName}.`;
}

/** Registered / paid words for a request row (no rupees). */
export function stageWords(subject: { type: 'job_seeker' | 'business' | 'referral'; paid?: boolean; status?: string } | null): string {
  if (!subject) return 'New person, not registered';
  if (subject.type === 'business') return 'Business registered';
  if (subject.type === 'referral') return 'Partner';
  if (subject.paid) return 'Registered and paid';
  if (subject.status && ['lead', 'consented', 'pending_activation'].includes(subject.status)) return 'Registration not finished';
  return 'Registered, not paid';
}
