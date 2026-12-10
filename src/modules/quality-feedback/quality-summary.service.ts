import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';
import { NotificationService } from '../notification/notification.service';
import { notificationLink } from '../notification/notification.constants';
import { addDays, monthStartKey, weekStartKey } from '../screens-team-lead/quality-periods';
import { digestOf, digestText } from './quality-digest';

const RECIPIENT_ROLES = ['call_agent', 'field_agent', 'team_lead'];
/** The subject of every summary bell. */
export const SUMMARY_SUBJECT = 'quality_summary';

export interface QualitySummaryResult {
  weekly: number;
  monthly: number;
}

/**
 * Monday and the 1st of the month (audit feedback plan, step 8): one info bell to each person who got shared audits on
 * his own calls in the period that just ended: "Last week: 3 reviews, average 82 (pass 80). Most missed: B3. 0 fails."
 * Runs every morning and does something only on a Monday (last Monday to Sunday) and on the 1st (last month); a period
 * already told is never told twice (`once`, one bell per person per period). Nobody with no review in the period gets
 * a bell. The text carries counts, the average and a question name: never a comment, never a phone number.
 */
@Injectable()
export class QualitySummaryService {
  private readonly logger = new Logger(QualitySummaryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  async run(now: Date = new Date()): Promise<QualitySummaryResult> {
    const today = istDayKey(now);
    const result: QualitySummaryResult = { weekly: 0, monthly: 0 };
    if (weekStartKey(today) === today) {
      const from = addDays(today, -7);
      result.weekly = await this.tell('week', from, today, `week:${from}`, now);
    }
    if (today === monthStartKey(today)) {
      const from = monthStartKey(addDays(today, -1));
      result.monthly = await this.tell('month', from, today, `month:${from.slice(0, 7)}`, now);
    }
    return result;
  }

  private async tell(period: 'week' | 'month', from: string, toExclusive: string, subjectId: string, now: Date): Promise<number> {
    const rows = await this.prisma.callQualityScore.findMany({
      where: { createdAt: { gte: istStartOfDay(from), lt: istStartOfDay(toExclusive) }, sharedAt: { not: null, lte: now } },
      select: { staffId: true, score: true, criticalFails: true, answers: true, formVersion: true },
    });
    const people = await this.prisma.staff.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.staffId))] }, role: { in: RECIPIENT_ROLES }, status: 'active' },
      select: { id: true, role: true },
    });
    const roleOf = new Map(people.map((p) => [p.id, p.role]));
    const byPerson = new Map<string, { role: string; rows: typeof rows }>();
    for (const row of rows) {
      const role = roleOf.get(row.staffId);
      if (!role) continue;
      const entry = byPerson.get(row.staffId) ?? { role, rows: [] };
      entry.rows.push(row);
      byPerson.set(row.staffId, entry);
    }
    let told = 0;
    for (const [staffId, person] of byPerson) {
      try {
        const d = digestOf(person.rows);
        const kind = period === 'week' ? 'quality_weekly_summary' : 'quality_monthly_summary';
        await this.notifications.open(
          { recipientStaffId: staffId, kind, title: digestText(period, d), link: notificationLink(person.role, kind, {}), subjectType: SUMMARY_SUBJECT, subjectId, once: true },
          now,
        );
        told += 1;
      } catch (error) {
        this.logger.warn(`Quality ${period} summary for ${staffId} failed: ${(error as Error).message}`);
      }
    }
    return told;
  }
}
