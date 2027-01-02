import { Prisma } from '@prisma/client';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'crypto';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { LiveEventsService, LiveMessage } from '../../common/live/live-events.service';
import { WHATSAPP_PROVIDER } from '../../common/whatsapp/whatsapp.interface';
import { MockWhatsAppProvider } from '../../common/whatsapp/mock-whatsapp.provider';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';
import { cleanupWhatsAppData } from './whatsapp-retention';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';

const APP_SECRET = 'whatsapp_app_secret_for_e2e_tests_32ch';
/** Wednesday 21 April 2027, 11:00 IST: a date no other suite opens attendance days on. */
const DAY_11 = new Date('2027-04-21T05:30:00.000Z');
const DAY = new Date('2027-04-21T00:00:00.000Z');
const MIN = 60_000;

class FrozenClock {
  at = DAY_11;
  now(): Date {
    return this.at;
  }
}

describe('WhatsApp inbox v2 (18 Dec 2026): unread, newest first, ads, reactions, read marks, retry, live events', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let live: LiveEventsService;
  const clock = new FrozenClock();
  const provider = new MockWhatsAppProvider();
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const phones: string[] = [];
  let n = 0;
  let wamid = 0;
  const newPhone = () => {
    const p = `+9178${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
    phones.push(p);
    return p;
  };

  type S = { id: string; role: string; code: string };
  let ceo: S;
  let manager: S;
  let tl: S;
  let agentA: S;
  let agentB: S;
  let fieldAgent: S;
  let finance: S;

  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const api = () => request(app.getHttpServer());

  async function makeStaff(role: string, boss?: S): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `W2-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`,
        name: `Inbox2 ${role} ${i}`,
        email: `w2-${role}-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('WhatsApp-Password-1', 4),
        role,
        status: 'active',
        teamLeadId: boss && (role === 'call_agent' || role === 'field_agent') ? boss.id : null,
        reportsToId: boss?.id ?? null,
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }

  /** A signed webhook delivery carrying the given message objects (and statuses). */
  function deliver(phone: string, messages: Array<Record<string, unknown>>, statuses: Array<Record<string, unknown>> = [], name = 'Sender Name') {
    const from = phone.replace('+', '');
    const raw = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: 'WABA', changes: [{ field: 'messages', value: {
        messaging_product: 'whatsapp',
        metadata: { display_phone_number: '918000000000', phone_number_id: '1' },
        contacts: [{ profile: { name }, wa_id: from }],
        messages: messages.map((m) => ({ from, timestamp: String(Math.floor(clock.now().getTime() / 1000)), ...m })),
        statuses,
      } }] }],
    });
    const sig = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    return api().post('/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(raw);
  }
  const text = (body: string, id = `wamid.v2.${stamp}.${(wamid += 1)}`, extra: Record<string, unknown> = {}) => ({ id, type: 'text', text: { body }, ...extra });
  const conv = (phone: string) => prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone } });

  beforeAll(async () => {
    // The old form bot is off since 30 Dec 2026 (switch old_form_bot, default off): its flow stays tested until it is removed.
    const isOn = RuntimeSwitchService.prototype.isOn;
    jest.spyOn(RuntimeSwitchService.prototype, 'isOn').mockImplementation(function (this: RuntimeSwitchService, key: string) {
      return key === 'old_form_bot' ? Promise.resolve(true) : isOn.call(this, key);
    });
    process.env.WHATSAPP_APP_SECRET = APP_SECRET;
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WHATSAPP_PROVIDER)
      .useValue(provider)
      .overrideProvider(WhatsAppInboxClock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    live = app.get(LiveEventsService);
    ceo = await makeStaff('ceo');
    manager = await makeStaff('manager', ceo);
    tl = await makeStaff('team_lead', manager);
    agentA = await makeStaff('call_agent', tl);
    agentB = await makeStaff('call_agent', tl);
    fieldAgent = await makeStaff('field_agent', tl);
    finance = await makeStaff('finance', ceo);
    // Only agent A is on shift, so every new chat goes to him.
    await prisma.attendanceDay.create({ data: { staffId: agentA.id, date: DAY, loginAt: clock.now(), dayType: 'open' } });
  }, 120000);

  afterAll(async () => {
    const convs = await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    const convIds = convs.map((c) => c.id);
    await prisma.notification.deleteMany({ where: { OR: [{ recipientStaffId: { in: staffIds } }, { subjectId: { in: convIds } }] } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convIds } } });
    await prisma.messageLog.deleteMany({ where: { OR: [{ subjectId: { in: convIds } }, { relatedId: { in: convIds } }] } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const ids: { first?: string; second?: string; firstPhone?: string; secondPhone?: string } = {};

  it('a new message sets unread, preview and time; a repeat delivery adds nothing (no double unread); the agent is told live after assignment', async () => {
    const events: LiveMessage[] = [];
    const sub = live.streamFor(agentA.id).subscribe((e) => events.push(e));
    ids.firstPhone = newPhone();
    const first = text('Hi, I need a cook job');
    const res = await deliver(ids.firstPhone, [first]).expect(200);
    expect(res.body).toEqual({ received: 1, duplicates: 0, statuses: 0 });
    await deliver(ids.firstPhone, [first]).expect(200);
    sub.unsubscribe();
    const c = await conv(ids.firstPhone);
    ids.first = c.id;
    // The newest activity is the details bot's first question, sent right after the message.
    expect(c).toMatchObject({ unreadCount: 1, lastMessagePreview: expect.stringContaining('Laboura'), assignedStaffId: agentA.id });
    expect(await prisma.whatsAppMessage.count({ where: { conversationId: c.id, direction: 'in' } })).toBe(1);
    expect(c.lastMessageAt?.toISOString()).toBe(DAY_11.toISOString());
    const incoming = events.filter((e) => e.type === 'whatsapp_message');
    expect(incoming).toHaveLength(1);
    expect(incoming[0]!.data).toMatchObject({ conversationId: c.id, displayName: 'Sender Name', preview: 'Hi, I need a cook job', unreadCount: 1 });
    // Assignment came first, the message event after it.
    expect(events.map((e) => e.type).indexOf('work_assigned')).toBeLessThan(events.map((e) => e.type).indexOf('whatsapp_message'));
  });

  it('an ad chat stores the ad (id, headline, text, click id, time) once and still gets the details bot', async () => {
    clock.at = new Date(DAY_11.getTime() + 5 * MIN);
    ids.secondPhone = newPhone();
    const referral = { source_id: '120200000009', source_type: 'ad', headline: 'Car wash jobs', body: 'Join our car wash team', ctwa_clid: 'CLID123', source_url: 'https://fb.me/x' };
    await deliver(ids.secondPhone, [text('I am looking for a car wash job', undefined, { referral })], [], 'Mohan').expect(200);
    const c = await conv(ids.secondPhone);
    ids.second = c.id;
    expect(c).toMatchObject({ adSourceId: '120200000009', adHeadline: 'Car wash jobs', adBody: 'Join our car wash team', adCtwaClid: 'CLID123', botStep: 'job_details', unreadCount: 1 });
    expect(c.adAt?.toISOString()).toBe(clock.now().toISOString());
    // A job ad, and Car wash is not on the trade list, so the one details message asks which work.
    // A later message with another referral does not replace the first ad.
    await deliver(ids.secondPhone, [text('hello', undefined, { referral: { ...referral, source_id: 'other' } })], [], 'Mohan').expect(200);
    expect((await conv(ids.secondPhone)).adSourceId).toBe('120200000009');
  });

  it('the list: newest activity first, unread counts, display name, initials, last message, the ad; filters and cursor paging', async () => {
    const res = await api().get('/whatsapp/conversations').set('Authorization', bearer(agentA)).expect(200);
    const mine = res.body.rows.filter((r: { id: string }) => [ids.first, ids.second].includes(r.id));
    expect(mine.map((r: { id: string }) => r.id)).toEqual([ids.second, ids.first]);
    const second = mine[0];
    expect(second).toMatchObject({ displayName: 'Mohan', initials: 'M', unreadCount: 2, ad: { sourceId: '120200000009', headline: 'Car wash jobs' }, isNew: true });
    // The newest row is 'hello' or the bot's answer to it (same second on the frozen clock).
    expect(second.lastMessage).toMatchObject({ mediaType: null, text: expect.any(String), status: expect.any(String), kind: expect.any(String) });
    expect(second.lastMessage.text.length).toBeGreaterThan(0);
    expect(res.body).toHaveProperty('nextCursor');
    const first = mine[1];
    expect(first).toMatchObject({ displayName: 'Sender Name', initials: 'SN', unreadCount: 1, ad: null });

    const unread = await api().get('/whatsapp/conversations').query({ filter: 'unread' }).set('Authorization', bearer(agentA)).expect(200);
    expect(unread.body.rows.map((r: { id: string }) => r.id)).toEqual(expect.arrayContaining([ids.first, ids.second]));
    const found = await api().get('/whatsapp/conversations').query({ q: 'mohan' }).set('Authorization', bearer(agentA)).expect(200);
    expect(found.body.rows.map((r: { id: string }) => r.id)).toEqual([ids.second]);
    const byLast4 = await api().get('/whatsapp/conversations').query({ q: ids.firstPhone!.slice(-4) }).set('Authorization', bearer(agentA)).expect(200);
    expect(byLast4.body.rows.map((r: { id: string }) => r.id)).toContain(ids.first);
    const tooShort = await api().get('/whatsapp/conversations').query({ q: 'm' }).set('Authorization', bearer(agentA)).expect(200);
    expect(tooShort.body.rows.length).toBeGreaterThanOrEqual(2);

    // Cursor paging walks every chat once, in the same order as one big page.
    const all = await api().get('/whatsapp/conversations').query({ limit: 100 }).set('Authorization', bearer(agentA)).expect(200);
    const pagedIds: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 200; i += 1) {
      const page: request.Response = await api().get('/whatsapp/conversations').query({ limit: 1, ...(cursor ? { cursor } : {}) }).set('Authorization', bearer(agentA)).expect(200);
      pagedIds.push(...page.body.rows.map((r: { id: string }) => r.id));
      cursor = page.body.nextCursor;
      if (!cursor) break;
    }
    expect(pagedIds).toEqual(all.body.rows.map((r: { id: string }) => r.id));
    await api().get('/whatsapp/conversations').query({ cursor: 'garbage' }).set('Authorization', bearer(agentA)).expect(400);
    await api().get('/whatsapp/conversations').query({ filter: ['a', 'b'] }).set('Authorization', bearer(agentA)).expect(400);
  });

  it('filters (owner, 19 Dec 2026): job wanted, staff wanted, replied by us, not replied yet', async () => {
    const first = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: ids.first } });
    const second = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: ids.second } });
    await prisma.whatsAppConversation.update({ where: { id: ids.first }, data: { botAnswers: { v: 2, kind: 'job' } } });
    await prisma.whatsAppConversation.update({ where: { id: ids.second }, data: { botAnswers: { v: 2, kind: 'staff' } } });
    const staffMsg = await prisma.whatsAppMessage.create({
      data: { conversationId: ids.first!, direction: 'out', kind: 'text', body: 'Hello from an agent', status: 'sent', sentByStaffId: agentA.id, createdAt: clock.now() },
    });
    try {
      const rows = async (filter: string) =>
        (await api().get('/whatsapp/conversations').query({ filter, limit: 100 }).set('Authorization', bearer(agentA)).expect(200)).body.rows.map((r: { id: string }) => r.id);
      const job = await rows('job');
      expect(job).toContain(ids.first);
      expect(job).not.toContain(ids.second);
      const staffWanted = await rows('staff');
      expect(staffWanted).toContain(ids.second);
      expect(staffWanted).not.toContain(ids.first);
      // The bot's own replies do not count as replied.
      const replied = await rows('replied');
      expect(replied).toContain(ids.first);
      expect(replied).not.toContain(ids.second);
      const notReplied = await rows('not_replied');
      expect(notReplied).toContain(ids.second);
      expect(notReplied).not.toContain(ids.first);
      // A reply WhatsApp refused does not count (review on #494).
      await prisma.whatsAppMessage.update({ where: { id: staffMsg.id }, data: { status: 'failed' } });
      expect(await rows('replied')).not.toContain(ids.first);
      expect(await rows('not_replied')).toContain(ids.first);
    } finally {
      await prisma.whatsAppMessage.delete({ where: { id: staffMsg.id } });
      await prisma.whatsAppConversation.update({ where: { id: ids.first }, data: { botAnswers: first.botAnswers ?? Prisma.DbNull } });
      await prisma.whatsAppConversation.update({ where: { id: ids.second }, data: { botAnswers: second.botAnswers ?? Prisma.DbNull } });
    }
  });

  it('a reaction goes on the message it reacts to: no bubble, no unread, the chat moves up; taking it back clears it', async () => {
    const target = await prisma.whatsAppMessage.findFirstOrThrow({ where: { conversationId: ids.first, direction: 'in' } });
    clock.at = new Date(clock.now().getTime() + 3 * MIN);
    const before = await conv(ids.firstPhone!);
    await deliver(ids.firstPhone!, [{ id: `wamid.react.${stamp}`, type: 'reaction', reaction: { message_id: target.providerMessageId, emoji: '👍' } }]).expect(200);
    const after = await conv(ids.firstPhone!);
    expect(after.unreadCount).toBe(before.unreadCount);
    expect(after.lastMessageAt!.getTime()).toBeGreaterThan(before.lastMessageAt!.getTime());
    expect(await prisma.whatsAppMessage.count({ where: { conversationId: ids.first, direction: 'in' } })).toBe(1);
    const thread = await api().get(`/whatsapp/conversations/${ids.first}`).set('Authorization', bearer(agentA)).expect(200);
    const incoming = thread.body.messages.filter((m: { direction: string }) => m.direction === 'in');
    expect(incoming).toHaveLength(1);
    expect(incoming[0]).toMatchObject({ reaction: '👍', forwarded: false, replyTo: null, location: null, errorText: null });
    const list = await api().get('/whatsapp/conversations').set('Authorization', bearer(agentA)).expect(200);
    expect(list.body.rows[0].id).toBe(ids.first);
    // A reaction from another number is ignored.
    await deliver(newPhone(), [{ id: `wamid.react2.${stamp}`, type: 'reaction', reaction: { message_id: target.providerMessageId, emoji: '😡' } }]).expect(200);
    expect((await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: target.id } })).reaction).toBe('👍');
    await deliver(ids.firstPhone!, [{ id: `wamid.react3.${stamp}`, type: 'reaction', reaction: { message_id: target.providerMessageId } }]).expect(200);
    expect((await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: target.id } })).reaction).toBeNull();
  });

  it('reply-to, forwarded, location and contact are shown in the thread', async () => {
    const out = await prisma.whatsAppMessage.create({ data: { conversationId: ids.first!, direction: 'out', kind: 'text', body: 'Where do you live?', providerMessageId: `wamid.out.${stamp}`, status: 'delivered', sentByStaffId: agentA.id, createdAt: clock.now() } });
    clock.at = new Date(clock.now().getTime() + MIN);
    await deliver(ids.firstPhone!, [
      text('Indiranagar', undefined, { context: { id: out.providerMessageId, forwarded: true } }),
      { id: `wamid.loc.${stamp}`, type: 'location', location: { latitude: 12.97, longitude: 77.64, name: 'Home', address: 'Indiranagar' } },
      { id: `wamid.con.${stamp}`, type: 'contacts', contacts: [{ name: { formatted_name: 'Asha Rao' } }] },
    ]).expect(200);
    const thread = await api().get(`/whatsapp/conversations/${ids.first}`).set('Authorization', bearer(agentA)).expect(200);
    const byText = (t: string) => thread.body.messages.find((m: { text: string }) => m.text === t);
    expect(byText('Indiranagar')).toMatchObject({ replyTo: { id: out.id, text: 'Where do you live?' }, forwarded: true });
    expect(byText('📍 Location Home').location).toEqual({ latitude: 12.97, longitude: 77.64, name: 'Home', address: 'Indiranagar' });
    expect(byText('👤 Contact: Asha Rao')).toBeDefined();
  });

  it('the thread returns the NEWEST page (ascending), older pages come with before, hasMore says when there is more', async () => {
    const phone = newPhone();
    await deliver(phone, [text('start')]).expect(200);
    const c = await conv(phone);
    const base = clock.now().getTime();
    await prisma.whatsAppMessage.createMany({
      data: Array.from({ length: 120 }, (_, i) => ({ conversationId: c.id, direction: 'in', kind: 'text', body: `m${i}`, status: 'received', createdAt: new Date(base + (i + 1) * 1000) })),
    });
    const newest = await api().get(`/whatsapp/conversations/${c.id}`).query({ limit: 50 }).set('Authorization', bearer(agentA)).expect(200);
    expect(newest.body.messages).toHaveLength(50);
    expect(newest.body.messages[49].text).toBe('m119');
    expect(newest.body.messages[0].text).toBe('m70');
    expect(newest.body.hasMore).toBe(true);
    const older = await api().get(`/whatsapp/conversations/${c.id}`).query({ before: newest.body.messages[0].id, limit: 100 }).set('Authorization', bearer(agentA)).expect(200);
    // 'start' and the details bot's question, then m0 to m69.
    expect(older.body.messages).toHaveLength(72);
    expect(older.body.messages.map((m: { text: string }) => m.text)).toContain('start');
    expect(older.body.messages[71].text).toBe('m69');
    expect(older.body.hasMore).toBe(false);
    await api().get(`/whatsapp/conversations/${c.id}`).query({ before: 'not-a-message' }).set('Authorization', bearer(agentA)).expect(400);
  });

  it('read: the assigned agent clears the count (and Meta is told); a senior clears it too, still waiting and with no blue tick; another agent never; unread totals follow', async () => {
    const mark = provider.readMarks.length;
    const before = await api().get('/whatsapp/unread').set('Authorization', bearer(agentA)).expect(200);
    expect(before.body.conversations).toBeGreaterThanOrEqual(2);
    const seniorView = await api().post(`/whatsapp/conversations/${ids.second}/read`).set('Authorization', bearer(tl)).expect(200);
    expect(seniorView.body).toEqual({ unreadCount: 0 });
    const opened = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: ids.second } });
    expect(opened).toMatchObject({ unreadCount: 0, agentLastReadAt: null });
    expect(opened.waitingSince).not.toBeNull();
    expect(provider.readMarks.length).toBe(mark);
    // The rest of this test is the agent's own reading: the two messages are unread again.
    await prisma.whatsAppConversation.update({ where: { id: ids.second }, data: { unreadCount: 2 } });
    // WhatsApp v2 read: another agent's conversation is 404
    await api().post(`/whatsapp/conversations/${ids.second}/read`).set('Authorization', bearer(agentB)).expect(404);
    const events: LiveMessage[] = [];
    const sub = live.streamFor(agentA.id).subscribe((e) => events.push(e));
    const mine = await api().post(`/whatsapp/conversations/${ids.second}/read`).set('Authorization', bearer(agentA)).expect(200);
    sub.unsubscribe();
    expect(mine.body).toEqual({ unreadCount: 0 });
    const row = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: ids.second } });
    expect(row.unreadCount).toBe(0);
    expect(row.agentLastReadAt?.toISOString()).toBe(clock.now().toISOString());
    expect(provider.readMarks.slice(mark)).toEqual([{ providerMessageId: expect.stringContaining('wamid.v2.'), typing: false }]);
    expect(events.filter((e) => e.type === 'whatsapp_update').map((e) => e.data.conversationId)).toContain(ids.second);
    const after = await api().get('/whatsapp/unread').set('Authorization', bearer(agentA)).expect(200);
    expect(after.body.conversations).toBe(before.body.conversations - 1);
    expect(after.body.messages).toBe(before.body.messages - 2);
    const thread = await api().get(`/whatsapp/conversations/${ids.second}`).set('Authorization', bearer(agentA)).expect(200);
    expect(thread.body).toMatchObject({ unreadCount: 0, lastReadAt: clock.now().toISOString() });
    // A senior's unread total covers his scope.
    const senior = await api().get('/whatsapp/unread').set('Authorization', bearer(ceo)).expect(200);
    expect(senior.body.conversations).toBeGreaterThanOrEqual(after.body.conversations);
  });

  it('unread counts people: 3 messages from one number and 1 from another are 2 conversations and 4 messages; a call agent counts only his own chats; a senior counts the scope', async () => {
    const get = async (s: S) => (await api().get('/whatsapp/unread').set('Authorization', bearer(s)).expect(200)).body as { conversations: number; messages: number };
    const [aBefore, bBefore, tlBefore] = [await get(agentA), await get(agentB), await get(tl)];
    const one = newPhone();
    const two = newPhone();
    await deliver(one, [text('first'), text('second'), text('third')]).expect(200);
    await deliver(two, [text('only one')]).expect(200);
    const aAfter = await get(agentA);
    expect(aAfter.conversations - aBefore.conversations).toBe(2);
    expect(aAfter.messages - aBefore.messages).toBe(4);
    // Agent B has no share of these chats (only agent A is on shift).
    expect(await get(agentB)).toEqual(bBefore);
    // The team lead's scope covers agent A's chats.
    const tlAfter = await get(tl);
    expect(tlAfter.conversations - tlBefore.conversations).toBe(2);
    expect(tlAfter.messages - tlBefore.messages).toBe(4);
  });

  it('typing: the assigned agent only, and at most once per 20 seconds per chat', async () => {
    const mark = provider.readMarks.length;
    await api().post(`/whatsapp/conversations/${ids.first}/typing`).set('Authorization', bearer(agentA)).expect(200, { ok: true });
    await api().post(`/whatsapp/conversations/${ids.first}/typing`).set('Authorization', bearer(agentA)).expect(200, { ok: true });
    expect(provider.readMarks.slice(mark).filter((m) => m.typing)).toHaveLength(1);
    clock.at = new Date(clock.now().getTime() + 21_000);
    await api().post(`/whatsapp/conversations/${ids.first}/typing`).set('Authorization', bearer(agentA)).expect(200);
    expect(provider.readMarks.slice(mark).filter((m) => m.typing)).toHaveLength(2);
    // WhatsApp v2 typing: another agent's conversation is 404
    await api().post(`/whatsapp/conversations/${ids.first}/typing`).set('Authorization', bearer(agentB)).expect(404);
    await api().post(`/whatsapp/conversations/${ids.first}/typing`).set('Authorization', bearer(tl)).expect(403);
    await api().post(`/whatsapp/conversations/${ids.first}/typing`).set('Authorization', bearer(manager)).expect(403);
  });

  it('a failed delivery shows plain words; retry sends a failed text again as a new row, once, only inside the 24-hour window', async () => {
    const failed = await prisma.whatsAppMessage.create({
      data: { conversationId: ids.first!, direction: 'out', kind: 'text', body: 'Please send your CV', templateName: 'free_text', providerMessageId: `wamid.fail.${stamp}`, status: 'sent', sentByStaffId: agentA.id, createdAt: clock.now() },
    });
    await deliver(ids.firstPhone!, [], [{ id: failed.providerMessageId, status: 'failed', timestamp: '1', recipient_id: '91', errors: [{ code: 131047 }] }]).expect(200);
    const stored = await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: failed.id } });
    expect(stored).toMatchObject({ status: 'failed', errorCode: '131047' });
    let thread = await api().get(`/whatsapp/conversations/${ids.first}`).set('Authorization', bearer(agentA)).expect(200);
    expect(thread.body.messages.find((m: { id: string }) => m.id === failed.id).errorText).toBe('More than 24 hours since their last message');

    // Roles that may not use it, and an agent who does not hold the chat.
    // WhatsApp v2 retry: another agent's conversation is 404
    await api().post(`/whatsapp/messages/${failed.id}/retry`).set('Authorization', bearer(fieldAgent)).expect(403);
    await api().post(`/whatsapp/messages/${failed.id}/retry`).set('Authorization', bearer(finance)).expect(403);
    await api().post(`/whatsapp/messages/${failed.id}/retry`).set('Authorization', bearer(agentB)).expect(404);

    const sentBefore = provider.sentMessages.length;
    const ok = await api().post(`/whatsapp/messages/${failed.id}/retry`).set('Authorization', bearer(agentA)).expect(200);
    expect(ok.body).toMatchObject({ sent: true });
    expect(provider.sentMessages.length).toBe(sentBefore + 1);
    const copy = await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: ok.body.id } });
    expect(copy).toMatchObject({ direction: 'out', kind: 'text', body: 'Please send your CV', status: 'sent', sentByStaffId: agentA.id });
    expect((await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: failed.id } })).status).toBe('failed');
    // The chat's newest activity is now the copy.
    expect((await conv(ids.firstPhone!)).lastMessagePreview).toBe('Please send your CV');
    // Not twice.
    const again = await api().post(`/whatsapp/messages/${failed.id}/retry`).set('Authorization', bearer(agentA)).expect(409);
    expect(again.body.code).toBe('ALREADY_SENT');
    // A message that did not fail is not retried.
    await api().post(`/whatsapp/messages/${copy.id}/retry`).set('Authorization', bearer(agentA)).expect(409);

    // Two retries at once send once.
    const twice = await prisma.whatsAppMessage.create({
      data: { conversationId: ids.first!, direction: 'out', kind: 'text', body: 'Double tap', templateName: 'free_text', status: 'failed', sentByStaffId: agentA.id, createdAt: clock.now() },
    });
    const sentMid = provider.sentMessages.length;
    const both = await Promise.all([1, 2].map(() => api().post(`/whatsapp/messages/${twice.id}/retry`).set('Authorization', bearer(agentA))));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(provider.sentMessages.length).toBe(sentMid + 1);

    // After 24 hours only a template can go.
    const stale = await prisma.whatsAppMessage.create({
      data: { conversationId: ids.first!, direction: 'out', kind: 'text', body: 'Late message', templateName: 'free_text', status: 'failed', sentByStaffId: agentA.id, createdAt: clock.now() },
    });
    clock.at = new Date(clock.now().getTime() + 25 * 60 * MIN);
    const closed = await api().post(`/whatsapp/messages/${stale.id}/retry`).set('Authorization', bearer(agentA)).expect(409);
    expect(closed.body.code).toBe('WINDOW_CLOSED');
    thread = await api().get(`/whatsapp/conversations/${ids.first}`).set('Authorization', bearer(agentA)).expect(200);
    expect(thread.body.windowOpen).toBe(false);
    clock.at = new Date(DAY_11.getTime() + 20 * MIN);
  });

  it('every new route refuses the roles that may not use it', async () => {
    for (const who of [fieldAgent, finance]) {
      await api().get('/whatsapp/unread').set('Authorization', bearer(who)).expect(403);
      await api().post(`/whatsapp/conversations/${ids.first}/read`).set('Authorization', bearer(who)).expect(403);
      await api().post(`/whatsapp/conversations/${ids.first}/typing`).set('Authorization', bearer(who)).expect(403);
      await api().post(`/whatsapp/messages/${ids.first}/retry`).set('Authorization', bearer(who)).expect(403);
    }
    await api().get('/whatsapp/unread').expect(401);
  });

  it('an agent reply, a status tick and a close tell the assigned agent live and move the chat; closing clears its unread', async () => {
    const events: LiveMessage[] = [];
    const sub = live.streamFor(agentA.id).subscribe((e) => events.push(e));
    clock.at = new Date(DAY_11.getTime() + 30 * MIN);
    await deliver(ids.firstPhone!, [text('Yes')]).expect(200);
    clock.at = new Date(clock.now().getTime() + 4 * MIN);
    await api().post(`/whatsapp/conversations/${ids.first}/reply`).set('Authorization', bearer(agentA)).send({ text: 'Thanks, calling you' }).expect(200);
    const reply = await prisma.whatsAppMessage.findFirstOrThrow({ where: { conversationId: ids.first, body: 'Thanks, calling you' } });
    await deliver(ids.firstPhone!, [], [{ id: reply.providerMessageId, status: 'delivered', timestamp: '1', recipient_id: '91' }]).expect(200);
    expect((await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: reply.id } })).status).toBe('delivered');
    const list = await api().get('/whatsapp/conversations').set('Authorization', bearer(agentA)).expect(200);
    const row = list.body.rows.find((r: { id: string }) => r.id === ids.first);
    expect(row.lastMessage).toMatchObject({ text: 'Thanks, calling you', direction: 'out', status: 'delivered', kind: 'text' });
    await api().post(`/whatsapp/conversations/${ids.first}/outcome`).set('Authorization', bearer(agentA)).send({ outcome: 'answered_question' }).expect(200);
    sub.unsubscribe();
    const updates = events.filter((e) => e.type === 'whatsapp_update' && e.data.conversationId === ids.first);
    expect(updates.length).toBeGreaterThanOrEqual(3);
    expect(events.filter((e) => e.type === 'whatsapp_message')).toHaveLength(1);
    expect((await conv(ids.firstPhone!)).unreadCount).toBe(0);
  });

  it('the Team Lead overview adds the ads that opened chats today (IST) and each agent\'s median first reply minutes', async () => {
    const res = await api().get('/whatsapp/overview').set('Authorization', bearer(ceo)).expect(200);
    const ad = res.body.adsToday.find((a: { sourceId: string }) => a.sourceId === '120200000009');
    expect(ad).toEqual({ headline: 'Car wash jobs', sourceId: '120200000009', chats: 1 });
    const agent = res.body.agents.find((a: { id: string }) => a.id === agentA.id);
    // "Yes" came at +30 min and the reply 4 minutes later: that chat's first reply took 4 minutes (the chat's earlier waits were answered by nobody).
    expect(agent).toHaveProperty('firstReplyMinutesToday');
    expect(agent.firstReplyMinutesToday).not.toBeNull();
    const idle = res.body.agents.find((a: { id: string }) => a.id === agentB.id);
    expect(idle.firstReplyMinutesToday).toBeNull();
  });

  it('retention clears the new personal columns: location, the newest preview and the ad click id', async () => {
    const phone = newPhone();
    await deliver(phone, [{ id: `wamid.ret.${stamp}`, type: 'location', location: { latitude: 1, longitude: 2, name: 'Home' } }], [], 'Retained').expect(200);
    const c = await conv(phone);
    await prisma.whatsAppConversation.update({ where: { id: c.id }, data: { adCtwaClid: 'CLID', adSourceId: 'x' } });
    const old = new Date(clock.now().getTime() - 400 * 24 * 60 * MIN);
    await prisma.whatsAppMessage.updateMany({ where: { conversationId: c.id }, data: { createdAt: old } });
    await prisma.whatsAppConversation.update({ where: { id: c.id }, data: { lastMessageAt: old } });
    await cleanupWhatsAppData(prisma, clock.now(), false, async () => new Set());
    const message = await prisma.whatsAppMessage.findFirstOrThrow({ where: { conversationId: c.id } });
    expect(message).toMatchObject({ body: null, latitude: null, longitude: null, locationName: null, locationAddress: null });
    expect(await conv(phone)).toMatchObject({ lastMessagePreview: null, adCtwaClid: null });
  });
});
