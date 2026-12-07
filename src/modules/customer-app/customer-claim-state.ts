import { claimClockPaused, claimPausedMs, type SuspensionWindow } from '../placement/claim-clock';

/**
 * "A worker left": where the business's claim stands, for "My staff" in the Laboura app (owner,
 * 7 Dec 2026). Read-only, worked out from the existing records — the business's in-app report
 * (`CustomerWorkerLeftReport`), the replacement claim (`ReplacementClaim`), the replacement search
 * (`ReplacementCandidate`, the next placement in the chain) and the refund payment:
 *
 * | state        | when |
 * | ------------ | ---- |
 * | `reported`   | the business told us in the app; no claim filed yet (the call team calls first) |
 * | `checking`   | a claim waits for the Team Lead's / Manager's decision (`decision` null; due `decisionDueAt`, 48 h) |
 * | `rejected`   | the claim was rejected |
 * | `accepted`   | accepted; the replacement search is on, no replacement picked yet, the 15 days not over |
 * | `replacing`  | a replacement was picked (candidate accepted, or the replacement placement is selected / paid, not joined) |
 * | `replaced`   | the replacement joined |
 * | `ended`      | the guarantee ended with no refund (second replacement left, two replacements rejected), or Finance / the CEO decided no refund is owed |
 * | `refund_due` | no replacement within the 15 days (the clock pauses while the business is suspended, claim-clock.ts), or a refund raised and not yet paid |
 * | `refunded`   | the refund was paid (payment `succeeded` / `completed`) |
 *
 * `replacementDueAt` = the claim's report time + `replacementSearchDays` + the time the clock stood still
 * (as the refund screens count it, refund.service.ts); shown for `checking`, `accepted` and `refund_due`.
 * While the business is suspended the date moves on with the pause.
 */
export type CustomerClaimState =
  | 'reported'
  | 'checking'
  | 'rejected'
  | 'accepted'
  | 'replacing'
  | 'replaced'
  | 'ended'
  | 'refund_due'
  | 'refunded';

export interface CustomerClaimView {
  state: CustomerClaimState;
  reportedAt: Date;
  decisionDueAt: Date | null;
  replacementDueAt: Date | null;
}

export interface ClaimRow {
  reportedAt: Date;
  decision: string | null;
  decisionDueAt: Date;
  searchPausedAt: Date | null;
  searchPausedSeconds: number;
}

export interface ClaimStateInput {
  /** The latest claim on the placement (newest report first), if any. */
  claim: ClaimRow | null;
  /** When the business told us in the app, for an open report with no claim yet. */
  openReportAt: Date | null;
  /** Statuses of the replacement candidates offered for this placement. */
  candidateStatuses: string[];
  /** The next placement in the chain after this one (the replacement), if any and not cancelled. */
  replacement: { status: string; joinedDate: Date | null } | null;
  /** The guarantee chain's end reason (root placement), if ended. */
  guaranteeEndedReason: string | null;
  /** The refund payment on this placement or its root, if any (not rejected / cancelled). */
  refundStatus: string | null;
  /** Finance or the CEO decided no refund is owed (FN-Refund "Reject", `RefundRejection`). */
  refundRejected: boolean;
  business: SuspensionWindow | null;
  searchDays: number;
  now: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const PAID = ['succeeded', 'completed'];
const JOINED = ['active', 'completed', 'guarantee_ended', 'dropped_out', 'replaced'];

export function customerClaimView(input: ClaimStateInput): CustomerClaimView | null {
  const { claim } = input;
  if (!claim) {
    return input.openReportAt ? { state: 'reported', reportedAt: input.openReportAt, decisionDueAt: null, replacementDueAt: null } : null;
  }
  // M3 (rev 181): a refund already due before the current pause began stays due (only earlier pauses count).
  const paused = claimClockPaused(claim, input.business, input.now);
  const earlierPausesMs = claim.searchPausedSeconds * 1000;
  const searchMs = input.searchDays * DAY_MS;
  const dueBeforePause = Boolean(claim.searchPausedAt && claim.searchPausedAt.getTime() - claim.reportedAt.getTime() - earlierPausesMs >= searchMs);
  const pausedMs = dueBeforePause ? earlierPausesMs : claimPausedMs(claim, input.business, input.now);
  const dueAt = new Date(claim.reportedAt.getTime() + searchMs + pausedMs);
  const view = (state: CustomerClaimState, withDue: boolean): CustomerClaimView => ({
    state,
    reportedAt: claim.reportedAt,
    decisionDueAt: state === 'checking' ? claim.decisionDueAt : null,
    replacementDueAt: withDue ? dueAt : null,
  });
  if (claim.decision === null) return view('checking', true);
  if (claim.decision !== 'accepted') return view('rejected', false);
  if (input.refundStatus) return PAID.includes(input.refundStatus) ? view('refunded', false) : view('refund_due', true);
  const next = input.replacement;
  if (next && (next.joinedDate || JOINED.includes(next.status))) return view('replaced', false);
  if (next || input.candidateStatuses.includes('accepted')) return view('replacing', false);
  if ((input.guaranteeEndedReason && input.guaranteeEndedReason !== 'refunded') || input.refundRejected) return view('ended', false);
  if (dueBeforePause || (!paused && input.now.getTime() >= dueAt.getTime())) return view('refund_due', true);
  return view('accepted', true);
}
