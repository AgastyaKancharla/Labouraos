/**
 * Who may see that a leave day is menstrual leave (owner decision, 11 Dec 2026).
 *
 * Only the person herself, the CEO and HR. Everybody else (Team Lead, Manager,
 * Finance, the bells, the month sheets) sees "paid leave" and nothing more: the word
 * "menstrual" never leaves the server for them. Every outgoing leave kind (a day row, a
 * request view, a board, a bell, a report) goes through `shownLeaveKind`.
 *
 * With no viewer the kind is hidden: a caller that forgets to say who is looking
 * can never leak it.
 */
export const MENSTRUAL_LEAVE_KIND = 'menstrual';
/** What everybody else sees for a menstrual leave day: paid leave of another kind. */
export const PAID_OTHER_LEAVE_KIND = 'paid_other';
/** The fixed text stored as the reason of a menstrual leave request (no reason is asked). */
export const MENSTRUAL_LEAVE_REASON = 'Menstrual leave';
/** The reason text everybody else sees instead. */
export const PAID_OTHER_LEAVE_REASON = 'Paid leave';

export interface LeaveViewer {
  id: string;
  role: string;
}

/** The person herself, the CEO and HR may see menstrual leave. */
export function canSeeMenstrualLeave(viewer: LeaveViewer | null | undefined, ownerId: string | null | undefined): boolean {
  if (!viewer) return false;
  if (viewer.role === 'ceo' || viewer.role === 'hr') return true;
  return Boolean(ownerId) && viewer.id === ownerId;
}

/** The leave kind as this viewer may see it: 'paid_other' for menstrual leave unless she, the CEO or HR looks. */
export function shownLeaveKind<T extends string | null | undefined>(kind: T, viewer: LeaveViewer | null | undefined, ownerId: string | null | undefined): T | typeof PAID_OTHER_LEAVE_KIND {
  if (kind !== MENSTRUAL_LEAVE_KIND) return kind;
  return canSeeMenstrualLeave(viewer, ownerId) ? kind : PAID_OTHER_LEAVE_KIND;
}

/** The free text of a leave request as this viewer may see it (the fixed menstrual text is hidden like the kind). */
export function shownLeaveReason(kind: string | null | undefined, reason: string, viewer: LeaveViewer | null | undefined, ownerId: string | null | undefined): string {
  if (kind !== MENSTRUAL_LEAVE_KIND && kind !== PAID_OTHER_LEAVE_KIND) return reason;
  return canSeeMenstrualLeave(viewer, ownerId) && kind === MENSTRUAL_LEAVE_KIND ? reason : PAID_OTHER_LEAVE_REASON;
}
