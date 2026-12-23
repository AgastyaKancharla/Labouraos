import { nextOfficeOpenAt, isOfficeOpen } from '../../common/office-hours';
import { backlogScore, bucketOf, ScoreFacts, triesExhausted } from './backlog-score';

/**
 * "One person = one row" reading of a missed caller (owner-approved rule, 22-23 Dec 2026). Pure: a timeline of what
 * happened in, a state out, with `now` passed by the caller.
 *
 * States: open (nobody has reached out since the last ring), tried (we rang, no answer), waiting (a staff WhatsApp message,
 * no reply yet), done (reached), closed (could not reach). A new ring reopens everything; after done or closed it starts
 * a fresh cycle with tries back to zero.
 */
export type ReachState = 'open' | 'tried' | 'waiting' | 'done' | 'closed';
export const WAIT_FOR_REPLY_MS = 24 * 60 * 60_000;

export type ReachEvent =
  | { kind: 'ring'; at: Date }
  /** Our outbound call. */
  | { kind: 'our_call'; at: Date; answered: boolean }
  /** A live incoming call that somebody answered (talked to us). */
  | { kind: 'live_call'; at: Date }
  /** A WhatsApp message a person on staff sent. Never a bot or automatic message. */
  | { kind: 'staff_message'; at: Date }
  /** A WhatsApp message from the person. */
  | { kind: 'reply'; at: Date };

export interface ReachResult {
  state: ReachState;
  /** Why done / closed: reached_call, reached_whatsapp, could_not_reach. */
  reason: 'reached_call' | 'reached_whatsapp' | 'could_not_reach' | null;
  rings: Date[];
  /** Unanswered tries of our calls in the current cycle. */
  tries: number;
  tryTimes: Date[];
  waitingSince: Date | null;
  /** When "waiting" comes back to the list. */
  reopenAt: Date | null;
  /** True when it was waiting and the 24 hours (on the clock, then office hours) are over. */
  reopened: boolean;
  lastRingAt: Date | null;
  firstRingAt: Date | null;
  /** First try of the cycle, or first staff message: when somebody first reached out. */
  firstTouchAt: Date | null;
  /** The person wrote to us in this cycle. */
  wroteOnWhatsApp: boolean;
  /** The last ring came after our last message or try (so it brought the person back to the top). */
  ringedAfterOurTouch: boolean;
  /** Rings that came after our last staff message or try. */
  ringsAfterOurTouch: number;
}

/** 24 hours on the clock after the staff message; outside office hours it waits until 9 AM of the next working day. */
export function reopenTime(waitingSince: Date): Date {
  const due = new Date(waitingSince.getTime() + WAIT_FOR_REPLY_MS);
  return isOfficeOpen(due) ? due : nextOfficeOpenAt(due);
}

/** What the score needs that does not come from rings and messages. */
export type StaticScoreFacts = Pick<ScoreFacts, 'registeredWithConsent' | 'furtherAlong' | 'paidBusinessOrPartner'>;
const NO_STATIC: StaticScoreFacts = { registeredWithConsent: false, furtherAlong: false, paidBusinessOrPartner: false };

export function deriveReach(events: ReachEvent[], now: Date, fixed: StaticScoreFacts = NO_STATIC): ReachResult {
  const sorted = [...events].filter((e) => e.at.getTime() <= now.getTime()).sort((a, b) => a.at.getTime() - b.at.getTime());
  let state: ReachState = 'open';
  let reason: ReachResult['reason'] = null;
  let rings: Date[] = [];
  let tryTimes: Date[] = [];
  let waitingSince: Date | null = null;
  let firstTouchAt: Date | null = null;
  let wrote = false;
  let lastTouch: Date | null = null;
  let started = false;
  let staffMessaged = false;
  const reset = () => {
    state = 'open';
    reason = null;
    rings = [];
    tryTimes = [];
    waitingSince = null;
    firstTouchAt = null;
    wrote = false;
    lastTouch = null;
    staffMessaged = false;
  };
  for (const e of sorted) {
    if (e.kind === 'ring') {
      if (!started || state === 'done' || state === 'closed') reset();
      started = true;
      rings.push(e.at);
      if (state === 'waiting' || state === 'tried') {
        state = 'open'; // a new ring after our message or try: back at the top, tries kept
        waitingSince = null;
      }
      continue;
    }
    if (!started || state === 'done' || state === 'closed') continue; // only a ring starts a cycle
    if (e.kind === 'our_call') {
      if (e.answered) {
        state = 'done';
        reason = 'reached_call';
        waitingSince = null;
      } else {
        tryTimes.push(e.at);
        waitingSince = null;
        state = 'tried';
        firstTouchAt ??= e.at;
        lastTouch = e.at;
        const bucket = bucketOf(backlogScore({ rings, wroteOnWhatsApp: wrote, ...fixed }, e.at));
        if (triesExhausted(bucket, tryTimes)) {
          state = 'closed';
          reason = 'could_not_reach';
        }
      }
    } else if (e.kind === 'live_call') {
      state = 'done';
      reason = 'reached_call';
      waitingSince = null;
    } else if (e.kind === 'staff_message') {
      waitingSince = e.at;
      staffMessaged = true;
      state = 'waiting';
      firstTouchAt ??= e.at;
      lastTouch = e.at;
    } else if (e.kind === 'reply') {
      wrote = true;
      if (staffMessaged) {
        state = 'done';
        reason = 'reached_whatsapp';
        waitingSince = null;
      }
    }
  }
  // The reopen is a pure function of the clock: 24 hours with no reply (on the clock; office hours decide only the moment).
  let reopenAt: Date | null = null;
  let reopened = false;
  if (state === 'waiting' && waitingSince) {
    reopenAt = reopenTime(waitingSince);
    if (now.getTime() >= reopenAt.getTime()) {
      reopened = true;
      state = 'open';
    }
  }
  const touch = lastTouch as Date | null;
  const ringsAfter = touch ? rings.filter((r) => r.getTime() > touch.getTime()).length : 0;
  return {
    state,
    reason,
    rings,
    tries: tryTimes.length,
    tryTimes,
    waitingSince: state === 'waiting' ? waitingSince : null,
    reopenAt,
    reopened,
    lastRingAt: rings.length ? rings[rings.length - 1] : null,
    firstRingAt: rings.length ? rings[0] : null,
    firstTouchAt,
    wroteOnWhatsApp: wrote,
    ringedAfterOurTouch: ringsAfter > 0,
    ringsAfterOurTouch: ringsAfter,
  };
}

export interface PileFacts {
  /** The person has a chat held by an agent. */
  chatOwnerId: string | null;
  /** The chat is alive: they or we wrote in the last 24 hours. */
  chatAlive: boolean;
  ringsAfterOurMessage: number;
  askedForCall: boolean;
}

/**
 * Who the calls team may take. People who wrote on WhatsApp are held by the chat owner while the chat is alive; they join
 * the call pile when they ring twice after our message or ask for a call.
 */
export function inCallPile(f: PileFacts): boolean {
  if (!f.chatOwnerId || !f.chatAlive) return true;
  return f.ringsAfterOurMessage >= 2 || f.askedForCall;
}
