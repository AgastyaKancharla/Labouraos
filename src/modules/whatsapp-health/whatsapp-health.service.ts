import { Inject, Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WHATSAPP_PROVIDER, type WhatsAppProvider } from '../../common/whatsapp/whatsapp.interface';
import type { MetaTemplateStatus } from '../../common/whatsapp/real-whatsapp.provider';
import { WHATSAPP_TEMPLATES } from '../message/whatsapp-templates';
import { NotificationSourcesService } from '../notification/notification-sources.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { problemKey, UNREACHABLE_FAILURES, WHATSAPP_PROBLEMS } from './whatsapp-problems';

const SWEEP_WINDOW_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 3 Dec 2026 (deep check item 34). Every 5 minutes (the notification sweep) the
 * WhatsApp failures of the last 15 minutes are checked for account-wide problems
 * (token, payment, template missing or paused, Meta limits, Meta not reachable).
 * Each new problem raises one whatsapp_problem flag for the CEO with what to do;
 * it is not raised again while that flag is open. health() answers the CEO's
 * "WhatsApp health" screen: Meta's review state of each template the software
 * sends, and the last 24 hours of sends and failures.
 */
@Injectable()
export class WhatsAppHealthService implements OnModuleInit {
  private readonly logger = new Logger(WhatsAppHealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly flags: ReviewFlagService,
    @Inject(WHATSAPP_PROVIDER) private readonly provider: WhatsAppProvider,
    @Optional() private readonly sources?: NotificationSourcesService,
  ) {}

  onModuleInit(): void {
    this.sources?.registerRequestSource('whatsapp health', (now) => this.sweep(now));
  }

  async sweep(now: Date = new Date()): Promise<number> {
    const since = new Date(now.getTime() - SWEEP_WINDOW_MS);
    const failed = await this.prisma.messageLog.findMany({
      where: { channel: 'whatsapp', status: 'failed', failedAt: { gte: since } },
      select: { template: true, errorCode: true },
      take: 1000,
    });
    const groups = new Map<string, { code: string; template: string; count: number }>();
    let noCode = 0;
    for (const row of failed) {
      const code = row.errorCode ?? '';
      if (!code) { noCode += 1; continue; }
      if (!WHATSAPP_PROBLEMS[code]) continue;
      const key = problemKey(code, row.template);
      const group = groups.get(key) ?? { code, template: row.template, count: 0 };
      group.count += 1;
      groups.set(key, group);
    }
    if (noCode >= UNREACHABLE_FAILURES) {
      const sent = await this.prisma.messageLog.count({ where: { channel: 'whatsapp', status: { in: ['sent', 'delivered', 'read'] }, sentAt: { gte: since } } });
      if (sent === 0) groups.set('unreachable', { code: 'unreachable', template: '', count: noCode });
    }
    let raised = 0;
    for (const [key, group] of groups) {
      const open = await this.prisma.reviewFlag.findFirst({ where: { kind: 'whatsapp_problem', subjectType: 'whatsapp', subjectId: key, status: 'open' }, select: { id: true } });
      if (open) continue;
      const problem = key === 'unreachable'
        ? { title: 'WhatsApp messages are not going out (Meta not reachable)', action: 'Check WhatsApp Manager and Render logs; if Meta is down, messages fall back to SMS where SMS is set up.' }
        : WHATSAPP_PROBLEMS[group.code]!;
      await this.flags.raise({
        kind: 'whatsapp_problem', subjectType: 'whatsapp', subjectId: key,
        details: { code: group.code, template: group.template || null, title: problem.title, action: problem.action, failuresInLast15Minutes: group.count },
      });
      this.logger.error(`WhatsApp problem ${key}: ${problem.title} (${group.count} failures in 15 minutes)`);
      raised += 1;
    }
    return raised;
  }

  async health(now: Date = new Date()) {
    const since = new Date(now.getTime() - DAY_MS);
    const mode = process.env.WHATSAPP_PROVIDER_MODE || 'mock';
    const [sent, failed, byCode, openProblems] = await Promise.all([
      this.prisma.messageLog.count({ where: { channel: 'whatsapp', status: { in: ['sent', 'delivered', 'read'] }, createdAt: { gte: since } } }),
      this.prisma.messageLog.count({ where: { channel: 'whatsapp', status: 'failed', createdAt: { gte: since } } }),
      this.prisma.messageLog.groupBy({ by: ['errorCode'], where: { channel: 'whatsapp', status: 'failed', createdAt: { gte: since } }, _count: { _all: true } }),
      this.prisma.reviewFlag.findMany({ where: { kind: 'whatsapp_problem', status: 'open' }, select: { id: true, code: true, details: true, createdAt: true }, orderBy: { createdAt: 'desc' } }),
    ]);

    let metaTemplates: MetaTemplateStatus[] | null = null;
    let metaError: string | null = null;
    const reader = this.provider as WhatsAppProvider & { templateStatuses?: () => Promise<MetaTemplateStatus[]> };
    if (mode !== 'mock' && typeof reader.templateStatuses === 'function') {
      try {
        metaTemplates = await reader.templateStatuses();
      } catch (error) {
        metaError = (error as Error).message;
      }
    }
    const atMeta = new Map((metaTemplates ?? []).map((row) => [row.name, row]));
    const templates = Object.values(WHATSAPP_TEMPLATES).map((def) => {
      const meta = atMeta.get(def.name);
      return {
        name: def.name,
        label: def.label,
        metaStatus: metaTemplates ? (meta?.status ?? 'NOT_SUBMITTED') : null,
        metaCategory: meta?.category ?? null,
        expectedCategory: (def as { category?: string }).category ?? 'UTILITY',
      };
    });
    return {
      mode,
      checkedAt: now.toISOString(),
      last24Hours: {
        sent,
        failed,
        failures: byCode
          .map((row: { errorCode: string | null; _count: { _all: number } }) => ({ code: row.errorCode ?? null, count: row._count._all, meaning: row.errorCode ? WHATSAPP_PROBLEMS[row.errorCode]?.title ?? null : null }))
          .sort((a: { count: number }, b: { count: number }) => b.count - a.count),
      },
      openProblems: openProblems.map((flag: { id: string; code: string; details: unknown; createdAt: Date }) => ({ id: flag.id, code: flag.code, createdAt: flag.createdAt.toISOString(), ...(flag.details as Record<string, unknown> | null ?? {}) })),
      metaError,
      templates,
      notApproved: templates.filter((row) => row.metaStatus && row.metaStatus !== 'APPROVED').map((row) => row.name),
    };
  }
}
