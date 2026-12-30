import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { wipeContactTraces } from '../../common/anonymisation/contact-traces';
import { PrismaService } from '../../common/prisma/prisma.service';
import { cleanupWhatsAppData } from '../whatsapp-inbox/whatsapp-retention';
import { WhatsAppInboxClock } from '../whatsapp-inbox/whatsapp-inbox.clock';
import { SalesBotReviewService } from './sales-bot-review.service';
import { SMALL_MODEL } from './sales-bot.rules';
import { SalesBotService } from './sales-bot.service';

/** Wednesday 10 March 2032, 11 AM in India: far from every other test's days, so "the newest chats" are only ours. */
const START = new Date('2032-03-10T05:30:00.000Z');
const [YESTERDAY, TODAY] = ['2032-03-09', '2032-03-10'];
const HOUR = 60 * 60_000;

type Answer = Record<string, unknown>;
interface Asked { model: string; system: { text: string }[]; messages: { content: string }[] }
const answer = (over: Answer = {}): Answer => ({ wanted: 'A driver job', reasonNotRegistered: 'does_not_trust', doubts: ['is_it_real'], mistakes: [], mood: 'neutral', summary: 'He asked about the charge and stopped.', suggestion: '', ...over });

/** The model's answers are written here: this proves what the SOFTWARE does with a review, not how well the model judges. */
describe('Inyora reviews her own chats (owner, 29 Dec 2026, switch sales_bot_reviews)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let reviews: SalesBotReviewService;
  const clock = { at: START, now: () => clock.at };
  const stamp = String(Date.now()).slice(-6);
  const phones: string[] = [];
  const staffIds: Record<string, string> = {};
  const seekerIds: string[] = [];
  const saved: Record<string, string | undefined> = {};
  const realFetch = global.fetch;
  /** What the pretend model says for a chat that holds these words; otherwise the plain answer. */
  let answers: [string, Answer | 'down'][] = [];
  let asked: Asked[] = [];
  let atOnce = 0;
  let mostAtOnce = 0;

  const setSwitch = async (key: string, value: string) => {
    await prisma.runtimeSwitch.upsert({ where: { key }, create: { key, value }, update: { value } });
    (reviews as unknown as { switches: { cache: Map<string, unknown> } }).switches.cache.clear();
  };
  const ago = (hours: number) => new Date(clock.at.getTime() - hours * HOUR);

  /** One chat: they wrote, she answered, they wrote again, she wrote last `quietHours` ago. */
  async function chat(words: string, quietHours: number, over: { status?: string; test?: boolean; startedAt?: Date; name?: string; subjectId?: string } = {}) {
    const phone = `+9176${stamp}${String(phones.length + 10)}`;
    phones.push(phone);
    const last = ago(quietHours);
    const before = (minutes: number) => new Date(last.getTime() - minutes * 60_000);
    const startedAt = over.startedAt ?? before(20);
    const sent = { direction: 'out', status: 'sent' };
    const conversation = await prisma.whatsAppConversation.create({
      data: {
        phone, profileName: over.name ?? `Person ${phones.length}`, lastInboundAt: before(5), lastMessageAt: last, lastOutboundAt: last, createdAt: startedAt,
        subjectType: over.subjectId ? 'job_seeker' : undefined, subjectId: over.subjectId,
        messages: {
          create: [
            { direction: 'in', kind: 'text', body: `Hi ${words}`, status: 'received', createdAt: before(21) },
            { ...sent, kind: 'bot', templateName: 'sales_bot', body: 'Inyora here. Which side do you stay?', createdAt: before(20) },
            { ...sent, kind: 'text', sentByStaffId: staffIds.call_agent, body: 'Hello from the office', createdAt: before(15) },
            { direction: 'in', kind: 'text', body: 'Jayanagar. Call me on 98765 43210, see https://example.com/x', status: 'received', createdAt: before(5) },
            { ...sent, kind: 'bot', templateName: 'sales_bot', body: 'This one did not go', status: 'failed', createdAt: before(2) },
            { ...sent, kind: 'bot', templateName: 'sales_bot', body: 'Total is ₹499, ₹99 first. Is that fine?', createdAt: last },
          ],
        },
        salesBotChat: { create: { side: 'job_seeker', status: over.status ?? 'active', test: over.test ?? false, lastBotAt: last, createdAt: startedAt, endedAt: over.status ? last : null } },
      },
      include: { salesBotChat: true },
    });
    return { id: conversation.id, chatId: conversation.salesBotChat!.id, phone };
  }
  const reviewOf = (chatId: string) => prisma.salesBotReview.findUnique({ where: { chatId } });
  const get = (path: string, role = 'ceo') => request(app.getHttpServer()).get(`/sales-bot/reviews${path}`).set('Authorization', `Bearer ${app.get(JwtService).sign({ sub: staffIds[role], role, code: 'x', email: null })}`);
  const clean = () => prisma.whatsAppConversation.deleteMany({ where: { phone: { in: phones } } });

  beforeAll(async () => {
    for (const [k, v] of Object.entries({ ANTHROPIC_API_KEY: 'pretend-key' })) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
    global.fetch = (async (url: unknown, init?: { body?: string }) => {
      if (!String(url).includes('api.anthropic.com')) return realFetch(url as string, init as RequestInit);
      const body = init?.body ?? '{}';
      asked.push(JSON.parse(body) as Asked);
      atOnce += 1;
      mostAtOnce = Math.max(mostAtOnce, atOnce);
      await new Promise((resolve) => setTimeout(resolve, 15));
      atOnce -= 1;
      const said = answers.find(([words]) => body.includes(words))?.[1] ?? answer();
      if (said === 'down') return new Response('{}', { status: 529 });
      return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(said) }], usage: { input_tokens: 3000, output_tokens: 400 } }), { status: 200 });
    }) as typeof fetch;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(WhatsAppInboxClock).useValue(clock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    reviews = app.get(SalesBotReviewService);
    app.get(SalesBotService).autoRun = false;
    await prisma.salesBotCall.deleteMany({});
    for (const role of ['ceo', 'call_agent', 'manager']) {
      staffIds[role] = (await prisma.staff.create({ data: { code: `SRV-${role}-${stamp}`, name: `Review ${role}`, email: `srv-${role}-${stamp}@laboura.local`, passwordHash: 'x', role, status: 'active' } })).id;
    }
  }, 120000);

  beforeEach(async () => {
    answers = [];
    asked = [];
    mostAtOnce = 0;
    clock.at = START;
    await clean();
    await setSwitch('sales_bot_reviews', 'on');
  });

  afterAll(async () => {
    global.fetch = realFetch;
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: ['sales_bot', 'sales_bot_reviews'] } } });
    await clean();
    await prisma.salesBotCall.deleteMany({});
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.notification.deleteMany({ where: { kind: 'inyora_yesterday' } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: Object.values(staffIds) } } });
    await prisma.staff.deleteMany({ where: { id: { in: Object.values(staffIds) } } });
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await app.close();
  });

  it('switched off (as delivered): no chat goes to the AI company and no bell comes', async () => {
    await prisma.runtimeSwitch.deleteMany({ where: { key: 'sales_bot_reviews' } });
    (reviews as unknown as { switches: { cache: Map<string, unknown> } }).switches.cache.clear();
    await chat('need work', 4);
    expect(await reviews.sweep(clock.at)).toBe(0);
    expect(asked).toHaveLength(0);
    expect(await prisma.notification.count({ where: { kind: 'inyora_yesterday' } })).toBe(0);
  });

  it('reviews a chat that ended or went quiet, by the small model, with our records as facts and no private number', async () => {
    const quiet = await chat('quiet one', 4);
    const ended = await chat('ended one', 0.1, { status: 'handed_over' });
    const others = [await chat('talking now', 1), await chat('test number', 5, { test: true }), await chat('long ago', 24 * 100)];
    answers = [['ended one', answer({ reasonNotRegistered: 'wants_call_or_visit', mistakes: [{ kind: 'too_long', what: 'She wrote too much. Number 98765 43210.' }], suggestion: 'Offer the visit first.' })]];
    expect(await reviews.sweep(clock.at)).toBe(2);

    expect(asked.map((a) => a.model)).toEqual([SMALL_MODEL, SMALL_MODEL]);
    const sent = asked.find((a) => a.messages[0].content.includes('ended one'))!.messages[0].content;
    expect(sent).toContain('Now: With our team.');
    expect(sent).toContain('Paid: no.');
    expect(sent).toContain('[hidden number]');
    expect(sent).toContain('"who":"staff"');
    expect(sent).not.toContain('This one did not go');
    expect(JSON.stringify(asked)).not.toMatch(/98765|example\.com|\+9176/);
    expect(await reviewOf(ended.chatId)).toMatchObject({ outcome: 'with_team', reasonNotRegistered: 'wants_call_or_visit', doubts: ['is_it_real'], mistakes: [{ kind: 'too_long', what: 'She wrote too much. Number [hidden number].' }], suggestion: 'Offer the visit first.', model: SMALL_MODEL, lastMessageAt: ago(0.1) });
    expect(await reviewOf(quiet.chatId)).toMatchObject({ outcome: 'stopped_answering', suggestion: null });
    for (const o of others) expect(await reviewOf(o.chatId)).toBeNull();
    // Its cost counts against the same money limit: 3,000 in and 400 out on the small model.
    expect((await prisma.salesBotCall.findFirstOrThrow({ where: { chatId: ended.chatId } })).costMicros).toBe(500);

    // Nothing new was written: not read again.
    expect(await reviews.sweep(clock.at)).toBe(0);
    expect(asked).toHaveLength(2);
  });

  it('a chat that goes on is reviewed again after 3 quiet hours, in the same row', async () => {
    const c = await chat('comes back', 4);
    await reviews.sweep(clock.at);
    await prisma.whatsAppConversation.update({ where: { id: c.id }, data: { lastMessageAt: clock.at, lastInboundAt: clock.at } });
    clock.at = new Date(START.getTime() + 2 * HOUR);
    expect(await reviews.sweep(clock.at)).toBe(0);
    clock.at = new Date(START.getTime() + 3 * HOUR);
    answers = [['comes back', answer({ reasonNotRegistered: 'only_asking' })]];
    expect(await reviews.sweep(clock.at)).toBe(1);
    expect(await reviewOf(c.chatId)).toMatchObject({ reasonNotRegistered: 'only_asking', lastMessageAt: START });
    expect(await prisma.salesBotReview.count({ where: { chatId: c.chatId } })).toBe(1);
  });

  it('at most 20 in one run and 3 at the same time, the newest first', async () => {
    const all = [];
    for (let i = 0; i < 22; i += 1) all.push(await chat(`person-${i}-`, 4 + i));
    expect(await reviews.sweep(clock.at)).toBe(20);
    expect(asked).toHaveLength(20);
    expect(mostAtOnce).toBe(3);
    for (const [i, c] of all.entries()) expect([i, Boolean(await reviewOf(c.chatId))]).toEqual([i, i < 20]);
    expect(await reviews.sweep(clock.at)).toBe(2);
  });

  it('never uses the last $5: that money is for answering people', async () => {
    await chat('money', 4);
    const spent = await prisma.salesBotCall.create({ data: { model: 'x', inputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 0, costMicros: 90_000_000 } });
    expect(await reviews.sweep(clock.at)).toBe(0);
    expect(asked).toHaveLength(0);
    await prisma.salesBotCall.update({ where: { id: spent.id }, data: { costMicros: 85_000_000 } });
    expect(await reviews.sweep(clock.at)).toBe(1);
    await prisma.salesBotCall.delete({ where: { id: spent.id } });
  });

  it('a chat that cannot be reviewed is tried again after an hour, three times, and never holds up the others', async () => {
    const bad = await chat('broken', 4);
    answers = [['broken', { nothing: 'useful' }]];
    for (const hours of [0, 0.5, 1, 2, 3, 4]) {
      clock.at = new Date(START.getTime() + hours * HOUR);
      await reviews.sweep(clock.at);
    }
    expect(asked).toHaveLength(3);
    const good = await chat('fine', 5);
    expect(await reviews.sweep(clock.at)).toBe(1);
    expect(await reviewOf(good.chatId)).not.toBeNull();
    expect(await reviewOf(bad.chatId)).toBeNull();
  });

  it('is the last step of her 2-minute job, and a failure in it stops nothing', async () => {
    await setSwitch('sales_bot', 'on');
    await chat('in the sweep', 4);
    const bot = app.get(SalesBotService);
    expect(await bot.sweep(clock.at)).toMatchObject({ reviewed: 1 });
    const broken = jest.spyOn(reviews, 'sweep').mockRejectedValueOnce(new Error('x'));
    expect(await bot.sweep(clock.at)).toMatchObject({ answered: 0, reviewed: 0 });
    broken.mockRestore();
    await setSwitch('sales_bot', 'off');
  });

  it('the report: every number equals its list, somebody who paid later is not counted as lost, the CEO only', async () => {
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-SRV${stamp}`, name: 'Paid Later', phone: `+9175${stamp}01`, minSalary: 1_400_000, maxSalary: 1_600_000, preferredCallWindowStart: '10:00', preferredCallWindowEnd: '18:00', status: 'consented' },
    });
    seekerIds.push(seeker.id);
    const later = await chat('pays later', 4, { subjectId: seeker.id });
    await chat('no money', 5, { name: '+91 98765 43210' });
    await chat('no money', 6);
    await chat('not trusting', 7);
    const notYet = await chat('still talking', 1);
    answers = [['no money', answer({ reasonNotRegistered: 'no_money_now', doubts: ['why_pay_first', 'refund'], mistakes: [{ kind: 'pushy', what: 'She asked for the money twice.' }], suggestion: 'Say that they can come back any time.' })]];
    expect(await reviews.sweep(clock.at)).toBe(4);
    expect(await reviewOf(later.chatId)).toMatchObject({ outcome: 'stopped_answering', reasonNotRegistered: 'does_not_trust' });
    await prisma.jobSeeker.update({ where: { id: seeker.id }, data: { status: 'active', paymentReceivedAt: clock.at } });

    for (const path of ['', '/report', '/download']) for (const role of ['call_agent', 'manager']) await get(path, role).expect(403);
    const days = `from=${TODAY}&to=${TODAY}`;
    const { body } = await get(`/report?${days}`).expect(200);
    expect(body).toMatchObject({ talkedTo: 5, reviewed: 4, notReviewed: 1, days: [{ day: TODAY, talkedTo: 5 }] });
    expect(body.reasons).toEqual([{ key: 'no_money_now', count: 2 }, { key: 'does_not_trust', count: 1 }]);
    expect(body.mistakes).toMatchObject([{ kind: 'pushy', count: 2, examples: [{ what: 'She asked for the money twice.' }, {}] }]);
    expect(body.suggestions).toMatchObject([{ text: 'Say that they can come back any time.', count: 2 }]);
    for (const [name, list] of [['outcome', body.outcomes], ['reason', body.reasons], ['doubt', body.doubts], ['mistake', body.mistakes.map((m: { kind: string; count: number }) => ({ key: m.kind, count: m.count }))]] as const) {
      expect(list.length).toBeGreaterThan(0);
      for (const { key, count } of list) {
        const rows = (await get(`?${days}&${name}=${key}`).expect(200)).body;
        expect([name, key, rows.count, rows.rows.length]).toEqual([name, key, count, count]);
      }
    }
    const everyone = (await get(`?${days}`).expect(200)).body;
    expect(everyone.count).toBe(4);
    expect(everyone.rows.map((r: { conversationId: string }) => r.conversationId)).not.toContain(notYet.id);
    expect(JSON.stringify([body, everyone])).not.toMatch(/98765|\+9176/);
    await get(`?${days}&reason=aliens`).expect(400);
    await get('/report?from=yesterday').expect(400);
  });

  it('the download: every chat of the days, nothing private, no formula, one audit row, at most 31 days', async () => {
    await chat('need work\n=1+1, my father\'s number 91234 56789', 4, { name: '=HYPERLINK("http://bad.example","x")' });
    await chat('not reviewed yet', 1);
    await reviews.sweep(clock.at);
    const res = await get(`/download?from=${TODAY}&to=${TODAY}`).expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain(`inyora-chats-${TODAY}-to-${TODAY}.csv`);
    expect(res.text.charCodeAt(0)).toBe(0xfeff);
    const lines = res.text.trim().split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('Name,Code,She began,Where they are now');
    expect(res.text).toContain(`"'=HYPERLINK`);
    expect(res.text).toContain('Does not trust us yet');
    expect(res.text).toContain('Not reviewed yet');
    expect(res.text).toContain('Person: Hi need work =1+1, my father\'s number [hidden number] |');
    expect(res.text).toContain('Our staff: Hello from the office');
    expect(res.text).toContain('Inyora: Total is ₹499, ₹99 first. Is that fine?');
    expect(res.text).not.toMatch(/98765|91234|example\.com|\+9176|This one did not go/);
    const logs = await prisma.auditLog.findMany({ where: { actorId: staffIds.ceo, action: 'sales_bot.chats_exported' } });
    expect(logs).toHaveLength(1);
    expect(logs[0].after).toEqual({ rows: 2, from: TODAY, to: TODAY, format: 'csv' });
    await get('/download?from=2032-02-01&to=2032-03-02').expect(200);
    const long = await get('/download?from=2032-02-01&to=2032-03-03').expect(400);
    expect(long.headers['content-disposition']).toBeUndefined();
  });

  it('the morning bell: after 9 AM, once a day also after a restart, and it opens yesterday on the tab', async () => {
    const bells = () => prisma.notification.findMany({ where: { kind: 'inyora_yesterday', recipientStaffId: staffIds.ceo } });
    await prisma.notification.deleteMany({ where: { kind: 'inyora_yesterday' } });
    await chat('no money', 24);
    answers = [['no money', answer({ reasonNotRegistered: 'no_money_now' })]];
    clock.at = new Date(`${TODAY}T08:59:00+05:30`);
    await reviews.sweep(clock.at);
    expect(await bells()).toHaveLength(0);
    clock.at = new Date(`${TODAY}T09:01:00+05:30`);
    await reviews.sweep(clock.at);
    const [bell] = await bells();
    expect(bell).toMatchObject({ title: 'Inyora yesterday: talked to 1, registered 0, paid 0', body: 'Top reason not registered: No money now (1 of 1 chats reviewed).', link: `/ceo/inyora?tab=improve&p=custom&from=${YESTERDAY}&to=${YESTERDAY}` });
    // He pressed "Got it", the server started again, hours pass: still one.
    await prisma.notification.update({ where: { id: bell.id }, data: { clearedAt: clock.at, clearedReason: 'seen', openKey: null } });
    clock.at = new Date(`${TODAY}T23:00:00+05:30`);
    await reviews.sweep(clock.at);
    expect(await bells()).toHaveLength(1);
    expect(await prisma.notification.count({ where: { kind: 'inyora_yesterday', recipientStaffId: { in: [staffIds.manager, staffIds.call_agent] } } })).toBe(0);
  });

  it('what a review says goes with the conversation, and an erased chat is never reviewed again', async () => {
    const gone = { wanted: null, summary: null, suggestion: null, mistakes: [], reasonNotRegistered: 'does_not_trust' };
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-SRW${stamp}`, name: 'Erase Me', phone: `+9175${stamp}02`, minSalary: 1_400_000, maxSalary: 1_600_000, preferredCallWindowStart: '10:00', preferredCallWindowEnd: '18:00', status: 'consented' },
    });
    seekerIds.push(seeker.id);
    const [erased, old, stays] = [await chat('erase me', 4, { subjectId: seeker.id }), await chat('one year', 5), await chat('stays', 6)];
    await reviews.sweep(clock.at);
    await wipeContactTraces(prisma, 'job_seeker', seeker.id, [seeker.phone]);
    phones.push(`anon:${erased.id}`);
    expect(await reviewOf(erased.chatId)).toMatchObject(gone);
    await prisma.salesBotReview.delete({ where: { chatId: erased.chatId } });
    asked = [];
    await reviews.sweep(clock.at);
    expect(asked).toHaveLength(0);

    // With today's real date, as at night: with this test's far day the job would clear every other test's chats.
    const longAgo = new Date(Date.now() - 400 * 24 * HOUR);
    await prisma.whatsAppMessage.updateMany({ where: { conversationId: old.id }, data: { createdAt: longAgo } });
    await prisma.whatsAppConversation.update({ where: { id: old.id }, data: { lastInboundAt: longAgo, lastMessageAt: longAgo } });
    await cleanupWhatsAppData(prisma, new Date(), false, async () => new Set());
    expect(await reviewOf(old.chatId)).toMatchObject(gone);
    expect(await reviewOf(stays.chatId)).toMatchObject({ summary: 'He asked about the charge and stopped.' });
  });
});
