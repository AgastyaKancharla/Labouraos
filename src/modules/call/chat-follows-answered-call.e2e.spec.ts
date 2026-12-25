import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { encryptCallRoutingPhone } from '../staff/call-routing-key';
import { CallService } from './call.service';
import { MemoryRecordingStorage, RECORDING_DOWNLOADER, RECORDING_STORAGE } from './recording-storage';

jest.setTimeout(180000);

/** Owner, 25 Dec 2026: the call agent who answers a call keeps that number's WhatsApp chat (TeleCMI report path). */
describe('Chat follows an answered incoming call', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let calls: CallService;
  const stamp = String(Date.now());
  const KEY = 'telecmi_webhook_key_for_tests_32_chars_x';
  const APP = '9911224';
  const saved: Record<string, string | undefined> = {};
  const staffIds: string[] = [];
  const callIds: string[] = [];
  const chatIds: string[] = [];
  const agentPhone = `97${stamp.slice(-8)}`;
  let agentId: string;
  let ownerId: string;
  const callerDigits = `79${stamp.slice(-8)}`;

  beforeAll(async () => {
    for (const k of ['TELECMI_WEBHOOK_KEY', 'TELECMI_APP_ID', 'TELECMI_AGENTS']) saved[k] = process.env[k];
    process.env.TELECMI_WEBHOOK_KEY = KEY;
    process.env.TELECMI_APP_ID = APP;
    process.env.TELECMI_AGENTS = JSON.stringify({ [agentPhone]: `104_${APP}` });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RECORDING_STORAGE).useValue(new MemoryRecordingStorage())
      .overrideProvider(RECORDING_DOWNLOADER).useValue({ download: async () => Buffer.from('audio') })
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    calls = app.get(CallService);
    const agent = await prisma.staff.create({
      data: { code: `CAFC-${stamp}`, name: 'Answering agent', email: `cafc.${stamp}@laboura.local`, passwordHash: 'x', role: 'call_agent', status: 'active', callRoutingPhone: encryptCallRoutingPhone(`+91${agentPhone}`) },
    });
    const owner = await prisma.staff.create({
      data: { code: `CAFO-${stamp}`, name: 'Holding account', email: `cafo.${stamp}@laboura.local`, passwordHash: 'x', role: 'call_agent', status: 'active', isOwnerAccount: true },
    });
    agentId = agent.id;
    ownerId = owner.id;
    staffIds.push(agent.id, owner.id);
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: chatIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: callIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('the chat held by the owner account moves to the agent who answered the call', async () => {
    const chat = await prisma.whatsAppConversation.create({
      data: { phone: `+91${callerDigits}`, status: 'open', assignedStaffId: ownerId, assignedAt: new Date(Date.now() - 3_600_000), assignmentReason: 'manual', openedAt: new Date(Date.now() - 7_200_000) },
    });
    chatIds.push(chat.id);
    const out = (await calls.applyTeleCmiReport(KEY, {
      appid: APP, type: 'cdr', direction: 'inbound', cmiuuid: `in-${stamp}-a`, user: `104_${APP}`, status: 'answered',
      to: 9812300001, from: Number(callerDigits), time: Date.now(), answeredsec: 40, record: 'false',
    })) as { id: string };
    callIds.push(out.id);
    const after = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: chat.id } });
    expect(after.assignedStaffId).toBe(agentId);
    expect(after.assignmentReason).toBe('own_agent');
  });

  it('a missed call moves nothing', async () => {
    const digits = `78${stamp.slice(-8)}`;
    const chat = await prisma.whatsAppConversation.create({
      data: { phone: `+91${digits}`, status: 'open', assignedStaffId: ownerId, assignedAt: new Date(), assignmentReason: 'manual', openedAt: new Date() },
    });
    chatIds.push(chat.id);
    await calls.applyTeleCmiReport(KEY, {
      appid: APP, type: 'cdr', direction: 'inbound', cmiuuid: `in-${stamp}-m`, status: 'missed', to: 9812300001, from: Number(digits), time: Date.now(),
    });
    expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: chat.id } })).assignedStaffId).toBe(ownerId);
    const cb = await prisma.callbackTask.findMany({ where: { phone: { contains: digits.slice(-6) } }, select: { id: true } });
    if (cb.length) await prisma.callbackTask.deleteMany({ where: { id: { in: cb.map((c) => c.id) } } });
  });
});
