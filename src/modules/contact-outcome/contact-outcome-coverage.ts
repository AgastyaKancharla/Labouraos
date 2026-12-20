import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * How complete one agent's records are between `from` (inclusive) and `to` (exclusive): answered calls, chat rounds he
 * replied to, and how many of them carry an outcome. The scorecard (S9) reads this; it has no target and no pass or fail.
 */
export async function outcomeCoverage(
  prisma: PrismaService,
  staffId: string,
  from: Date,
  to: Date,
): Promise<{ answeredCalls: number; chatRounds: number; withOutcome: number }> {
  const range = { gte: from, lt: to };
  const calls = await prisma.callRecord.findMany({ where: { staffId, answered: true, createdAt: range }, select: { id: true, agentOutcome: true } });
  const callRows = calls.length
    ? await prisma.contactOutcome.findMany({ where: { callRecordId: { in: calls.map((c) => c.id) } }, select: { callRecordId: true } })
    : [];
  const withRow = new Set(callRows.map((r) => r.callRecordId));
  const callsWith = calls.filter((c) => c.agentOutcome !== null || withRow.has(c.id)).length;
  const replied = await prisma.whatsAppMessage.findMany({
    where: { direction: 'out', sentByStaffId: staffId, createdAt: range },
    distinct: ['conversationId'],
    select: { conversationId: true },
  });
  const chatIds = replied.map((m) => m.conversationId);
  const chatsWith = chatIds.length
    ? (await prisma.contactOutcome.findMany({ where: { staffId, channel: 'whatsapp', conversationId: { in: chatIds } }, distinct: ['conversationId'], select: { conversationId: true } })).length
    : 0;
  return { answeredCalls: calls.length, chatRounds: chatIds.length, withOutcome: callsWith + chatsWith };
}
