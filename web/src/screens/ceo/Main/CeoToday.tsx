import { useQuery } from '@tanstack/react-query';
import { complaintsSummaryQuery, hrTodayQuery } from '../_kit/needsYou';

/**
 * The two requests the Command Center shares with the bell. (The "Today" row of four small tiles that used to be drawn here
 * was never shown any more and was removed on 27 Dec 2026; the "Needs you" list moved into the bell on 18 Dec 2026, see
 * `_kit/needsYou.ts` and `portals/notifications.ts`.)
 *
 * GET /hr/today and GET /complaints/summary are asked with the same keys as the HR page, the Complaints page and
 * the CEO's bell, so on the real page each is asked once.
 */

// Kept for older imports: the keys now live with the "Needs you" rows.
export { buildNeedsYou, ceoTodayKeys, type NeedRow } from '../_kit/needsYou';

/** The two requests the Command Center shares with the bell. A failed one is never retried: its tile stays out. */
export function useCeoToday() {
  const hr = useQuery(hrTodayQuery);
  const complaints = useQuery(complaintsSummaryQuery);
  return { hr, complaints };
}
export type CeoTodayData = ReturnType<typeof useCeoToday>;
