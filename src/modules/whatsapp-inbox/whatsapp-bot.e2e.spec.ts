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
import { WhatsAppInboxService } from './whatsapp-inbox.service';
import { cleanupWhatsAppData } from './whatsapp-retention';
import { liveKeyOf, phoneHash } from '../call/contact-block';
import { WhatsAppBotService } from './whatsapp-bot.service';
import { BotReply, BotStep, questionFor } from './whatsapp-bot';
import { PricingService } from '../pricing/pricing.service';
import { BOT_BUTTONS, BOT_WORDS, buttonTitle, joinWords, numberedChoices, render } from './whatsapp-bot-text';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';

const APP_SECRET = 'whatsapp_app_secret_for_bot_tests_32chars';
const VERIFY_TOKEN = 'verify-token-for-bot-tests';
/** Wednesday 3 March 2027, 11:00 IST: the office is open. */
const WEDNESDAY_11 = new Date('2027-03-03T05:30:00.000Z');
/** Sunday 7 March 2027, 11:00 IST: the office is closed all day. */
const SUNDAY_11 = new Date('2027-03-07T05:30:00.000Z');
/** Saturday 6 March 2027, 19:00 IST: closed (Mon-Sat closes at 7 PM). */
const SATURDAY_19 = new Date('2027-03-06T13:30:00.000Z');

class FrozenClock {
  at = WEDNESDAY_11;
  now(): Date {
    return this.at;
  }
}

/** What the bot saves for one message: the text, then its buttons as they showed (whatsapp-bot.service.ts say()). */
const saved = (r: BotReply) => (r.buttons?.length ? `${r.text}\n\n${r.buttons.map((b) => `[${b.title}]`).join('  ')}` : r.text);
const ask = (step: Exclude<BotStep, 'job_details' | 'staff_details'>) => saved(questionFor(step));
const plain = (w: { kn: string; en: string }) => render(w);
const WELCOME = ask('kind');
const OPEN = true;
const CLOSED = false;

describe('WhatsApp details bot v2 (one question at a time, switch off) through the webhook (owner, 18 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let inbox: WhatsAppInboxService;
  let bot: WhatsAppBotService;
  const clock = new FrozenClock();
  const provider = new MockWhatsAppProvider();
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const phones: string[] = [];
  let n = 0;
  const newPhone = () => {
    const p = `+9172${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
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
        code: `BT-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`,
        name: `Bot ${role} ${i}`,
        email: `bt-${role}-${stamp}-${i}@laboura.local`,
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
    const id = `wamid.BT.${stamp}.${(wamid += 1)}`;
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
  const sentTo = (phone: string) => provider.sentMessages.filter((m) => m.phone === phone).length;

  beforeAll(async () => {
    // The old form bot is off since 30 Dec 2026 (switch old_form_bot, default off): its flow stays tested until it is removed.
    const isOn = RuntimeSwitchService.prototype.isOn;
    jest.spyOn(RuntimeSwitchService.prototype, 'isOn').mockImplementation(function (this: RuntimeSwitchService, key: string) {
      return key === 'old_form_bot' ? Promise.resolve(true) : isOn.call(this, key);
    });
    // These are the one-question-at-a-time flow: the switch bot_one_message off (whatsapp-bot-one-message.e2e.spec.ts is the default).
    process.env.RUNTIME_SWITCH_BOT_ONE_MESSAGE = 'off';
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
    inbox = app.get(WhatsAppInboxService);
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
    delete process.env.RUNTIME_SWITCH_BOT_ONE_MESSAGE;
  });

    /** The adult age the bot uses (the pricing policy's, 18 when it cannot be read). */
  async function minAge(): Promise<number> {
    try {
      return (await app.get(PricingService).current()).adultMinimumAge;
    } catch {
      return 18;
    }
  }

  it('"hi" gets the welcome with Job / Staff buttons; taps and typed answers take the job path to the thank-you', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'Hi');
    expect(await botSaid(phone)).toEqual([WELCOME]);
    // The question went as a real buttons message (Kannada first, then English; titles of both).
    const welcome = provider.sentButtons.filter((b) => b.phone === phone);
    expect(welcome).toHaveLength(1);
    expect(welcome[0].text).toBe(plain(BOT_WORDS.welcome));
    expect(welcome[0].buttons).toEqual(BOT_BUTTONS.kind.map((b) => ({ id: b.id, title: buttonTitle(b) })));
    await tap(phone, BOT_BUTTONS.kind[0]);
    await say(phone, 'cook');
    await say(phone, '  ravi   kumar ');
    await say(phone, '24');
    await say(phone, 'HSR Layout');
    await say(phone, 'Koramangala');
    await tap(phone, BOT_BUTTONS.start[1]);
    expect(await botSaid(phone)).toEqual([
      WELCOME,
      ask('trade'),
      ask('name'),
      ask('age'),
      ask('stay_area'),
      ask('work_area'),
      ask('start'),
      plain(BOT_WORDS.thanksJob('ravi', OPEN)),
    ]);
    const conv = await conversation(phone);
    expect(conv.botStep).toBe('done');
    expect(conv.botDoneAt).not.toBeNull();
    expect(conv.urgentAt).toBeNull();
    expect(conv.botAnswers).toEqual({ v: 2, kind: 'job', work: 'Cook', name: 'ravi kumar', age: 24, stayArea: 'HSR Layout', workArea: 'Koramangala', startWhen: 'this_week' });
    // The bot is not an agent: the chat still waits for a person, and the off-shift reply never went.
    expect(conv.waitingSince).not.toBeNull();
    expect(conv.autoReplyAt).toBeNull();
    expect(await prisma.whatsAppMessage.count({ where: { conversationId: conv.id, kind: 'auto' } })).toBe(0);
    const outbound = await prisma.whatsAppMessage.findMany({ where: { conversationId: conv.id, direction: 'out' } });
    expect(outbound).toHaveLength(8);
    expect(outbound.every((m) => m.sentByStaffId === null && m.kind === 'bot')).toBe(true);
    // The list preview starts with the message itself (Kannada first).
    expect(conv.lastMessagePreview).toContain('ಧನ್ಯವಾದ ravi!');

    // After the end the bot stays quiet, whatever they write.
    const sent = sentTo(phone);
    await say(phone, 'Also I can drive');
    expect(sentTo(phone)).toBe(sent);
    expect((await botSaid(phone)).length).toBe(8);
  });

  it('a typed first message gives the job and the trade ("I want a driver job"): no kind or trade question; typed "today" answers the start', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'I want a driver job');
    expect(await botSaid(phone)).toEqual([saved(questionFor('name', BOT_WORDS.introJobKnown('Driver')))]);
    await say(phone, 'Asha');
    await say(phone, 'I am 31 years');
    await say(phone, 'BTM');
    await say(phone, 'Anywhere');
    await say(phone, 'from tomorrow');
    expect((await botSaid(phone)).pop()).toBe(plain(BOT_WORDS.thanksJob('Asha', OPEN)));
    expect((await conversation(phone)).botAnswers).toEqual({ v: 2, kind: 'job', work: 'Driver', name: 'Asha', age: 31, stayArea: 'BTM', workArea: 'Anywhere', startWhen: 'soon' });
  });

  it('a typed first message for staff ("need 2 cooks"): business name, area, your name, then the thank-you with the office number (closed on Sunday)', async () => {
    clock.at = SUNDAY_11;
    const phone = newPhone();
    await say(phone, 'need 2 cooks');
    await say(phone, 'Sri Sai Restaurant');
    await say(phone, 'Jayanagar');
    await say(phone, 'Meena Rao');
    expect(await botSaid(phone)).toEqual([
      saved(questionFor('business', BOT_WORDS.introStaff)),
      ask('biz_area'),
      ask('owner_name'),
      plain(BOT_WORDS.thanksStaff('Meena', CLOSED)),
    ]);
    expect((await botSaid(phone)).pop()).toContain('080 4831 8000');
    expect((await conversation(phone)).botAnswers).toEqual({ v: 2, kind: 'staff', staffNeeded: 'need 2 cooks', businessName: 'Sri Sai Restaurant', area: 'Jayanagar', name: 'Meena Rao' });
  });

  it('staff by the Staff button asks every staff question, in order', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'hello');
    await tap(phone, BOT_BUTTONS.kind[1]);
    await say(phone, 'Hotel Udupi');
    await say(phone, '3 waiters');
    await say(phone, 'Indiranagar');
    await say(phone, 'Kiran');
    expect(await botSaid(phone)).toEqual([WELCOME, ask('business'), ask('staff_needed'), ask('biz_area'), ask('owner_name'), plain(BOT_WORDS.thanksStaff('Kiran', OPEN))]);
  });

  it('the closing sentence follows the office hours at that moment (Saturday 19:00 is closed, 18:59 open)', async () => {
    clock.at = SATURDAY_19;
    const phone = newPhone();
    await say(phone, 'job');
    await say(phone, 'Driver');
    for (const answer of ['Asha', '22', 'BTM', 'BTM']) await say(phone, answer);
    await tap(phone, BOT_BUTTONS.start[0]);
    expect((await botSaid(phone)).pop()).toBe(plain(BOT_WORDS.thanksJob('Asha', CLOSED)));
    clock.at = new Date(SATURDAY_19.getTime() - 60_000);
    const open = newPhone();
    await say(open, 'job');
    await say(open, 'Driver');
    for (const answer of ['Asha', '22', 'BTM', 'BTM']) await say(open, answer);
    await tap(open, BOT_BUTTONS.start[0]);
    expect((await botSaid(open)).pop()).toBe(plain(BOT_WORDS.thanksJob('Asha', OPEN)));
  });

  it('a chat from an ad takes the job from the ad; an "all jobs" ad asks the kind of job; a business ad goes to the staff questions', async () => {
    clock.at = WEDNESDAY_11;
    const cook = newPhone();
    await send(cook, { type: 'ad', text: 'Hello, is this still open?', headline: 'Cook jobs in Bengaluru', body: 'Monthly salary, food and stay' });
    expect(await botSaid(cook)).toEqual([saved(questionFor('name', BOT_WORDS.introJobKnown('Cook')))]);
    expect((await conversation(cook)).botAnswers).toEqual({ v: 2, kind: 'job', work: 'Cook', fromAd: true });

    const all = newPhone();
    await send(all, { type: 'ad', text: 'Hi', headline: 'Jobs for everyone in Bengaluru', body: 'Apply on WhatsApp' });
    expect(await botSaid(all)).toEqual([saved(questionFor('trade', BOT_WORDS.introJob))]);
    await say(all, 'security');
    expect((await conversation(all)).botAnswers).toMatchObject({ kind: 'job', work: 'Security guard' });
    expect((await botSaid(all)).pop()).toBe(ask('name'));

    const biz = newPhone();
    await send(biz, { type: 'ad', text: 'Hi', headline: 'Need staff? Hire with Laboura', body: 'Verified cooks and helpers for your restaurant' });
    expect(await botSaid(biz)).toEqual([saved(questionFor('business', BOT_WORDS.introStaff))]);

    // Their own words win over the ad.
    const own = newPhone();
    await send(own, { type: 'ad', text: 'I need staff', headline: 'Cook jobs in Bengaluru' });
    expect((await conversation(own)).botAnswers).toMatchObject({ kind: 'staff' });
  });

  it('under the adult age: a polite stop, and the bot stays quiet after', async () => {
    clock.at = WEDNESDAY_11;
    const min = await minAge();
    const phone = newPhone();
    await say(phone, 'I want a cook job');
    await say(phone, 'Raju');
    await say(phone, 'abc');
    expect((await botSaid(phone)).pop()).toBe(plain(BOT_WORDS.ageAgain));
    await say(phone, String(min - 2));
    expect((await botSaid(phone)).pop()).toBe(plain(BOT_WORDS.underAge(min)));
    const conv = await conversation(phone);
    expect(conv).toMatchObject({ botStep: 'under_age', urgentAt: null });
    expect(conv.botDoneAt).not.toBeNull();
    expect(conv.botAnswers).toMatchObject({ age: min - 2, ended: 'under_age' });
    const sent = sentTo(phone);
    await say(phone, 'BTM');
    expect(sentTo(phone)).toBe(sent);
  });

  it('"call me" at any time stops the bot and marks the chat urgent ("Wants a call" on the list row and the thread); Kannada too', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'hi');
    await tap(phone, BOT_BUTTONS.kind[0]);
    await say(phone, 'please call me');
    expect((await botSaid(phone)).pop()).toBe(plain(BOT_WORDS.callMeOk(OPEN)));
    const conv = await conversation(phone);
    expect(conv).toMatchObject({ botStep: 'call_me' });
    expect(conv.urgentAt?.toISOString()).toBe(clock.now().toISOString());
    expect(conv.botAnswers).toMatchObject({ kind: 'job', ended: 'call_me' });
    const list = await api().get('/whatsapp/conversations').query({ q: phone }).set('Authorization', bearer(ceo)).expect(200);
    const row = list.body.rows.find((r: { id: string }) => r.id === conv.id);
    expect(row.urgentAt).toBe(conv.urgentAt?.toISOString());
    const thread = await api().get(`/whatsapp/conversations/${conv.id}`).set('Authorization', bearer(ceo)).expect(200);
    expect(thread.body.urgentAt).toBe(conv.urgentAt?.toISOString());
    expect(thread.body.botDetails).toMatchObject({ lookingFor: 'job', ended: 'call_me' });
    // After that the bot says nothing more.
    const sent = sentTo(phone);
    await say(phone, 'Ravi');
    expect(sentTo(phone)).toBe(sent);

    // Kannada, as the very first message, after office hours.
    clock.at = SUNDAY_11;
    const kn = newPhone();
    await say(kn, 'ದಯವಿಟ್ಟು ಕಾಲ್ ಮಾಡಿ');
    expect(await botSaid(kn)).toEqual([plain(BOT_WORDS.callMeOk(CLOSED))]);
    expect((await conversation(kn)).urgentAt).not.toBeNull();

    // "agent beku" (Kanglish) in the middle of the staff questions.
    clock.at = WEDNESDAY_11;
    const kg = newPhone();
    await say(kg, 'hi');
    await tap(kg, BOT_BUTTONS.kind[1]);
    await say(kg, 'agent beku');
    expect((await conversation(kg))).toMatchObject({ botStep: 'call_me' });

    // After the bot's own end, a "call me" still marks the chat (no more messages from the bot).
    const done = newPhone();
    await say(done, 'need 2 drivers');
    for (const answer of ['Shop', 'HSR', 'Mohan']) await say(done, answer);
    expect((await conversation(done))).toMatchObject({ botStep: 'done', urgentAt: null });
    const said = (await botSaid(done)).length;
    await say(done, 'call me');
    expect((await conversation(done)).urgentAt).not.toBeNull();
    expect((await botSaid(done)).length).toBe(said);
  });

  it('the urgent mark goes when the chat is closed', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'call me');
    const conv = await conversation(phone);
    expect(conv.urgentAt).not.toBeNull();
    await api().post(`/whatsapp/conversations/${conv.id}/outcome`).set('Authorization', bearer(ceo)).send({ outcome: 'answered_question' }).expect(200);
    const after = await conversation(phone);
    expect(after.status).toBe('closed');
    expect(after.urgentAt).toBeNull();
  });

  it('a voice note gets one acknowledgement per question; a photo is no answer; the question stays', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'hi');
    await send(phone, { type: 'audio' });
    expect((await botSaid(phone)).pop()).toBe(plain(BOT_WORDS.voiceNote));
    const sent = sentTo(phone);
    await send(phone, { type: 'audio' });
    await send(phone, { type: 'image' });
    expect(sentTo(phone)).toBe(sent);
    expect((await conversation(phone)).botStep).toBe('kind');
    await say(phone, '1');
    expect((await botSaid(phone)).pop()).toBe(ask('trade'));
    // A new question: a voice note is acknowledged again.
    await send(phone, { type: 'audio' });
    expect((await botSaid(phone)).pop()).toBe(plain(BOT_WORDS.voiceNote));
  });

  it('a tap on an earlier question\'s button is no answer; an unclear answer is asked once more, then the bot moves on', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'hi');
    await say(phone, 'maybe');
    expect((await botSaid(phone)).pop()).toBe(saved({ text: plain(BOT_WORDS.kindAgain), buttons: questionFor('kind').buttons }));
    await tap(phone, BOT_BUTTONS.kind[0]);
    const sent = sentTo(phone);
    await tap(phone, BOT_BUTTONS.kind[0]);
    expect(sentTo(phone)).toBe(sent);
    expect((await conversation(phone)).botStep).toBe('trade');
    await say(phone, 'Plumber');
    await say(phone, 'Kiran');
    await say(phone, '30');
    await say(phone, 'Hebbal');
    await say(phone, 'Hebbal');
    await say(phone, 'not sure');
    expect((await botSaid(phone)).pop()).toBe(saved({ text: plain(BOT_WORDS.startAgain), buttons: questionFor('start').buttons }));
    await say(phone, 'depends on salary');
    expect((await botSaid(phone)).pop()).toBe(plain(BOT_WORDS.thanksJob('Kiran', OPEN)));
    expect((await conversation(phone)).botAnswers).toMatchObject({ startText: 'depends on salary' });
    expect((await conversation(phone)).botAnswers).not.toHaveProperty('startWhen');
  });

  it('one nudge after 30 quiet minutes, once per chat, only inside the free window and never in quiet hours', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'I want a job');
    // 29 minutes: not yet.
    clock.at = new Date(clock.at.getTime() + 29 * 60_000);
    await bot.sweepNudges(clock.now());
    expect(await botSaid(phone)).toHaveLength(1);
    clock.at = new Date(clock.at.getTime() + 2 * 60_000);
    await bot.sweepNudges(clock.now());
    expect((await botSaid(phone)).pop()).toBe(saved(questionFor('trade', BOT_WORDS.nudge)));
    expect((await conversation(phone)).botNudgedAt?.toISOString()).toBe(clock.now().toISOString());
    // Never twice, however long the quiet.
    clock.at = new Date(clock.at.getTime() + 2 * 3600_000);
    await bot.sweepNudges(clock.now());
    expect(await botSaid(phone)).toHaveLength(2);
    // The answer still carries on as usual.
    await say(phone, 'Painter');
    expect((await botSaid(phone)).pop()).toBe(ask('name'));
    expect((await conversation(phone)).botStep).toBe('name');

    // Waiting on Job / Staff: the nudge asks that again with its buttons.
    clock.at = WEDNESDAY_11;
    const kind = newPhone();
    await say(kind, 'hi');
    clock.at = new Date(WEDNESDAY_11.getTime() + 40 * 60_000);
    await bot.sweepNudges(clock.now());
    const nudge = provider.sentButtons.filter((b) => b.phone === kind).pop();
    expect(nudge?.text).toBe(render(joinWords(BOT_WORDS.nudge, BOT_WORDS.askKind)));

    // Quiet hours (22:00 IST): nothing goes; the next morning it does.
    const late = newPhone();
    clock.at = new Date('2027-03-03T15:00:00.000Z'); // 20:30 IST
    await say(late, 'hi');
    clock.at = new Date('2027-03-03T16:30:00.000Z'); // 22:00 IST
    expect(await bot.sweepNudges(clock.now())).toEqual({ nudged: 0, quietHours: true });
    expect(await botSaid(late)).toHaveLength(1);
    clock.at = new Date('2027-03-04T03:40:00.000Z'); // 09:10 IST next day, inside 24 hours
    await bot.sweepNudges(clock.now());
    expect(await botSaid(late)).toHaveLength(2);

    // Outside the 24-hour window: no nudge.
    const stale = newPhone();
    clock.at = WEDNESDAY_11;
    await say(stale, 'hi');
    clock.at = new Date(WEDNESDAY_11.getTime() + 24 * 3600_000);
    await bot.sweepNudges(clock.now());
    expect(await botSaid(stale)).toHaveLength(1);
    expect((await conversation(stale)).botNudgedAt).toBeNull();
    clock.at = WEDNESDAY_11;
  });

  it('a chat in the middle of a v1 flow carries on with the v2 questions that are left', async () => {
    clock.at = WEDNESDAY_11;
    // v1, job, waiting on "What work do you do?".
    const job = newPhone();
    await prisma.whatsAppConversation.create({ data: { phone: job, status: 'open', openedAt: clock.now(), lastInboundAt: clock.now(), botStep: 'work', botAnswers: { kind: 'job', name: 'Old Timer' } } });
    await say(job, 'Cook');
    expect(await botSaid(job)).toEqual([ask('age')]);
    expect((await conversation(job)).botAnswers).toEqual({ v: 2, kind: 'job', name: 'Old Timer', work: 'Cook' });
    // v1, job, waiting on the area it lived in: becomes "where you stay".
    const area = newPhone();
    await prisma.whatsAppConversation.create({ data: { phone: area, status: 'open', openedAt: clock.now(), lastInboundAt: clock.now(), botStep: 'job_area', botAnswers: { kind: 'job', name: 'Lata', work: 'Waiter' } } });
    await say(area, 'Malleshwaram');
    expect(await botSaid(area)).toEqual([ask('age')]);
    expect((await conversation(area)).botAnswers).toEqual({ v: 2, kind: 'job', name: 'Lata', work: 'Waiter', stayArea: 'Malleshwaram' });
    // v1, staff, waiting on the business area: the name was asked first in v1, so this is the end.
    const staff = newPhone();
    await prisma.whatsAppConversation.create({ data: { phone: staff, status: 'open', openedAt: clock.now(), lastInboundAt: clock.now(), botStep: 'biz_area', botAnswers: { kind: 'staff', name: 'Meena Rao', businessName: 'Sri Sai', staffNeeded: '3 cooks' } } });
    await say(staff, 'Jayanagar');
    expect(await botSaid(staff)).toEqual([plain(BOT_WORDS.thanksStaff('Meena', OPEN))]);
    expect(await conversation(staff)).toMatchObject({ botStep: 'done' });
    // v1, waiting on "1 for a job, 2 for staff" after one miss: a second miss moves on (to the name).
    const kind = newPhone();
    await prisma.whatsAppConversation.create({ data: { phone: kind, status: 'open', openedAt: clock.now(), lastInboundAt: clock.now(), botStep: 'kind', botAnswers: { kindTries: 1 } } });
    await say(kind, 'what?');
    expect(await botSaid(kind)).toEqual([ask('name')]);
    // A v1 chat that had ended stays ended.
    const ended = newPhone();
    await prisma.whatsAppConversation.create({ data: { phone: ended, status: 'open', openedAt: clock.now(), lastInboundAt: clock.now(), botStep: 'done', botDoneAt: clock.now(), botAnswers: { kind: 'job', name: 'Done', work: 'Cook', area: 'BTM' } } });
    await say(ended, 'thanks');
    expect(await botSaid(ended)).toEqual([]);
    const thread = await api().get(`/whatsapp/conversations/${(await conversation(ended)).id}`).set('Authorization', bearer(ceo)).expect(200);
    expect(thread.body.botDetails).toMatchObject({ lookingFor: 'job', name: 'Done', workOrBusiness: 'Cook', stayArea: 'BTM', area: null, finished: true });
  });

  it('with a provider that cannot send buttons, the choices go as text ("Reply 1 / 2") and typed numbers answer them', async () => {
    clock.at = WEDNESDAY_11;
    const sendButtons = provider.sendButtonsMessage;
    Object.defineProperty(provider, 'sendButtonsMessage', { value: undefined, configurable: true, writable: true });
    try {
      const phone = newPhone();
      await say(phone, 'hi');
      const q = questionFor('kind');
      expect(await botSaid(phone)).toEqual([`${q.text}\n\n${numberedChoices(q.buttons ?? [])}`]);
      expect((await botSaid(phone))[0]).toContain('Reply 1 / 2');
      expect(provider.sentButtons.filter((b) => b.phone === phone)).toHaveLength(0);
      await say(phone, '2');
      expect((await botSaid(phone)).pop()).toBe(ask('business'));
    } finally {
      delete (provider as { sendButtonsMessage?: unknown }).sendButtonsMessage;
      expect(provider.sendButtonsMessage).toBe(sendButtons);
    }
  });

  it('stops for good when any staff member sends a message', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'hi');
    await tap(phone, BOT_BUTTONS.kind[0]);
    const conv = await conversation(phone);
    await api().post(`/whatsapp/conversations/${conv.id}/reply`).set('Authorization', bearer(ceo)).send({ text: 'Hello, this is Laboura. Who is this?' }).expect(200);
    const said = (await botSaid(phone)).length;
    await say(phone, 'Cook');
    await say(phone, 'Ravi');
    expect((await botSaid(phone)).length).toBe(said);
    const after = await conversation(phone);
    expect(after.botDoneAt).not.toBeNull();
    expect(after.botStep).toBe('stopped');
    expect(after.botAnswers).toEqual({ v: 2, kind: 'job' });
    // No nudge for a stopped chat either.
    clock.at = new Date(clock.at.getTime() + 3600_000);
    await bot.sweepNudges(clock.now());
    expect((await botSaid(phone)).length).toBe(said);
    clock.at = WEDNESDAY_11;
  });

  it('stops when the conversation is linked to a record', async () => {
    const phone = newPhone();
    await say(phone, 'hi');
    await tap(phone, BOT_BUTTONS.kind[1]);
    const person = await prisma.jobSeeker.create({
      data: { code: `JS-B${stamp.slice(-5)}${seekerIds.length}`, name: 'Linked Person', phone: newPhone(), minSalary: 1500000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', trades: { create: { trade: 'Cook', isPrimary: true } } },
    });
    seekerIds.push(person.id);
    const conv = await conversation(phone);
    await prisma.whatsAppConversation.update({ where: { id: conv.id }, data: { subjectType: 'job_seeker', subjectId: person.id } });
    const said = (await botSaid(phone)).length;
    await say(phone, 'Ravi');
    expect((await botSaid(phone)).length).toBe(said);
    expect((await conversation(phone)).botDoneAt).not.toBeNull();
  });

  it('never starts for a person with a record: no questions, and in office hours nothing automatic at all', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    const person = await prisma.jobSeeker.create({
      data: { code: `JS-B${stamp.slice(-5)}${seekerIds.length}`, name: 'Known Person', phone, minSalary: 1500000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', trades: { create: { trade: 'Cook', isPrimary: true } } },
    });
    seekerIds.push(person.id);
    await prisma.attendanceDay.createMany({
      data: (await prisma.staff.findMany({ where: { id: { in: staffIds }, role: 'call_agent' }, select: { id: true } })).map((s) => ({ staffId: s.id, date: new Date('2027-03-03T00:00:00.000Z'), loginAt: clock.now(), dayType: 'open' })),
      skipDuplicates: true,
    });
    await say(phone, 'Any update on my job?');
    const conv = await conversation(phone);
    expect(conv).toMatchObject({ subjectType: 'job_seeker', botStep: null, botDoneAt: null });
    expect(await prisma.whatsAppMessage.count({ where: { conversationId: conv.id, direction: 'out' } })).toBe(0);
    expect(sentTo(phone)).toBe(0);
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
  });

  it('a conversation older than the bot (more than its first message) is not started', async () => {
    const phone = newPhone();
    const conv = await prisma.whatsAppConversation.create({ data: { phone, status: 'open', openedAt: clock.now(), lastInboundAt: clock.now() } });
    await prisma.whatsAppMessage.create({ data: { conversationId: conv.id, direction: 'in', kind: 'text', body: 'older message', providerMessageId: `wamid.old.${stamp}.${n}`, status: 'received', createdAt: new Date(clock.now().getTime() - 3600_000) } });
    await say(phone, 'new message');
    expect(await botSaid(phone)).toEqual([]);
    expect((await conversation(phone)).botStep).toBeNull();
  });

  it('two quick first messages saved before either is handled still start the bot (review fix)', async () => {
    const phone = newPhone();
    const conv = await prisma.whatsAppConversation.create({ data: { phone, status: 'open', openedAt: clock.now(), lastInboundAt: clock.now() } });
    // The first of the two, already saved a moment ago and not yet handled.
    await prisma.whatsAppMessage.create({ data: { conversationId: conv.id, direction: 'in', kind: 'text', body: 'hi', providerMessageId: `wamid.quick.${stamp}.${n}`, status: 'received', createdAt: new Date(clock.now().getTime() - 2000) } });
    await say(phone, 'hello');
    expect((await botSaid(phone)).length).toBeGreaterThan(0);
    expect((await conversation(phone)).botStep).not.toBeNull();
  });

  it('never starts (and stops) on a number with a do-not-call block', async () => {
    const phone = newPhone();
    // An anonymised record still holds a block on the number but no longer links the chat.
    const gone = await prisma.jobSeeker.create({
      data: { code: `JS-B${stamp.slice(-5)}${seekerIds.length}`, name: 'Gone', phone, minSalary: 1500000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', anonymisedAt: new Date('2027-01-01T00:00:00Z'), trades: { create: { trade: 'Cook', isPrimary: true } } },
    });
    seekerIds.push(gone.id);
    await prisma.contactBlock.create({
      data: { subjectType: 'job_seeker', subjectId: gone.id, kind: 'do_not_call', phoneHash: phoneHash(phone), liveKey: liveKeyOf({ subjectType: 'job_seeker', subjectId: gone.id }, 'do_not_call') },
    });
    await say(phone, 'hi');
    const conv = await conversation(phone);
    expect(conv.subjectId).toBeNull();
    expect(await botSaid(phone)).toEqual([]);
    expect(sentTo(phone)).toBe(0);
    expect(conv.botDoneAt).not.toBeNull();
    expect(conv.autoReplyAt).toBeNull();
  });

  it('a repeated delivery of the same message does not move the bot on', async () => {
    const phone = newPhone();
    const raw = webhook(phone, { type: 'text', text: 'hi' });
    const sig = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    for (let i = 0; i < 2; i += 1) await api().post('/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(raw).expect(200);
    expect(await botSaid(phone)).toEqual([WELCOME]);
  });

  it('agents see the details: the thread carries a botDetails card (staff, and a job with every v2 answer), the Register prefill uses them', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'hi');
    await say(phone, '2');
    await say(phone, 'Sri Sai Restaurant');
    await say(phone, '3 cooks');
    await say(phone, 'Jayanagar');
    await say(phone, 'Meena Rao');
    const conv = await conversation(phone);
    const thread = await api().get(`/whatsapp/conversations/${conv.id}`).set('Authorization', bearer(ceo)).expect(200);
    expect(thread.body.botDetails).toEqual({
      lookingFor: 'staff', name: 'Meena Rao', workOrBusiness: 'Sri Sai Restaurant', staffNeeded: '3 cooks', area: 'Jayanagar', finished: true,
      age: null, stayArea: null, workArea: null, startWhen: null, startText: null, fromAd: false, ended: null,
    });
    expect(thread.body.urgentAt).toBeNull();
    expect(thread.body.messages.filter((m: { kind: string }) => m.kind === 'bot')).toHaveLength(6);
    const prefill = await inbox.registrationPrefill({ id: ceo.id, role: 'ceo' }, conv.id);
    expect(prefill).toMatchObject({ name: 'Meena Rao', businessName: 'Sri Sai Restaurant', heardFrom: 'whatsapp' });
    expect(JSON.stringify(prefill)).not.toContain(phone.slice(3));

    const job = newPhone();
    await send(job, { type: 'ad', text: 'Hi', headline: 'Driver jobs' });
    for (const answer of ['Ravi', '27', 'HSR', 'Whitefield']) await say(job, answer);
    await tap(job, BOT_BUTTONS.start[2]);
    const jobThread = await api().get(`/whatsapp/conversations/${(await conversation(job)).id}`).set('Authorization', bearer(ceo)).expect(200);
    expect(jobThread.body.botDetails).toEqual({
      lookingFor: 'job', name: 'Ravi', workOrBusiness: 'Driver', staffNeeded: null, area: null, finished: true,
      age: '27', stayArea: 'HSR', workArea: 'Whitefield', startWhen: 'later', startText: null, fromAd: true, ended: null,
    });

    // A chat the bot never spoke in has no card.
    const quiet = newPhone();
    await prisma.whatsAppConversation.create({ data: { phone: quiet, status: 'open', openedAt: clock.now() } });
    const q = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone: quiet } });
    const none = await api().get(`/whatsapp/conversations/${q.id}`).set('Authorization', bearer(ceo)).expect(200);
    expect(none.body.botDetails).toBeNull();
  });

  it('the answers are personal data: never in the audit log, and removed when the conversation is anonymised', async () => {
    const phone = newPhone();
    await say(phone, 'hi');
    await say(phone, '1');
    await say(phone, 'Plumber');
    await say(phone, 'Secretname Person');
    await say(phone, '35');
    await say(phone, 'Uniquearea');
    await say(phone, 'Otherarea');
    await say(phone, 'call me');
    expect(await prisma.auditLog.count({ where: { OR: [{ after: { string_contains: 'Secretname' } }, { before: { string_contains: 'Secretname' } }] } })).toBe(0);
    const conv = await conversation(phone);
    expect(conv.botAnswers).toMatchObject({ name: 'Secretname Person', age: 35, stayArea: 'Uniquearea', workArea: 'Otherarea', ended: 'call_me' });
    // A new lead nobody registered, silent for 23+ months: the number, WhatsApp name and the bot's answers go.
    const old = new Date(clock.now().getTime() - 24 * 31 * 24 * 3600_000);
    await prisma.whatsAppConversation.update({ where: { id: conv.id }, data: { lastInboundAt: old } });
    await cleanupWhatsAppData(prisma, clock.now(), false, async () => new Set());
    const after = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: conv.id } });
    expect(after.phone).toBe(`anon:${conv.id}`);
    expect(after.botAnswers).toBeNull();
    expect(await prisma.whatsAppMessage.count({ where: { conversationId: conv.id, body: { not: null } } })).toBe(0);
  });

  it('answers also go after 12 months of silence, with the message text', async () => {
    const phone = newPhone();
    await say(phone, 'hi');
    await say(phone, '1');
    await say(phone, 'Cook');
    await say(phone, 'Someone');
    await say(phone, '40');
    const conv = await conversation(phone);
    expect(conv.botAnswers).toMatchObject({ age: 40 });
    const old = new Date(clock.now().getTime() - 13 * 31 * 24 * 3600_000);
    await prisma.whatsAppMessage.updateMany({ where: { conversationId: conv.id }, data: { createdAt: old } });
    await prisma.whatsAppConversation.update({ where: { id: conv.id }, data: { lastInboundAt: old } });
    await cleanupWhatsAppData(prisma, clock.now(), false, async () => new Set());
    expect((await conversation(phone)).botAnswers).toBeNull();
  });
});
