import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { encryptDialledNumber } from './dialled-number';
import { WhatsAppInboxService } from './whatsapp-inbox.service';

jest.setTimeout(180000);

/**
 * Owner, 25 Dec 2026: a chat must follow the agent who spoke to the person even when the call was saved in a way the
 * "answered" moment missed (the record was already answered when it was made). The few-minutes sweep is the safety net.
 */
describe('Chats follow answered calls (sweep safety net)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let inbox: WhatsAppInboxService;
  const stamp = String(Date.now()).slice(-7);
  const staffIds: string[] = [];
  const chatIds: string[] = [];
  const callIds: string[] = [];
  let n = 0;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    inbox = app.get(WhatsAppInboxService);
  });

  afterAll(async () => {
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: chatIds } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: chatIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: callIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  async function staff(isOwnerAccount = false) {
    n += 1;
    const s = await prisma.staff.create({
      data: { code: `SW-${stamp}-${n}`, name: `Sweep ${n}`, email: `sw-${stamp}-${n}@laboura.local`, passwordHash: 'x', role: 'call_agent', status: 'active', isOwnerAccount },
    });
    staffIds.push(s.id);
    return s.id;
  }
  async function chatHeldBy(holder: string, tail: string) {
    const phone = `+9178${stamp.slice(-6)}${tail}`;
    const c = await prisma.whatsAppConversation.create({
      data: { phone, status: 'open', assignedStaffId: holder, assignedAt: new Date(Date.now() - 3_600_000), assignmentReason: 'manual', openedAt: new Date(Date.now() - 7_200_000) },
    });
    chatIds.push(c.id);
    return c;
  }
  async function answeredCall(staffId: string, phone: string | null, extra: { subjectType?: string; subjectId?: string } = {}) {
    n += 1;
    const c = await prisma.callRecord.create({
      data: {
        code: `CR-SW-${stamp}-${n}`, provider: 'mock_telephony', providerCallId: `sw_${stamp}_${n}`, direction: 'outbound', staffId,
        providerStatus: 'completed', answered: true, startedAt: new Date(), answeredAt: new Date(), endedAt: new Date(), durationSec: 30,
        dialledPhoneEncrypted: phone ? encryptDialledNumber(phone) : null,
        dialledPhoneLast4: phone ? phone.slice(-4) : null,
        subjectType: extra.subjectType ?? null, subjectId: extra.subjectId ?? null,
      },
    });
    callIds.push(c.id);
    return c;
  }

  it('moves a chat held by the owner account to the agent who spoke on an already-answered call, found by the dialled number', async () => {
    const owner = await staff(true);
    const agent = await staff();
    const chat = await chatHeldBy(owner, '11');
    await answeredCall(agent, chat.phone);
    const result = await inbox.sweepChatsFollowingCalls(new Date());
    expect(result.moved).toBeGreaterThanOrEqual(1);
    const after = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: chat.id } });
    expect(after.assignedStaffId).toBe(agent);
    expect(after.assignmentReason).toBe('own_agent');
  });

  it('is safe to run again: the first speaker keeps the chat and a second sweep changes nothing', async () => {
    const owner = await staff(true);
    const first = await staff();
    const second = await staff();
    const chat = await chatHeldBy(owner, '12');
    await answeredCall(first, chat.phone);
    await new Promise((r) => setTimeout(r, 20));
    await answeredCall(second, chat.phone);
    await inbox.sweepChatsFollowingCalls(new Date());
    await inbox.sweepChatsFollowingCalls(new Date());
    const after = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: chat.id } });
    expect(after.assignedStaffId).toBe(first);
  });

  it('finds the chat by the record when the call was placed from a record, and leaves a missed call alone', async () => {
    const owner = await staff(true);
    const agent = await staff();
    const chat = await chatHeldBy(owner, '13');
    await prisma.whatsAppConversation.update({ where: { id: chat.id }, data: { subjectType: 'business', subjectId: `biz-sw-${stamp}` } });
    const missed = await answeredCall(agent, null, { subjectType: 'business', subjectId: `biz-sw-${stamp}` });
    await prisma.callRecord.update({ where: { id: missed.id }, data: { answered: false, providerStatus: 'no-answer' } });
    await inbox.sweepChatsFollowingCalls(new Date());
    expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: chat.id } })).assignedStaffId).toBe(owner);
    await answeredCall(agent, null, { subjectType: 'business', subjectId: `biz-sw-${stamp}` });
    await inbox.sweepChatsFollowingCalls(new Date());
    expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: chat.id } })).assignedStaffId).toBe(agent);
  });
});
