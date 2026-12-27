import type { PricingPolicy } from '@prisma/client';
import type { PrismaService } from '../../../common/prisma/prisma.service';
import { MISSED_CALL_TEMPLATES } from '../../message/missed-call-message.service';
import { qualitySettingsFrom } from '../../screens-team-lead/quality';
import { NOT_OWNER_ACCOUNT } from '../../staff/owner-account';
import { averageScore, failedByCode } from './quality.rules';

/** The days of failed messages the WhatsApp tile looks at. */
export const MESSAGE_HEALTH_DAYS = 7;
const CONSENT_LINK_TEMPLATE = 'consent_link';

/** `from` / `to` are instants, `to` exclusive, for the call checks. Flags and message health are "right now". */
export async function qualitySummary(prisma: PrismaService, policy: PricingPolicy, range: { from: Date; to: Date }, now: Date) {
  const inRange = { gte: range.from, lt: range.to };
  const recent = { gte: new Date(now.getTime() - MESSAGE_HEALTH_DAYS * 24 * 3600 * 1000) };
  const answeredWhere = { answered: true, createdAt: inRange };
  const [answered, recorded, scores, agents, flags, failed, stopped, upload] = await Promise.all([
    prisma.callRecord.count({ where: answeredWhere }),
    prisma.callRecord.count({ where: { ...answeredWhere, recordingStoragePath: { not: null } } }),
    prisma.callQualityScore.findMany({ where: { createdAt: inRange }, select: { callRecordId: true, score: true, criticalFails: true } }),
    prisma.staff.count({ where: { role: 'call_agent', status: 'active', ...NOT_OWNER_ACCOUNT } }),
    prisma.reviewFlag.groupBy({ by: ['kind'], where: { status: 'open' }, _count: { _all: true } }),
    prisma.messageLog.findMany({ where: { channel: 'whatsapp', status: 'failed', createdAt: recent }, select: { errorCode: true, template: true } }),
    prisma.messageLog.count({ where: { channel: 'whatsapp', status: 'blocked', createdAt: recent } }),
    prisma.bankStatementUpload.findFirst({ orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
  ]);
  const perAgent = qualitySettingsFrom(policy).targets.team_lead.perPerson;
  const metaLimit = failed.filter((m) => m.errorCode === '131048');
  return {
    calls: {
      answered,
      withRecording: recorded,
      checked: new Set(scores.map((s) => s.callRecordId)).size,
      target: perAgent * agents,
      targetPerAgent: perAgent,
      agents,
      averageScore: averageScore(scores),
      criticalFails: scores.filter((s) => s.criticalFails.length > 0).length,
    },
    flags: {
      count: flags.reduce((s, f) => s + f._count._all, 0),
      byKind: flags.map((f) => ({ kind: f.kind, count: f._count._all })).sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind)),
    },
    messages: {
      days: MESSAGE_HEALTH_DAYS,
      failed: failed.length,
      byCode: failedByCode(failed),
      missedCallAmongMetaLimit: metaLimit.filter((m) => (MISSED_CALL_TEMPLATES as readonly string[]).includes(m.template)).length,
      consentLinksAmongMetaLimit: metaLimit.filter((m) => m.template === CONSENT_LINK_TEMPLATE).length,
      notApprovedTemplates: [...new Set(failed.filter((m) => m.errorCode === '132001').map((m) => m.template))].sort(),
      stoppedBySwitch: stopped,
    },
    bankStatementUploadedAt: upload?.createdAt.toISOString() ?? null,
  };
}
