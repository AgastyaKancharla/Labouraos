import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerNotificationClock } from './customer-notification.clock';
import { CustomerNotificationService } from './customer-notification.service';
import { APP_INTERVIEW_SOURCE } from '../vacancy/app-interview';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** IST is UTC+05:30 all year. */
const IST_OFFSET_MS = 330 * MINUTE_MS;

/** The evening-before reminder goes out from this IST hour (7 PM). */
export const REMINDER_EVENING_HOUR_IST = 19;
/** The "soon" reminder: this long before the interview. */
export const REMINDER_SOON_MS = 2 * HOUR_MS;
/** "How is your new job?" on these days after joining (the joining day is day 0). */
export const JOB_CHECKIN_DAYS = [7, 30] as const;
/** The day-7 / day-30 check-in goes out from this IST hour (10 AM). */
export const JOB_CHECKIN_HOUR_IST = 10;
/** Placements that count as "in the job". */
const IN_JOB_STATUSES = ['confirmed', 'active'];

/** Start of the IST day that holds `at`, as a UTC instant. */
export function istDayStart(at: Date): Date {
  const shifted = at.getTime() + IST_OFFSET_MS;
  return new Date(shifted - (shifted % DAY_MS) - IST_OFFSET_MS);
}

/** The IST hour (0–23) of `at`. */
export function istHour(at: Date): number {
  return Math.floor(((at.getTime() + IST_OFFSET_MS) % DAY_MS) / HOUR_MS);
}

/** The IST calendar day of `at` as YYYY-MM-DD. */
export function istDayKey(at: Date): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export interface ReminderSweepResult {
  tomorrow: number;
  soon: number;
  checkins: number;
  /** Changed UPI IDs / bank accounts that came into use (partner test, 21 Dec 2026). */
  payoutDetails: number;
}

/** A changed payout detail is announced when it comes into use, if the sweep sees it within this long. */
export const PAYOUT_ACTIVE_NOTICE_WINDOW_MS = 2 * DAY_MS;

/**
 * Customer app v3 (owner, 6 Dec 2026): reminders in the Laboura app (inbox + push only — no new
 * WhatsApp or SMS template). For a booked interview (details sent): one the evening before (from
 * 7 PM IST) and one about 2 hours before; for a person who joined a job: "How is your new job?" on
 * day 7 and day 30. Each goes once (dedupe key per interview / placement and kind); the
 * notification service applies the switches, quiet hours (held until 9 AM) and the daily cap. The
 * wording keeps the lock-screen rule: no business name, address or amount.
 * Run by the 5-minute notification sweep (src/jobs/notification-sweep.job.ts).
 */
@Injectable()
export class CustomerRemindersService {
  private readonly logger = new Logger(CustomerRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerNotificationClock,
    private readonly notifications: CustomerNotificationService,
  ) {}

  async sweep(now: Date = this.clock.now()): Promise<ReminderSweepResult> {
    return {
      tomorrow: await this.eveningBefore(now),
      soon: await this.soon(now),
      checkins: await this.jobCheckins(now),
      payoutDetails: await this.payoutDetailsActive(now),
    };
  }

  /**
   * Partner test (21 Dec 2026): "your new UPI ID or bank account is now used" when a change's 48-hour
   * wait ends (a change knows the details it replaced; a cancelled one is superseded and skipped, a
   * flagged one is held for a check).
   * Once per change (dedupe key per payout account); the owner of a business only.
   */
  async payoutDetailsActive(now: Date): Promise<number> {
    const rows = await this.prisma.payoutAccount.findMany({
      where: {
        replacedAccountId: { not: null },
        // A flagged change is held for a check, not used: no "now in use" for it.
        status: { notIn: ['superseded', 'flagged'] },
        activeFrom: { lte: now, gt: new Date(now.getTime() - PAYOUT_ACTIVE_NOTICE_WINDOW_MS) },
      },
      select: { id: true, ownerType: true, ownerId: true },
      take: 500,
    });
    let sent = 0;
    for (const row of rows) {
      const target =
        row.ownerType === 'referral' ? { referralId: row.ownerId } : row.ownerType === 'job_seeker' ? { jobSeekerId: row.ownerId } : row.ownerType === 'business' ? { businessId: row.ownerId } : null;
      if (!target) continue;
      const result = await this.notifications.notifySafely(target, 'payout_details_active', {}, { dedupeKey: `payout_details_active:${row.id}` });
      if (result && result.inbox > 0) sent += 1;
    }
    return sent;
  }

  /** Interviews tomorrow (IST), from 7 PM IST today. */
  async eveningBefore(now: Date): Promise<number> {
    if (istHour(now) < REMINDER_EVENING_HOUR_IST) return 0;
    const tomorrowStart = new Date(istDayStart(now).getTime() + DAY_MS);
    const rows = await this.prisma.interview.findMany({
      where: {
        status: 'confirmed',
        OR: [{ businessDetailsSentAt: { not: null } }, { suitabilitySnapshot: { path: ['source'], equals: APP_INTERVIEW_SOURCE } }],
        needsNewTimeAt: null,
        slotStartsAt: { gte: tomorrowStart, lt: new Date(tomorrowStart.getTime() + DAY_MS) },
      },
      select: { id: true, jobSeekerId: true },
      take: 500,
    });
    let sent = 0;
    for (const row of rows) {
      const result = await this.notifications.notifySafely({ jobSeekerId: row.jobSeekerId }, 'interview_reminder_tomorrow', {}, {
        dedupeKey: `interview-reminder-tomorrow:${row.id}`,
        data: { interviewId: row.id },
      });
      if (result && result.inbox > 0) sent += 1;
    }
    return sent;
  }

  /** Interviews starting within the next 2 hours. */
  async soon(now: Date): Promise<number> {
    const rows = await this.prisma.interview.findMany({
      where: {
        status: 'confirmed',
        OR: [{ businessDetailsSentAt: { not: null } }, { suitabilitySnapshot: { path: ['source'], equals: APP_INTERVIEW_SOURCE } }],
        needsNewTimeAt: null,
        slotStartsAt: { gt: now, lte: new Date(now.getTime() + REMINDER_SOON_MS) },
      },
      select: { id: true, jobSeekerId: true },
      take: 500,
    });
    let sent = 0;
    for (const row of rows) {
      const result = await this.notifications.notifySafely({ jobSeekerId: row.jobSeekerId }, 'interview_reminder_soon', {}, {
        dedupeKey: `interview-reminder-soon:${row.id}`,
        data: { interviewId: row.id },
      });
      if (result && result.inbox > 0) sent += 1;
    }
    return sent;
  }

  /** "How is your new job?" on day 7 and day 30 after joining, from 10 AM IST. */
  async jobCheckins(now: Date): Promise<number> {
    if (istHour(now) < JOB_CHECKIN_HOUR_IST) return 0;
    const todayStart = istDayStart(now);
    let sent = 0;
    for (const day of JOB_CHECKIN_DAYS) {
      const joinedDay = new Date(todayStart.getTime() - day * DAY_MS);
      // A stored joining date may be midnight UTC or IST: read a day either side, then match the IST day.
      const rows = await this.prisma.placement.findMany({
        where: {
          status: { in: IN_JOB_STATUSES },
          joinedDate: { gte: new Date(joinedDay.getTime() - DAY_MS), lt: new Date(joinedDay.getTime() + 2 * DAY_MS) },
        },
        select: { id: true, jobSeekerId: true, joinedDate: true },
        take: 500,
      });
      const target = istDayKey(joinedDay);
      for (const row of rows) {
        if (!row.joinedDate) continue;
        // A date-only joining day is stored at 00:00 UTC: its calendar day is the UTC date.
        const joinedKey = row.joinedDate.getUTCHours() === 0 && row.joinedDate.getUTCMinutes() === 0
          ? row.joinedDate.toISOString().slice(0, 10)
          : istDayKey(row.joinedDate);
        if (joinedKey !== target) continue;
        const result = await this.notifications.notifySafely({ jobSeekerId: row.jobSeekerId }, 'job_checkin', { day: String(day) }, {
          dedupeKey: `job-checkin:${row.id}:${day}`,
          data: { placementId: row.id },
        });
        if (result && result.inbox > 0) sent += 1;
      }
    }
    if (sent) this.logger.log(`Customer reminders: ${sent} job check-ins sent`);
    return sent;
  }
}
