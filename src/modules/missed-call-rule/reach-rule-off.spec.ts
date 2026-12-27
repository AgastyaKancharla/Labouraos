import { isOfficeOpen, nextOfficeOpenAt } from '../../common/office-hours';
import { backlogScore, bucketOf, ScoreFacts, triesExhausted } from './backlog-score';
import { deriveReach, ReachEvent, ReachResult, ReachState, StaticScoreFacts } from './reach-state';

/**
 * With the switch reach_rule OFF nothing may behave differently (owner, 27 Dec 2026). This file keeps a frozen copy of the rule
 * exactly as it was on main on 27 Dec 2026 (before the changes of this build) and checks that the code in use gives the same
 * answer, field by field, on many sequences of rings, calls and messages.
 */
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const WAIT_FOR_REPLY_MS = 24 * 60 * 60_000;
const NO_STATIC: StaticScoreFacts = { registeredWithConsent: false, furtherAlong: false, paidBusinessOrPartner: false };
const istDayKey = (at: Date) => Math.floor((at.getTime() + IST_OFFSET_MS) / DAY_MS);

function legacyReopenTime(waitingSince: Date): Date {
  const due = new Date(waitingSince.getTime() + WAIT_FOR_REPLY_MS);
  return isOfficeOpen(due) ? due : nextOfficeOpenAt(due);
}

/** The score of one person. Every term is a fixed number from the approved rule. */
function legacyBacklogScore(f: ScoreFacts, now: Date): number {
  let score = 0;
  const n = f.rings.length;
  if (n >= 3) score += 3;
  else if (n === 2) score += 1;
  if (new Set(f.rings.map(istDayKey)).size >= 2) score += 2;
  if (f.rings.some((r) => isOfficeOpen(r))) score += 1;
  if (n > 0) {
    const last = Math.max(...f.rings.map((r) => r.getTime()));
    const age = now.getTime() - last;
    if (age <= DAY_MS) score += 2;
    else if (age <= 3 * DAY_MS) score += 1;
  }
  if (f.wroteOnWhatsApp) score += 2;
  if (f.registeredWithConsent) score += f.furtherAlong ? 3 : 2;
  if (f.paidBusinessOrPartner) score += 5;
  return score;
}


function legacyDeriveReach(events: ReachEvent[], now: Date, fixed: StaticScoreFacts = NO_STATIC): Omit<ReachResult, 'detail' | 'noReply24h' | 'firstWroteAt'> {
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
        const bucket = bucketOf(legacyBacklogScore({ rings, wroteOnWhatsApp: wrote, ...fixed }, e.at));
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
    reopenAt = legacyReopenTime(waitingSince);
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


// A small seeded generator so the sequences are the same on every run.
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const FIELDS: Array<keyof ReturnType<typeof legacyDeriveReach>> = ['state', 'reason', 'tries', 'waitingSince', 'reopenAt', 'reopened', 'lastRingAt', 'firstRingAt', 'firstTouchAt', 'wroteOnWhatsApp', 'ringedAfterOurTouch', 'ringsAfterOurTouch'];

describe('switch off = today: the old reading is untouched', () => {
  it('gives the same answer as the frozen copy on 4,000 random histories, with and without static facts', () => {
    const next = rng(20261227);
    const base = new Date('2026-12-14T03:30:00.000Z').getTime();
    const statics: StaticScoreFacts[] = [
      NO_STATIC,
      { registeredWithConsent: true, furtherAlong: false, paidBusinessOrPartner: false },
      { registeredWithConsent: true, furtherAlong: true, paidBusinessOrPartner: true },
    ];
    const kinds: Array<ReachEvent['kind']> = ['ring', 'ring', 'ring', 'our_call', 'live_call', 'staff_message', 'reply'];
    for (let n = 0; n < 4000; n += 1) {
      const events: ReachEvent[] = [];
      const count = 1 + Math.floor(next() * 9);
      for (let i = 0; i < count; i += 1) {
        const at = new Date(base + Math.floor(next() * 12 * DAY_MS));
        const kind = kinds[Math.floor(next() * kinds.length)];
        if (kind === 'our_call') events.push({ kind, at, answered: next() < 0.35 });
        else if (kind === 'ring' || kind === 'live_call' || kind === 'staff_message' || kind === 'reply') events.push({ kind, at });
      }
      const now = new Date(base + Math.floor(next() * 14 * DAY_MS));
      const fixed = statics[Math.floor(next() * statics.length)];
      const was = legacyDeriveReach(events, now, fixed);
      const is = deriveReach(events, now, fixed);
      for (const f of FIELDS) expect([n, f, is[f]]).toEqual([n, f, was[f]]);
      expect(is.rings).toEqual(was.rings);
      expect(is.tryTimes).toEqual(was.tryTimes);
    }
  });

  it('the score and bucket are the same as the frozen copy, with the default (old office-hours) clock', () => {
    const next = rng(77);
    const base = new Date('2026-12-14T00:00:00.000Z').getTime();
    for (let n = 0; n < 1500; n += 1) {
      const rings = Array.from({ length: 1 + Math.floor(next() * 5) }, () => new Date(base + Math.floor(next() * 10 * DAY_MS)));
      const facts: ScoreFacts = { rings, wroteOnWhatsApp: next() < 0.3, registeredWithConsent: next() < 0.3, furtherAlong: next() < 0.2, paidBusinessOrPartner: next() < 0.2 };
      const now = new Date(base + Math.floor(next() * 14 * DAY_MS));
      expect(backlogScore(facts, now)).toBe(legacyBacklogScore(facts, now));
      expect(bucketOf(backlogScore(facts, now))).toBe(bucketOf(legacyBacklogScore(facts, now)));
    }
  });

  it('a person who wrote and was answered in the chat is NOT done under the old reading (only the new rule closes it)', () => {
    const at = (h: number, m = 0) => new Date(`2026-12-22T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+05:30`);
    const events: ReachEvent[] = [
      { kind: 'ring', at: at(10) },
      { kind: 'reply', at: at(10, 5) },
      { kind: 'staff_message', at: at(10, 40) },
    ];
    const r = deriveReach(events, at(15));
    expect<ReachState>(r.state).toBe('waiting');
    expect(r.reason).toBeNull();
  });
});
