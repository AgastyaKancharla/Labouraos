import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerNotificationClock } from './customer-notification.clock';
import { CustomerNotificationService } from './customer-notification.service';
import { istDayStart } from './quiet-hours';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The IST date (YYYY-MM-DD) of the day `start` (IST midnight) begins. */
function istDayKey(start: Date): string {
  return new Date(start.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export interface InterviewDaySweepResult {
  businesses: number;
  told: number;
}

/**
 * Customer app v3 (owner, 6 Dec 2026): at 9 AM IST every business with booked interviews that day
 * gets one app message ("N candidate interviews at your business today"), in-app and push only,
 * never WhatsApp or SMS (no new templates). The lock-screen rule keeps names and times out of the
 * push: the app shows them. One message per business per day (the dedupe key), so a rerun of the
 * job adds nothing.
 */
@Injectable()
export class InterviewDayService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerNotificationClock,
    private readonly notifications: CustomerNotificationService,
  ) {}

  async sweep(now: Date = this.clock.now()): Promise<InterviewDaySweepResult> {
    const from = istDayStart(now);
    const to = new Date(from.getTime() + DAY_MS);
    const rows = await this.prisma.interview.groupBy({
      by: ['businessId'],
      where: { status: 'confirmed', slotStartsAt: { gte: from, lt: to } },
      _count: { _all: true },
    });
    const day = istDayKey(from);
    let told = 0;
    for (const row of rows) {
      const result = await this.notifications.notifySafely(
        { businessId: row.businessId },
        'interviews_today',
        { count: String(row._count._all) },
        { dedupeKey: `interviews_today:${row.businessId}:${day}`, data: { day } },
      );
      if (result && result.inbox > 0) told += 1;
    }
    return { businesses: rows.length, told };
  }
}
