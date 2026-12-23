import { BadRequestException } from '@nestjs/common';
import { localCalendarToUtc } from '../../common/time/period-boundary';
import { parseClock } from '../call/call-window';
import { BOOKED_SLOT_MINUTES, PHONE_INTERVIEW_END, PHONE_INTERVIEW_START, inPersonStartWindow, insideInPersonWindow, isInPersonType } from '../field-selling/in-person-window';
import { to12h } from '../../common/time/clock12';

/**
 * Changing the time of a booked interview, or cancelling it (owner request, 4 Dec 2026:
 * "add in the whole software that we can reschedule the interview"). Company policy,
 * decided for the owner and written in docs/api/phase-15.md.
 */

/** Every interview status. `rescheduled`: replaced by a new interview at another time (never a hit or a no-show). */
export const INTERVIEW_STATUSES = [
  'offered', 'confirmed', 'declined', 'no_reply', 'completed', 'no_show', 'cancelled', 'no_result', 'rescheduled',
] as const;

/** Statuses of an interview that never took place and never will (lists of "interviews on a day" leave them out). */
export const INTERVIEW_NOT_HAPPENING = ['cancelled', 'declined', 'rescheduled'] as const;

/** Who asked for the new time. */
export const RESCHEDULE_ASKED_BY = ['business_owner', 'job_seeker', 'laboura'] as const;
export type RescheduleAskedBy = (typeof RESCHEDULE_ASKED_BY)[number];

/** How the new interview happens (the booking's own types; an in-shop call is never booked ahead). */
export const RESCHEDULE_TYPES = ['walk_in', 'at_shop', 'phone', 'laboura_office'] as const;
export type RescheduleType = (typeof RESCHEDULE_TYPES)[number];

/**
 * Why staff cancel an interview. `job_seeker_does_not_want` is not a cancel: it is his
 * "no" to the offer (the declined path, a hit under AGENTS.md §6), and the screens say so
 * before it is confirmed.
 */
export const CANCEL_REASONS = [
  'business_filled_elsewhere',
  'business_closed_or_unavailable',
  'vacancy_changed',
  'booked_by_mistake',
  'job_seeker_does_not_want',
] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];
export const JOB_SEEKER_DECLINES: CancelReason = 'job_seeker_does_not_want';
/**
 * Cancels where the business side is the reason: the approved interview_cancelled text ("the
 * business is not taking interviews right now") is true for these, so it goes to the job seeker.
 * After "booked by mistake" nothing is sent and the agent calls him.
 */
export const BUSINESS_SIDE_CANCEL_REASONS = ['business_filled_elsewhere', 'business_closed_or_unavailable', 'vacancy_changed'] as const;

/** Staff who may change or cancel an interview (each with its own scope, checked by the service). */
export const INTERVIEW_CHANGE_ROLES = ['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'] as const;
/** Call and field agents may give one interview chain a new time at most this many times; after that a Team Lead, Manager or the CEO. */
export const AGENT_RESCHEDULE_LIMIT = 2;
export const AGENT_ROLES: readonly string[] = ['call_agent', 'field_agent'];
export const RESCHEDULE_LIMIT_MESSAGE =
  `This interview's time has already been changed ${AGENT_RESCHEDULE_LIMIT} times. Another change needs a Team Lead, Manager or the CEO.`;

/** The reason a person types for a new time: required, short. */
export const RESCHEDULE_REASON_MAX = 300;
/** Times are picked in 15-minute steps. */
export const SLOT_STEP_MINUTES = 15;
/** How far ahead the new time can be (as a walk-in day at booking). */
export const RESCHEDULE_DAYS_AHEAD = 14;
const PHONE_SLOT_MINUTES = 30;

/** The follow-up task a customer's "Ask to change the time" (or a late "yes") makes for the agent. */
export const TIME_CHANGE_TASK_KIND = 'interview_time_change';

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

function istAt(dateKey: string, clock: string): Date {
  const d = DATE_KEY.exec(dateKey);
  const minute = parseClock(clock);
  if (!d || minute === null) throw new BadRequestException('Pick the date and time from the pickers');
  return localCalendarToUtc(Number(d[1]), Number(d[2]), Number(d[3]), Math.floor(minute / 60), minute % 60, 0, 0, 'Asia/Kolkata');
}

export interface ChangeableInterview {
  status: string;
  slotEndsAt: Date;
  result: string | null;
  resultRecordedAt: Date | null;
  needsNewTimeAt: Date | null;
}

/**
 * Whether an interview's time can still be changed or the interview cancelled: offered or
 * confirmed, no result, and its slot not over — or he said yes after the slot ended
 * (needsNewTimeAt), which is exactly the case that waits for a new time.
 */
export function changeBlockedReason(interview: ChangeableInterview, now: Date): string | null {
  if (interview.status !== 'offered' && interview.status !== 'confirmed') {
    return interview.status === 'rescheduled'
      ? 'This interview was already moved to a new time. Change the new one.'
      : 'Only an interview that is offered or booked can be changed';
  }
  if (interview.result || interview.resultRecordedAt) return 'The result of this interview is already recorded';
  if (!interview.needsNewTimeAt && interview.slotEndsAt.getTime() <= now.getTime()) {
    return 'This interview time is over. Record what happened instead.';
  }
  return null;
}

export function canChange(interview: ChangeableInterview, now: Date): boolean {
  return changeBlockedReason(interview, now) === null;
}

/**
 * The new slot from the picked day, time and type — the booking's rules: in the future, at most
 * RESCHEDULE_DAYS_AHEAD days ahead, 15-minute steps; walk-in at the walk-in hours of that day
 * (from the picked time, or from the start of the hours); in person at a time whose hour ends
 * inside the walk-in hours; by phone inside the phone interview hours (PHONE_INTERVIEW_START–END,
 * 9 AM–9 PM: their own rule since staff calls have no time window, owner 5 Dec 2026).
 */
export function rescheduleSlot(
  input: { date?: unknown; time?: unknown; type: RescheduleType },
  policy: { walkInStart: string; walkInEnd: string },
  now: Date,
): { startsAt: Date; endsAt: Date } {
  const date = typeof input.date === 'string' ? input.date : '';
  const time = typeof input.time === 'string' && input.time ? input.time : null;
  if (!DATE_KEY.test(date)) throw new BadRequestException('Pick the new date');
  if (time !== null) {
    const minute = parseClock(time);
    if (minute === null) throw new BadRequestException('Pick the new time from the picker');
    if (minute % SLOT_STEP_MINUTES !== 0) throw new BadRequestException(`Pick a time in ${SLOT_STEP_MINUTES}-minute steps`);
  }
  let startsAt: Date;
  let endsAt: Date;
  if (input.type === 'walk_in') {
    const open = parseClock(policy.walkInStart);
    const close = parseClock(policy.walkInEnd);
    if (open === null || close === null || close <= open) throw new BadRequestException('The walk-in hours in Settings are not usable: ask the CEO to check them');
    // A picked walk-in time is an in-person start time: from walkInStart to an hour before walkInEnd
    // (10:30 AM–5:00 PM by default, owner 4 Dec 2026), like a booked interview at the shop.
    if (time !== null && !insideInPersonWindow(time, policy)) {
      const window = inPersonStartWindow(policy);
      throw new BadRequestException(
        window
          ? `In-person interviews start between ${to12h(window.from)} and ${to12h(window.to)} (walk-in hours ${to12h(policy.walkInStart)}–${to12h(policy.walkInEnd)})`
          : 'The walk-in hours in Settings are not usable: ask the CEO to check them',
      );
    }
    startsAt = istAt(date, time ?? policy.walkInStart);
    endsAt = istAt(date, policy.walkInEnd);
  } else {
    if (time === null) throw new BadRequestException('Pick the new time');
    if (isInPersonType(input.type) && !insideInPersonWindow(time, policy)) {
      const window = inPersonStartWindow(policy);
      throw new BadRequestException(
        window
          ? `In-person interviews start between ${to12h(window.from)} and ${to12h(window.to)} (walk-in hours ${to12h(policy.walkInStart)}–${to12h(policy.walkInEnd)})`
          : 'The walk-in hours in Settings are not usable: ask the CEO to check them',
      );
    }
    if (input.type === 'phone') {
      const minute = parseClock(time) as number;
      const start = parseClock(PHONE_INTERVIEW_START) as number;
      const end = parseClock(PHONE_INTERVIEW_END) as number;
      if (minute < start || minute + PHONE_SLOT_MINUTES > end) {
        throw new BadRequestException(`Phone interviews are between ${to12h(PHONE_INTERVIEW_START)} and ${to12h(PHONE_INTERVIEW_END)}`);
      }
    }
    startsAt = istAt(date, time);
    endsAt = new Date(startsAt.getTime() + (input.type === 'phone' ? PHONE_SLOT_MINUTES : BOOKED_SLOT_MINUTES) * 60_000);
  }
  if (startsAt.getTime() <= now.getTime()) throw new BadRequestException('The new time must be in the future');
  if (startsAt.getTime() > now.getTime() + RESCHEDULE_DAYS_AHEAD * 24 * 60 * 60 * 1000) {
    throw new BadRequestException(`Pick a day within ${RESCHEDULE_DAYS_AHEAD} days`);
  }
  return { startsAt, endsAt };
}

/** The agent of a job seeker (assigned, else who registered him) or of a business (account agent, else lead creator). */
export function agentForJobSeeker(seeker: { assignedStaffId: string | null; registeredByStaffId: string | null }, fallback: string | null): string | null {
  return seeker.assignedStaffId ?? seeker.registeredByStaffId ?? fallback;
}
export function agentForBusiness(business: { accountAgentId: string | null; leadCreatedByStaffId: string | null }, fallback: string | null): string | null {
  return business.accountAgentId ?? business.leadCreatedByStaffId ?? fallback;
}
