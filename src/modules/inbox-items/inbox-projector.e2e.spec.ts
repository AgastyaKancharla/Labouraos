import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { ContactOutcomeClock } from '../contact-outcome/contact-outcome.clock';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { InboxProjectorService, PROJECTOR_CURSOR_KEY } from './inbox-projector.service';

class MovableClock {
  at: Date | null = null;
  now(): Date {
    return this.at ?? new Date();
  }
}

/** The shadow inbox: rows are derived from today's tables, written only by the projector, read by nobody but the CEO's check. */
describe('Inbox items projector (shadow)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let projector: InboxProjectorService;
  let switches: RuntimeSwitchService;
  const clock = new MovableClock();
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const staffIds: string[] = [];
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const phones: string[] = [];
  let n = 0;
  // A real mobile starts with 6 to 9, the only numbers the app stores as +91 and looks up.
  const base = String(Math.floor(600000 + Math.random() * 399999));
  const digits = () => {
    const d = `90${base}${String(1000 + (n += 1))}`;
    phones.push(d);
    return d;
  };
  const minutes = (m: number) => new Date(Date.now() - m * 60_000);

  async function staff(key: string, role: string) {
    const row = await prisma.staff.create({
      data: { code: `IX-${key}-${tag}`, name: `IX ${key}`, email: `ix_${key.toLowerCase()}_${tag.toLowerCase()}@laboura.local`, passwordHash: await bcrypt.hash('Inbox-Items-1!', 4), role, status: 'active' },
    });
    staffIds.push(row.id);
    ids[key] = row.id;
    tokens[key] = jwt.sign({ sub: row.id, role: row.role, code: row.code, email: row.email });
  }
  const get = (path: string, key: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokens[key]}`);
  const itemOf = (d: string) => prisma.inboxItem.findUnique({ where: { phone: d } });
  const setSwitch = async (value: 'off' | 'shadow') => {
    await prisma.runtimeSwitch.upsert({ where: { key: 'inbox_items' }, create: { key: 'inbox_items', value }, update: { value } });
    (switches as unknown as { cache?: Map<string, unknown> }).cache?.clear?.();
    (switches as unknown as { clearCache?: () => void }).clearCache?.();
  };

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(ContactOutcomeClock).useValue(clock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    projector = app.get(InboxProjectorService);
    switches = app.get(RuntimeSwitchService);
    await staff('CEO', 'ceo');
    await staff('MG', 'manager');
    await staff('TL', 'team_lead');
    await staff('A1', 'call_agent');
    await staff('A2', 'call_agent');
  });

  afterAll(async () => {
    const plus = phones.map((p) => `+91${p.slice(2)}`);
    await prisma.inboxItem.deleteMany({ where: { phone: { in: phones.map((p) => p.slice(2)) } } });
    await prisma.contactOutcome.deleteMany({ where: { phoneHash: { in: phones.map((p) => phoneProofHash(p.slice(2))) } } });
    await prisma.callbackTask.deleteMany({ where: { phone: { in: plus } } });
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { in: plus } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  // The helpers write the ten national digits as "+91" + 10 digits, the one stored format.
  const ten = (d: string) => d.slice(2);
  const e164 = (d: string) => `+91${ten(d)}`;
  async function chatFor(d: string, over: Record<string, unknown> = {}) {
    return prisma.whatsAppConversation.create({ data: { phone: e164(d), status: 'open', openedAt: minutes(120), lastInboundAt: minutes(60), waitingSince: minutes(60), ...over } });
  }
  async function missedCall(d: string, over: Record<string, unknown> = {}) {
    return prisma.callbackTask.create({ data: { callId: `ix-${tag}-${randomUUID()}`, phone: e164(d), status: 'pending', createdAt: minutes(90), ...over } });
  }

  it('chat only: one row, owes a reply, nothing else', async () => {
    const d = digits();
    const chat = await chatFor(d, { assignedStaffId: ids.A1 });
    await projector.projectMany([ten(d)], clock.now());
    const item = await prisma.inboxItem.findUnique({ where: { phone: ten(d) } });
    expect(item).toMatchObject({ state: 'new', needsReply: true, needsCall: false, ownerStaffId: ids.A1, conversationId: chat.id, ownerConflict: false });
  });

  it('missed call only: owes a call, owner from the callback', async () => {
    const d = digits();
    await missedCall(d, { assignedToStaffId: ids.A2 });
    await projector.projectMany([ten(d)], clock.now());
    expect(await prisma.inboxItem.findUnique({ where: { phone: ten(d) } })).toMatchObject({ needsCall: true, needsReply: false, ownerStaffId: ids.A2, missedRings: 1, conversationId: null });
  });

  it('chat and missed call on one number with two owners: ownerConflict, the chat agent owns it', async () => {
    const d = digits();
    await chatFor(d, { assignedStaffId: ids.A1 });
    await missedCall(d, { assignedToStaffId: ids.A2 });
    await projector.projectMany([ten(d)], clock.now());
    expect(await prisma.inboxItem.findUnique({ where: { phone: ten(d) } })).toMatchObject({ needsReply: true, needsCall: true, ownerStaffId: ids.A1, ownerConflict: true });
  });

  it('a call back to a number with no record: three tries and silence = done, no reply', async () => {
    const d = digits();
    clock.at = null;
    await prisma.callbackTask.create({ data: { callId: `ix-${tag}-${randomUUID()}`, phone: e164(d), status: 'pending', createdAt: new Date(Date.now() - 4 * 24 * 3600_000) } });
    for (let i = 0; i < 3; i += 1) {
      await prisma.callRecord.create({ data: { code: `CR-IX-${tag}-${randomUUID().slice(0, 6)}`, provider: 'mock_telephony', providerCallId: `ix_${tag}_${randomUUID()}`, direction: 'outbound', providerStatus: 'no-answer', answered: false, staffId: ids.A1, customerPhoneHash: phoneProofHash(ten(d)), createdAt: new Date(Date.now() - (3 - i) * 24 * 3600_000) } });
    }
    await projector.projectMany([ten(d)], clock.now());
    expect(await prisma.inboxItem.findUnique({ where: { phone: ten(d) } })).toMatchObject({ callTries: 3, state: 'done', doneReason: 'no_reply' });
  });

  it('outcome done, then a new inbound message = waiting_us', async () => {
    const d = digits();
    const chat = await chatFor(d, { assignedStaffId: ids.A1, waitingSince: minutes(100), lastInboundAt: minutes(100) });
    await prisma.whatsAppMessage.create({ data: { conversationId: chat.id, direction: 'out', kind: 'text', body: null, status: 'sent', sentByStaffId: ids.A1, createdAt: minutes(90) } });
    await prisma.contactOutcome.create({ data: { phoneHash: phoneProofHash(ten(d)), channel: 'whatsapp', conversationId: chat.id, staffId: ids.A1, outcome: 'not_interested', reasons: ['fee_too_high'], createdAt: minutes(80) } });
    await projector.projectMany([ten(d)], clock.now());
    expect(await prisma.inboxItem.findUnique({ where: { phone: ten(d) } })).toMatchObject({ state: 'done', doneReason: 'not_interested' });
    await prisma.whatsAppConversation.update({ where: { id: chat.id }, data: { lastInboundAt: minutes(5), waitingSince: minutes(5) } });
    await projector.projectMany([ten(d)], clock.now());
    expect(await prisma.inboxItem.findUnique({ where: { phone: ten(d) } })).toMatchObject({ state: 'waiting_us', needsReply: true, lastHandledByStaffId: ids.A1 });
  });

  it('a second run changes nothing (idempotent): the row is not written again', async () => {
    const d = digits();
    await chatFor(d);
    expect(await projector.projectMany([ten(d)], clock.now())).toBe(1);
    const first = await prisma.inboxItem.findUnique({ where: { phone: ten(d) } });
    expect(await projector.projectMany([ten(d)], clock.now())).toBe(0);
    const second = await prisma.inboxItem.findUnique({ where: { phone: ten(d) } });
    expect(second!.updatedAt).toEqual(first!.updatedAt);
  });

  it('a number nobody wrote or rang from gets no row', async () => {
    const d = digits();
    await projector.projectMany([ten(d)], clock.now());
    expect(await itemOf(ten(d))).toBeNull();
  });

  it('switch off: the tick writes nothing and does not move the cursor; shadow: it writes and moves it', async () => {
    const d = digits();
    await chatFor(d);
    await setSwitch('off');
    const before = await switches.getInternal(PROJECTOR_CURSOR_KEY);
    expect(await projector.tick()).toMatchObject({ ran: false });
    expect(await itemOf(ten(d))).toBeNull();
    expect(await switches.getInternal(PROJECTOR_CURSOR_KEY)).toBe(before);
    await setSwitch('shadow');
    const result = await projector.tick();
    expect(result.ran).toBe(true);
    expect(await itemOf(ten(d))).not.toBeNull();
    expect(await switches.getInternal(PROJECTOR_CURSOR_KEY)).toBe(result.cursor);
    await setSwitch('off');
  });

  describe('GET /inbox/shadow-check', () => {
    it('the CEO sees counts', async () => {
      const res = await get('/inbox/shadow-check', 'CEO').expect(200);
      expect(res.body).toEqual(expect.objectContaining({ itemsTotal: expect.any(Number), needsReply: expect.objectContaining({ items: expect.any(Number) }), needsCall: expect.objectContaining({ items: expect.any(Number) }), ownerConflicts: expect.any(Number) }));
    });
    it.each(['MG', 'TL', 'A1'])('%s is refused', async (who) => {
      await get('/inbox/shadow-check', who).expect(403);
    });
  });
});
