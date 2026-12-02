import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MessagingService } from '../message/messaging.service';
import { inQuietHours } from '../message/quiet-hours';
import { NotificationSourcesService } from '../notification/notification-sources.service';

const HOUR_MS = 60 * 60 * 1000;
/** Remind when the interview is at most this far away… */
export const REMINDER_WINDOW_MS = 20 * HOUR_MS;
/** …and at least this far, so the person still has time to say he cannot come. */
export const REMINDER_LEAD_MS = 2 * HOUR_MS;
/** No reminder for an interview fixed only a few hours ago: the booking message is fresh. */
export const REMINDER_MIN_AGE_MS = 6 * HOUR_MS;

/**
 * 3 Dec 2026 (pending list item 18; templates interview_reminder and
 * interview_reminder_owner, submitted to Meta on 3 Dec). One reminder each to
 * the job seeker and the owner (the branch contact for a branch vacancy) for a
 * confirmed interview: sent by the 5-minute sweep, 9 AM to 9 PM only, between
 * 20 and 2 hours before the start (so a 10 AM interview is reminded the evening
 * before). Never for an interview booked less than 6 hours earlier.
 */
@Injectable()
export class InterviewRemindersService implements OnModuleInit {
  private readonly logger = new Logger(InterviewRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
    @Optional() private readonly sources?: NotificationSourcesService,
  ) {}

  onModuleInit(): void {
    this.sources?.registerRequestSource('interview reminders', (now) => this.sendDue(now));
  }

  async sendDue(now: Date = new Date()): Promise<number> {
    if (inQuietHours(now)) return 0;
    const rows = await this.prisma.interview.findMany({
      where: {
        status: 'confirmed',
        slotStartsAt: { gt: new Date(now.getTime() + REMINDER_LEAD_MS), lte: new Date(now.getTime() + REMINDER_WINDOW_MS) },
        businessDetailsSentAt: { not: null, lte: new Date(now.getTime() - REMINDER_MIN_AGE_MS) },
      },
      select: {
        id: true, slotStartsAt: true, jobSeekerId: true, businessId: true,
        jobSeeker: { select: { name: true } }, business: { select: { name: true } }, vacancy: { select: { branchId: true } },
      },
      take: 200,
    });
    let sent = 0;
    for (const row of rows) {
      try {
        const interviewTime = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(row.slotStartsAt);
        const businessName = row.business?.name ?? '';
        if (!(await this.alreadySent(row.id, 'interview_reminder'))) {
          await this.messaging.sendPreferWhatsApp({
            template: 'interview_reminder', subjectType: 'job_seeker', subjectId: row.jobSeekerId, relatedType: 'interview', relatedId: row.id, contactAttempt: false,
            variables: { firstName: row.jobSeeker?.name?.trim().split(/\s+/)[0] ?? '', businessName, interviewTime },
          });
          sent += 1;
        }
        if (!(await this.alreadySent(row.id, 'interview_reminder_owner'))) {
          const branch = row.vacancy?.branchId
            ? await this.prisma.businessBranch.findUnique({ where: { id: row.vacancy.branchId }, select: { contactPersonPhone: true } })
            : null;
          await this.messaging.sendPreferWhatsApp({
            template: 'interview_reminder_owner', subjectType: 'business', subjectId: row.businessId, relatedType: 'interview', relatedId: row.id,
            ...(branch?.contactPersonPhone ? { recipientPhone: branch.contactPersonPhone } : {}),
            variables: { candidateFirstName: row.jobSeeker?.name?.trim().split(/\s+/)[0] ?? '', businessName, interviewTime },
          });
          sent += 1;
        }
      } catch (error) {
        this.logger.warn(`Interview reminder for ${row.id} not sent: ${(error as Error).message}`);
      }
    }
    return sent;
  }

  /** Any earlier try counts (a failed one too): the sweep never sends the same reminder twice. */
  private async alreadySent(interviewId: string, template: string): Promise<boolean> {
    const row = await this.prisma.messageLog.findFirst({ where: { template, relatedType: 'interview', relatedId: interviewId }, select: { id: true } });
    return Boolean(row);
  }
}
