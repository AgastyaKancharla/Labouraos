import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { isOfficeOpen } from '../../common/office-hours';
import { mobileLookupValues, normaliseIndianMobile, phoneLast4 } from '../../common/phone/indian-mobile';
import { MessageClock } from './message-clock';
import { MessagingService } from './messaging.service';
import { missedCallMessageOn } from './missed-call-message-switch';

export const MISSED_CALL_TEMPLATES = ['missed_call_thanks', 'missed_call_closed'] as const;
export type MissedCallTemplate = (typeof MISSED_CALL_TEMPLATES)[number];

/** The same number is sent this message at most once in this time. */
export const MISSED_CALL_MESSAGE_GAP_MS = 12 * 60 * 60 * 1000;

/** What the related record of the message log is, so the agent's history can find it. */
export const MISSED_CALL_RELATED_TYPE = 'callback_task';

export type MissedCallMessageResult = 'sent' | 'skipped_recent' | 'skipped_blocked' | 'skipped_no_number' | 'skipped_off' | 'failed';

/**
 * The WhatsApp message to someone whose call to our number was missed (owner
 * decision, 16 Dec 2026): sent right away, also at night, as a reply to his own
 * call. In office hours it says "we will call you back"; when closed it says we
 * are closed and will call when we open (templates missed_call_thanks and
 * missed_call_closed). Asking the person to reply here with their name and
 * "job or staff" starts the WhatsApp details bot.
 *
 * Rules: not to a number with a wrong-number / do-not-call block on any record;
 * never twice to the same number within 12 hours (CallbackTask.missedCallMessageAt); only on
 * the FIRST creation of the callback task (the caller checks isDuplicate, and a second call
 * for the same task finds its own mark); a failure (for instance a template
 * Meta has not approved yet) is logged and never thrown, so the missed call is
 * saved exactly as before.
 */
@Injectable()
export class MissedCallMessageService {
  private readonly logger = new Logger(MissedCallMessageService.name);
  private readonly clock: MessageClock;

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
    @Optional() clock?: MessageClock,
  ) {
    this.clock = clock ?? new MessageClock();
  }

  /** Never throws. `callbackTaskId` is the task the missed call just created. */
  async onMissedCall(callbackTaskId: string): Promise<MissedCallMessageResult> {
    try {
      return await this.send(callbackTaskId);
    } catch (error) {
      this.logger.error(`Missed-call WhatsApp message failed for task ${callbackTaskId}: ${error instanceof Error ? error.message : 'unknown error'}`);
      return 'failed';
    }
  }

  private async send(callbackTaskId: string): Promise<MissedCallMessageResult> {
    // MISSED_CALL_MESSAGE=off: nothing is sent and nothing is claimed; the missed call is already saved by the caller.
    if (!missedCallMessageOn()) return 'skipped_off';
    const task = await this.prisma.callbackTask.findUnique({ where: { id: callbackTaskId }, select: { id: true, phone: true, jobSeekerId: true } });
    const phone = normaliseIndianMobile(task?.phone ?? null);
    if (!task || !phone) return 'skipped_no_number';
    const now = this.clock.now();

    if (await this.blockedOnNumber(phone)) return 'skipped_blocked';

    // Never twice to the same number within 12 hours: any missed call of this number (this one too, so a repeat is a no-op)
    // that already had the message. The window is claimed under a per-number lock before sending, so two missed calls
    // arriving together never both send. A failed or blocked attempt gives the claim back and so does not count.
    const claimed = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`missed-call-message:${phone}`}))`;
      const recent = await tx.callbackTask.count({
        where: {
          phone: { in: mobileLookupValues(phone) },
          missedCallMessageAt: { gt: new Date(now.getTime() - MISSED_CALL_MESSAGE_GAP_MS) },
        },
      });
      if (recent > 0) return false;
      await tx.callbackTask.update({ where: { id: task.id }, data: { missedCallMessageAt: now } });
      return true;
    });
    if (!claimed) return 'skipped_recent';

    const template: MissedCallTemplate = isOfficeOpen(now) ? 'missed_call_thanks' : 'missed_call_closed';
    let row: { status: string };
    try {
      row = await this.messaging.send({
        channel: 'whatsapp',
        template,
        subjectType: task.jobSeekerId ? 'job_seeker' : MISSED_CALL_RELATED_TYPE,
        subjectId: task.jobSeekerId ?? task.id,
        relatedType: MISSED_CALL_RELATED_TYPE,
        relatedId: task.id,
        recipientPhone: phone,
        variables: {},
        // Not the "we tried to call you" notice of the hit rule.
        contactAttempt: false,
      });
    } catch (error) {
      await this.releaseClaim(task.id, now);
      throw error;
    }
    if (row.status === 'failed') {
      await this.releaseClaim(task.id, now);
      this.logger.warn(`Missed-call WhatsApp message (${template}) to ******${phoneLast4(phone)} was not taken by WhatsApp`);
      return 'failed';
    }
    if (row.status === 'blocked') {
      await this.releaseClaim(task.id, now);
      return 'skipped_blocked';
    }
    return 'sent';
  }

  /** Gives back this task's claim on the 12-hour window (only the claim made at `at`). */
  private async releaseClaim(taskId: string, at: Date) {
    await this.prisma.callbackTask.updateMany({ where: { id: taskId, missedCallMessageAt: at }, data: { missedCallMessageAt: null } });
  }

  /** A live wrong number / do not call on any record that has this number. */
  private async blockedOnNumber(phone: string): Promise<boolean> {
    const values = mobileLookupValues(phone);
    if (values.length === 0) return false;
    const [seekers, businesses, partners] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { OR: [{ phone: { in: values } }, { whatsappPhone: { in: values } }] }, select: { id: true } }),
      this.prisma.business.findMany({ where: { OR: [{ phone: { in: values } }, { contactWhatsAppPhone: { in: values } }] }, select: { id: true } }),
      this.prisma.referral.findMany({ where: { OR: [{ phone: { in: values } }, { whatsappPhone: { in: values } }] }, select: { id: true } }),
    ]);
    const subjects = [
      ...seekers.map((r) => ({ type: 'job_seeker', id: r.id })),
      ...businesses.map((r) => ({ type: 'business', id: r.id })),
      ...partners.map((r) => ({ type: 'referral', id: r.id })),
    ];
    for (const s of subjects) {
      if ((await this.messaging.contactBlocksFor(s.type, s.id)).size > 0) return true;
    }
    return false;
  }
}
