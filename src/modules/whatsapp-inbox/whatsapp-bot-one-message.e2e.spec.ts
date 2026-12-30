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
import { WhatsAppBotService } from './whatsapp-bot.service';
import { BOT_BUTTONS, BOT_WORDS, render } from './whatsapp-bot-text';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';

const APP_SECRET = 'whatsapp_app_secret_for_bot_tests_32chars';
const VERIFY_TOKEN = 'verify-token-for-bot-tests';
/** Wednesday 3 March 2027, 11:00 IST: the office is open. */
const WEDNESDAY_11 = new Date('2027-03-03T05:30:00.000Z');

class FrozenClock {
  at = WEDNESDAY_11;
  now(): Date {
    return this.at;
  }
}

const OPEN = true;

describe('WhatsApp details bot in one message through the webhook (owner, 22 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let bot: WhatsAppBotService;
  const clock = new FrozenClock();
  const provider = new MockWhatsAppProvider();
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const phones: string[] = [];
  let n = 0;
  const newPhone = () => {
    const p = `+9173${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
    phones.push(p);
    return p;
  };
  let wamid = 0;
  type S = { id: string; role: string; code: string };
  let ceo: S;
  const api = () => request(app.getHttpServer());
  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;

  async function makeStaff(role: string): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `BO-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`,
        name: `Bot ${role} ${i}`,
        email: `bo-${role}-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Bot-Password-1', 4),
        role,
        status: 'active',
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }

  type Inbound =
    | { type: 'text'; text: string }
    | { type: 'image' }
    | { type: 'audio' }
    | { type: 'tap'; id: string; title: string }
    | { type: 'ad'; text: string; headline: string; body?: string };

  /** One inbound message: text, a photo, a voice note, a tap on a reply button, or a first message from a click-to-WhatsApp ad. */
  function webhook(phone: string, inbound: Inbound) {
    const from = phone.replace('+', '');
    const id = `wamid.BO.${stamp}.${(wamid += 1)}`;
    const base = { from, id, timestamp: String(Math.floor(clock.now().getTime() / 1000)) };
    let message: Record<string, unknown>;
    if (inbound.type === 'text') message = { ...base, type: 'text', text: { body: inbound.text } };
    else if (inbound.type === 'image') message = { ...base, type: 'image', image: { id: `media${wamid}`, mime_type: 'image/jpeg' } };
    else if (inbound.type === 'audio') message = { ...base, type: 'audio', audio: { id: `media${wamid}`, mime_type: 'audio/ogg; codecs=opus', voice: true } };
    else if (inbound.type === 'tap') message = { ...base, type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: inbound.id, title: inbound.title } } };
    else message = { ...base, type: 'text', text: { body: inbound.text }, referral: { source_url: 'https://fb.me/x', source_id: `ad-${stamp}-${wamid}`, source_type: 'ad', headline: inbound.headline, body: inbound.body ?? '', media_type: 'image' } };
    return JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: 'WABA', changes: [{ field: 'messages', value: {
        messaging_product: 'whatsapp',
        metadata: { display_phone_number: '918000000000', phone_number_id: '1' },
        contacts: [{ profile: { name: 'Sender' }, wa_id: from }],
        messages: [message],
      } }] }],
    });
  }

  async function send(phone: string, inbound: Inbound) {
    // One millisecond per message, so saved messages keep their order under a frozen clock.
    clock.at = new Date(clock.at.getTime() + 1);
    const raw = webhook(phone, inbound);
    const sig = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    await api().post('/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(raw).expect(200);
  }
  const say = (phone: string, text: string) => send(phone, { type: 'text', text });
  /** A tap on one of the bot's buttons (the title comes back as the text, the id as interactiveId). */
  const tap = (phone: string, button: { id: string; both: string }) => send(phone, { type: 'tap', id: button.id, title: button.both });

  const conversation = (phone: string) => prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone } });
  /** What the bot said in this chat, in order. */
  async function botSaid(phone: string): Promise<string[]> {
    const conv = await conversation(phone);
    const rows = await prisma.whatsAppMessage.findMany({ where: { conversationId: conv.id, direction: 'out', kind: 'bot' }, orderBy: { createdAt: 'asc' } });
    return rows.map((r) => r.body ?? '');
  }

  beforeAll(async () => {
    // The old form bot is off since 30 Dec 2026 (switch old_form_bot, default off): its flow stays tested until it is removed.
    const isOn = RuntimeSwitchService.prototype.isOn;
    jest.spyOn(RuntimeSwitchService.prototype, 'isOn').mockImplementation(function (this: RuntimeSwitchService, key: string) {
      return key === 'old_form_bot' ? Promise.resolve(true) : isOn.call(this, key);
    });
    process.env.WHATSAPP_APP_SECRET = APP_SECRET;
    process.env.WHATSAPP_VERIFY_TOKEN = VERIFY_TOKEN;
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
    bot = app.get(WhatsAppBotService);
    ceo = await makeStaff('ceo');
    await makeStaff('call_agent');
  }, 120000);

  afterAll(async () => {
    const convs = await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: convs.map((c) => c.id) } } });
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { in: phones } } });
    await prisma.contactBlock.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.messageLog.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.jobSeekerTrade.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await app.close();
  });

  const SHILPA = { name: 'Shilpa', age: 25, stayArea: 'Marathahalli', workArea: 'any', startWhen: 'soon' };

  it('"hi", the Job button, then ONE details message; one reply gets the thank-you (3 messages)', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'hi');
    await tap(phone, BOT_BUTTONS.kind[0]);
    expect((await conversation(phone)).botStep).toBe('job_details');
    await say(phone, '1. Shilpa\n2. cook\n3. 25\n4. Marathahalli\n5. any\n6. tomorrow');
    const said = await botSaid(phone);
    expect(said).toHaveLength(3);
    expect(said[1]).toContain('Please send these in one message:');
    expect(said[2]).toBe(render(BOT_WORDS.thanksJob('Shilpa', OPEN)));
    const conv = await conversation(phone);
    expect(conv).toMatchObject({ botStep: 'done' });
    expect(conv.botAnswers).toMatchObject({ v: 3, kind: 'job', work: 'Cook', ...SHILPA });
    const thread = await api().get(`/whatsapp/conversations/${conv.id}`).set('Authorization', bearer(ceo)).expect(200);
    expect(thread.body.botDetails).toMatchObject({ name: 'Shilpa', age: '25', stayArea: 'Marathahalli', workArea: 'any', startWhen: 'soon', finished: true });
  });

  it('one answer per message: silent until all but one are in; the last one still reaches the details, with no message', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'I want a cook job');
    for (const line of ['1. Shilpa', '2. 25', '3. Marathahalli']) await say(phone, line);
    expect(await botSaid(phone)).toHaveLength(1);
    await say(phone, '4. any');
    expect(await botSaid(phone)).toHaveLength(2);
    await say(phone, '5. tomorrow');
    expect(await botSaid(phone)).toHaveLength(2);
    expect((await conversation(phone)).botAnswers).toMatchObject(SHILPA);
  });

  it('the one nudge asks only for what is missing; the next usable answer closes the chat', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'I want a cook job');
    await say(phone, '1. Ravi\n2. 25');
    clock.at = new Date(clock.at.getTime() + 31 * 60_000);
    await bot.sweepNudges(clock.now());
    const nudge = (await botSaid(phone)).pop()!;
    expect(nudge).toContain('1. Area you stay in\n2. Area you want to work in\n3. When you can start');
    expect(nudge).not.toContain('Name');
    await say(phone, 'ok');
    expect(await botSaid(phone)).toHaveLength(2);
    await say(phone, '1. BTM');
    expect((await botSaid(phone)).pop()).toBe(render(BOT_WORDS.thanksJob('Ravi', OPEN)));
    expect((await conversation(phone)).botAnswers).toMatchObject({ name: 'Ravi', age: 25, stayArea: 'BTM' });
    // Once per chat.
    clock.at = new Date(clock.at.getTime() + 3600_000);
    await bot.sweepNudges(clock.now());
    expect(await botSaid(phone)).toHaveLength(3);
    clock.at = WEDNESDAY_11;
  });

  it('a chat in the middle of the one-at-a-time flow carries on that way', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await prisma.whatsAppConversation.create({ data: { phone, status: 'open', openedAt: clock.now(), lastInboundAt: clock.now(), botStep: 'name', botAnswers: { v: 2, kind: 'job', work: 'Cook' } } });
    await say(phone, 'Ravi');
    expect(await conversation(phone)).toMatchObject({ botStep: 'age', botAnswers: { v: 2, name: 'Ravi' } });
  });

  it('old form bot off (the default since 30 Dec 2026): no question, no "we will call you", a form in the middle ends, "call me" still marks the chat', async () => {
    const begun = newPhone();
    await say(begun, 'hi');
    const before = (await botSaid(begun)).length;
    expect(before).toBeGreaterThan(0);
    const switched = jest.spyOn(RuntimeSwitchService.prototype, 'isOn');
    const withFormBot = switched.getMockImplementation()!;
    switched.mockImplementation((key: string) => Promise.resolve(key !== 'old_form_bot'));
    try {
      await say(begun, 'driver');
      expect(await botSaid(begun)).toHaveLength(before);
      expect((await conversation(begun)).botDoneAt).not.toBeNull();
      const fresh = newPhone();
      await say(fresh, 'please call me');
      expect(await botSaid(fresh)).toEqual([]);
      const row = await conversation(fresh);
      expect(row).toMatchObject({ botStep: null, autoReplyAt: null });
      expect(row.urgentAt).not.toBeNull();
    } finally {
      switched.mockImplementation(withFormBot);
    }
  });

  it('switch off: a new chat gets one question at a time', async () => {
    clock.at = WEDNESDAY_11;
    process.env.RUNTIME_SWITCH_BOT_ONE_MESSAGE = 'off';
    try {
      const phone = newPhone();
      await say(phone, 'I want a job');
      expect(await conversation(phone)).toMatchObject({ botStep: 'trade', botAnswers: { v: 2 } });
    } finally {
      delete process.env.RUNTIME_SWITCH_BOT_ONE_MESSAGE;
    }
  });
});
