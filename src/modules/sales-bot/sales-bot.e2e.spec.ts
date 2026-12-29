import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MockWhatsAppProvider } from '../../common/whatsapp/mock-whatsapp.provider';
import { WHATSAPP_PROVIDER } from '../../common/whatsapp/whatsapp.interface';
import { phoneHash } from '../conduct/permanent-ban.check';
import { WhatsAppInboxClock } from '../whatsapp-inbox/whatsapp-inbox.clock';
import { SalesBotService } from './sales-bot.service';
import { BIG_MODEL, SMALL_MODEL } from './sales-bot.rules';

const APP_SECRET = 'whatsapp_app_secret_for_sales_bot_tests_32';
/** Wednesday 3 March 2027, 11:00 IST. */
const START = new Date('2027-03-03T05:30:00.000Z');
class FrozenClock {
  at = START;
  now(): Date {
    return this.at;
  }
}

type Draft = Record<string, unknown> & { messages: string[] };
interface Asked { model: string; system: { text: string }[]; messages: { role: string; content: string }[]; output_config: { effort: string } }

const TERMS = 'Total is ₹499. You pay ₹99 now, the other ₹400 only after your job is finalised. If we don\'t get you one suitable interview in 30 days, the ₹99 comes back. If you refuse a suitable one or don\'t go, no refund. Is that fine?';
const RAVI = { name: 'Ravi', work: 'driver', yearsExperience: '4', dateOfBirth: '1997-08-15', area: 'Jayanagar', salaryRupees: '18000', salaryPeriod: 'monthly' };

/**
 * Pretend customers through the real webhook and the real database, with the AI company's answers written here: this proves
 * what the SOFTWARE does with an answer (sends, refuses, links, hands over, counts), not how well the model talks.
 */
describe('WhatsApp sales bot through the webhook (owner, 28 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bot: SalesBotService;
  const clock = new FrozenClock();
  const provider = new MockWhatsAppProvider();
  const stamp = String(Date.now()).slice(-6);
  const phones: string[] = [];
  const staffIds: string[] = [];
  const saved: Record<string, string | undefined> = {};
  const realFetch = global.fetch;
  /** Answers the pretend AI gives, in order, and what it was asked. */
  let drafts: (Draft | 'down')[] = [];
  let asked: Asked[] = [];
  const usage = { input_tokens: 500, cache_read_input_tokens: 3000, cache_creation_input_tokens: 0, output_tokens: 200 };
  let wamid = 0;

  const env = (values: Record<string, string>) => {
    for (const [k, v] of Object.entries(values)) {
      if (!(k in saved)) saved[k] = process.env[k];
      process.env[k] = v;
    }
  };
  const newPhone = () => {
    const p = `+9174${stamp}${String(phones.length + 10)}`;
    phones.push(p);
    return p;
  };
  const setSwitch = async (key: string, value: string) => {
    await prisma.runtimeSwitch.upsert({ where: { key }, create: { key, value }, update: { value } });
    (bot as unknown as { switches: { cache: Map<string, unknown> } }).switches.cache.clear();
  };
  const chatRow = async (phone: string) => prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone }, include: { salesBotChat: true, messages: { orderBy: { createdAt: 'asc' } } } });
  const ours = async (phone: string) => (await chatRow(phone)).messages.filter((m) => m.direction === 'out').map((m) => m.body ?? '');

  async function receive(phone: string, text: string, media?: 'audio' | 'image') {
    clock.at = new Date(clock.at.getTime() + 1000);
    const from = phone.slice(1);
    const base = { from, id: `wamid.SB.${stamp}.${(wamid += 1)}`, timestamp: String(Math.floor(clock.at.getTime() / 1000)) };
    const message = media === 'image' ? { ...base, type: 'image', image: { id: `m${wamid}`, mime_type: 'image/jpeg' } } : media ? { ...base, type: 'audio', audio: { id: `m${wamid}`, mime_type: 'audio/ogg', voice: true } } : { ...base, type: 'text', text: { body: text } };
    const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: 'W', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { display_phone_number: '918000000000', phone_number_id: '1' }, contacts: [{ profile: { name: 'Sender' }, wa_id: from }], messages: [message] } }] }] });
    const sig = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    await request(app.getHttpServer()).post('/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(raw).expect(200);
  }
  /** The person writes, and the bot's few seconds pass. */
  async function says(phone: string, text: string, ...answers: (Draft | 'down')[]) {
    drafts.push(...answers);
    await receive(phone, text);
    clock.at = new Date(clock.at.getTime() + 10_000);
    await bot.runDue(clock.at);
  }
  const line = (text: string, more: Partial<Draft> = {}): Draft => ({ messages: [text], side: 'job_seeker', action: 'none', handoverReason: 'unsure', needsCare: false, vacancyCode: '', details: {}, summary: 'pretend', ...more });

  beforeAll(async () => {
    env({ WHATSAPP_APP_SECRET: APP_SECRET, WHATSAPP_VERIFY_TOKEN: 'v', ANTHROPIC_API_KEY: 'pretend-key', NO_CODE_PROOF: 'on', SALES_BOT_MAX_PEOPLE: '1000' });
    global.fetch = (async (url: unknown, init?: { body?: string }) => {
      if (!String(url).includes('api.anthropic.com')) return realFetch(url as string, init as RequestInit);
      asked.push(JSON.parse(init?.body ?? '{}') as Asked);
      const next = drafts.shift();
      if (!next || next === 'down') return new Response('{}', { status: 529 });
      return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(next) }], usage }), { status: 200 });
    }) as typeof fetch;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(WHATSAPP_PROVIDER).useValue(provider).overrideProvider(WhatsAppInboxClock).useValue(clock).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    bot = app.get(SalesBotService);
    bot.autoRun = false;
    for (const role of ['ceo', 'call_agent', 'team_lead']) {
      staffIds.push((await prisma.staff.create({ data: { code: `SB-${role}-${stamp}`, name: `Sales ${role}`, email: `sb-${role}-${stamp}@laboura.local`, passwordHash: 'x', role, status: 'active' } })).id);
    }
  }, 120000);

  beforeEach(async () => {
    drafts = [];
    asked = [];
    clock.at = new Date(START.getTime() + phones.length * 60_000);
    await setSwitch('sales_bot', 'on');
    await setSwitch('sales_bot_ask', 'at_registration');
  });

  afterAll(async () => {
    global.fetch = realFetch;
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: ['sales_bot', 'sales_bot_ask', 'sales_bot_waiting', 'sales_bot_follow_ups', 'sales_bot_people', 'auto_messages'] } } });
    await prisma.salesBotCall.deleteMany({});
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { in: phones } } });
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await app.close();
  });

  /** The agent a saved registration belongs to: the one who has the chat. */
  const giveToAgent = (phone: string) => prisma.whatsAppConversation.update({ where: { phone }, data: { assignedStaffId: staffIds[1] } });

  it('switched off (as delivered): nobody gets a word from it and the AI company is never asked', async () => {
    await prisma.runtimeSwitch.deleteMany({ where: { key: 'sales_bot' } });
    (bot as unknown as { switches: { cache: Map<string, unknown> } }).switches.cache.clear();
    const phone = newPhone();
    await says(phone, 'Hi need driver job');
    expect((await chatRow(phone)).salesBotChat).toBeNull();
    expect(asked).toHaveLength(0);
  });

  it('on "test" only a number on the server\'s list is answered', async () => {
    await setSwitch('sales_bot', 'test');
    const [mine, stranger] = [newPhone(), newPhone()];
    env({ SALES_BOT_TEST_PHONES: mine });
    await says(stranger, 'Hi need driver job');
    expect(asked).toHaveLength(0);
    await says(mine, 'Hi need driver job', line('Namaskara, Laboura here. Car or goods vehicle, which one do you drive?'));
    expect(await ours(mine)).toEqual(['Namaskara, Laboura here. Car or goods vehicle, which one do you drive?']);
    env({ SALES_BOT_TEST_PHONES: '' });
  });

  it('Ravi, cheated before: details, the full cost, then registered and the ₹99 link; the link itself is not kept', async () => {
    const phone = newPhone();
    await says(phone, 'Hi need driver job', line('Namaskara Ravi. Which side do you stay?', { details: { name: 'Ravi', work: 'driver' } }));
    expect(asked[0].model).toBe(SMALL_MODEL);
    await giveToAgent(phone);
    await says(phone, 'Jayanagar. 4 years. 18k. But one agency cheated me 2000', line('₹2,000 is not small money. Don\'t pay us anything now, first check us. What is your date of birth?', { needsCare: true, details: { ...RAVI, dateOfBirth: '' } }));
    expect(asked[1].model).toBe(BIG_MODEL);
    await says(phone, '15/08/1997. Any charges?', line(TERMS, { needsCare: true, details: RAVI }));
    await says(phone, 'Ok send', line('It is coming now. Check that the name shows Laboura before you pay.', { action: 'send_link', details: RAVI }));

    const conversation = await chatRow(phone);
    expect(conversation.subjectType).toBe('job_seeker');
    const seeker = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: conversation.subjectId! }, include: { trades: true } });
    expect(seeker).toMatchObject({ name: 'Ravi', locality: 'Jayanagar', minSalary: 1_800_000, registeredByStaffId: staffIds[1], phoneVerified: true, heardFrom: 'whatsapp' });
    expect(seeker.dateOfBirth?.toISOString().slice(0, 10)).toBe('1997-08-15');
    expect(conversation.salesBotChat).toMatchObject({ status: 'active', side: 'job_seeker', askGroup: 'at_registration', linkKind: 'payment', linksSent: 1 });
    const stored = await ours(phone);
    expect(stored[stored.length - 1]).toContain('[link]');
    expect(stored.join(' ')).not.toMatch(/https?:/);
    expect(stored[stored.length - 1]).toContain('Total ₹499: ₹99 now');
    expect(conversation.waitingSince).toBeNull();
    expect(JSON.stringify(await prisma.auditLog.findMany({ where: { action: 'sales_bot.link_sent', entityCode: conversation.id } }))).not.toContain('Ravi');

    // The bank confirms: the bot steps out by itself.
    await prisma.jobSeeker.update({ where: { id: seeker.id }, data: { paymentReceivedAt: clock.at } });
    await bot.sweep(clock.at);
    expect((await chatRow(phone)).salesBotChat?.status).toBe('finished');
  });

  it('the link never goes before the full cost was told, even when the model tries', async () => {
    const phone = newPhone();
    await says(phone, 'driver job, send link fast', line('Sending it now.', { action: 'send_link', details: RAVI }), line(TERMS, { details: RAVI }));
    expect(asked).toHaveLength(2);
    expect(asked[1].system[1].text).toContain('could not be sent');
    expect(await ours(phone)).toEqual([TERMS]);
    expect((await chatRow(phone)).subjectId).toBeNull();
  });

  it('a draft that promises a job is written again; a second bad one goes to the team instead', async () => {
    const phone = newPhone();
    const bad = line('Pay ₹99 and you will surely get the job.');
    await says(phone, 'Will I surely get a job?', bad, bad);
    const said = await ours(phone);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('Our team will take this from here');
    expect((await chatRow(phone)).salesBotChat).toMatchObject({ status: 'handed_over', handoverReason: 'unsure' });
  });

  it('group B registers free and hears that the ₹99 comes with an interview', async () => {
    await setSwitch('sales_bot_ask', 'at_interview');
    const phone = newPhone();
    await says(phone, 'driver job. charges?', line(TERMS.replace('You pay ₹99 now', 'You pay ₹99 when an interview is fixed'), { details: RAVI }));
    expect(asked[0].system[1].text).toContain('NOT now. Registering is free today');
    await giveToAgent(phone);
    await says(phone, 'ok', line('Good, it is coming.', { action: 'send_link', details: RAVI }));
    expect((await chatRow(phone)).salesBotChat).toMatchObject({ askGroup: 'at_interview', linkKind: 'registration' });
    expect((await ours(phone)).pop()).toContain('Registering is free today');
  });

  it('"both" gives one after the other to each group', async () => {
    await setSwitch('sales_bot_ask', 'both');
    await prisma.salesBotChat.updateMany({ data: { askGroup: null } });
    const groups: (string | null | undefined)[] = [];
    for (let i = 0; i < 4; i += 1) {
      const phone = newPhone();
      await says(phone, 'job', line('Which work?'));
      groups.push((await chatRow(phone)).salesBotChat?.askGroup);
    }
    expect(groups.filter((g) => g === 'at_registration')).toHaveLength(2);
    expect(groups.filter((g) => g === 'at_interview')).toHaveLength(2);
    await prisma.salesBotChat.updateMany({ where: { linkKind: 'payment' }, data: { askGroup: 'at_registration' } });
  });

  it('angry person: the agent gets a bell, the chat waits for them again, and the bot is out for good', async () => {
    const phone = newPhone();
    await receive(phone, 'You people are cheaters, give my money back');
    await giveToAgent(phone);
    drafts.push(line('That is a serious thing. Our team will take this from here, they can see this chat.', { action: 'handover', handoverReason: 'angry_or_unsafe', summary: 'Says he was cheated and wants money back.' }));
    clock.at = new Date(clock.at.getTime() + 10_000);
    await bot.runDue(clock.at);
    const conversation = await chatRow(phone);
    expect(conversation.salesBotChat).toMatchObject({ status: 'handed_over', handoverReason: 'angry_or_unsafe' });
    expect(conversation.waitingSince).not.toBeNull();
    expect(conversation.urgentAt).not.toBeNull();
    expect(await prisma.notification.count({ where: { recipientStaffId: staffIds[1], subjectId: conversation.id, kind: 'whatsapp_waiting' } })).toBe(1);
    const before = asked.length;
    await says(phone, 'hello?');
    expect(asked).toHaveLength(before);
  });

  it('under 18: stopped before any link, whatever the model says', async () => {
    const phone = newPhone();
    await says(phone, 'helper job, born 5-5-2010', line('Good. ' + TERMS, { details: { ...RAVI, dateOfBirth: '2010-05-05' } }));
    expect((await ours(phone))[0]).toContain('18 or above');
    expect((await ours(phone))[0]).not.toContain('₹');
    expect((await chatRow(phone)).salesBotChat?.status).toBe('under_age');
  });

  it('"stop": one okay without asking the AI, and no follow-up ever', async () => {
    const phone = newPhone();
    await says(phone, 'job?', line('Which work are you looking for?'));
    const before = asked.length;
    await says(phone, 'Stop');
    expect(asked).toHaveLength(before);
    expect((await ours(phone)).pop()).toContain('we will not message you again');
    await bot.sweep(new Date(clock.at.getTime() + 4 * 3600_000));
    expect(await ours(phone)).toHaveLength(2);
  });

  it('no money now: two follow-ups at most, none at night, and none after the last', async () => {
    // Chats of the tests above would also get their follow-up now.
    await prisma.salesBotChat.updateMany({ data: { status: 'stopped' } });
    const phone = newPhone();
    await says(phone, 'no money now', line('No problem at all. Don\'t borrow for this. Message me whenever you\'re ready.'));
    const t0 = clock.at.getTime();
    const sweepAt = async (hours: number) => { clock.at = new Date(t0 + hours * 3600_000); await bot.sweep(clock.at); };
    await sweepAt(2);
    expect(await ours(phone)).toHaveLength(1);
    drafts.push(line('Did you want me to keep looking in Jayanagar side?'));
    await sweepAt(3.2);
    expect(await ours(phone)).toHaveLength(2);
    drafts.push(line('Your details are kept. Message here whenever you want us to start.'));
    // 11 PM, then 7:30 AM: quiet hours.
    await sweepAt(12);
    await sweepAt(20.5);
    expect(await ours(phone)).toHaveLength(2);
    await sweepAt(22.5);
    expect(await ours(phone)).toHaveLength(3);
    await sweepAt(23.5);
    await sweepAt(30);
    expect(await ours(phone)).toHaveLength(3);
  });

  it('a photo after the payment link goes to the team at once; one who gave consent and has not paid is answered again', async () => {
    const phone = newPhone();
    await says(phone, 'driver job, charges?', line(TERMS, { needsCare: true, details: RAVI }));
    await giveToAgent(phone);
    await says(phone, 'ok send', line('Coming now.', { action: 'send_link', details: RAVI }));
    const before = asked.length;
    await receive(phone, '', 'image');
    clock.at = new Date(clock.at.getTime() + 10_000);
    await bot.runDue(clock.at);
    expect(asked).toHaveLength(before);
    const row = await chatRow(phone);
    expect(row.salesBotChat).toMatchObject({ status: 'handed_over', handoverReason: 'says_paid' });
    expect(row.waitingSince).not.toBeNull();

    // The same person as if an agent had made the record and the consent was done, with no bot chat yet.
    await prisma.salesBotChat.delete({ where: { conversationId: row.id } });
    await prisma.jobSeeker.update({ where: { id: row.subjectId! }, data: { status: 'consented' } });
    await says(phone, 'when will I get the job?', line('We start looking as soon as you register.'));
    expect((await chatRow(phone)).salesBotChat?.status).toBe('active');
  });

  it('people who went quiet: nothing while both switches are off, one reminder with its own switch on', async () => {
    await prisma.salesBotChat.updateMany({ data: { status: 'stopped' } });
    await setSwitch('auto_messages', 'off');
    await setSwitch('sales_bot_follow_ups', 'off');
    const phone = newPhone();
    await says(phone, 'driver job', line('Which side do you stay?'));
    const later = new Date(clock.at.getTime() + 3.2 * 3600_000);
    await bot.sweep(later);
    expect(await ours(phone)).toHaveLength(1);
    await setSwitch('sales_bot_follow_ups', 'on');
    drafts.push(line('Tell me your area, and I will look for you.'));
    await bot.sweep(later);
    expect(await ours(phone)).toHaveLength(2);
    await setSwitch('sales_bot_follow_ups', 'off');
    await prisma.runtimeSwitch.deleteMany({ where: { key: 'auto_messages' } });
    (bot as unknown as { switches: { cache: Map<string, unknown> } }).switches.cache.clear();
  });

  it('a banned number never gets a word, also when the ban comes in the middle of the chat', async () => {
    const ban = (phone: string) => prisma.permanentBan.create({ data: { subjectType: 'job_seeker', subjectId: `gone-${phone}`, category: 'fraud', reason: 'test', phoneHash: phoneHash(phone), bannedByStaffId: staffIds[0], bannedAt: clock.at } });
    const known = newPhone();
    const first = await ban(known);
    await says(known, 'driver job');
    expect((await chatRow(known)).salesBotChat).toBeNull();
    const later = newPhone();
    await says(later, 'driver job', line('Which side do you stay?'));
    const second = await ban(later);
    await says(later, 'Jayanagar');
    expect(asked).toHaveLength(1);
    expect((await chatRow(later)).salesBotChat?.status).toBe('stopped');
    await prisma.permanentBan.deleteMany({ where: { id: { in: [first.id, second.id] } } });
  });

  it('three quick messages get one answer that has read them all', async () => {
    const phone = newPhone();
    await receive(phone, 'Hi');
    await receive(phone, 'cook job');
    await receive(phone, 'BTM');
    drafts.push(line('Cook, okay. How many years have you been cooking?'));
    clock.at = new Date(clock.at.getTime() + 10_000);
    await bot.runDue(clock.at);
    expect(asked).toHaveLength(1);
    expect(asked[0].messages[0].content).toBe('Hi\ncook job\nBTM');
    expect(await ours(phone)).toHaveLength(1);
  });

  it('a staff member who writes takes the chat: the bot says nothing more', async () => {
    const phone = newPhone();
    await says(phone, 'driver job', line('Which side do you stay?'));
    const { id } = await chatRow(phone);
    await prisma.whatsAppMessage.create({ data: { conversationId: id, direction: 'out', kind: 'text', body: 'Hi, Priya from Laboura', status: 'sent', sentByStaffId: staffIds[1], createdAt: clock.at } });
    await says(phone, 'Jayanagar', line('should not go'));
    expect(asked).toHaveLength(1);
    expect((await chatRow(phone)).salesBotChat?.status).toBe('handed_over');
  });

  it('never sends the AI company a phone, card or one-time code from the chat', async () => {
    const phone = newPhone();
    await says(phone, 'my number 98765 43210, otp 482913, aadhaar 1234 5678 9012', line('Don\'t share your OTP or Aadhaar with anybody. Which work are you looking for?'));
    expect(JSON.stringify(asked)).not.toMatch(/98765|482913|1234 5678/);
  });

  it('only real open vacancies are told, without the business\'s name', async () => {
    const business = await prisma.business.create({ data: { code: `BZ-SB${stamp}`, name: 'Secret Travels', phone: `+9175${stamp}01` } });
    const vacancy = await prisma.vacancy.create({ data: { code: `VC-SB${stamp}`, businessId: business.id, tradeSkill: `Juggler ${stamp}`, status: 'open', salaryMinPaise: 1_800_000, salaryMaxPaise: 2_000_000, salaryPeriod: 'monthly', locality: 'JP Nagar' } });
    const phone = newPhone();
    const work = `Juggler ${stamp}`;
    await says(phone, 'juggler job', line('Okay.', { details: { work } }), line('There is one in JP Nagar, ₹18,000 to ₹20,000. Shall we go for this one?', { vacancyCode: vacancy.code, details: { work } }));
    expect(asked[1].system[1].text).toContain('in JP Nagar, ₹18,000 to ₹20,000 a month');
    expect(JSON.stringify(asked)).not.toContain('Secret Travels');
    expect((await ours(phone))[0]).toContain('JP Nagar');
    await prisma.vacancy.delete({ where: { id: vacancy.id } });
    await prisma.business.delete({ where: { id: business.id } });
  });

  it('a business: registered and sent the agreement; 5 or more people goes to the owner', async () => {
    const suma = { name: 'Suma', contactRole: 'owner', businessName: `Suma Mess ${stamp}`, area: 'Koramangala', work: 'cook', headcount: '1', salaryRupees: '20000' };
    const phone = newPhone();
    await says(phone, 'Need cook, 20k', line('Two ways. ₹499 for the first hire, or 50% of one month\'s salary, so ₹10,000: ₹499 now and ₹9,501 when you select. Shall I send the agreement?', { side: 'business', details: suma }));
    expect(await ours(phone)).toHaveLength(1);
    await giveToAgent(phone);
    await says(phone, 'send', line('Coming now. Read it before you sign.', { side: 'business', action: 'send_link', details: suma }));
    const conversation = await chatRow(phone);
    expect(conversation.subjectType).toBe('business');
    expect(conversation.salesBotChat).toMatchObject({ linkKind: 'agreement', askGroup: null });

    const big = newPhone();
    await says(big, 'need 50 security guards', line('Okay, 50 guards. Which area?', { side: 'business', details: { work: 'security guard', headcount: '50' } }));
    const row = await chatRow(big);
    expect(row.salesBotChat).toMatchObject({ status: 'handed_over', handoverReason: 'big_order' });
    expect(await prisma.notification.count({ where: { recipientStaffId: staffIds[0], subjectId: row.id } })).toBe(1);
  });

  it('a business hears of everyone registered for the work, also those who have not paid yet (owner, 29 Dec 2026)', async () => {
    const work = `Stilt walker ${stamp}`;
    const made = await Promise.all((['active', 'consented', 'lead'] as const).map((status, i) => prisma.jobSeeker.create({
      data: { code: `JS-SBW${stamp}${i}`, name: 'Pool Person', phone: `+9176${stamp}0${i}`, minSalary: 1_400_000, maxSalary: 1_600_000, preferredCallWindowStart: '10:00', preferredCallWindowEnd: '18:00', status, trades: { create: { trade: work, isPrimary: true } } },
    })));
    const details = { work, area: 'JP Nagar', headcount: '2' };
    const phone = newPhone();
    await says(phone, 'need 2 stilt walkers', line('Okay. Which salary?', { side: 'business', details }));
    await says(phone, '15000', line('Two people do this work with us.', { side: 'business', details }));
    expect(asked[asked.length - 1].system[1].text).toContain('People for this work: 2 registered with us');
    await prisma.jobSeeker.deleteMany({ where: { id: { in: made.map((m) => m.id) } } });
  });

  it('the AI company is down: tried again for half an hour, then the team has it and the person got no empty message', async () => {
    const [phone, lucky] = [newPhone(), newPhone()];
    await says(phone, 'driver job', 'down');
    await says(lucky, 'cook job', 'down');
    expect([...(await ours(phone)), ...(await ours(lucky))]).toHaveLength(0);
    // It works again at the second try: the answer goes as if nothing had happened.
    await prisma.salesBotChat.updateMany({ where: { conversation: { phone } }, data: { dueAt: new Date(clock.at.getTime() + 125_000) } });
    drafts.push(line('Cook, okay. Which side do you stay?'));
    clock.at = new Date(clock.at.getTime() + 121_000);
    await bot.runDue(clock.at);
    expect(await ours(lucky)).toEqual(['Cook, okay. Which side do you stay?']);
    for (const minutes of [3, 5, 9, 17]) {
      clock.at = new Date(clock.at.getTime() + minutes * 60_000);
      await bot.runDue(clock.at);
    }
    expect(await ours(phone)).toHaveLength(0);
    const row = await chatRow(phone);
    expect(row.salesBotChat).toMatchObject({ status: 'handed_over', handoverReason: 'unsure' });
    expect(row.waitingSince).not.toBeNull();
  });

  it('waiting people: never a second message, none to one who said stop, who is too young or who is registered by now; none while the AI company is down', async () => {
    await prisma.whatsAppConversation.updateMany({ data: { waitingSince: null } });
    await setSwitch('sales_bot', 'off');
    const [answered, stop, young, joined] = [newPhone(), newPhone(), newPhone(), newPhone()];
    for (const p of [answered, young, joined]) await receive(p, 'need a job');
    await receive(stop, 'Hi');
    await receive(stop, 'Stop');
    await setSwitch('sales_bot', 'on');
    await setSwitch('sales_bot_waiting', 'on');
    await prisma.whatsAppConversation.update({ where: { phone: young }, data: { botStep: 'under_age' } });
    const seeker = await prisma.jobSeeker.create({ data: { code: `JS-SB${stamp}`, name: 'Joined Already', phone: joined, minSalary: 1_500_000, maxSalary: 1_500_000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '18:00' } });
    await prisma.whatsAppConversation.update({ where: { phone: joined }, data: { subjectType: null, subjectId: null } });
    const before = Object.fromEntries(await Promise.all([answered, stop, young, joined].map(async (p) => [p, (await ours(p)).length])));
    clock.at = new Date(clock.at.getTime() + 10 * 60_000);

    // Down for many: nobody new is begun with.
    const broken = Array.from({ length: 5 }, () => newPhone());
    for (const phone of broken) await prisma.whatsAppConversation.create({ data: { phone, salesBotChat: { create: { failures: 1 } } } });
    expect(await bot.answerWaiting(clock.at)).toBe(0);
    await prisma.salesBotChat.updateMany({ where: { conversation: { phone: { in: broken } } }, data: { status: 'finished' } });

    // One of them wrote again and got the answer while the list was being worked through.
    const { id } = await prisma.salesBotChat.create({ data: { conversationId: (await chatRow(answered)).id, lastBotAt: clock.at } });
    expect(await bot.answer(id, clock.at, 'waiting')).toBe(false);
    await bot.answerWaiting(clock.at);
    for (const p of [answered, stop, young, joined]) expect([p, (await ours(p)).length]).toEqual([p, before[p]]);
    expect((await chatRow(stop)).salesBotChat?.status).toBe('stopped');
    expect((await chatRow(young)).salesBotChat).toBeNull();
    expect((await chatRow(joined)).salesBotChat).toBeNull();
    expect(asked).toHaveLength(0);
    await prisma.jobSeeker.delete({ where: { id: seeker.id } });
    await setSwitch('sales_bot_waiting', 'off');
  });

  it('the money limits: small model from $80, nothing after $95', async () => {
    const phone = newPhone();
    const spend = (usd: number) => prisma.salesBotCall.create({ data: { model: 'pretend', inputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 0, costMicros: usd * 1_000_000 } });
    await spend(81);
    await says(phone, 'any charges?', line('Let me tell you the full thing. Which work is it?'));
    expect(asked[0].model).toBe(SMALL_MODEL);
    await spend(15);
    await says(phone, 'driver');
    expect(asked).toHaveLength(1);
    expect((await chatRow(phone)).salesBotChat?.status).toBe('handed_over');
    const late = newPhone();
    await says(late, 'driver job');
    expect((await chatRow(late)).salesBotChat).toBeNull();
    await prisma.salesBotCall.deleteMany({ where: { model: 'pretend' } });
  });

  it('the waiting people are answered five at the same time, each with their own answer', async () => {
    await prisma.whatsAppConversation.updateMany({ data: { waitingSince: null } });
    await setSwitch('sales_bot', 'off');
    const waiting = Array.from({ length: 12 }, () => newPhone());
    for (const p of waiting) await receive(p, `job for ${p.slice(-2)}`);
    await setSwitch('sales_bot', 'on');
    await setSwitch('sales_bot_waiting', 'on');
    const [normal, earlier] = [global.fetch, clock.at];
    // 2 AM in India: day and night.
    const at = new Date(earlier);
    while (at.getUTCHours() !== 20) at.setTime(at.getTime() + 3600_000);
    clock.at = at;
    let [running, most] = [0, 0];
    global.fetch = (async (url: unknown, init?: { body?: string }) => {
      if (!String(url).includes('api.anthropic.com')) return normal(url as string, init as RequestInit);
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 600));
      running -= 1;
      const theirs = (JSON.parse(init?.body ?? '{}') as Asked).messages[0].content.match(/job for (\d\d)/)?.[1];
      return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(line(`Sorry for the wait, number ${theirs}.`)) }], usage }), { status: 200 });
    }) as typeof fetch;
    try {
      expect(await bot.answerWaiting(at)).toBe(12);
    } finally {
      global.fetch = normal;
      clock.at = earlier;
      await setSwitch('sales_bot_waiting', 'off');
    }
    expect(most).toBe(5);
    for (const p of waiting) expect((await ours(p)).at(-1)).toBe(`Sorry for the wait, number ${p.slice(-2)}.`);
  });

  it('at most the allowed number of people in all', async () => {
    const people = await prisma.salesBotChat.count({ where: { test: false } });
    env({ SALES_BOT_MAX_PEOPLE: String(people) });
    const phone = newPhone();
    await says(phone, 'driver job');
    expect((await chatRow(phone)).salesBotChat).toBeNull();
    env({ SALES_BOT_MAX_PEOPLE: '1000' });
  });

  it('owner, 29 Dec 2026: it takes over in the middle of the details bot\'s questions, and the details bot says nothing more', async () => {
    const phone = newPhone();
    await setSwitch('sales_bot', 'off');
    await says(phone, 'Hi');
    expect((await chatRow(phone)).botStep).toBeTruthy();
    expect((await chatRow(phone)).botDoneAt).toBeNull();
    const before = (await ours(phone)).length;
    await setSwitch('sales_bot', 'on');
    await says(phone, 'Name: Shiva. Any work near Kamakshipalya', line('Okay Shiva. What work were you doing till now?'));
    expect((await ours(phone)).slice(before)).toEqual(['Okay Shiva. What work were you doing till now?']);
    expect(await chatRow(phone)).toMatchObject({ botStep: 'sales_bot', salesBotChat: { status: 'active' } });
    expect((await chatRow(phone)).messages.at(-1)).toMatchObject({ kind: 'bot', templateName: 'sales_bot' });
  });

  it('owner, 29 Dec 2026: people already waiting are answered once, only with the switch on, by day, inside the 24 hours, and not where staff wrote or called', async () => {
    await setSwitch('sales_bot', 'off');
    const [waits, wrote, called, late] = [newPhone(), newPhone(), newPhone(), newPhone()];
    for (const p of [waits, wrote, called, late]) await says(p, 'need office work');
    const rows = await Promise.all([waits, wrote, called, late].map((p) => chatRow(p)));
    const [w, s, c, l] = rows;
    // Only these four are looked at: other tests' chats are not waiting.
    await prisma.whatsAppConversation.updateMany({ where: { id: { notIn: rows.map((r) => r.id) } }, data: { waitingSince: null } });
    const from = new Date(clock.at);
    await prisma.whatsAppConversation.updateMany({ where: { id: { in: [w.id, s.id, c.id] } }, data: { waitingSince: from, lastInboundAt: from } });
    await prisma.whatsAppConversation.update({ where: { id: l.id }, data: { waitingSince: from, lastInboundAt: new Date(from.getTime() - 24 * 3600_000) } });
    await prisma.whatsAppMessage.create({ data: { conversationId: s.id, direction: 'out', kind: 'text', body: 'I will check', status: 'sent', sentByStaffId: staffIds[1], createdAt: from } });
    const call = await prisma.callRecord.create({ data: { code: `CL-SB${stamp}`, provider: 'mock', providerCallId: `sb-${stamp}`, providerStatus: 'no_answer', direction: 'outbound', relatedType: 'whatsapp_conversation', relatedId: c.id, createdAt: from } });
    await setSwitch('sales_bot', 'on');
    const at = new Date(from.getTime() + 10 * 60_000);
    expect(await bot.answerWaiting(at)).toBe(0);
    await setSwitch('sales_bot_waiting', 'on');

    const already = (await ours(waits)).length;
    drafts.push(line('Sorry for the wait. Office work, okay. Which side do you stay?'));
    clock.at = at;
    expect(await bot.answerWaiting(at)).toBe(1);
    expect((await ours(waits)).slice(already)).toEqual(['Sorry for the wait. Office work, okay. Which side do you stay?']);
    expect(asked.at(-1)!.system[1].text).toContain('are still waiting');
    expect(await bot.answerWaiting(at)).toBe(0);
    for (const p of [wrote, called, late]) expect((await chatRow(p)).salesBotChat).toBeNull();
    await prisma.callRecord.delete({ where: { id: call.id } });
    await setSwitch('sales_bot_waiting', 'off');
  });

  it('practice chat: the CEO talks to the real brain; nothing is sent, saved or registered', async () => {
    await setSwitch('sales_bot', 'off');
    const jwt = app.get(JwtService);
    const post = (id: string, role: string, body: object) => request(app.getHttpServer()).post('/sales-bot/practice').set('Authorization', `Bearer ${jwt.sign({ sub: id, role, code: 'x', email: null })}`).send(body);
    const before = { sent: provider.sentMessages.length, chats: await prisma.whatsAppConversation.count(), people: await prisma.jobSeeker.count() };
    await post(staffIds[1], 'call_agent', { turns: [{ from: 'person', text: 'hi' }] }).expect(403);
    await post(staffIds[0], 'ceo', { turns: [] }).expect(400);
    await post(staffIds[0], 'ceo', { turns: [{ from: 'us', text: 'hi' }] }).expect(400);

    drafts.push(line(TERMS, { needsCare: true, details: RAVI }), line('Coming now.', { action: 'send_link', details: RAVI }));
    const first = await post(staffIds[0], 'ceo', { turns: [{ from: 'person', text: 'driver job, charges?' }] }).expect(200);
    expect(first.body).toMatchObject({ messages: [TERMS], note: null, termsTold: true, side: 'job_seeker' });
    const { messages, ...state } = first.body;
    const second = await post(staffIds[0], 'ceo', { turns: [{ from: 'person', text: 'driver job, charges?' }, ...messages.map((text: string) => ({ from: 'us', text })), { from: 'person', text: 'ok send' }], state }).expect(200);
    expect(second.body).toMatchObject({ note: 'link', linkKind: 'payment' });
    expect(second.body.messages[1]).toContain('[the link comes here]');
    expect({ sent: provider.sentMessages.length, chats: await prisma.whatsAppConversation.count(), people: await prisma.jobSeeker.count() }).toEqual(before);
    expect(await prisma.salesBotCall.count({ where: { chatId: null } })).toBeGreaterThanOrEqual(2);
  });

  it('the summary is for the CEO only and carries no name or number', async () => {
    const jwt = app.get(JwtService);
    const get = (id: string, role: string) => request(app.getHttpServer()).get('/sales-bot/summary').set('Authorization', `Bearer ${jwt.sign({ sub: id, role, code: 'x', email: null })}`);
    for (const [id, role] of [[staffIds[1], 'call_agent'], [staffIds[2], 'team_lead']]) await get(id, role).expect(403);
    const { body } = await get(staffIds[0], 'ceo').expect(200);
    expect(body).toMatchObject({ stopsAtUsd: 95, smallModelOnlyFromUsd: 80 });
    expect(body.payAtRegistration.paid).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(body)).not.toMatch(/Ravi|\+91/);
  });

  it('the Inyora tile: every number equals its list, the CEO only, and no phone number', async () => {
    const jwt = app.get(JwtService);
    const get = (id: string, role: string, path: string) => request(app.getHttpServer()).get(`/sales-bot/${path}`).set('Authorization', `Bearer ${jwt.sign({ sub: id, role, code: 'x', email: null })}`);
    for (const path of ['tile', 'people']) for (const [id, role] of [[staffIds[1], 'call_agent'], [staffIds[2], 'team_lead']]) await get(id, role, path).expect(403);
    // Records are saved with the real time; this test's clock is pretend. Two seconds after the link's own time, as in real life.
    for (const c of await prisma.salesBotChat.findMany({ where: { linkSentAt: { not: null }, conversation: { subjectType: 'job_seeker' } }, include: { conversation: true } })) {
      await prisma.jobSeeker.updateMany({ where: { id: c.conversation.subjectId! }, data: { createdAt: new Date(c.linkSentAt!.getTime() + 2000) } });
    }
    const day = new Date(clock.at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
    const { body } = await get(staffIds[0], 'ceo', `tile?from=${day}&to=${day}`).expect(200);
    expect(body.talkedTo).toBeGreaterThan(5);
    expect(body.lines.payment).toBeGreaterThanOrEqual(1);
    expect(body.lines.registered).toBeGreaterThanOrEqual(1);
    expect(body).toMatchObject({ stopsAtUsd: 95, backlog: { canAnswer: expect.any(Number), tooOld: expect.any(Number) }, switches: { mode: 'on' } });
    for (const [name, count] of Object.entries(body.lines)) {
      const { body: list } = await get(staffIds[0], 'ceo', `people?from=${day}&to=${day}&line=${name}`).expect(200);
      expect([name, list.count]).toEqual([name, count]);
      expect(JSON.stringify(list)).not.toMatch(/\+91\d/);
    }
    await get(staffIds[0], 'ceo', 'people?line=everything').expect(400);
    await get(staffIds[0], 'ceo', 'tile?from=yesterday').expect(400);
  });
});
