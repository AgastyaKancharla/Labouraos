import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WhatsAppInboxClock } from '../whatsapp-inbox/whatsapp-inbox.clock';
import { LEARN_AFTER } from './sales-bot-lessons.rules';
import { SalesBotLessonsService } from './sales-bot-lessons.service';
import { BIG_MODEL } from './sales-bot.rules';
import { SalesBotService } from './sales-bot.service';

/** Tuesday 20 April 2032, 11 AM in India: far from every other test's days, so the counted people are only ours. */
const START = new Date('2032-04-20T05:30:00.000Z');
const HOUR = 60 * 60_000;
const TRUST = 'When they fear a cheat, first agree that being careful is right, then name one thing they can check themselves.';
const STUCK = 'When somebody is stuck on the page, ask what they see there before you explain anything.';
interface Asked { model: string; system: { text: string }[]; messages: { content: string }[] }

/** The model's answers are written here: this proves what the SOFTWARE does with a lesson, not how good the lesson is. */
describe('Inyora learns by herself (owner, 31 Dec 2026, switch sales_bot_learning)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let lessons: SalesBotLessonsService;
  const clock = { at: START, now: () => clock.at };
  const stamp = String(Date.now()).slice(-6);
  const staffIds: Record<string, string> = {};
  const saved = process.env.ANTHROPIC_API_KEY;
  const realFetch = global.fetch;
  let people = 0;
  let writes: { text: string; why: string }[] = [];
  let refuses: string[] = [];
  let down = false;
  let whileThinking: (() => Promise<unknown>) | null = null;
  let asked: Asked[] = [];

  const setSwitch = async (key: string, value: string) => {
    await prisma.runtimeSwitch.upsert({ where: { key }, create: { key, value }, update: { value } });
    (lessons as unknown as { switches: { cache: Map<string, unknown> } }).switches.cache.clear();
  };
  const forget = () => Object.assign(lessons as unknown as Record<string, unknown>, { notBefore: 0, checkedAt: 0 });
  /** `count` people who began at this time and answered; the first `linked` of them got the link. Each chat is reviewed. */
  async function chats(count: number, linked: number, startedAt: Date, reviewedAt = clock.at) {
    for (let i = 0; i < count; i += 1) {
      people += 1;
      await prisma.whatsAppConversation.create({
        data: {
          phone: `+9169${stamp}${String(people).padStart(4, '0')}`, profileName: 'Somashekar', lastInboundAt: new Date(startedAt.getTime() + 60_000), lastMessageAt: new Date(startedAt.getTime() + 120_000), createdAt: startedAt,
          salesBotChat: { create: { side: 'job_seeker', status: 'active', createdAt: startedAt, lastBotAt: new Date(startedAt.getTime() + 120_000), ...(i < linked ? { linkKind: 'payment', linkSentAt: startedAt, linksSent: 1 } : {}), review: { create: { outcome: 'stopped_answering', reasonNotRegistered: 'does_not_trust', summary: 'He feared a cheat and stopped.', lastMessageAt: new Date(startedAt.getTime() + 120_000), model: 'm', createdAt: reviewedAt, updatedAt: reviewedAt } } } },
        },
      });
    }
  }
  const sets = () => prisma.salesBotLessonSet.findMany({ orderBy: { version: 'asc' } });
  const texts = (set: { lessons: unknown }) => (set.lessons as { text: string }[]).map((l) => l.text);
  const http = (method: 'get' | 'post', path: string, role = 'ceo') => request(app.getHttpServer())[method](`/sales-bot/lessons${path}`).set('Authorization', `Bearer ${app.get(JwtService).sign({ sub: staffIds[role], role, code: 'x', email: null })}`);
  const clean = async () => {
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { startsWith: `+9169${stamp}` } } });
    await prisma.salesBotLessonSet.deleteMany({});
    await prisma.notification.deleteMany({ where: { kind: 'inyora_learned' } });
  };

  beforeAll(async () => {
    process.env.ANTHROPIC_API_KEY = 'pretend-key';
    global.fetch = (async (url: unknown, init?: { body?: string }) => {
      if (!String(url).includes('api.anthropic.com')) return realFetch(url as string, init as RequestInit);
      const body = JSON.parse(init?.body ?? '{}') as Asked;
      asked.push(body);
      if (down) return new Response('{}', { status: 529 });
      const checking = body.system[0].text.includes('keeps EVERY rule');
      if (!checking && whileThinking) await whileThinking();
      const said = checking ? { answers: (JSON.parse(body.messages[0].content) as { id: string; text: string }[]).map((l) => ({ id: l.id, keepsEveryRule: !refuses.includes(l.text) })) } : { lessons: writes };
      return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(said) }], usage: { input_tokens: 9000, output_tokens: 400 } }), { status: 200 });
    }) as typeof fetch;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(WhatsAppInboxClock).useValue(clock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    lessons = app.get(SalesBotLessonsService);
    app.get(SalesBotService).autoRun = false;
    await prisma.salesBotCall.deleteMany({});
    for (const role of ['ceo', 'manager']) staffIds[role] = (await prisma.staff.create({ data: { code: `SLS-${role}-${stamp}`, name: `Lessons ${role}`, email: `sls-${role}-${stamp}@laboura.local`, passwordHash: 'x', role, status: 'active' } })).id;
  }, 120000);

  beforeEach(async () => {
    [asked, refuses, down, whileThinking] = [[], [], false, null];
    writes = [{ text: TRUST, why: 'Many people were afraid of a cheat.' }];
    clock.at = START;
    forget();
    await clean();
    await setSwitch('sales_bot', 'on');
    await setSwitch('sales_bot_learning', 'on');
  });

  afterAll(async () => {
    global.fetch = realFetch;
    if (saved === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = saved;
    await clean();
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: ['sales_bot', 'sales_bot_learning'] } } });
    await prisma.salesBotCall.deleteMany({});
    await prisma.auditLog.deleteMany({ where: { actorId: { in: Object.values(staffIds) } } });
    await prisma.staff.deleteMany({ where: { id: { in: Object.values(staffIds) } } });
    await app.close();
  });

  it('off (as delivered): nothing is asked, and lessons that exist are not in her script', async () => {
    await chats(LEARN_AFTER, 0, new Date(START.getTime() - 5 * HOUR));
    expect(await lessons.sweep(START)).toBe('learned');
    expect(await lessons.forScript()).toContain(TRUST);
    await setSwitch('sales_bot_learning', 'off');
    asked = [];
    expect(await lessons.forScript()).toBe('');
    expect(await lessons.sweep(new Date(START.getTime() + 9 * HOUR))).toBe('off');
    expect(asked).toHaveLength(0);
  });

  it('after a set of chats she writes lessons, each checked twice; the owner gets one bell', async () => {
    await chats(LEARN_AFTER - 1, 9, new Date(START.getTime() - 5 * HOUR));
    expect(await lessons.sweep(START)).toBe('nothing');
    expect(asked).toHaveLength(0);
    await chats(1, 0, new Date(START.getTime() - 5 * HOUR));
    writes = [...writes, { text: STUCK, why: 'Some were stuck.' }, { text: 'Tell them that registering is free.', why: 'x' }, { text: 'Talk with everybody the way you did with Somashekar.', why: 'x' }];
    refuses = [STUCK];
    expect(await lessons.sweep(START)).toBe('learned');
    const [set] = await sets();
    expect(texts(set)).toEqual([TRUST]);
    expect([set.version, set.chatsRead]).toEqual([1, LEARN_AFTER]);
    expect(asked.map((a) => a.model)).toEqual([BIG_MODEL, BIG_MODEL]);
    expect(asked[0].messages[0].content).toContain('60 people answered her; 9 got the link');
    expect(asked[0].messages[0].content).not.toContain('Somashekar');
    expect(asked[1].messages[0].content).not.toContain('free');
    const bells = await prisma.notification.findMany({ where: { kind: 'inyora_learned', recipientStaffId: staffIds.ceo } });
    expect(bells.map((b) => [b.title, b.link])).toEqual([['Inyora learned 1 new thing', '/ceo/inyora?tab=improve']]);
    expect(await lessons.sweep(new Date(START.getTime() + HOUR))).toBe('nothing');
  });

  it('the AI company is down: her script stays as it is, and it is tried again an hour later', async () => {
    await chats(LEARN_AFTER, 0, new Date(START.getTime() - 5 * HOUR));
    down = true;
    expect(await lessons.sweep(START)).toBe('failed');
    down = false;
    expect(await lessons.sweep(new Date(START.getTime() + HOUR / 2))).toBe('nothing');
    expect(await sets()).toHaveLength(0);
    expect(await lessons.sweep(new Date(START.getTime() + HOUR))).toBe('learned');
  });

  it('clearly fewer people go on: the new lines go out and never come back', async () => {
    await chats(LEARN_AFTER, 30, new Date(START.getTime() - 5 * HOUR));
    await lessons.sweep(START);
    clock.at = new Date(START.getTime() + 6 * HOUR);
    await chats(45, 2, new Date(START.getTime() + HOUR));
    expect(await lessons.sweep(clock.at)).toBe('taken_back');
    const [bad, now] = await sets();
    expect([bad.endReason, texts(now)]).toEqual(['worse', []]);
    expect(bad.result).toMatchObject({ replied: 45, link: 2 });
    expect(await lessons.forScript()).toBe('');
    // The next set: the same line is refused.
    clock.at = new Date(START.getTime() + 20 * HOUR);
    writes = [{ text: TRUST, why: 'x' }, { text: STUCK, why: 'Seen often.' }];
    await chats(LEARN_AFTER, 20, new Date(START.getTime() + 12 * HOUR));
    expect(await lessons.sweep(clock.at)).toBe('learned');
    expect(texts((await sets())[2])).toEqual([STUCK]);
    const page = await http('get', '').expect(200);
    expect(page.body).toMatchObject({ on: true, learnsAfter: LEARN_AFTER, current: { version: 3, lessons: [{ text: STUCK }] } });
    expect(page.body.history.map((h: { endReason: string; added: string[] }) => [h.endReason, h.added])).toEqual([['learned', []], ['worse', [TRUST]]]);
  });

  it('the owner takes a lesson out: at once, for good, also while she is thinking; nobody else may', async () => {
    await chats(LEARN_AFTER, 30, new Date(START.getTime() - 5 * HOUR));
    await lessons.sweep(START);
    await http('get', '', 'manager').expect(403);
    await http('post', '/1-1/remove', 'manager').expect(403);
    clock.at = new Date(START.getTime() + 20 * HOUR);
    await chats(LEARN_AFTER, 30, new Date(START.getTime() + 12 * HOUR));
    writes = [{ text: TRUST, why: 'x' }, { text: STUCK, why: 'Seen often.' }];
    whileThinking = async () => { await http('post', '/1-1/remove').expect(200); };
    expect(await lessons.sweep(clock.at)).toBe('learned');
    expect(texts((await sets())[1])).toEqual([STUCK]);
    await http('post', '/1-1/remove').expect(404);
    const after = await http('post', '/2-1/remove').expect(200);
    expect(after.body.current.lessons).toEqual([]);
    expect(await lessons.forScript()).toBe('');
    expect(await prisma.auditLog.count({ where: { actorId: staffIds.ceo, action: 'sales_bot.lesson_removed' } })).toBe(2);
  });
});
