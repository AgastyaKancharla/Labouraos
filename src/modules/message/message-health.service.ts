import { Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MessageClock } from './message-clock';
import { missedCallMessageOn } from './missed-call-message-switch';

const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** Plain-language line for a Meta error code; unknown codes get a generic line. */
export function failureLineOf(code: string | null): string | null {
  if (!code) return null;
  if (code === '131048') return 'Meta has restricted sending from our number; check quality in WhatsApp Manager.';
  if (code === '131042') return 'Meta refused messages because of the payment method or balance; fix it in Meta Business.';
  if (code === '132001') return 'A template is not approved at Meta; check its status in WhatsApp Manager.';
  if (code === '132015' || code === '132016') return 'Meta paused or disabled a template; check it in WhatsApp Manager.';
  if (code === '131026') return 'These numbers cannot receive WhatsApp.';
  return 'Meta refused these messages; check the code in WhatsApp Manager.';
}

export interface MessageHealth {
  /** Start of today (IST) as an instant. */
  since: string;
  /** WhatsApp messages sent today that Meta took (sent, delivered or read). */
  sent: number;
  /** WhatsApp messages Meta refused or later failed today. */
  failed: number;
  topFailureCode: string | null;
  topFailureLine: string | null;
  lastFailureAt: string | null;
  /** MISSED_CALL_MESSAGE: false when the automatic missed-call message is switched off. */
  missedCallMessageOn: boolean;
}

/** "WhatsApp message health" tile for the CEO, Manager and Team Lead: counts only, no numbers, no rupees. */
@Injectable()
export class MessageHealthService {
  private readonly clock: MessageClock;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() clock?: MessageClock,
  ) {
    this.clock = clock ?? new MessageClock();
  }

  async today(): Promise<MessageHealth> {
    const now = this.clock.now();
    const shifted = now.getTime() + IST_OFFSET_MS;
    const since = new Date(Math.floor(shifted / DAY_MS) * DAY_MS - IST_OFFSET_MS);
    const [sent, failed, byCode, last] = await Promise.all([
      this.prisma.messageLog.count({ where: { channel: 'whatsapp', createdAt: { gte: since }, status: { in: ['sent', 'delivered', 'read'] } } }),
      this.prisma.messageLog.count({ where: { channel: 'whatsapp', createdAt: { gte: since }, status: 'failed' } }),
      this.prisma.messageLog.groupBy({
        by: ['errorCode'],
        where: { channel: 'whatsapp', createdAt: { gte: since }, status: 'failed', errorCode: { not: null } },
        _count: { _all: true },
        orderBy: { _count: { errorCode: 'desc' } },
        take: 1,
      }),
      this.prisma.messageLog.findFirst({
        where: { channel: 'whatsapp', createdAt: { gte: since }, status: 'failed' },
        orderBy: { updatedAt: 'desc' },
        select: { failedAt: true, updatedAt: true },
      }),
    ]);
    const topFailureCode = byCode[0]?.errorCode ?? null;
    return {
      since: since.toISOString(),
      sent,
      failed,
      topFailureCode,
      topFailureLine: failureLineOf(topFailureCode),
      lastFailureAt: last ? (last.failedAt ?? last.updatedAt).toISOString() : null,
      missedCallMessageOn: missedCallMessageOn(),
    };
  }
}
