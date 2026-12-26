import { PrismaClient } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { chatFollowsCall } from './chat-follows-call';

/** Owner, 25 Dec 2026: the agent who talks to a person keeps that person's WhatsApp chat (first speaker keeps). */
describe('Chat follows the call', () => {
  const client = new PrismaClient();
  const prisma = client as unknown as PrismaService;
  const stamp = String(Date.now()).slice(-7);
  let n = 0;
  const staffIds: string[] = [];
  const chatIds: string[] = [];
  const now = new Date();

  async function staff(role: string, isOwnerAccount = false, status = 'active') {
    n += 1;
    const s = await client.staff.create({
      data: { code: `CF-${stamp}-${n}`, name: `Follow ${n}`, email: `cf-${stamp}-${n}@laboura.local`, passwordHash: 'x', role, status, isOwnerAccount },
    });
    staffIds.push(s.id);
    return s.id;
  }
  async function chat(phoneTail: string, holder: string | null, reason: string | null, status = 'open') {
    const c = await client.whatsAppConversation.create({
      data: { phone: `+9179${stamp.slice(-6)}${phoneTail}`, status, assignedStaffId: holder, assignedAt: holder ? new Date(now.getTime() - 3_600_000) : null, assignmentReason: reason, openedAt: new Date(now.getTime() - 7_200_000) },
    });
    chatIds.push(c.id);
    return c;
  }
  const digits = (c: { phone: string }) => c.phone.slice(-10);
  const read = (id: string) => client.whatsAppConversation.findUniqueOrThrow({ where: { id } });

  afterAll(async () => {
    await client.whatsAppMessage.deleteMany({ where: { conversationId: { in: chatIds } } });
    await client.whatsAppConversation.deleteMany({ where: { id: { in: chatIds } } });
    await client.staff.deleteMany({ where: { id: { in: staffIds } } });
    await client.$disconnect();
  });

  it('a chat held by the owner account moves to the agent who answered, and stays his', async () => {
    const owner = await staff('call_agent', true);
    const agent = await staff('call_agent');
    const c = await chat('01', owner, 'manual');
    const r = await chatFollowsCall(prisma, { staffId: agent, phones: [`+91 ${digits(c)}`] }, now);
    expect(r?.movedFrom).toBe(owner);
    const after = await read(c.id);
    expect(after.assignedStaffId).toBe(agent);
    expect(after.assignmentReason).toBe('own_agent');
  });

  it('an unassigned chat or one the software gave out by turn moves to the agent; the first speaker keeps it', async () => {
    const a = await staff('call_agent');
    const b = await staff('call_agent');
    const waiting = await chat('02', null, null);
    const turn = await chat('03', b, 'fair_share');
    await chatFollowsCall(prisma, { staffId: a, phones: [digits(waiting)] }, now);
    await chatFollowsCall(prisma, { staffId: a, phones: [digits(turn)] }, now);
    expect((await read(waiting.id)).assignedStaffId).toBe(a);
    expect((await read(turn.id)).assignedStaffId).toBe(a);
    // b calls the same person afterwards: a spoke first, a keeps.
    expect(await chatFollowsCall(prisma, { staffId: b, phones: [digits(turn)] }, now)).toBeNull();
    expect((await read(turn.id)).assignedStaffId).toBe(a);
  });

  it('does not take a chat from an agent who already replied, took it, or whom a Team Lead chose', async () => {
    const holder = await staff('call_agent');
    const caller = await staff('call_agent');
    const replied = await chat('04', holder, 'fair_share');
    await client.whatsAppMessage.create({ data: { conversationId: replied.id, direction: 'out', kind: 'text', body: 'hello', sentByStaffId: holder, providerMessageId: `cf-${stamp}-r`, status: 'sent' } });
    const taken = await chat('05', holder, 'taken');
    const chosen = await chat('06', holder, 'manual');
    for (const c of [replied, taken, chosen]) expect(await chatFollowsCall(prisma, { staffId: caller, phones: [digits(c)] }, now)).toBeNull();
    for (const c of [replied, taken, chosen]) expect((await read(c.id)).assignedStaffId).toBe(holder);
  });

  it('a chat the agent already holds becomes his own; closed chats, owner accounts and non-agents are left alone', async () => {
    const agent = await staff('call_agent');
    const owner = await staff('call_agent', true);
    const manager = await staff('manager');
    const mine = await chat('07', agent, 'fair_share');
    await chatFollowsCall(prisma, { staffId: agent, phones: [digits(mine)] }, now);
    expect((await read(mine.id)).assignmentReason).toBe('own_agent');

    const closed = await chat('08', null, null, 'closed');
    expect(await chatFollowsCall(prisma, { staffId: agent, phones: [digits(closed)] }, now)).toBeNull();
    expect((await read(closed.id)).assignedStaffId).toBeNull();

    const open = await chat('09', null, null);
    expect(await chatFollowsCall(prisma, { staffId: owner, phones: [digits(open)] }, now)).toBeNull();
    expect(await chatFollowsCall(prisma, { staffId: manager, phones: [digits(open)] }, now)).toBeNull();
    expect(await chatFollowsCall(prisma, { staffId: null, phones: [digits(open)] }, now)).toBeNull();
    expect((await read(open.id)).assignedStaffId).toBeNull();
  });

  it('finds the chat by the record when the number differs, and returns null when there is no chat', async () => {
    const agent = await staff('call_agent');
    expect(await chatFollowsCall(prisma, { staffId: agent, phones: ['9000000000'] }, now)).toBeNull();
    const c = await chat('10', null, null);
    await client.whatsAppConversation.update({ where: { id: c.id }, data: { subjectType: 'business', subjectId: `biz-${stamp}` } });
    const r = await chatFollowsCall(prisma, { staffId: agent, phones: ['9000000001'], subject: { type: 'business', id: `biz-${stamp}` } }, now);
    expect(r?.conversationId).toBe(c.id);
  });
});
