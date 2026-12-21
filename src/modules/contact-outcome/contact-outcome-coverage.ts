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
  // A chat counts as done when it has a history row OR carries an outcome on the conversation itself (older chats, the legacy close).
  let chatsWith = 0;
  if (chatIds.length) {
    const rows = await prisma.contactOutcome.findMany({ where: { staffId, channel: 'whatsapp', conversationId: { in: chatIds } }, select: { conversationId: true } });
    const done = new Set(rows.map((r) => r.conversationId));
    const closed = await prisma.whatsAppConversation.findMany({ where: { id: { in: chatIds }, outcome: { not: null } }, select: { id: true } });
    for (const c of closed) done.add(c.id);
    chatsWith = done.size;
  }
  return { answeredCalls: calls.length, chatRounds: chatIds.length, withOutcome: callsWith + chatsWith };
}
