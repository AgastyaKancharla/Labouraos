import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'crypto';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WHATSAPP_PROVIDER } from '../../common/whatsapp/whatsapp.interface';
import { MockWhatsAppProvider } from '../../common/whatsapp/mock-whatsapp.provider';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';
import { cleanupWhatsAppData } from './whatsapp-retention';

const APP_SECRET = 'whatsapp_app_secret_for_e2e_tests_32ch';
/** Wednesday 14 July 2027, 11:00 IST: a date no other suite opens attendance days on. */
const DAY_11 = new Date('2027-07-14T05:30:00.000Z');
const DAY = new Date('2027-07-14T00:00:00.000Z');
const MIN = 60_000;

class FrozenClock {
  at = DAY_11;
  now(): Date {
    return this.at;
  }
}

describe('WhatsApp inbox phase 2 (18 Dec 2026): reply to a message (quote) and search inside a chat', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const clock = new FrozenClock();
  const provider = new MockWhatsAppProvider();
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const convIds: string[] = [];
  let n = 0;
  let wamid = 0;
  const newPhone = () => `+9173${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;

  type S = { id: string; role: string; code: string };
  let ceo: S;
  let manager: S;
  let tl: S;
  let otherTl: S;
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
        code: `WRS-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`,
        name: `Quote ${role} ${i}`,
        email: `wrs-${role}-${stamp}-${i}@laboura.local`,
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

  /** A signed webhook delivery carrying the given message objects. */
  function deliver(phone: string, messages: Array<Record<string, unknown>>) {
    const from = phone.replace('+', '');
    const raw = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: 'WABA', changes: [{ field: 'messages', value: {
        messaging_product: 'whatsapp',
        metadata: { display_phone_number: '918000000000', phone_number_id: '1' },
        contacts: [{ profile: { name: 'Quote Person' }, wa_id: from }],
        messages: messages.map((m) => ({ from, timestamp: String(Math.floor(clock.now().getTime() / 1000)), ...m })),
        statuses: [],
      } }] }],
    });
    const sig = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    return api().post('/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(raw);
  }
  const text = (body: string, id = `wamid.rs.${stamp}.${(wamid += 1)}`) => ({ id, type: 'text', text: { body } });

  /** A chat held by agent A with its window open, made directly (no details bot in the way). */
  async function chat(assignedStaffId: string | null = agentA.id) {
    const c = await prisma.whatsAppConversation.create({
      data: { phone: newPhone(), profileName: 'Search Person', assignedStaffId, lastInboundAt: clock.now(), lastMessageAt: clock.now() },
    });
    convIds.push(c.id);
    return c;
  }

  beforeAll(async () => {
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
    ceo = await makeStaff('ceo');
    manager = await makeStaff('manager', ceo);
    tl = await makeStaff('team_lead', manager);
    otherTl = await makeStaff('team_lead', manager);
    agentA = await makeStaff('call_agent', tl);
    agentB = await makeStaff('call_agent', tl);
    fieldAgent = await makeStaff('field_agent', tl);
    finance = await makeStaff('finance', ceo);
    // Only agent A is on shift, so every new chat goes to him.
    await prisma.attendanceDay.create({ data: { staffId: agentA.id, date: DAY, loginAt: clock.now(), dayType: 'open' } });
  }, 120000);

  afterAll(async () => {
    const delivered = await prisma.whatsAppConversation.findMany({ where: { phone: { startsWith: `+9173${stamp.slice(-6)}` } }, select: { id: true } });
    const ids = [...new Set([...convIds, ...delivered.map((c) => c.id)])];
    await prisma.notification.deleteMany({ where: { OR: [{ recipientStaffId: { in: staffIds } }, { subjectId: { in: ids } }] } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: ids } } });
    await prisma.messageLog.deleteMany({ where: { OR: [{ subjectId: { in: ids } }, { relatedId: { in: ids } }] } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const reply = (who: S, conversationId: string, body: Record<string, unknown>) =>
    api().post(`/whatsapp/conversations/${conversationId}/reply`).set('Authorization', bearer(who)).send(body);

  // ---------------------------------------------------------------- reply to a message

  describe('reply to a message', () => {
    let phone: string;
    let conversationId: string;
    let incomingId: string;
    let incomingWamid: string;

    beforeAll(async () => {
      phone = newPhone();
      incomingWamid = `wamid.rs.${stamp}.quoted`;
      await deliver(phone, [text('Can I start on Monday?', incomingWamid)]).expect(200);
      const c = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone } });
      conversationId = c.id;
      incomingId = (await prisma.whatsAppMessage.findUniqueOrThrow({ where: { providerMessageId: incomingWamid } })).id;
      clock.at = new Date(DAY_11.getTime() + MIN);
    });

    it('a reply that quotes a message goes to Meta with its context, keeps the link on our row, and the thread shows the quote on our bubble', async () => {
      const before = provider.textReplies.length;
      const res = await reply(agentA, conversationId, { text: 'Yes, Monday works', replyToMessageId: incomingId }).expect(200);
      expect(res.body).toEqual({ sent: true });
      expect(provider.textReplies.length).toBe(before + 1);
      const sent = provider.textReplies[provider.textReplies.length - 1]!;
      expect(sent.replyToProviderMessageId).toBe(incomingWamid);
      const row = await prisma.whatsAppMessage.findUniqueOrThrow({ where: { providerMessageId: sent.messageId } });
      expect(row).toMatchObject({ direction: 'out', kind: 'text', body: 'Yes, Monday works', status: 'sent', sentByStaffId: agentA.id, replyToProviderId: incomingWamid });

      const thread = await api().get(`/whatsapp/conversations/${conversationId}`).set('Authorization', bearer(agentA)).expect(200);
      expect(thread.body.hasMoreAfter).toBe(false);
      const ours = thread.body.messages.find((m: { id: string }) => m.id === row.id);
      expect(ours.replyTo).toEqual({ id: incomingId, text: 'Can I start on Monday?', direction: 'in' });
      expect(ours.canQuote).toBe(true);
      expect(thread.body.messages.find((m: { id: string }) => m.id === incomingId)).toMatchObject({ canQuote: true, replyTo: null });
    });

    it('a plain reply (or an empty quote) carries no context; our own sent message can be quoted too', async () => {
      await reply(agentA, conversationId, { text: 'Plain words' }).expect(200);
      expect(provider.textReplies[provider.textReplies.length - 1]!.replyToProviderMessageId).toBeNull();
      await reply(agentA, conversationId, { text: 'Empty quote', replyToMessageId: '' }).expect(200);
      expect(provider.textReplies[provider.textReplies.length - 1]!.replyToProviderMessageId).toBeNull();
      const plain = await prisma.whatsAppMessage.findFirstOrThrow({ where: { conversationId, body: 'Plain words' } });
      expect(plain.replyToProviderId).toBeNull();

      await reply(agentA, conversationId, { text: 'Adding to what I said', replyToMessageId: plain.id }).expect(200);
      expect(provider.textReplies[provider.textReplies.length - 1]!.replyToProviderMessageId).toBe(plain.providerMessageId);
      const thread = await api().get(`/whatsapp/conversations/${conversationId}`).set('Authorization', bearer(agentA)).expect(200);
      expect(thread.body.messages.find((m: { text: string }) => m.text === 'Adding to what I said').replyTo).toEqual({ id: plain.id, text: 'Plain words', direction: 'out' });
    });

    it('a quote from another chat, an unknown id or a message that never reached WhatsApp is 400 and nothing is sent', async () => {
      const other = await chat();
      const foreign = await prisma.whatsAppMessage.create({ data: { conversationId: other.id, direction: 'in', kind: 'text', body: 'Other chat', providerMessageId: `wamid.rs.${stamp}.foreign`, status: 'received', createdAt: clock.now() } });
      const unsent = await prisma.whatsAppMessage.create({ data: { conversationId, direction: 'out', kind: 'text', body: 'Never went', templateName: 'free_text', status: 'failed', sentByStaffId: agentA.id, createdAt: clock.now() } });
      const sentBefore = provider.sentMessages.length;
      const rowsBefore = await prisma.whatsAppMessage.count({ where: { conversationId } });
      // WhatsApp reply body:replyToMessageId: a message of another chat is refused (400) and never quoted
      await reply(agentA, conversationId, { text: 'Wrong chat', replyToMessageId: foreign.id }).expect(400);
      expect(await prisma.whatsAppMessage.findMany({ where: { replyToProviderId: foreign.providerMessageId } })).toEqual([]);
      await reply(agentA, conversationId, { text: 'Unknown', replyToMessageId: 'not-a-message' }).expect(400);
      await reply(agentA, conversationId, { text: 'Not text', replyToMessageId: 42 }).expect(400);
      await reply(agentA, conversationId, { text: 'Object', replyToMessageId: { id: incomingId } }).expect(400);
      const never = await reply(agentA, conversationId, { text: 'Never sent', replyToMessageId: unsent.id }).expect(400);
      expect(never.body.code).toBe('CANNOT_QUOTE');
      expect(provider.sentMessages.length).toBe(sentBefore);
      expect(await prisma.whatsAppMessage.count({ where: { conversationId } })).toBe(rowsBefore);
      // The thread says which messages can be quoted.
      const thread = await api().get(`/whatsapp/conversations/${conversationId}`).set('Authorization', bearer(agentA)).expect(200);
      expect(thread.body.messages.find((m: { id: string }) => m.id === unsent.id).canQuote).toBe(false);
    });

    it('the same people as a reply: another agent is 404, roles without the inbox are 403', async () => {
      await reply(agentB, conversationId, { text: 'Not mine', replyToMessageId: incomingId }).expect(404);
      await reply(fieldAgent, conversationId, { text: 'x', replyToMessageId: incomingId }).expect(403);
      await reply(finance, conversationId, { text: 'x', replyToMessageId: incomingId }).expect(403);
      // A Team Lead over the agent may answer with a quote (wave 1's act rule).
      await reply(tl, conversationId, { text: 'From the team lead', replyToMessageId: incomingId }).expect(200);
      expect(provider.textReplies[provider.textReplies.length - 1]!.replyToProviderMessageId).toBe(incomingWamid);
    });

    it('a retry of a failed reply keeps its quote (on the new row and to Meta)', async () => {
      const failed = await prisma.whatsAppMessage.create({
        data: { conversationId, direction: 'out', kind: 'text', body: 'Quoted and failed', templateName: 'free_text', status: 'failed', sentByStaffId: agentA.id, replyToProviderId: incomingWamid, createdAt: clock.now() },
      });
      const ok = await api().post(`/whatsapp/messages/${failed.id}/retry`).set('Authorization', bearer(agentA)).expect(200);
      expect(provider.textReplies[provider.textReplies.length - 1]!.replyToProviderMessageId).toBe(incomingWamid);
      const copy = await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: ok.body.id } });
      expect(copy).toMatchObject({ status: 'sent', body: 'Quoted and failed', replyToProviderId: incomingWamid });
      const thread = await api().get(`/whatsapp/conversations/${conversationId}`).set('Authorization', bearer(agentA)).expect(200);
      expect(thread.body.messages.find((m: { id: string }) => m.id === copy.id).replyTo).toMatchObject({ id: incomingId, text: 'Can I start on Monday?' });
    });

    it('a template never carries a quote, and after 24 hours a quoted reply is refused like any reply', async () => {
      clock.at = new Date(DAY_11.getTime() + 25 * 60 * MIN);
      const closed = await reply(agentA, conversationId, { text: 'Too late', replyToMessageId: incomingId }).expect(409);
      expect(closed.body.code).toBe('WINDOW_CLOSED');
      const texts = provider.textReplies.length;
      await api().post(`/whatsapp/conversations/${conversationId}/template`).set('Authorization', bearer(agentA)).send({ template: 'whatsapp_follow_up', replyToMessageId: incomingId }).expect(200);
      expect(provider.textReplies.length).toBe(texts);
      const template = await prisma.whatsAppMessage.findFirstOrThrow({ where: { conversationId, kind: 'template' }, orderBy: { createdAt: 'desc' } });
      expect(template.replyToProviderId).toBeNull();
      const thread = await api().get(`/whatsapp/conversations/${conversationId}`).set('Authorization', bearer(agentA)).expect(200);
      expect(thread.body.messages.find((m: { id: string }) => m.id === template.id).replyTo).toBeNull();
      clock.at = DAY_11;
    });
  });

  // ---------------------------------------------------------------- search inside a chat

  describe('search inside a chat', () => {
    let c: { id: string; phone: string };
    const word = `zebra${stamp.slice(-5)}`;
    const search = (who: S, id: string, q?: string) => {
      const r = api().get(`/whatsapp/conversations/${id}/search`).set('Authorization', bearer(who));
      return q === undefined ? r : r.query({ q });
    };

    beforeAll(async () => {
      c = await chat();
      const at = (m: number) => new Date(DAY_11.getTime() - (200 - m) * MIN);
      await prisma.whatsAppMessage.createMany({
        data: [
          { conversationId: c.id, direction: 'in', kind: 'text', body: `I want a COOK job, ${word}`, status: 'received', createdAt: at(1) },
          { conversationId: c.id, direction: 'out', kind: 'text', body: `Which area for the cook ${word} job?`, templateName: 'free_text', status: 'read', sentByStaffId: agentA.id, createdAt: at(2) },
          { conversationId: c.id, direction: 'in', kind: 'other', body: `[image] my Cook ${word} certificate`, mediaType: 'image', mediaId: 'media-1', status: 'received', createdAt: at(3) },
          { conversationId: c.id, direction: 'in', kind: 'text', body: null, status: 'received', createdAt: at(4) },
          { conversationId: c.id, direction: 'in', kind: 'text', body: 'I am 100% sure', status: 'received', createdAt: at(5) },
          { conversationId: c.id, direction: 'in', kind: 'text', body: 'Salary 1000 rupees', status: 'received', createdAt: at(6) },
          { conversationId: c.id, direction: 'in', kind: 'text', body: `${'Long words before. '.repeat(10)}here is the ${word} in the middle${' and more after it.'.repeat(10)}`, status: 'received', createdAt: at(7) },
          ...Array.from({ length: 60 }, (_, i) => ({ conversationId: c.id, direction: 'in', kind: 'text', body: `match me ${i}`, status: 'received', createdAt: at(10 + i) })),
        ],
      });
      const other = await chat();
      await prisma.whatsAppMessage.create({ data: { conversationId: other.id, direction: 'in', kind: 'text', body: `cook ${word} elsewhere`, status: 'received', createdAt: clock.now() } });
    });

    it('finds text and media captions of THIS chat, case-insensitive, newest first, with time and a snippet', async () => {
      const res = await search(agentA, c.id, word.toUpperCase()).expect(200);
      expect(res.body.more).toBe(false);
      expect(res.body.rows.map((r: { snippet: string }) => r.snippet)).toEqual([
        expect.stringContaining(`here is the ${word} in the middle`),
        `📷 Photo my Cook ${word} certificate`,
        `Which area for the cook ${word} job?`,
        `I want a COOK job, ${word}`,
      ]);
      const [long, photo] = res.body.rows as Array<{ id: string; direction: string; kind: string; at: string; snippet: string }>;
      expect(Array.from(long.snippet).length).toBeLessThanOrEqual(122);
      expect(long.snippet.startsWith('…') && long.snippet.endsWith('…')).toBe(true);
      expect(photo).toMatchObject({ direction: 'in', kind: 'other' });
      expect(new Date(photo.at).toISOString()).toBe(photo.at);
      expect(Object.keys(photo).sort()).toEqual(['at', 'direction', 'id', 'kind', 'snippet']);
    });

    it('% and _ are matched as themselves; the words are trimmed; fewer than 2 or more than 100 characters is 400', async () => {
      const pct = await search(agentA, c.id, '0%').expect(200);
      expect(pct.body.rows.map((r: { snippet: string }) => r.snippet)).toEqual(['I am 100% sure']);
      expect((await search(agentA, c.id, '1_0').expect(200)).body.rows).toEqual([]);
      expect((await search(agentA, c.id, '  100%  ').expect(200)).body.rows).toHaveLength(1);
      await search(agentA, c.id, 'a').expect(400);
      await search(agentA, c.id, '  a  ').expect(400);
      await search(agentA, c.id).expect(400);
      await search(agentA, c.id, 'x'.repeat(101)).expect(400);
      await search(agentA, c.id, 'x'.repeat(100)).expect(200);
    });

    it('at most 50 results, the newest first, and says when there were more', async () => {
      const res = await search(agentA, c.id, 'match me').expect(200);
      expect(res.body.rows).toHaveLength(50);
      expect(res.body.more).toBe(true);
      expect(res.body.rows[0].snippet).toBe('match me 59');
      expect(res.body.rows[49].snippet).toBe('match me 10');
    });

    it('the same people as opening the chat: seniors over the agent and the CEO may; another agent and another team\'s lead get 404; other roles 403', async () => {
      for (const who of [tl, manager, ceo]) expect((await search(who, c.id, word).expect(200)).body.rows).toHaveLength(4);
      // WhatsApp search: another agent's conversation is 404
      await search(agentB, c.id, word).expect(404);
      await search(otherTl, c.id, word).expect(404);
      await search(fieldAgent, c.id, word).expect(403);
      await search(finance, c.id, word).expect(403);
      await api().get(`/whatsapp/conversations/${c.id}/search`).query({ q: word }).expect(401);
      await search(agentA, 'not-a-chat', word).expect(404);
      // An unassigned chat is open to every call agent (as opening it is).
      const free = await chat(null);
      await prisma.whatsAppMessage.create({ data: { conversationId: free.id, direction: 'in', kind: 'text', body: `free ${word}`, status: 'received', createdAt: clock.now() } });
      expect((await search(agentB, free.id, word).expect(200)).body.rows).toHaveLength(1);
      expect((await search(otherTl, free.id, word).expect(200)).body.rows).toHaveLength(1);
    });

    it('never puts the typed words in the audit log', async () => {
      await search(ceo, c.id, word).expect(200);
      const rows = await prisma.auditLog.findMany({ where: { actorId: { in: staffIds } } });
      expect(JSON.stringify(rows)).not.toContain(word);
    });

    it('never finds text removed by retention or anonymisation', async () => {
      const gone = await chat();
      const old = new Date(clock.now().getTime() - 400 * 24 * 60 * MIN);
      await prisma.whatsAppMessage.create({ data: { conversationId: gone.id, direction: 'in', kind: 'text', body: `old ${word}`, status: 'received', createdAt: old } });
      await prisma.whatsAppConversation.update({ where: { id: gone.id }, data: { lastInboundAt: old, lastMessageAt: old } });
      expect((await search(agentA, gone.id, word).expect(200)).body.rows).toHaveLength(1);
      await cleanupWhatsAppData(prisma, clock.now(), false, async () => new Set());
      expect((await search(agentA, gone.id, word).expect(200)).body.rows).toEqual([]);
      // An anonymised chat finds nothing, whatever is left on its rows.
      const anon = await chat();
      await prisma.whatsAppMessage.create({ data: { conversationId: anon.id, direction: 'in', kind: 'text', body: `left ${word}`, status: 'received', createdAt: clock.now() } });
      await prisma.whatsAppConversation.update({ where: { id: anon.id }, data: { phone: `anon:${anon.id}` } });
      expect((await search(agentA, anon.id, word).expect(200)).body.rows).toEqual([]);
    });
  });

  // ---------------------------------------------------------------- the page around a message

  describe('the thread around a message', () => {
    let c: { id: string };
    const ids: string[] = [];

    beforeAll(async () => {
      c = await chat();
      const base = DAY_11.getTime() - 300 * MIN;
      for (let i = 0; i < 120; i += 1) {
        const m = await prisma.whatsAppMessage.create({ data: { conversationId: c.id, direction: i % 2 ? 'out' : 'in', kind: 'text', body: `m${i}`, status: i % 2 ? 'sent' : 'received', providerMessageId: `wamid.rs.${stamp}.a${i}`, createdAt: new Date(base + i * 1000) } });
        ids.push(m.id);
      }
    });

    const around = (who: S, id: string, query: Record<string, string | number>) =>
      api().get(`/whatsapp/conversations/${c.id}`).query(query).set('Authorization', bearer(who)).then((r) => ({ r, texts: (r.body.messages ?? []).map((m: { text: string }) => m.text) as string[] }));

    it('returns a page with the message in the middle, ascending, with hasMore before and after', async () => {
      const { r, texts } = await around(agentA, c.id, { around: ids[60]!, limit: 11 });
      expect(r.status).toBe(200);
      expect(texts).toEqual(['m55', 'm56', 'm57', 'm58', 'm59', 'm60', 'm61', 'm62', 'm63', 'm64', 'm65']);
      expect(r.body).toMatchObject({ hasMore: true, hasMoreAfter: true });
    });

    it('at the start or the end of the chat the page is shorter on that side and says there is no more', async () => {
      const start = await around(agentA, c.id, { around: ids[2]!, limit: 11 });
      expect(start.texts).toEqual(['m0', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7']);
      expect(start.r.body).toMatchObject({ hasMore: false, hasMoreAfter: true });
      const end = await around(agentA, c.id, { around: ids[118]!, limit: 11 });
      expect(end.texts).toEqual(['m113', 'm114', 'm115', 'm116', 'm117', 'm118', 'm119']);
      expect(end.r.body).toMatchObject({ hasMore: true, hasMoreAfter: false });
      const one = await around(agentA, c.id, { around: ids[60]!, limit: 1 });
      expect(one.texts).toEqual(['m60']);
      expect(one.r.body).toMatchObject({ hasMore: true, hasMoreAfter: true });
    });

    it('50 by default and at most 100; older pages load from its first message with before', async () => {
      const page = await around(agentA, c.id, { around: ids[60]! });
      expect(page.texts).toHaveLength(50);
      expect(page.texts[0]).toBe('m36');
      expect(page.texts).toContain('m60');
      const big = await around(agentA, c.id, { around: ids[60]!, limit: 500 });
      expect(big.texts).toHaveLength(100);
      const older = await around(agentA, c.id, { before: page.r.body.messages[0].id, limit: 50 });
      expect(older.texts[older.texts.length - 1]).toBe('m35');
    });

    it('400 for a message of another chat, an unknown id, or before and around together; 404 for a chat the agent may not see', async () => {
      const other = await chat();
      const foreign = await prisma.whatsAppMessage.create({ data: { conversationId: other.id, direction: 'in', kind: 'text', body: 'x', status: 'received', createdAt: clock.now() } });
      expect((await around(agentA, c.id, { around: foreign.id })).r.status).toBe(400);
      expect((await around(agentA, c.id, { around: 'nope' })).r.status).toBe(400);
      expect((await around(agentA, c.id, { around: ids[60]!, before: ids[70]! })).r.status).toBe(400);
      expect((await around(agentB, c.id, { around: ids[60]! })).r.status).toBe(404);
      expect((await around(fieldAgent, c.id, { around: ids[60]! })).r.status).toBe(403);
      expect((await around(tl, c.id, { around: ids[60]!, limit: 3 })).texts).toEqual(['m59', 'm60', 'm61']);
    });
  });
});
