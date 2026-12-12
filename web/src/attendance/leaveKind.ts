/**
 * Words for a leave kind. Menstrual leave (11 Dec 2026) is shown by name only to
 * the person, the CEO and HR; the server sends everyone else "paid_other", which
 * reads as plain "Paid leave" here.
 */
export const MENSTRUAL_KIND = 'menstrual';
export const PAID_OTHER_KIND = 'paid_other';

/** "Casual", "Emergency", "Menstrual", "Paid" (before the word "leave"). */
export function leaveKindWord(kind: string | null | undefined): string {
  if (!kind) return 'Paid';
  if (kind === PAID_OTHER_KIND) return 'Paid';
  return kind.charAt(0).toUpperCase() + kind.slice(1);
}

/** "Planned", "Emergency", "Menstrual" or "Paid" for the team lead and manager tables. */
export function leaveKindColumn(kind: string | null | undefined): string {
  if (kind === 'casual') return 'Planned';
  if (kind === 'emergency') return 'Emergency';
  return leaveKindWord(kind);
}
