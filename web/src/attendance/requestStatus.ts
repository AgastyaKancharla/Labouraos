import type { StatusTone } from '../components/Badge';

/**
 * A leave or correction request's status in words, the same on every screen. `cancelled`
 * (3 Dec test round): a leave whose one day was cancelled because the person came to work.
 */
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export const CANCELLED_CAME_TO_WORK = 'Cancelled — came to work';

/** "Approved", "Rejected", "Cancelled — came to work" (decided requests); "Pending" otherwise. */
export function decidedStatusLabel(status: string, rejectedWord = 'Rejected'): string {
  if (status === 'approved') return 'Approved';
  if (status === 'rejected') return rejectedWord;
  if (status === 'cancelled') return CANCELLED_CAME_TO_WORK;
  return 'Pending';
}

export function decidedStatusTone(status: string): StatusTone {
  if (status === 'approved') return 'good';
  if (status === 'cancelled') return 'muted';
  if (status === 'pending') return 'info';
  return 'danger';
}
