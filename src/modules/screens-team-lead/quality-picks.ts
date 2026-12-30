import { createHash } from 'crypto';
import { istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';
import { weekStartKey } from './quality-periods';

/**
 * CEO weekly picks (owner decision, 22 Dec 2026): the software picks 5 recorded, answered calls per agent per week
 * (Monday 00:00 to Sunday 23:59, IST) for the CEO to score. Nothing is stored: the picks are derived from a hash of
 * agent id + week + call id, so reloading the page never reshuffles them.
 */
export const WEEKLY_PICK_TOTAL = 5;
/** A "long" pick is longer than this many seconds of talk time; a "short" pick is under SHORT_PICK_SEC. */
export const LONG_PICK_OVER_SEC = 60;
export const SHORT_PICK_UNDER_SEC = 30;
/** The `agentOutcome` value for "not interested" (CallRecord.agentOutcome, same list as the audit filters). */
export const NOT_INTERESTED_OUTCOME = 'not_interested';
/** Messages that carry a payment link to a person (MessageLog.template). Reminders such as payment_stuck are not counted. */
export const PAYMENT_LINK_TEMPLATES = ['first_payment_link', 'js_pay_first', 'js_pay_full', 'js_pay_balance', 'biz_pay_link', 'payment_request', 'payment_only_link'];

export type PickKind = 'long' | 'short' | 'not_interested' | 'payment_link' | 'random';

export const PICK_LABELS: Record<PickKind, string> = {
  long: 'Long call (over 1 minute)',
  short: 'Very short call (under 30 seconds)',
  not_interested: 'Not interested',
  payment_link: 'Payment link sent',
  random: 'Random answered call',
};

export interface PickableCall {
  id: string;
  durationSec: number | null;
  agentOutcome: string | null;
}

export interface Pick {
  callId: string;
  kind: PickKind;
}

export interface WeekRange {
  /** The Monday, as an IST day key. */
  weekKey: string;
  /** The Sunday, as an IST day key. */
  lastDayKey: string;
  start: Date;
  /** Exclusive: the next Monday 00:00 IST. */
  end: Date;
}

/** The IST Monday-to-Sunday week that holds a moment (or an IST day key). */
export function weekRange(at: Date | string): WeekRange {
  const dayKey = typeof at === 'string' ? at : istDayKey(at);
  const weekKey = weekStartKey(dayKey);
  const start = istStartOfDay(weekKey);
  const end = new Date(start.getTime() + 7 * 24 * 3600 * 1000);
  return { weekKey, lastDayKey: istDayKey(new Date(end.getTime() - 1)), start, end };
}

function rank(agentId: string, weekKey: string, callId: string): string {
  return createHash('sha256').update(`${agentId}|${weekKey}|${callId}`).digest('hex');
}

/**
 * The picks for one agent and one week. `calls` are his answered calls with a recording in the week.
 * Order of choosing: payment link (1), not interested (1), short (1), long (2); then, if no payment-link call existed,
 * one more random answered call. A call is picked once. Fewer than 5 available gives as many as exist.
 * Within a kind, a call already scored comes first (so a score never drops out of the week), then the seeded hash.
 */
export function pickWeekly(input: { agentId: string; weekKey: string; calls: PickableCall[]; paymentLinkCallIds: ReadonlySet<string>; scoredCallIds?: ReadonlySet<string> }): Pick[] {
  const { agentId, weekKey, calls, paymentLinkCallIds } = input;
  const scored = input.scoredCallIds ?? new Set<string>();
  const order = (a: PickableCall, b: PickableCall): number => {
    const sa = scored.has(a.id) ? 0 : 1;
    const sb = scored.has(b.id) ? 0 : 1;
    if (sa !== sb) return sa - sb;
    const ra = rank(agentId, weekKey, a.id);
    const rb = rank(agentId, weekKey, b.id);
    return ra < rb ? -1 : ra > rb ? 1 : 0;
  };
  const taken = new Set<string>();
  const out: Pick[] = [];
  const take = (kind: PickKind, count: number, fits: (c: PickableCall) => boolean) => {
    const found = calls.filter((c) => !taken.has(c.id) && fits(c)).sort(order).slice(0, count);
    for (const c of found) {
      taken.add(c.id);
      out.push({ callId: c.id, kind });
    }
    return found.length;
  };
  const paymentFound = take('payment_link', 1, (c) => paymentLinkCallIds.has(c.id));
  take('not_interested', 1, (c) => c.agentOutcome === NOT_INTERESTED_OUTCOME);
  take('short', 1, (c) => c.durationSec !== null && c.durationSec < SHORT_PICK_UNDER_SEC);
  take('long', 2, (c) => (c.durationSec ?? 0) > LONG_PICK_OVER_SEC);
  // No call led to a payment link this week: that place goes to another random answered call.
  if (paymentFound === 0) take('random', 1, () => true);
  return out;
}
