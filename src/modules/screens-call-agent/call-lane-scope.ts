import { PrismaService } from '../../common/prisma/prisma.service';
import { CALL_LANE_MATCHMAKER, CALL_LANE_SUPPLY, CallLane, isCallLane } from '../staff/call-lane';
import { MATCHMAKER_FOLLOW_UP_KINDS } from '../follow-up/follow-up.constants';
import { WorkKind } from './work-queue';

/**
 * What each call lane sees (owner decision 12 Dec 2026; the lane is set by the CEO, PR 3). Enforced here on the
 * server in the lists and queue, never by hiding a button:
 *   - supply: the job seeker work as before; NOT the matchmaker chase tasks and NOT the matchmaker lists;
 *   - matchmaker: the interview-result and fee chase work; NOT the job seeker lists, the stuck-registration,
 *     win-back, refund, offer and sign-up work;
 *   - no lane (null): everything, exactly as before PR 3.
 */
export async function callLaneOf(prisma: PrismaService, staffId: string): Promise<CallLane | null> {
  const row = await prisma.staff.findUnique({ where: { id: staffId }, select: { callLane: true } });
  return isCallLane(row?.callLane) ? row.callLane : null;
}

/** Queue rows a matchmaker-lane agent does not work (the job seeker side of the business). */
export const MATCHMAKER_HIDDEN_WORK_KINDS: readonly WorkKind[] = [
  'stuck_registration', 'win_back', 'close_to_refund', 'offer_reply', 'signup_payment', 'signup_help', 'retry',
];

/** Follow-up kinds a supply-lane agent does not see: the matchmaker's chase tasks. */
export const SUPPLY_HIDDEN_FOLLOW_UP_KINDS: readonly string[] = MATCHMAKER_FOLLOW_UP_KINDS;

export const mayUseMatchmakerLists = (lane: CallLane | null): boolean => lane !== CALL_LANE_SUPPLY;
export const seesJobSeekerLists = (lane: CallLane | null): boolean => lane !== CALL_LANE_MATCHMAKER;
