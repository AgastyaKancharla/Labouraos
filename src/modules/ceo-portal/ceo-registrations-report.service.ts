import { Injectable } from '@nestjs/common';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { PrismaService } from '../../common/prisma/prisma.service';
import { buildRegistrationsReport, RegistrationRow, RegistrationsReport } from './registrations-report';
import { firstPaymentPrices } from '../pricing/first-payment-price';

/** Read only. The CEO's "who registered, how, how long it took" report (a tab on Reports). */
@Injectable()
export class CeoRegistrationsReportService {
  constructor(private readonly prisma: PrismaService) {}

  async report(range: { from: Date; to: Date }, granularity: 'day' | 'week'): Promise<RegistrationsReport> {
    const seekers = await this.prisma.jobSeeker.findMany({
      where: { createdAt: { gte: range.from, lte: range.to }, anonymisedAt: null, ...NOT_BANNED_SEEKER },
      select: {
        id: true,
        createdAt: true,
        referredById: true,
        termsAcceptedAt: true,
        paymentReceivedAt: true,
        locality: true,
        registeredBy: { select: { role: true } },
        trades: { select: { trade: true, isPrimary: true }, orderBy: { isPrimary: 'desc' } },
        customerProfiles: { select: { id: true }, take: 1 },
      },
      take: 20000,
    });
    const ids = seekers.map((s) => s.id);
    if (!ids.length) return buildRegistrationsReport([], granularity);
    const [conversations, calls, links, payments] = await Promise.all([
      this.prisma.whatsAppConversation.findMany({ where: { subjectType: 'job_seeker', subjectId: { in: ids } }, select: { subjectId: true, createdAt: true } }),
      this.prisma.callRecord.findMany({ where: { subjectType: 'job_seeker', subjectId: { in: ids }, direction: 'inbound' }, select: { subjectId: true, startedAt: true, createdAt: true } }),
      this.prisma.publicLink.findMany({
        where: { subjectType: 'job_seeker', subjectId: { in: ids }, purpose: { in: ['registration', 'payment_only'] }, openedAt: { not: null } },
        select: { subjectId: true },
      }),
      this.prisma.payment.findMany({
        where: { jobSeekerId: { in: ids }, type: 'activation', expectedAmountPaise: { in: await firstPaymentPrices(this.prisma) }, status: { in: ['succeeded', 'completed'] } },
        select: { jobSeekerId: true, confirmedAt: true, paidAt: true, createdAt: true },
      }),
    ]);
    const earliest = <T extends { subjectId: string | null }>(list: T[], at: (t: T) => Date) => {
      const map = new Map<string, Date>();
      for (const item of list) {
        if (!item.subjectId) continue;
        const d = at(item);
        const cur = map.get(item.subjectId);
        if (!cur || d < cur) map.set(item.subjectId, d);
      }
      return map;
    };
    const wa = earliest(conversations, (c) => c.createdAt);
    const call = earliest(calls, (c) => c.startedAt ?? c.createdAt);
    const opened = new Set(links.map((l) => l.subjectId));
    const paid = new Map<string, Date>();
    for (const p of payments) {
      if (!p.jobSeekerId) continue;
      const d = p.confirmedAt ?? p.paidAt ?? p.createdAt;
      const cur = paid.get(p.jobSeekerId);
      if (!cur || d < cur) paid.set(p.jobSeekerId, d);
    }
    const rows: RegistrationRow[] = seekers.map((s) => {
      const w = wa.get(s.id);
      const c = call.get(s.id);
      let firstContactAt = s.createdAt;
      let firstContactKind: RegistrationRow['firstContactKind'] = 'registration';
      if (w && w < firstContactAt) { firstContactAt = w; firstContactKind = 'whatsapp'; }
      if (c && c < firstContactAt) { firstContactAt = c; firstContactKind = 'call'; }
      return {
        createdAt: s.createdAt,
        firstContactAt,
        firstContactKind,
        referred: Boolean(s.referredById),
        registrarRole: s.registeredBy?.role ?? null,
        hasAppProfile: s.customerProfiles.length > 0,
        linkOpened: opened.has(s.id),
        consentAt: s.termsAcceptedAt,
        paid99At: paid.get(s.id) ?? null,
        trade: s.trades[0]?.trade ?? null,
        area: s.locality,
      };
    });
    return buildRegistrationsReport(rows, granularity);
  }
}
