import { backlogScore, Bucket, bucketOf, ScoreFacts, triesExhausted } from './backlog-score';
import { OFFICE_CLOCK, WorkClock } from './work-clock';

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
  /**
   * Our outbound call. `noAnswerOutcome` (new rule only): the phone system saw the call as answered but the agent marked it
   * "busy" or "switched off", which is not reaching the person.
   */
  | { kind: 'our_call'; at: Date; answered: boolean; noAnswerOutcome?: boolean }
  /** A live incoming call that somebody answered (talked to us). */
  | { kind: 'live_call'; at: Date }
  /** A WhatsApp message a person on staff sent. Never a bot or automatic message. */
  | { kind: 'staff_message'; at: Date }
  /** A WhatsApp message from the person. */
  | { kind: 'reply'; at: Date }
  /** New rule only (E): an agent saved a result for them (registered, not interested, wrong number ...). */
  | { kind: 'outcome'; at: Date }
  /** New rule only (F): they were registered (consent taken) or paid. */
  | { kind: 'registered'; at: Date };

export interface ReachResult {
  state: ReachState;
  /**
   * Why done / closed: reached_call, reached_whatsapp, could_not_reach. New rule only: result_saved (an agent saved a result),
   * registered (they were registered or paid after the ring).
   */
  reason: 'reached_call' | 'reached_whatsapp' | 'could_not_reach' | 'result_saved' | 'registered' | null;
  /** New rule only: reached_whatsapp because they wrote and a staff member answered that message (not because they answered ours). */
  detail: 'answered_in_chat' | null;
  /** New rule only: the row is open because a staff WhatsApp message got no reply in 24 hours (that counted as one try). */
  noReply24h: boolean;
  /** New rule only: the first message the person sent in this cycle (the 4-working-hour chat hold starts there). */
  firstWroteAt: Date | null;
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

/** 24 hours on the clock after the staff message; outside working hours it waits until the next opening (the old office hours unless a clock is passed). */
export function reopenTime(waitingSince: Date, clock: WorkClock = OFFICE_CLOCK): Date {
  const due = new Date(waitingSince.getTime() + WAIT_FOR_REPLY_MS);
  return clock.isOpen(due) ? due : clock.nextOpenAt(due);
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
    detail: null,
    noReply24h: false,
    firstWroteAt: null,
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

// ---------------------------------------------------------------------------------------------------------------------
// The rule with the switch reach_rule ON (owner, 27 Dec 2026; design "Missed calls and chats: the rule, the numbers, the
// build", section 3 and PR 2). deriveReach above stays exactly as it was, so with the switch off nothing changes.
// ---------------------------------------------------------------------------------------------------------------------

/** Saved results that close a missed call (the other outcomes, call back, future and no reply, mean the person is still to be reached). */
export const RESULT_CLOSES_ROW: readonly string[] = ['registered', 'business_lead', 'partner_signed', 'not_interested', 'already_registered', 'question_answered', 'wrong_number_spam'];

export interface ReachRuleOptions {
  /** What "working hours" means: the company shift from Settings, Monday to Saturday. */
  clock: WorkClock;
  /** A registered or paid person or a business who rang: always 3 tries on 2 days, never parked. */
  customer?: boolean;
}

/**
 * The reading of one person with the rule switched on. Differences from deriveReach:
 * - D: they wrote after ringing and a staff member answered that message = Done (reached_whatsapp, detail answered_in_chat).
 * - One wait per ring: only the first staff message after a ring starts the 24-hour wait; a second message does not restart it
 *   and a second wait never starts for the same ring. A 24-hour wait with no reply opens the row again ("no reply in 24 h") and
 *   counts as one try (at the moment it comes back). That try never closes the row by itself; the next unanswered call does,
 *   by the lead's number of tries.
 * - E and F: a saved result, or being registered or paid after the ring, is Done.
 * - A call the phone system saw as answered but the agent marked busy or switched off is a try, not Done.
 * - The 24 hours end on the clock; outside working hours (the company shift) the row comes back at the next opening.
 * - A customer who rang is always read as a top lead (3 tries on 2 days).
 */
export function deriveReachV2(events: ReachEvent[], now: Date, fixed: StaticScoreFacts, opts: ReachRuleOptions): ReachResult {
  const clock = opts.clock;
  const sorted = [...events].filter((e) => e.at.getTime() <= now.getTime()).sort((a, b) => a.at.getTime() - b.at.getTime());
  let state = 'open' as ReachState; // assigned inside the helpers below, so no narrowing wanted
  let reason: ReachResult['reason'] = null;
  let detail: ReachResult['detail'] = null;
  let rings: Date[] = [];
  let tryTimes: Date[] = [];
  let waitingSince: Date | null = null;
  let firstTouchAt: Date | null = null;
  let wrote = false;
  let firstWroteAt: Date | null = null;
  let unansweredReply = false;
  let lastTouch: Date | null = null;
  let started = false;
  let staffMessaged = false;
  let waitUsedForRing = -1;
  let noReply24h = false;
  let reopenAt: Date | null = null;
  const reset = () => {
    state = 'open';
    reason = null;
    detail = null;
    rings = [];
    tryTimes = [];
    waitingSince = null;
    firstTouchAt = null;
    wrote = false;
    firstWroteAt = null;
    unansweredReply = false;
    lastTouch = null;
    staffMessaged = false;
    waitUsedForRing = -1;
    noReply24h = false;
    reopenAt = null;
  };
  const finish = (why: NonNullable<ReachResult['reason']>, how: ReachResult['detail'] = null) => {
    state = 'done';
    reason = why;
    detail = how;
    waitingSince = null;
    noReply24h = false;
  };
  /** The 24 hours of a wait are over by `untilMs`: the row is open again and one try is counted. */
  const settle = (untilMs: number) => {
    if (state !== 'waiting' || !waitingSince) return;
    const due = reopenTime(waitingSince, clock);
    reopenAt = due;
    if (untilMs < due.getTime()) return;
    state = 'open';
    waitingSince = null;
    noReply24h = true;
    tryTimes.push(due);
  };
  for (const e of sorted) {
    settle(e.at.getTime());
    if (e.kind === 'ring') {
      if (!started || state === 'done' || state === 'closed') reset();
      started = true;
      rings.push(e.at);
      noReply24h = false;
      if (state === 'waiting' || state === 'tried') {
        state = 'open'; // a new ring after our message or try: back at the top, tries kept
        waitingSince = null;
      }
      continue;
    }
    if (!started || state === 'done' || state === 'closed') continue; // only a ring starts a cycle
    if (e.kind === 'our_call') {
      if (e.answered && !e.noAnswerOutcome) {
        finish('reached_call');
      } else {
        tryTimes.push(e.at);
        waitingSince = null;
        noReply24h = false;
        state = 'tried';
        firstTouchAt ??= e.at;
        lastTouch = e.at;
        const bucket: Bucket = opts.customer ? 'top' : bucketOf(backlogScore({ rings, wroteOnWhatsApp: wrote, ...fixed }, e.at, clock));
        if (triesExhausted(bucket, tryTimes)) {
          state = 'closed';
          reason = 'could_not_reach';
        }
      }
    } else if (e.kind === 'live_call') {
      finish('reached_call');
    } else if (e.kind === 'outcome') {
      finish('result_saved');
    } else if (e.kind === 'registered') {
      finish('registered');
    } else if (e.kind === 'staff_message') {
      staffMessaged = true;
      firstTouchAt ??= e.at;
      lastTouch = e.at;
      if (unansweredReply) {
        finish('reached_whatsapp', 'answered_in_chat'); // D: they wrote after ringing, a staff member answered
      } else if (state !== 'waiting' && waitUsedForRing !== rings.length) {
        state = 'waiting'; // one wait per ring
        waitingSince = e.at;
        waitUsedForRing = rings.length;
        noReply24h = false;
      }
    } else if (e.kind === 'reply') {
      wrote = true;
      firstWroteAt ??= e.at;
      if (staffMessaged) finish('reached_whatsapp');
      else unansweredReply = true;
    }
  }
  settle(now.getTime());
  const touch = lastTouch as Date | null;
  const ringsAfter = touch ? rings.filter((r) => r.getTime() > touch.getTime()).length : 0;
  const finalState: ReachState = state;
  return {
    state: finalState,
    reason,
    detail,
    rings,
    tries: tryTimes.length,
    tryTimes,
    waitingSince: finalState === 'waiting' ? waitingSince : null,
    reopenAt,
    reopened: noReply24h,
    noReply24h,
    firstWroteAt,
    lastRingAt: rings.length ? rings[rings.length - 1] : null,
    firstRingAt: rings.length ? rings[0] : null,
    firstTouchAt,
    wroteOnWhatsApp: wrote,
    ringedAfterOurTouch: ringsAfter > 0,
    ringsAfterOurTouch: ringsAfter,
  };
}

/** How long the chat owner keeps a person who wrote and got no answer, before the calls team may take the row too. */
export const CHAT_HOLD_WORKING_MINUTES = 4 * 60;

export interface PileFactsV2 {
  state: ReachState;
  /** The person has a chat held by an agent. */
  chatOwnerId: string | null;
  /** The person wrote after ringing and nobody has answered (a bot or automatic reply is not an answer). */
  wroteUnanswered: boolean;
  firstWroteAt: Date | null;
  ringsAfterOurMessage: number;
  askedForCall: boolean;
}

/**
 * Who may take the row with the rule on (design 3.5). The calls team has it, except:
 * - we wait for their reply: the staff member who wrote holds it for the 24 hours;
 * - they wrote after ringing and nobody answered yet: the chat owner has 4 working hours, then the calls list has it too
 *   (whoever reaches them first closes it for both).
 * Never held by a chat when they rang twice after our message or asked for a call.
 */
export function inCallPileV2(f: PileFactsV2, now: Date, clock: WorkClock): boolean {
  if (f.state === 'waiting') return false;
  if (f.askedForCall || f.ringsAfterOurMessage >= 2) return true;
  if (!f.chatOwnerId) return true;
  if (f.state === 'open' && f.wroteUnanswered && f.firstWroteAt && clock.minutesBetween(f.firstWroteAt, now) < CHAT_HOLD_WORKING_MINUTES) return false;
  return true;
}
