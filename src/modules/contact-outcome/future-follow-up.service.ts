import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MessagingService } from '../message/messaging.service';
import { inQuietHours } from '../message/quiet-hours';
import { normaliseIndianMobile } from '../../common/phone/indian-mobile';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const FUTURE_TEMPLATE = 'future_follow_up';

export function monthName(month: string): string {
  return MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? month;
}

function firstName(name: string | null | undefined): string {
  const first = String(name ?? '').trim().split(/\s+/)[0];
  return first || 'there';
}

/**
 * "Future" (owner, 21 Dec 2026): on the 1st of the month the agent picked, the person gets ONE automatic WhatsApp
 * (`future_follow_up`, needs Meta approval) in the morning, and is also in the agent's call list that day (a callback task).
 * 9 AM to 9 PM IST only; a person with a wrong-number or do-not-call block, a job seeker under 18 and a number we cannot
 * read are skipped (and the reason is kept on the row); a template Meta has not approved is skipped and logged. Never throws.
 * Runs on the 2-minute WhatsApp sweep (`WhatsAppInboxJob`).
 */
@Injectable()
export class FutureFollowUpService {
  private readonly logger = new Logger(FutureFollowUpService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
  ) {}

  async sweep(now: Date): Promise<{ quietHours?: true; sent: number; skipped: number }> {
    if (inQuietHours(now)) return { quietHours: true, sent: 0, skipped: 0 };
    const due = await this.prisma.contactOutcome.findMany({
      where: { outcome: 'future', futureMessageAt: null, followUpAt: { lte: now }, followUpMonth: { not: null } },
      orderBy: { followUpAt: 'asc' },
      take: 200,
    });
    let sent = 0;
    let skipped = 0;
    for (const row of due) {
      try {
        const status = await this.sendOne(row.id, now);
        if (status === 'sent') sent += 1;
        else skipped += 1;
      } catch (error) {
        skipped += 1;
        this.logger.warn(`future_follow_up for outcome ${row.id} failed: ${(error as Error).message}`);
        await this.prisma.contactOutcome.updateMany({ where: { id: row.id, futureMessageAt: null }, data: { futureMessageAt: now, futureMessageStatus: 'failed' } });
      }
    }
    return { sent, skipped };
  }

  private async sendOne(id: string, now: Date): Promise<string> {
    // Claim it first: only the run that moves futureMessageAt off null sends (a repeat is a no-op).
    const claimed = await this.prisma.contactOutcome.updateMany({ where: { id, futureMessageAt: null }, data: { futureMessageAt: now, futureMessageStatus: 'sending' } });
    if (claimed.count !== 1) return 'already';
    const row = await this.prisma.contactOutcome.findUniqueOrThrow({ where: { id } });
    const finish = async (status: string) => {
      await this.prisma.contactOutcome.update({ where: { id }, data: { futureMessageStatus: status } });
      return status;
    };
    // The person: name and number from the chat or the record.
    let phone: string | null = null;
    let name: string | null = null;
    let subjectType = row.subjectType;
    let subjectId = row.subjectId;
    if (row.conversationId) {
      const chat = await this.prisma.whatsAppConversation.findUnique({ where: { id: row.conversationId }, select: { phone: true, profileName: true, subjectType: true, subjectId: true } });
      phone = chat?.phone ?? null;
      name = chat?.profileName ?? null;
      subjectType = subjectType ?? chat?.subjectType ?? null;
      subjectId = subjectId ?? chat?.subjectId ?? null;
    }
    if (subjectType && subjectId) {
      const rec = subjectType === 'job_seeker'
        ? await this.prisma.jobSeeker.findUnique({ where: { id: subjectId }, select: { name: true, phone: true, whatsappPhone: true, anonymisedAt: true } })
        : subjectType === 'business'
          ? await this.prisma.business.findUnique({ where: { id: subjectId }, select: { name: true, phone: true, contactWhatsAppPhone: true, anonymisedAt: true } }).then((b) => (b ? { name: b.name, phone: b.phone, whatsappPhone: b.contactWhatsAppPhone, anonymisedAt: b.anonymisedAt } : null))
          : await this.prisma.referral.findUnique({ where: { id: subjectId }, select: { name: true, phone: true, whatsappPhone: true, anonymisedAt: true } });
      if (rec?.anonymisedAt) return finish('skipped_no_number');
      if (rec) {
        name = rec.name ?? name;
        phone = phone ?? rec.whatsappPhone ?? rec.phone;
      }
    }
    const number = normaliseIndianMobile(phone ?? '');
    if (!number) return finish('skipped_no_number');
    if (subjectType === 'job_seeker' && subjectId && (await this.isUnder18(subjectId, now))) return finish('skipped_under_18');
    const sType = subjectType && subjectId ? subjectType : 'whatsapp_conversation';
    const sId = subjectType && subjectId ? subjectId : (row.conversationId ?? row.id);
    if (await this.messaging.messagingBlocked(sType, sId, FUTURE_TEMPLATE)) return finish('skipped_blocked');
    // A number that is on a blocked record also stops it, whoever the chat is linked to.
    const sent = await this.messaging.send({
      channel: 'whatsapp',
      template: FUTURE_TEMPLATE,
      subjectType: sType,
      subjectId: sId,
      recipientPhone: number,
      variables: { firstName: firstName(name), month: monthName(row.followUpMonth!) },
      contactAttempt: false,
    });
    if (sent.status === 'sent') return finish('sent');
    this.logger.warn(`future_follow_up skipped for outcome ${id}: the message was not sent (template not approved or WhatsApp not configured)`);
    return finish('skipped_not_approved');
  }

  private async isUnder18(jobSeekerId: string, now: Date): Promise<boolean> {
    const stop = await this.prisma.identityVerification.findFirst({
      where: { jobSeekerId, method: 'aadhaar_qr', vendor: 'uidai_secure_qr', isAdult: false, under18LiftedAt: null },
      select: { id: true },
    });
    if (stop) return true;
    const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: jobSeekerId }, select: { dateOfBirth: true } });
    if (!seeker?.dateOfBirth) return false;
    const cutoff = new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate()));
    return seeker.dateOfBirth > cutoff;
  }
}
