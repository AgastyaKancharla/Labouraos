import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MockWhatsAppProvider } from '../../common/whatsapp/mock-whatsapp.provider';
import { WHATSAPP_PROVIDER } from '../../common/whatsapp/whatsapp.interface';
import { JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';
import { phoneHash } from '../conduct/permanent-ban.check';
import { BankStatementImportService } from '../payment/bank-statement-import.service';
import { PaymentService } from '../payment/payment.service';
import { WhatsAppInboxClock } from '../whatsapp-inbox/whatsapp-inbox.clock';
import { CALL_BACK_TEXT, DETAILS_READY_TEXT } from './sales-bot-prompt';
import { CALL_BACKS_PER_HOUR, callBackSlots } from './sales-bot.rules';
import { SalesBotService } from './sales-bot.service';
import { BIG_MODEL, SMALL_MODEL } from './sales-bot.rules';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';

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
  /** What the pretend AI reads on a photo, in order; the photo call is known by its picture. */
  let readings: (Record<string, unknown> | 'down')[] = [];
  let photosAsked: string[] = [];
  const usage = { input_tokens: 500, cache_read_input_tokens: 3000, cache_creation_input_tokens: 0, output_tokens: 200 };
  let wamid = 0;
  const photoPeople: string[] = [];
  const oldCustomers: string[] = [];

  const env = (values: Record<string, string>) => {
    for (const [k, v] of Object.entries(values)) {
      if (!(k in saved)) saved[k] = process.env[k];
      process.env[k] = v;
    }
  };
  const newPhone = () => {
    const n = phones.length + 10;
    const p = `+91${n < 100 ? 74 : 78}${stamp}${String(n % 100).padStart(2, '0')}`;
    phones.push(p);
    return p;
  };
  const setSwitch = async (key: string, value: string) => {
    await prisma.runtimeSwitch.upsert({ where: { key }, create: { key, value }, update: { value } });
    (bot as unknown as { switches: { cache: Map<string, unknown> } }).switches.cache.clear();
  };
  const chatRow = async (phone: string) => prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone }, include: { salesBotChat: true, messages: { orderBy: { createdAt: 'asc' } } } });
  const ours = async (phone: string) => (await chatRow(phone)).messages.filter((m) => m.direction === 'out').map((m) => m.body ?? '');

  async function receive(phone: string, text: string, media?: 'audio' | 'image' | 'document') { // with a photo, the text is its caption
    clock.at = new Date(clock.at.getTime() + 1000);
    const from = phone.slice(1);
    const base = { from, id: `wamid.SB.${stamp}.${(wamid += 1)}`, timestamp: String(Math.floor(clock.at.getTime() / 1000)) };
    const message = media === 'document' ? { ...base, type: 'document', document: { id: `m${wamid}`, mime_type: 'application/pdf', filename: 'cv.pdf' } } : media === 'image' ? { ...base, type: 'image', image: { id: `m${wamid}`, mime_type: 'image/jpeg', ...(text ? { caption: text } : {}) } } : media ? { ...base, type: 'audio', audio: { id: `m${wamid}`, mime_type: 'audio/ogg', voice: true } } : { ...base, type: 'text', text: { body: text } };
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
    // The old form bot is off since 30 Dec 2026 (switch old_form_bot, default off): its flow stays tested until it is removed.
    const isOn = RuntimeSwitchService.prototype.isOn;
    jest.spyOn(RuntimeSwitchService.prototype, 'isOn').mockImplementation(function (this: RuntimeSwitchService, key: string) {
      return key === 'old_form_bot' ? Promise.resolve(true) : isOn.call(this, key);
    });
    env({ WHATSAPP_APP_SECRET: APP_SECRET, WHATSAPP_VERIFY_TOKEN: 'v', ANTHROPIC_API_KEY: 'pretend-key', NO_CODE_PROOF: 'on', SALES_BOT_MAX_PEOPLE: '1000' });
    global.fetch = (async (url: unknown, init?: { body?: string }) => {
      if (!String(url).includes('api.anthropic.com')) return realFetch(url as string, init as RequestInit);
      const photo = /"type":"(image|document)"/.test(init?.body ?? '');
      if (photo) photosAsked.push(init?.body ?? '');
      else asked.push(JSON.parse(init?.body ?? '{}') as Asked);
      const next = photo ? readings.shift() : drafts.shift();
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
    readings = [];
    photosAsked = [];
    clock.at = new Date(START.getTime() + phones.length * 60_000);
    await setSwitch('sales_bot', 'on');
  });

  afterAll(async () => {
    global.fetch = realFetch;
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: ['sales_bot', 'sales_bot_waiting', 'sales_bot_follow_ups', 'sales_bot_photos', 'sales_bot_cv', 'sales_bot_people', 'auto_messages'] } } });
    await prisma.salesBotCall.deleteMany({});
    await prisma.paymentProof.deleteMany({ where: { subjectId: { in: photoPeople } } });
    await prisma.bankCredit.deleteMany({ where: { bankUtr: { startsWith: `6${stamp}` } } });
    await prisma.payment.deleteMany({ where: { jobSeekerId: { in: photoPeople } } });
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { in: phones } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: oldCustomers } } });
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
    expect(asked[1].system.at(-1)!.text).toContain('could not be sent');
    expect(await ours(phone)).toEqual([TERMS]);
    expect((await chatRow(phone)).subjectId).toBeNull();
  });

  it('a draft that promises a job is written again; a second bad one goes to the team instead', async () => {
    const phone = newPhone();
    const bad = line('Pay ₹99 and you will surely get the job.');
    await says(phone, 'Will I surely get a job?', bad, bad);
    const said = await ours(phone);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('I have told our team about this');
    expect(said[0]).toContain('You can go on writing here');
    expect((await chatRow(phone)).salesBotChat).toMatchObject({ status: 'handed_over', handoverReason: 'unsure' });
    // They write again and nobody of the team has: she answers (30 Dec 2026: somebody asked for the link three times).
    await says(phone, 'Hello?', line('I am here. May I know your name?'));
    expect((await ours(phone)).at(-1)).toContain('May I know your name');
    expect((await chatRow(phone)).salesBotChat).toMatchObject({ status: 'active', handoverReason: null });
  });

  it('there is no free link (owner, 31 Dec 2026): one who was told "free" hears that it changed, and the old yes does not count', async () => {
    const phone = newPhone();
    const free = 'Registering is free today. Total ₹499: ₹99 when an interview is fixed, ₹400 after the job, 30 days refund. Shall I send the free link?';
    await says(phone, 'driver job. charges?', line(TERMS, { details: RAVI }));
    expect(asked[0].system.at(-1)!.text).toContain('Registering is NOT free');
    // As such a chat stands in the books since 29 Dec: told "free", with an old link without the payment.
    const { id } = await chatRow(phone);
    await prisma.salesBotChat.update({ where: { conversationId: id }, data: { askGroup: 'at_interview', linkKind: 'registration', linksSent: 1, linkSentAt: clock.at, termsToldAt: clock.at } });
    await prisma.whatsAppMessage.updateMany({ where: { conversationId: id, direction: 'out' }, data: { body: free } });
    await giveToAgent(phone);
    const sorry = 'Sorry Ravi, earlier I said it is free, that has changed. It is ₹99 now, total ₹499, the other ₹400 after your job. No suitable interview in 30 days, the ₹99 comes back. Shall I send the link?';
    await says(phone, 'Ok send', line('Sending the link.', { action: 'send_link', details: RAVI }), line(sorry, { details: RAVI }));
    expect(asked.at(-1)!.system.at(-1)!.text).toContain('WE TOLD THEM EARLIER THAT REGISTERING IS FREE');
    expect((await ours(phone)).at(-1)).toBe(sorry);
    await says(phone, 'Ok', line('Coming now, Ravi.', { action: 'send_link', details: RAVI }));
    expect((await chatRow(phone)).salesBotChat).toMatchObject({ linkKind: 'payment' });
    expect((await ours(phone)).at(-1)).toContain('₹99 now');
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

  it('owner\'s live chats, 29 Dec 2026: "3.5 yr" and a yes gets the link, not "our team will take this"', async () => {
    const phone = newPhone();
    const amrut = { ...RAVI, name: 'Amrut', yearsExperience: '3.5' };
    await says(phone, 'office work, 3.5 yr', line(TERMS, { details: amrut }));
    await giveToAgent(phone);
    await says(phone, 'Ok', line('Good, the link is coming.', { action: 'send_link', details: amrut }));
    expect((await chatRow(phone)).salesBotChat).toMatchObject({ status: 'active', linksSent: 1 });
  });

  it('a yes with one detail still missing: she asks for that one, also when the model fails twice; nobody is dropped', async () => {
    const phone = newPhone();
    const noDate = { ...RAVI, dateOfBirth: '' };
    await says(phone, 'driver job', line(TERMS, { details: noDate }));
    const send = line('It is coming.', { action: 'send_link', details: noDate });
    await says(phone, 'yes', send, send);
    expect((await ours(phone)).pop()).toBe('One thing before I send the link: what is your date of birth (day, month and year)?');
    expect((await chatRow(phone)).salesBotChat).toMatchObject({ status: 'active', linksSent: 0 });
  });

  it('"16+" is years of work and a joining date is no birthday: the date of birth is asked, nobody is refused and no money is told', async () => {
    const pratap = newPhone();
    const ask = line('16 years is a lot of experience. What is your date of birth?', { details: { ...RAVI, dateOfBirth: '', yearsExperience: '16' } });
    await says(pratap, '16 + Sir.', line('We can register only people who are 18 or above.', { action: 'under_age', details: { age: '16' } }), ask);
    expect(asked[1].system.at(-1)!.text).toContain('Do not refuse them yet');
    expect(await ours(pratap)).toEqual([ask.messages[0]]);
    const money = newPhone();
    await says(money, '16', line(TERMS, { details: { ...RAVI, dateOfBirth: '', age: '16' } }), line('What is your date of birth, day, month and year?', { details: { age: '16' } }));
    expect((await ours(money)).join(' ')).not.toContain('₹');
    const nithin = newPhone();
    await says(nithin, '25 October 2018', line('We can register only people who are 18 or above.', { action: 'under_age', details: { ...RAVI, dateOfBirth: '2018-10-25' } }), line('Is that your joining date? Your date of birth, please?', { details: RAVI }));
    expect((await chatRow(nithin)).salesBotChat?.status).toBe('active');
  });

  it('"call me": first she offers to register here; if they still want it the team gets it; "I will do it here" brings her back', async () => {
    const phone = newPhone();
    await says(phone, 'office work', line('Which area do you stay in?', { details: { work: 'office work' } }));
    await giveToAgent(phone);
    const before = asked.length;
    const offer = line("You can register right here in this chat, it's easy. If you still want to talk to someone I'll arrange a call back, it may take some time as our agents are busy with many calls. Shall we do it here?");
    await says(phone, 'please call me', line('Our team will take it from here.', { action: 'handover', handoverReason: 'asked_for_person' }), offer);
    expect(asked.length - before).toBe(2);
    expect((await ours(phone)).pop()).toBe(offer.messages[0]);
    expect((await chatRow(phone)).salesBotChat?.status).toBe('active');
    await says(phone, 'no, I want to talk', line('Okay, the call back is arranged. It may take some time because of many calls.', { action: 'handover', handoverReason: 'asked_for_person' }));
    expect((await chatRow(phone)).salesBotChat).toMatchObject({ status: 'handed_over', handoverReason: 'asked_for_person' });
    await says(phone, 'ok I will register here only', line('Good, let us do it here. What is your full name?'));
    expect((await chatRow(phone)).salesBotChat).toMatchObject({ status: 'active', handoverReason: null });
  });

  it('"beda" to the link and then "beku": she goes on; after a real stop a new message of theirs is answered, "ok" is not', async () => {
    const phone = newPhone();
    await says(phone, 'office work', line('Shall I send the link?', { details: RAVI }));
    await says(phone, 'ಬೇಡ', line('ಏನು ತೊಂದರೆ ಅಂತ ಹೇಳ್ತೀರಾ?', { details: RAVI }));
    expect((await chatRow(phone)).salesBotChat?.status).toBe('active');
    await says(phone, 'stop');
    expect((await chatRow(phone)).salesBotChat?.status).toBe('stopped');
    const before = asked.length;
    await says(phone, 'ok');
    expect(asked).toHaveLength(before);
    await says(phone, 'ಬೇಕು', line('ಸರಿ, ಮುಂದುವರಿಯೋಣ.', { details: RAVI }));
    expect((await ours(phone)).pop()).toBe('ಸರಿ, ಮುಂದುವರಿಯೋಣ.');
    expect((await chatRow(phone)).salesBotChat).toMatchObject({ status: 'active', endedAt: null });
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

  it('owner, 1 Jan 2027: no reminder when our agent talked with them on the phone since, and she knows of the call when they write', async () => {
    await prisma.salesBotChat.updateMany({ data: { status: 'stopped' } });
    const phone = newPhone();
    await says(phone, 'data entry job', line('There is a data entry job in Peenya. Do you want to go for it?'));
    const row = await chatRow(phone);
    const t0 = clock.at.getTime();
    const call = await prisma.callRecord.create({ data: { code: `CL-PT${stamp}`, provider: 'mock', providerCallId: `pt-${stamp}`, providerStatus: 'completed', answered: true, direction: 'inbound', relatedType: 'whatsapp_conversation', relatedId: row.id, createdAt: new Date(t0 + 3600_000) } });
    const before = asked.length;
    for (const hours of [3.2, 21.5]) {
      clock.at = new Date(t0 + hours * 3600_000);
      await bot.sweep(clock.at);
    }
    expect(await ours(phone)).toHaveLength(1);
    expect(asked).toHaveLength(before);
    await says(phone, 'ok what next', line('Did our agent fix anything with you on the call?'));
    expect(asked.at(-1)!.system.at(-1)!.text).toContain('OUR AGENT TALKED WITH THEM ON THE PHONE');
    await prisma.callRecord.delete({ where: { id: call.id } });
  });

  it('owner, 1 Jan 2027: a reminder never speaks of a link the person has not heard of', async () => {
    await prisma.salesBotChat.updateMany({ data: { status: 'stopped' } });
    const [helped, wrong] = [newPhone(), newPhone()];
    const offer = 'There is a data entry job in Peenya. Do you want to go for it?';
    await says(helped, 'data entry job', line(offer));
    const t0 = clock.at.getTime();
    drafts.push(line('You were quiet. Anything left before we send the link?'), line('The Peenya data entry job, shall I keep it for you?'));
    clock.at = new Date(t0 + 3.2 * 3600_000);
    await bot.sweep(clock.at);
    expect(asked.at(-1)!.system.at(-1)!.text).toContain('never heard of any link');
    expect(await ours(helped)).toEqual([offer, 'The Peenya data entry job, shall I keep it for you?']);
    // Twice wrong: nothing goes.
    await prisma.salesBotChat.updateMany({ data: { status: 'stopped' } });
    await says(wrong, 'data entry job', line(offer));
    drafts.push(line('Did the link open?'), line('Is the link open now?'));
    clock.at = new Date(clock.at.getTime() + 3.2 * 3600_000);
    await bot.sweep(clock.at);
    expect(await ours(wrong)).toEqual([offer]);
  });

  it('owner, 1 Jan 2027: our staff wrote, the business asked and nobody answered: she answers after half an hour, once, and stays', async () => {
    await prisma.salesBotChat.updateMany({ data: { status: 'stopped' } });
    await prisma.whatsAppConversation.updateMany({ data: { waitingSince: null } });
    await setSwitch('sales_bot_waiting', 'on');
    const [phone, called, thanks, refund] = [newPhone(), newPhone(), newPhone(), newPhone()];
    for (const p of [phone, called, thanks, refund]) await says(p, 'need 2 cleaners', line('Okay, 2 cleaners. Which area?', { side: 'business', details: { work: 'cleaner', headcount: '2' } }));
    const ids = await Promise.all([phone, called, thanks, refund].map(async (p) => (await chatRow(p)).id));
    const staffAt = new Date(clock.at.getTime() + 60_000);
    for (const conversationId of ids) await prisma.whatsAppMessage.create({ data: { conversationId, direction: 'out', kind: 'text', body: 'Agastya here. First person ₹499.', status: 'sent', sentByStaffId: staffIds[1], createdAt: staffAt } });
    clock.at = new Date(clock.at.getTime() + 2 * 60_000);
    const asksAt = clock.at.getTime();
    await receive(phone, 'do you do police verification?');
    await receive(called, 'do you do police verification?');
    await receive(thanks, 'ok thank you');
    await receive(refund, 'I want my money back');
    await prisma.salesBotChat.updateMany({ where: { conversationId: ids[3] }, data: { status: 'handed_over', handoverReason: 'refund' } });
    const call = await prisma.callRecord.create({ data: { code: `CL-LW${stamp}`, provider: 'mock', providerCallId: `lw-${stamp}`, providerStatus: 'completed', answered: true, direction: 'outbound', relatedType: 'whatsapp_conversation', relatedId: ids[1], createdAt: new Date(asksAt + 5 * 60_000) } });
    const at = async (minutes: number) => { clock.at = new Date(asksAt + minutes * 60_000); await bot.sweep(clock.at); };
    const counts = async () => Promise.all([phone, called, thanks, refund].map(async (p) => (await ours(p)).length));
    const before = await counts();
    await at(20);
    expect(await counts()).toEqual(before);
    // The first draft says we do the checks: refused, because our agreement says we do not.
    drafts.push(line('Yes, we do police verification with the 15% way.', { side: 'business' }), line('Sorry for the wait. We do not do police verification ourselves; you can apply for it online for the person you select.', { side: 'business' }));
    await at(32);
    expect(await counts()).toEqual([before[0] + 1, before[1], before[2], before[3]]);
    expect((await ours(phone)).at(-1)).toContain('We do not do police verification');
    expect(asked.at(-1)!.system.at(-1)!.text).toContain('OUR OWN STAFF WROTE IN THIS CHAT TOO');
    await at(40);
    expect((await counts())[0]).toBe(before[0] + 1);
    // Hers again: the next question is answered at once, until staff write.
    await says(phone, 'and the charges?', line('₹499 for the first person.', { side: 'business' }));
    expect((await counts())[0]).toBe(before[0] + 2);
    await prisma.whatsAppMessage.create({ data: { conversationId: ids[0], direction: 'out', kind: 'text', body: 'I am here now', status: 'sent', sentByStaffId: staffIds[1], createdAt: new Date(clock.at.getTime() + 1000) } });
    clock.at = new Date(clock.at.getTime() + 5000);
    await says(phone, 'send the agreement');
    expect((await chatRow(phone)).salesBotChat?.status).toBe('handed_over');
    await prisma.callRecord.delete({ where: { id: call.id } });
    await setSwitch('sales_bot_waiting', 'off');
  });

  it('a photo after the payment link: before the permission page is done it is where they are stuck; after it the team looks, she thanks them and stays', async () => {
    const phone = newPhone();
    await says(phone, 'driver job, charges?', line(TERMS, { needsCare: true, details: RAVI }));
    await giveToAgent(phone);
    await says(phone, 'ok send', line('Coming now.', { action: 'send_link', details: RAVI }));
    const before = asked.length;
    drafts.push(line('What do you see on the screen, Ravi?'));
    await receive(phone, '', 'image');
    clock.at = new Date(clock.at.getTime() + 10_000);
    await bot.runDue(clock.at);
    // No permission yet, so it cannot be a payment: the AI is told that and helps (30 Dec 2026).
    expect(asked).toHaveLength(before + 1);
    expect(JSON.stringify(asked.at(-1)!.messages)).toContain('it is NOT a payment');
    const row = await chatRow(phone);
    expect((await ours(phone)).at(-1)).toContain('What do you see');
    expect(row.salesBotChat).toMatchObject({ status: 'active', handoverReason: null });

    // The same person as if an agent had made the record and the consent was done, with no bot chat yet.
    await prisma.salesBotChat.delete({ where: { conversationId: row.id } });
    await prisma.jobSeeker.update({ where: { id: row.subjectId! }, data: { status: 'consented' } });
    await says(phone, 'when will I get the job?', line('We start looking as soon as you register.'));
    expect((await chatRow(phone)).salesBotChat?.status).toBe('active');
  });

  it('a clear yes always gets the link: the AI asks more, hands over or does not answer at all (30 Dec 2026)', async () => {
    const more = line('Just one check, shall I put 4 years?', { details: RAVI });
    const away = line('I have told our team.', { action: 'handover', handoverReason: 'unsure', details: RAVI });
    for (const answers of [[more, more], [away, away], ['down' as const]]) {
      const phone = newPhone();
      await says(phone, 'driver job, charges?', line(`${TERMS} Shall I send the link?`, { needsCare: true, details: RAVI }));
      await giveToAgent(phone);
      await says(phone, 'Ok sir', ...answers);
      const said = await ours(phone);
      expect(said.at(-2)).toContain('I am sending the link now');
      expect(said.at(-1)).toContain('[link]');
      expect((await chatRow(phone)).salesBotChat).toMatchObject({ status: 'active', linkKind: 'payment', linksSent: 1 });
    }
  });

  it('"1.5lac" is a salary, and nobody hears "shall I send the link?" while a detail is missing', async () => {
    const phone = newPhone();
    const noSalary = { ...RAVI, salaryRupees: '' };
    await says(phone, 'Hr job', line('Your profile is created! Shall I send the link?', { details: noSalary }), line('What is the lowest monthly salary you want?', { details: noSalary }));
    expect((await ours(phone)).at(-1)).toContain('lowest monthly salary');
    expect(asked.at(-1)!.system.at(-1)!.text).toContain('lowest salary they want');
    await giveToAgent(phone);
    await says(phone, '1.5lac', line('Perfect, Ravi, ₹1.5 lakh a month, your profile is created.', { details: noSalary }));
    expect((await ours(phone)).at(-1)).toContain('1.5 lakh');
    const row = await chatRow(phone);
    expect(row.salesBotChat).toMatchObject({ status: 'active' });
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: row.subjectId! } })).minSalary).toBe(15_000_000);
  });

  it('"Thanks", "bye" or a thumbs up closes nothing; no reminder goes after a clear no', async () => {
    const stop = line('Okay, we will not message you again.', { action: 'stop' });
    for (const word of ['Thanks', '👍']) {
      const phone = newPhone();
      await says(phone, 'driver job', line('May I know your name?'));
      await says(phone, word, stop, stop);
      expect((await ours(phone)).at(-1)).toContain('I am here in this chat');
      expect((await chatRow(phone)).salesBotChat?.status).toBe('active');
    }
    await setSwitch('sales_bot_follow_ups', 'on');
    const phone = newPhone();
    await says(phone, 'driver job, charges?', line(TERMS, { details: RAVI }));
    await says(phone, 'No i cant pay', line('No problem, Ravi. Your details are kept.'));
    const said = (await ours(phone)).length;
    await bot.sweep(new Date(clock.at.getTime() + 3.2 * 3600_000));
    expect(await ours(phone)).toHaveLength(said);
    await setSwitch('sales_bot_follow_ups', 'off');
  });

  it('she never asks about a link that was not sent, and never writes about them as "they"', async () => {
    const phone = newPhone();
    await says(phone, 'driver job', line('Did the link open for you?'), line('What is your name?'));
    expect((await ours(phone)).at(-1)).toBe('What is your name?');
    await says(phone, 'Ravi', line('Ravi, they\'ve been quiet for a while.'), line('Which area do you stay in, Ravi?'));
    expect((await ours(phone)).at(-1)).toContain('Which area');
  });

  it('only name, work and area before the price; the form after the yes in one line; then the profile and the link at once (owner, 31 Dec 2026)', async () => {
    const { dateOfBirth, yearsExperience, salaryRupees, ...first } = RAVI;
    const { area, ...some } = first;
    const phone = newPhone();
    await says(phone, 'driver job, I am Ravi', line('Ravi, which area do you stay in?', { details: some }));
    const how = line('Good, Ravi. Our team searches driver work for you. Shall I tell you how to get into the list?', { details: { area } });
    await says(phone, 'Jayanagar', line('Pay ₹99 now, total ₹499. Shall I send the link?', { details: { area } }), how);
    expect((await ours(phone)).at(-1)).toBe(how.messages[0]);
    expect(asked[1].system.at(-1)!.text).toContain('this reply is step 5');
    await says(phone, 'yes tell me', line(`${TERMS} Shall I send the link?`));
    const sheet = asked.at(-1)!.system.at(-1)!.text;
    expect(sheet).toContain('Do not ask for experience, salary or date of birth now');
    await giveToAgent(phone);
    // The yes: the model wants to send the link, the software asks for the form first.
    const form = line('Great, Ravi! Tell me your years of experience, the lowest salary you want and your date of birth.');
    await says(phone, 'ok send', line('Sending it now.', { action: 'send_link' }), form);
    expect((await ours(phone)).at(-1)).toBe(form.messages[0]);
    expect(asked.at(-2)!.system.at(-1)!.text).toContain('THEY SAID YES');
    expect((await chatRow(phone)).subjectId).toBeNull();
    await says(phone, '4 years, 18000', line('Thanks, Ravi. And your date of birth?', { details: { yearsExperience, salaryRupees } }));
    expect((await chatRow(phone)).salesBotChat?.linkKind).toBeNull();
    // The last one is there: even when the model forgets the link twice, it goes, and nobody asks for a second yes.
    await says(phone, '15 Aug 1997', line('Thank you, Ravi.', { details: { dateOfBirth } }), line('Shall I send the link now?', { details: { dateOfBirth } }));
    const row = await chatRow(phone);
    expect(row.salesBotChat?.linkKind).toBe('payment');
    const saved = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: row.subjectId! } });
    expect([saved.name, saved.dateOfBirth?.toISOString().slice(0, 10), saved.paymentReceivedAt]).toEqual(['Ravi', dateOfBirth, null]);
  });

  it('a yes they took back does not send the link when the form is complete', async () => {
    const { dateOfBirth, ...rest } = RAVI;
    const phone = newPhone();
    await says(phone, 'driver job, charges?', line(TERMS, { details: rest }));
    await says(phone, 'ok', line('Great, Ravi! Your date of birth?'));
    await says(phone, 'No i cant pay', line('No problem, Ravi. What is holding you back?'));
    await says(phone, '15 Aug 1997', line('Thank you, Ravi. Your details are kept.', { details: { dateOfBirth } }));
    expect((await chatRow(phone)).salesBotChat?.linkKind).toBeNull();
  });

  it('the welcome after the bank confirmed the payment: once, with the ID and the wish, also when the team has the chat; never for an old payment', async () => {
    const registered = async (paidAt: Date | null, status = 'active') => {
      const phone = newPhone();
      await says(phone, 'driver job, charges?', line(TERMS, { details: RAVI }));
      await giveToAgent(phone);
      await says(phone, 'ok send', line('Coming now.', { action: 'send_link', details: RAVI }));
      const row = await chatRow(phone);
      await prisma.jobSeeker.update({ where: { id: row.subjectId! }, data: { status, paymentReceivedAt: paidAt } });
      return phone;
    };
    const unpaid = await registered(null, 'consented');
    const old = await registered(new Date(clock.at.getTime() - 3 * 86_400_000));
    const phone = await registered(clock.at);
    const withTeam = await registered(clock.at);
    await prisma.salesBotChat.updateMany({ where: { conversation: { phone: withTeam } }, data: { status: 'handed_over' } });
    const before = new Map<string, number>();
    for (const p of [unpaid, old, phone, withTeam]) before.set(p, (await ours(p)).length);
    await bot.sweep(clock.at);
    await bot.sweep(clock.at);
    for (const p of [unpaid, old]) expect(await ours(p)).toHaveLength(before.get(p)!);
    for (const p of [phone, withTeam]) {
      const said = await ours(p);
      expect(said).toHaveLength(before.get(p)! + 1);
      const row = await chatRow(p);
      const seeker = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: row.subjectId! } });
      for (const part of ['Ravi', seeker.code, 'driver', '₹18,000', 'Jayanagar']) expect(said.at(-1)).toContain(part);
      expect(row.salesBotChat?.welcomedAt).toEqual(clock.at);
    }
  });

  it('somebody who paid before she began: she answers them, once when they wait and each time they write; a thank-you gets nothing (owner, 31 Dec 2026)', async () => {
    const customer = async (status = 'active', paidAt: Date | null = new Date(clock.at.getTime() - 5 * 86_400_000)) => {
      const phone = newPhone();
      const seeker = await prisma.jobSeeker.create({ data: { code: `JS-9${stamp}${phones.length}`, name: 'Ravi Old', phone, city: 'Bengaluru', status, paymentReceivedAt: paidAt, minSalary: 1800000, maxSalary: 2200000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '19:00' } });
      oldCustomers.push(seeker.id);
      await prisma.whatsAppConversation.create({ data: { phone, status: 'open', subjectType: 'job_seeker', subjectId: seeker.id, createdAt: new Date(clock.at.getTime() - 6 * 86_400_000) } });
      return phone;
    };
    const phone = await customer();
    await says(phone, 'Any update on jobs?', line('Ravi, our team is searching. No interview is fixed yet.'));
    expect(asked.at(-1)!.system.at(-1)!.text).toContain('THEY ARE OUR CUSTOMER');
    expect(await ours(phone)).toEqual(['Ravi, our team is searching. No interview is fixed yet.']);
    expect((await chatRow(phone)).salesBotChat).toMatchObject({ status: 'finished', linkKind: null, side: 'job_seeker' });
    await says(phone, 'ok thank you');
    expect(await ours(phone)).toHaveLength(1);
    await says(phone, 'Which area?', line('Around Jayanagar, Ravi, as you told us.'));
    expect(await ours(phone)).toHaveLength(2);

    // Waiting since before she could answer them: the sweep does it. Not for thanks, and not where our staff wrote today.
    await prisma.whatsAppConversation.updateMany({ data: { waitingSince: null } });
    await setSwitch('sales_bot_waiting', 'on');
    const [waits, thanks, staffs] = [await customer(), await customer(), await customer()];
    const wrote = async (p: string, body: string) => {
      const at = new Date(clock.at.getTime() - 3600_000);
      await prisma.whatsAppConversation.update({ where: { phone: p }, data: { lastInboundAt: at, lastMessageAt: at, waitingSince: at, messages: { create: { direction: 'in', kind: 'text', body, status: 'received', createdAt: at } } } });
    };
    await wrote(waits, 'Tell me job');
    await wrote(thanks, 'Okay, thank you');
    await wrote(staffs, 'Any update');
    await prisma.whatsAppConversation.update({ where: { phone: staffs }, data: { messages: { create: { direction: 'out', kind: 'text', body: 'We call you', status: 'sent', sentByStaffId: staffIds[1], createdAt: new Date(clock.at.getTime() - 7200_000) } } } });
    drafts.push(line('Ravi, sorry for the wait. Our team is searching for you.'));
    await bot.sweep(clock.at);
    await bot.sweep(clock.at);
    await setSwitch('sales_bot_waiting', 'off');
    expect(await ours(waits)).toEqual(['Ravi, sorry for the wait. Our team is searching for you.']);
    expect(await ours(thanks)).toEqual([]);
    expect(await ours(staffs)).toEqual(['We call you']);
  });

  it('after the profile: a corrected salary is saved on the record, and a corrected birth date under 18 ends it kindly', async () => {
    const start = async () => {
      const rest = { ...RAVI, dateOfBirth: '' };
      const phone = newPhone();
      await says(phone, 'driver, 4 years, Jayanagar, 18000, I am Ravi', line('Ravi, your date of birth?', { details: rest }));
      await giveToAgent(phone);
      await says(phone, '15 Aug 1997', line('Perfect, Ravi, your profile is created. Shall I tell you how to make it active?', { details: RAVI }));
      return phone;
    };
    const phone = await start();
    await says(phone, 'sorry, salary 25000', line('Okay Ravi, 25000 it is. Shall I tell you how to make it active?', { details: { ...RAVI, salaryRupees: '25000' } }));
    const row = await chatRow(phone);
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: row.subjectId! } })).minSalary).toBe(2_500_000);
    const young = await start();
    await says(young, 'wrong, it is 15 Aug 2010', line('Okay Ravi.', { details: { ...RAVI, dateOfBirth: '2010-08-15' } }));
    expect((await chatRow(young)).salesBotChat?.status).toBe('under_age');
  });

  it('pays at registration: a draft that says "free today" never goes out', async () => {
    const phone = newPhone();
    await says(phone, 'driver job, charges?', line('Registering is free for you today, nothing is paid now.', { details: RAVI }), line(TERMS, { details: RAVI }));
    expect(asked[1].system.at(-1)!.text).toContain('Registering is NOT free for this person');
    expect((await ours(phone)).join(' ')).not.toMatch(/free/i);
  });

  it('a chat that got a link and is not tied to its record is tied by its number', async () => {
    const phone = newPhone();
    await says(phone, 'driver job, charges?', line(TERMS, { details: RAVI }));
    await giveToAgent(phone);
    await says(phone, 'ok send', line('Coming now.', { action: 'send_link', details: RAVI }));
    const row = await chatRow(phone);
    expect(row.subjectType).toBe('job_seeker');
    await prisma.whatsAppConversation.update({ where: { id: row.id }, data: { subjectType: null, subjectId: null } });
    await bot.sweep(clock.at);
    expect((await chatRow(phone)).subjectId).toBe(row.subjectId);
  });

  it('the profile could not be made: she does not say it was', async () => {
    const phone = newPhone();
    await says(phone, 'I am Ravi, driver, 4 years, Jayanagar, 18000, 15 Aug 1997', line('Perfect, Ravi, your profile is created. Shall I tell you how to make it active?', { details: RAVI }));
    expect((await chatRow(phone)).subjectId).toBeNull();
    expect((await ours(phone)).pop()).toBe(DETAILS_READY_TEXT.en);
  });

  it('the name is asked first, and once known she is told to use it', async () => {
    const phone = newPhone();
    await says(phone, 'hi, good morning', line('Namaskara! May I know your name?', { side: 'unknown' }));
    expect(asked[0].system.at(-1)!.text).toContain('NEXT QUESTION: their name');
    await says(phone, 'Ravi Kumar', line('Nice to meet you, Ravi. Job, or staff?', { side: 'unknown', details: { name: 'Ravi Kumar' } }));
    await says(phone, 'job', line('Which work, Ravi?'));
    expect(asked[2].system.at(-1)!.text).toContain('Call them Ravi, in this reply too.');
    expect(asked[2].system.at(-1)!.text).not.toContain('NEXT QUESTION: their name');
  });

  it('"not interested": she asks why once; the second time she lets them go', async () => {
    const phone = newPhone();
    await says(phone, 'office work', line('Which area do you stay in?', { details: { work: 'office work' } }));
    const why = line('Okay, no problem. Is it the ₹99, the kind of job, or something else?');
    await says(phone, 'I am not interested', line('Okay.', { action: 'stop' }), why);
    expect(asked[1].system.at(-1)!.text).toContain('for the first time');
    expect((await ours(phone)).pop()).toBe(why.messages[0]);
    expect((await chatRow(phone)).salesBotChat?.status).toBe('active');
    await says(phone, 'not interested');
    expect((await chatRow(phone)).salesBotChat?.status).toBe('stopped');
  });

  it('a tiring question is written again once; when the AI fails then, the first draft still goes', async () => {
    const phone = newPhone();
    const good = line('Okay, office work. How many years have you done it?', { details: { work: 'office work' } });
    await says(phone, 'office work', line('Why did you leave the last job, and how are you searching now?', { details: { work: 'office work' } }), good);
    expect(await ours(phone)).toEqual(good.messages);
    expect(asked[1].system.at(-1)!.text).toContain('Ask only what the line NEXT QUESTION says');
    const other = newPhone();
    const two = line('What work do you want? Which area do you stay in?');
    await says(other, 'hi, job', two, 'down');
    expect(await ours(other)).toEqual(two.messages);
  });

  it('the call back: one named hour, told to the person and to the agent; a full hour is not offered', async () => {
    const [first, second] = callBackSlots(clock.at, 2);
    const talk = async (phone: string) => {
      await says(phone, 'office work', line('Which area?', { details: { work: 'office work' } }));
      await giveToAgent(phone);
      await says(phone, 'call me', line('We can do it here in the chat. Or shall I arrange a call back?'));
      await says(phone, 'yes call', line('Okay, it is arranged.', { action: 'handover', handoverReason: 'asked_for_person' }));
    };
    const phone = newPhone();
    await talk(phone);
    expect((await ours(phone)).pop()).toBe(`Okay, it is arranged.\n${CALL_BACK_TEXT.en(first.words)}`);
    const row = await chatRow(phone);
    expect(row.salesBotChat?.callBackAt).toEqual(first.start);
    const bell = await prisma.notification.findFirstOrThrow({ where: { subjectId: row.id, recipientStaffId: staffIds[1] } });
    expect(bell.title).toContain(first.words);
    for (let i = 1; i < CALL_BACKS_PER_HOUR; i += 1) {
      const p = newPhone();
      await says(p, 'job', line('Which work?'));
      await prisma.salesBotChat.updateMany({ where: { conversation: { phone: p } }, data: { callBackAt: first.start } });
    }
    const late = newPhone();
    const at = clock.at;
    clock.at = new Date(Math.min(at.getTime(), first.start.getTime() - 40 * 60_000));
    await talk(late);
    expect((await chatRow(late)).salesBotChat?.callBackAt).toEqual(second.start);
  });

  describe('CVs (owner, 30 Dec 2026, switch sales_bot_cv)', () => {
    const CV = { isCv: true, name: 'Asha Rao', work: 'accounts', yearsExperience: '3.5', area: 'Hebbal', dateOfBirth: '1998-04-11', summary: 'B.Com, Tally' };
    const sendsFile = async (phone: string, ...answers: Draft[]) => {
      drafts.push(...answers);
      await receive(phone, '', 'document');
      clock.at = new Date(clock.at.getTime() + 10_000);
      await bot.runDue(clock.at);
    };
    beforeAll(() => Object.assign(provider, { downloadMedia: async () => ({ contentType: 'application/pdf', data: Buffer.from('%PDF-1.4 pretend') }) }));
    afterAll(() => Object.assign(provider, { downloadMedia: undefined }));

    it('off (as delivered): no file goes to the AI company', async () => {
      const phone = newPhone();
      await sendsFile(phone, line('I cannot open files here. Which work do you want?'));
      expect(photosAsked).toEqual([]);
    });

    it('on: the details are kept, she knows them, what they typed wins, and it is read once', async () => {
      await setSwitch('sales_bot_cv', 'on');
      const phone = newPhone();
      await says(phone, 'I want driver work', line('Which area?', { details: { work: 'driver' } }));
      readings.push(CV);
      await sendsFile(phone, line('Got your CV, Asha. What is the lowest salary you want?', { details: {} }));
      expect(photosAsked).toHaveLength(1);
      expect(asked.at(-1)!.system.at(-1)!.text).toContain('THEIR CV');
      expect((await chatRow(phone)).salesBotChat?.details).toMatchObject({ name: 'Asha Rao', work: 'driver', yearsExperience: 3, area: 'Hebbal', dateOfBirth: '1998-04-11' });
      await says(phone, '18000', line('Good.', { details: { salaryRupees: '18000' } }));
      expect(photosAsked).toHaveLength(1);
    });

    it('no CV, or it could not be read: nothing is kept and she still answers', async () => {
      await setSwitch('sales_bot_cv', 'on');
      for (const reading of [{ ...CV, isCv: false }, 'down' as const]) {
        const phone = newPhone();
        readings.push(reading);
        await sendsFile(phone, line('Which work do you want?'));
        expect(await ours(phone)).toEqual(['Which work do you want?']);
        expect((await chatRow(phone)).salesBotChat?.details).toEqual({});
      }
      await setSwitch('sales_bot_cv', 'off');
    });
  });

  describe('payment photos (owner, 29 Dec 2026, switch sales_bot_photos)', () => {
    let utrs = 0;
    const newUtr = () => `6${stamp}${String((utrs += 1)).padStart(5, '0')}`;
    const THANKS = 'We got your payment photo. We are checking it with our bank';
    const screen = (more: Record<string, unknown> = {}) => ({ isPayment: true, status: 'success', amountRupees: '99', utr: '', upiLast4: '', payerName: 'RAVI K', payeeName: 'LABOURA PRIVATE LIMITED', paidAt: '', app: 'PhonePe', ...more });
    const jwt = () => app.get(JwtService);
    const as = (i: number, role: string) => `Bearer ${jwt().sign({ sub: staffIds[i], role, code: 'x', email: null })}`;
    const payments = (i = 0, role = 'ceo') => request(app.getHttpServer()).get('/sales-bot/payments').set('Authorization', as(i, role));
    const decide = (id: string, what: 'received' | 'not-received', body: object, i = 0, role = 'ceo') => request(app.getHttpServer()).post(`/sales-bot/payments/${id}/${what}`).set('Authorization', as(i, role)).send(body);
    const seen = (utr: string, amountPaise = 9900) => ({ utr, amountPaise, receivedAt: clock.at.toISOString() });

    /** Somebody the bot registered and sent the ₹99 link, who has opened the pay page. */
    async function owes(amount = 9900) {
      const phone = newPhone();
      await says(phone, 'driver job, charges?', line(TERMS, { needsCare: true, details: RAVI }));
      await giveToAgent(phone);
      await says(phone, 'ok send', line('Coming now.', { action: 'send_link', details: RAVI }));
      const { id: conversationId, subjectId } = await chatRow(phone);
      photoPeople.push(subjectId!);
      // Not a number: the next real payment code counts on from the highest one.
      const code = `PAY-SB${stamp}-${photoPeople.length}`;
      const payment = await prisma.payment.create({
        data: { code, type: 'activation', status: 'pending', amount, expectedAmountPaise: amount, method: 'upi_direct', upiReference: `${code}-abcd1234`, subjectType: 'job_seeker', subjectId: subjectId!, jobSeekerId: subjectId, createdAt: clock.at },
      });
      return { phone, conversationId, seekerId: subjectId!, paymentId: payment.id };
    }
    async function sendsPhoto(phone: string, reading: Record<string, unknown> | 'down', caption = '') {
      readings.push(reading);
      await receive(phone, caption, 'image');
      clock.at = new Date(clock.at.getTime() + 10_000);
      await bot.runDue(clock.at);
    }
    const cardOf = async (seekerId: string) => {
      const { body } = await payments().expect(200);
      return { open: body.toCheck.filter((c: { person: { id: string } }) => c.person.id === seekerId), decided: body.decided.filter((c: { person: { id: string } }) => c.person.id === seekerId) };
    };
    const paymentNow = (id: string) => prisma.payment.findUniqueOrThrow({ where: { id } });

    beforeAll(() => Object.assign(provider, { downloadMedia: async () => ({ contentType: 'image/jpeg', data: Buffer.from('pretend photo') }) }));
    afterAll(() => Object.assign(provider, { downloadMedia: undefined }));
    beforeEach(() => setSwitch('sales_bot_photos', 'on'));

    it('switched off: no photo is sent anywhere, the team is told, and she thanks them and stays in the chat', async () => {
      await setSwitch('sales_bot_photos', 'off');
      const { phone, seekerId, paymentId } = await owes();
      await sendsPhoto(phone, screen());
      await bot.sweep(clock.at);
      // Not left for the tests below, which have the switch on.
      await prisma.payment.update({ where: { id: paymentId }, data: { status: 'failed' } });
      expect(photosAsked).toHaveLength(0);
      expect((await chatRow(phone)).salesBotChat).toMatchObject({ status: 'handed_over', handoverReason: 'says_paid' });
      expect(await prisma.paymentProof.count({ where: { subjectId: seekerId } })).toBe(0);
      const first = (await ours(phone)).at(-1)!;
      expect(first).toContain('Thank you, Ravi.');
      expect(first).toContain('I am here for any question');

      // 30 Dec 2026: "How much time will you take to confirm?" and three more, and nobody answered.
      const waits = (await chatRow(phone)).waitingSince;
      await says(phone, 'How much time will you take to confirm?', line('Ravi, our team checks it with the bank. I cannot say the exact time, your receipt comes right here.', { action: 'handover', handoverReason: 'says_paid' }));
      expect(asked.at(-1)!.system.at(-1)!.text).toContain('THEY SAY THEY PAID');
      expect((await ours(phone)).at(-1)).toContain('your receipt comes right here');
      const after = await chatRow(phone);
      expect(after.salesBotChat).toMatchObject({ status: 'handed_over', handoverReason: 'says_paid' });
      // It still stands as waiting for the team, since the first time.
      expect(after.waitingSince).toEqual(waits);
      // A link or money may not go out now; "ok" needs no answer.
      await says(phone, 'and now?', line('Here is the link again.', { action: 'send_link', details: RAVI }), line('No need to pay again, Ravi. We are checking.'));
      expect((await ours(phone)).at(-1)).toContain('No need to pay again');
      const said = (await ours(phone)).length;
      await says(phone, 'Okay');
      expect((await ours(phone)).slice(said)).toEqual([]);

      // The bank confirmed it: she still answers them, as our customer, and asks for nothing.
      await prisma.jobSeeker.update({ where: { id: seekerId }, data: { status: 'active', paymentReceivedAt: clock.at } });
      await says(phone, 'Please search for a night shift', line('Noted for our team, Ravi: night shift, 8 hours.', { summary: 'Wants a night shift' }));
      expect(asked.at(-1)!.system.at(-1)!.text).toContain('THEY ARE OUR CUSTOMER');
      expect((await ours(phone)).at(-1)).toContain('night shift');
      expect((await chatRow(phone)).salesBotChat?.status).toBe('finished');
      await says(phone, 'Is my interview on Monday?', line('No interview is fixed yet, Ravi. The place and time come right here.'));
      expect((await ours(phone)).at(-1)).toContain('No interview is fixed yet');
      expect((await chatRow(phone)).salesBotChat?.status).toBe('finished');
    });

    it('a payment photo: one thank-you, a card for the CEO, nobody is marked paid, and she goes on without asking for money', async () => {
      const { phone, seekerId, paymentId, conversationId } = await owes();
      const utr = newUtr();
      const at = new Date(clock.at.getTime() + 330 * 60_000).toISOString().slice(0, 16);
      await sendsPhoto(phone, screen({ utr, upiLast4: utr.slice(-4), paidAt: `${at}+05:30` }), 'paid');
      expect((await ours(phone)).filter((m) => m.includes(THANKS))).toEqual([`Hi Ravi, thank you. ${THANKS}, and your receipt will come here on WhatsApp once it is confirmed. - Laboura`]);
      expect((await chatRow(phone)).salesBotChat).toMatchObject({ status: 'active' });
      expect((await chatRow(phone)).messages.at(-1)).toMatchObject({ kind: 'bot', templateName: 'sales_bot' });
      expect(await paymentNow(paymentId)).toMatchObject({ status: 'pending', confirmedBy: null });

      const { open } = await cardOf(seekerId);
      const photo = (await chatRow(phone)).messages.find((m) => m.mediaType === 'image')!;
      expect(open).toEqual([expect.objectContaining({
        person: expect.objectContaining({ type: 'job_seeker', name: 'Ravi' }), conversationId, messageId: photo.id, amountPaise: 9900, expectedPaise: 9900, utr, utrLast4: utr.slice(-4),
        payerName: 'RAVI K', payeeName: 'LABOURA PRIVATE LIMITED', status: 'to_check', inBank: false, warnings: [],
      })]);
      expect(photo.photoReadAt).not.toBeNull();
      // The picture went to the AI company as a picture; its cost is written down; nothing of it is in the audit log.
      expect(JSON.parse(photosAsked[0]).messages[0].content[0]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg' } });
      const audit = JSON.stringify(await prisma.auditLog.findMany({ where: { action: 'payment_proof.saved', entityCode: open[0].person.code } }));
      expect(audit).not.toContain(utr);
      expect(audit).not.toContain('RAVI K');

      // She knows it, and a link for the same money may not go out.
      const link = line('Sending again.', { action: 'send_link', details: RAVI });
      await says(phone, 'when is the interview?', link, line('We are checking your payment with our bank, then we start.', { details: RAVI }));
      expect(asked.at(-1)!.system.at(-1)!.text).toContain('They sent a photo of a payment');
      expect(asked.at(-1)!.system.at(-1)!.text).toContain('no link now');
      expect((await ours(phone)).at(-1)).toContain('checking your payment');

      // The same screen again within the day: no second thank-you, no second card, and the sweep reads nothing twice.
      drafts.push(line('Yes, we are checking it with our bank.'));
      await sendsPhoto(phone, screen({ utr }));
      expect((await ours(phone)).filter((m) => m.includes(THANKS))).toHaveLength(1);
      expect((await cardOf(seekerId)).open).toHaveLength(1);
      const looked = photosAsked.length;
      await bot.sweep(clock.at);
      expect(photosAsked).toHaveLength(looked);
    });

    it('not a payment or a failed one: she helps with what is on it; one that cannot be read goes to the team, and she stays', async () => {
      for (const [reading, hears] of [
        [{ ...screen({ utr: '123412341234', payerName: 'ID CARD NAME' }), isPayment: false, screenShows: 'terms page of Laboura, the agree button is grey' }, 'the agree button is grey'],
        [screen({ status: 'failed' }), 'FAILED'],
        ['down' as const, null],
      ] as const) {
        const { phone, seekerId } = await owes();
        if (hears) drafts.push(line('I see it, Ravi. Scroll to the very end, then the button works.'));
        await sendsPhoto(phone, reading);
        expect(photosAsked.length).toBeGreaterThan(0);
        expect((await chatRow(phone)).salesBotChat).toMatchObject(hears ? { status: 'active', handoverReason: null } : { status: 'handed_over', handoverReason: 'says_paid' });
        if (hears) expect(JSON.stringify(asked.at(-1)!.messages)).toContain(hears);
        expect(JSON.stringify(asked)).not.toContain('ID CARD NAME');
        expect((await ours(phone)).some((m) => m.includes(THANKS))).toBe(false);
        const failed = typeof reading === 'object' && reading.isPayment;
        expect((await cardOf(seekerId)).open.map((c: { warnings: string[] }) => c.warnings)).toEqual(failed ? [['no_utr', 'not_success']] : []);
      }
    });

    it('a real question beside the photo gets its answer too', async () => {
      const { phone } = await owes();
      drafts.push(line('Two interviews are possible in a week, but I cannot promise a date.'));
      await sendsPhoto(phone, screen(), 'paid. when is the interview?');
      const last = (await ours(phone)).slice(-2);
      expect(last[0]).toContain(THANKS);
      expect(last[1]).toContain('cannot promise a date');
    });

    it('a chat a staff member holds: the sweep reads the photo and thanks once; the chat still waits for them; not when they wrote after the photo', async () => {
      const [held, answeredByStaff] = [await owes(), await owes()];
      for (const p of [held, answeredByStaff]) await prisma.salesBotChat.update({ where: { conversationId: p.conversationId }, data: { status: 'handed_over' } });
      await receive(held.phone, '', 'image');
      await receive(answeredByStaff.phone, '', 'image');
      await prisma.whatsAppMessage.create({ data: { conversationId: answeredByStaff.conversationId, direction: 'out', kind: 'text', body: 'I will check', status: 'sent', sentByStaffId: staffIds[1], createdAt: new Date(clock.at.getTime() + 500) } });
      readings.push(screen(), screen());
      clock.at = new Date(clock.at.getTime() + 60_000);
      expect(await bot.sweep(clock.at)).toMatchObject({ photos: 2 });
      expect((await ours(held.phone)).at(-1)).toContain(THANKS);
      expect((await chatRow(held.phone)).waitingSince).not.toBeNull();
      expect((await chatRow(held.phone)).unreadCount).toBeGreaterThan(0);
      expect((await ours(answeredByStaff.phone)).at(-1)).toBe('I will check');
      // A photo without a readable number is still a card.
      for (const p of [held, answeredByStaff]) expect((await cardOf(p.seekerId)).open).toEqual([expect.objectContaining({ utr: null, warnings: ['no_utr'] })]);
      expect(await bot.sweep(clock.at)).toMatchObject({ photos: 0 });
    });

    it('nobody asked for money, or more than 3 days old: the photo is not read', async () => {
      const [free, old] = [await owes(), await owes()];
      await prisma.payment.update({ where: { id: free.paymentId }, data: { status: 'failed' } });
      for (const p of [free, old]) await prisma.salesBotChat.update({ where: { conversationId: p.conversationId }, data: { status: 'handed_over' } });
      await receive(free.phone, '', 'image');
      await receive(old.phone, '', 'image');
      await prisma.whatsAppMessage.updateMany({ where: { conversationId: old.conversationId, mediaType: 'image' }, data: { createdAt: new Date(clock.at.getTime() - 73 * 3600_000) } });
      await bot.sweep(clock.at);
      expect(photosAsked).toHaveLength(0);
    });

    it('the CEO saw the money: the payment counts through the bank line, the receipt goes, and the statement with the same number later adds nothing', async () => {
      const { phone, seekerId, paymentId } = await owes();
      await sendsPhoto(phone, screen({ upiLast4: '' }));
      const [card] = (await cardOf(seekerId)).open;
      const utr = newUtr();
      await decide(card.id, 'received', { utr: '1234', amountPaise: 9900, receivedAt: clock.at.toISOString() }).expect(400);
      const { body } = await decide(card.id, 'received', seen(utr)).expect(200);
      expect(body).toEqual({ outcome: 'paid', message: expect.stringContaining('Paid.') });
      const credit = await prisma.bankCredit.findUniqueOrThrow({ where: { bankUtr: utr } });
      expect(credit).toMatchObject({ status: 'matched', matchedPaymentId: paymentId, amountPaise: 9900, source: 'finance_manual', enteredByStaffId: staffIds[0] });
      expect(await paymentNow(paymentId)).toMatchObject({ status: 'succeeded', confirmedBy: 'utr_hint', bankUtr: utr });
      expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } })).paymentReceivedAt).not.toBeNull();
      // One message, at once: the ID, a line to trust us and the receipt; the plain receipt does not go too.
      const told = (await ours(phone)).at(-1)!;
      const paidSeeker = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } });
      for (const part of [paidSeeker.code, 'FFK Tower', '₹99', '[link]']) expect(told).toContain(part);
      expect(await prisma.messageLog.count({ where: { subjectId: seekerId, template: 'payment_receipt' } })).toBe(0);
      const messagesNow = (await ours(phone)).length;
      await bot.sweep(clock.at);
      expect(await ours(phone)).toHaveLength(messagesNow);
      const after = await cardOf(seekerId);
      expect(after.open).toHaveLength(0);
      expect(after.decided).toEqual([expect.objectContaining({ id: card.id, status: 'received', utr, inBank: true })]);
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'payment_proof.seen_in_bank', entityCode: card.person.code } });
      expect(audit.actorId).toBe(staffIds[0]);
      expect(JSON.stringify(audit)).not.toContain(utr);
      expect(JSON.stringify(audit)).toContain(utr.slice(-4));
      await decide(card.id, 'received', seen(utr)).expect(409);

      const day = clock.at.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' });
      const csv = ['Txn Date,Description,Chq/Ref No,Withdrawal Amt,Deposit Amt,Balance', `${day},"UPI/CR/${utr}/LABOURA/AUBL/1234567890/Paid via PhonePe",${utr},,99.00,1000.00`].join('\n');
      const imported = await app.get(BankStatementImportService).import({ csv }, staffIds[0], clock.at);
      expect(imported).toMatchObject({ newCredits: 0, alreadyInBooks: 1, failed: 0 });
      expect(await prisma.bankCredit.count({ where: { OR: [{ bankUtr: utr }, { matchedPaymentId: paymentId }] } })).toBe(1);
      expect(await prisma.payment.count({ where: { jobSeekerId: seekerId, type: { in: ['activation', 'duplicate_refund'] }, status: { not: 'failed' } } })).toBe(1);

      // The bot steps out by itself, as for every paid person.
      await bot.sweep(clock.at);
      expect((await chatRow(phone)).salesBotChat?.status).toBe('finished');
    });

    it('the bank line came first and is in the books: the CEO\'s answer links that one, and a photo with its number is paid at once', async () => {
      const first = await owes();
      await sendsPhoto(first.phone, screen());
      const [utr, other] = [newUtr(), newUtr()];
      const credits = app.get(PaymentService);
      for (const bankUtr of [utr, other]) await credits.recordManualBankCredit({ bankUtr, amountPaise: 9900, receivedAt: clock.at }, staffIds[0], clock.at);
      const [card] = (await cardOf(first.seekerId)).open;
      expect((await decide(card.id, 'received', seen(utr)).expect(200)).body.outcome).toBe('paid');
      expect(await prisma.bankCredit.count({ where: { bankUtr: utr, matchedPaymentId: first.paymentId } })).toBe(1);

      const second = await owes();
      await sendsPhoto(second.phone, screen({ utr: other }));
      expect(await paymentNow(second.paymentId)).toMatchObject({ status: 'succeeded', bankUtr: other });
      expect((await ours(second.phone)).some((m) => m.includes(THANKS))).toBe(false);
      expect((await cardOf(second.seekerId)).open).toHaveLength(0);
    });

    it('another amount, a number of another person, or no open request: Finance decides, and nobody is marked paid', async () => {
      const wrong = await owes(49900);
      await sendsPhoto(wrong.phone, screen());
      const [card] = (await cardOf(wrong.seekerId)).open;
      expect(card).toMatchObject({ amountPaise: 9900, expectedPaise: 49900, warnings: ['amount_differs', 'no_utr'] });
      const { body } = await decide(card.id, 'received', seen(newUtr())).expect(200);
      expect(body).toEqual({ outcome: 'needs_finance', message: expect.stringContaining('not the amount asked') });
      expect((await paymentNow(wrong.paymentId)).status).toBe('pending');
      expect((await cardOf(wrong.seekerId)).decided).toEqual([expect.objectContaining({ status: 'needs_finance', inBank: true, warnings: ['amount_differs', 'no_utr'] })]);
      // The CEO saw the money: she still does not ask for it again.
      await says(wrong.phone, 'hello', line('We are checking it with our bank.'));
      expect(asked.at(-1)!.system.at(-1)!.text).toContain('They sent a photo of a payment');

      const [mine, theirs] = [await owes(), await owes()];
      const utr = newUtr();
      await sendsPhoto(mine.phone, screen({ utr }));
      await decide((await cardOf(mine.seekerId)).open[0].id, 'received', seen(utr)).expect(200);
      await sendsPhoto(theirs.phone, screen({ utr }));
      const [used] = (await cardOf(theirs.seekerId)).open;
      expect(used.warnings).toContain('utr_used_by_other');
      const second = await decide(used.id, 'received', seen(utr)).expect(200);
      expect(second.body).toEqual({ outcome: 'needs_finance', message: expect.stringContaining('another person') });
      expect((await paymentNow(theirs.paymentId)).status).toBe('pending');

      const closed = await owes();
      await sendsPhoto(closed.phone, screen());
      await prisma.payment.update({ where: { id: closed.paymentId }, data: { status: 'failed' } });
      const [none] = (await cardOf(closed.seekerId)).open;
      expect((await decide(none.id, 'received', seen(newUtr())).expect(200)).body.message).toContain('No payment is waiting');
    });

    it('a number typed in the chat before the photo: the CEO\'s answer on the photo joins both', async () => {
      const { phone, seekerId, paymentId } = await owes();
      const utr = newUtr();
      await says(phone, `paid ${utr}`, line('We are checking it with our bank.'));
      await sendsPhoto(phone, screen());
      const { open } = await cardOf(seekerId);
      expect(open).toHaveLength(2);
      expect(open.map((c: { messageId: string | null }) => c.messageId !== null).sort()).toEqual([false, true]);
      const photo = open.find((c: { messageId: string | null }) => c.messageId);
      expect((await decide(photo.id, 'received', seen(utr)).expect(200)).body.outcome).toBe('paid');
      expect((await paymentNow(paymentId)).status).toBe('succeeded');
      expect((await cardOf(seekerId)).open).toHaveLength(0);
    });

    it('not received: the agent of the chat is told, the bot steps out, the person hears nothing; the same photo again is a new question', async () => {
      const { phone, seekerId, conversationId, paymentId } = await owes();
      const utr = newUtr();
      await sendsPhoto(phone, screen({ utr }));
      const [card] = (await cardOf(seekerId)).open;
      const before = (await ours(phone)).length;
      expect((await decide(card.id, 'not-received', { reason: 'Not in the bank till today.' }).expect(200)).body).toEqual({ outcome: 'not_received' });
      expect(await ours(phone)).toHaveLength(before);
      const bell = await prisma.notification.findFirstOrThrow({ where: { recipientStaffId: staffIds[1], subjectId: conversationId, clearedAt: null } });
      expect(bell.title).toContain('Payment not found in the bank');
      expect(bell.body).toContain('Not in the bank till today.');
      expect(await chatRow(phone)).toMatchObject({ waitingSince: expect.any(Date), salesBotChat: { status: 'handed_over' } });
      expect((await paymentNow(paymentId)).status).toBe('pending');
      expect((await cardOf(seekerId)).decided).toEqual([expect.objectContaining({ status: 'not_received' })]);
      await decide(card.id, 'received', seen(utr)).expect(409);

      readings.push(screen({ utr }));
      await receive(phone, '', 'image');
      clock.at = new Date(clock.at.getTime() + 10_000);
      drafts.push(line('Got it, Ravi. Our team looks once more.'));
      await bot.sweep(clock.at);
      expect((await cardOf(seekerId)).open).toHaveLength(1);
    });

    it('a UPI number that is on another record of ours is refused and the card stays open', async () => {
      const { phone, seekerId } = await owes();
      await sendsPhoto(phone, screen());
      const [card] = (await cardOf(seekerId)).open;
      const utr = newUtr();
      const paidOut = await prisma.payment.create({ data: { code: `PAY-X${stamp}`, type: 'referral_payout', status: 'completed', amount: 100, bankUtr: utr, subjectType: 'referral', subjectId: 'x' } });
      await decide(card.id, 'received', seen(utr)).expect(409);
      expect((await cardOf(seekerId)).open).toEqual([expect.objectContaining({ id: card.id, utr: null })]);
      await prisma.payment.delete({ where: { id: paidOut.id } });
    });

    it('the CEO only, and no phone number in any answer', async () => {
      for (const [i, role] of [[1, 'call_agent'], [2, 'team_lead']] as const) {
        await payments(i, role).expect(403);
        await decide('any', 'received', {}, i, role).expect(403);
        await decide('any', 'not-received', {}, i, role).expect(403);
      }
      await decide('00000000-0000-0000-0000-000000000000', 'received', seen(newUtr())).expect(404);
      const { body } = await payments().expect(200);
      expect(body.toCheck.length + body.decided.length).toBeGreaterThan(5);
      for (const phone of phones) expect(JSON.stringify(body)).not.toContain(phone.slice(-10));
      expect(JSON.stringify(body)).not.toMatch(/\+91\d/);
    });
  });

  it('a link that was sent and not finished: she is told to help with the link, not to go on with the questions', async () => {
    const phone = newPhone();
    await says(phone, 'driver job, charges?', line(TERMS, { needsCare: true, details: RAVI }));
    expect(asked.at(-1)!.system.at(-1)!.text).not.toContain('NOT FINISHED YET');
    await giveToAgent(phone);
    await says(phone, 'ok send', line('Coming now.', { action: 'send_link', details: RAVI }));
    await says(phone, 'where is the office?', line('In Jayanagar, near Sagar Hospital. Did the link open?'));
    expect(asked.at(-1)!.system.at(-1)!.text).toContain('THE LINK IS NOT FINISHED YET');
    expect(asked.at(-1)!.system.at(-1)!.text).toContain('scrolled to the very end');

    // The permission is given and only the payment is open (30 Dec 2026: 10 people were asked again whether the link opened).
    const { subjectId } = await chatRow(phone);
    await prisma.consent.createMany({ data: JOB_SEEKER_REQUIRED_CONSENT_PURPOSES.map((purpose) => ({ subjectType: 'job_seeker', subjectId: subjectId!, purpose, granted: true, noticeVersion: 'test', language: 'en', method: 'test', grantedAt: clock.at })) });
    await says(phone, 'It worked', line('Good, Ravi. Only the ₹99 is open now. Did something stop you there?'));
    expect(asked.at(-1)!.system.at(-1)!.text).toContain('ONLY THE ₹99 PAYMENT IS OPEN');
    expect(asked.at(-1)!.system.at(-1)!.text).not.toContain('THE LINK IS NOT FINISHED YET');
    await prisma.consent.deleteMany({ where: { subjectId: subjectId! } });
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
    // Quiet after the charge: she asks what holds them, not the same reminder.
    await prisma.salesBotChat.updateMany({ data: { status: 'stopped' } });
    const doubter = newPhone();
    await says(doubter, 'driver job, charges?', line(TERMS, { details: RAVI }));
    drafts.push(line('Ravi, it is okay if you do not want it. What is holding you, the charge or trusting us?'));
    await bot.sweep(new Date(clock.at.getTime() + 3.2 * 3600_000));
    expect(await ours(doubter)).toHaveLength(2);
    expect(asked.at(-1)!.system.at(-1)!.text).toContain('went quiet after you told them the charge');
    await setSwitch('sales_bot_follow_ups', 'off');
    await prisma.runtimeSwitch.deleteMany({ where: { key: 'auto_messages' } });
    (bot as unknown as { switches: { cache: Map<string, unknown> } }).switches.cache.clear();
  });

  describe('Meta refuses our messages: too many (2 Jan 2027, 9 AM to 1 PM)', () => {
    /** Meta took the message, and says a moment later that it did not go. */
    const refuse = (phone: string, at: Date) => prisma.whatsAppMessage.updateMany({ where: { conversation: { phone }, direction: 'out', createdAt: { gte: at } }, data: { status: 'failed', errorCode: '130429' } });
    const arrived = (phone: string) => prisma.whatsAppMessage.updateMany({ where: { conversation: { phone }, direction: 'out', status: 'sent' }, data: { status: 'delivered' } });
    const quietOthers = async () => {
      await prisma.salesBotChat.updateMany({ data: { status: 'stopped' } });
      await prisma.whatsAppConversation.updateMany({ data: { waitingSince: null } });
      await prisma.whatsAppMessage.updateMany({ where: { errorCode: '130429' }, data: { errorCode: null } });
    };
    beforeEach(quietOthers);
    afterAll(quietOthers);

    it('she rests 15 minutes, tries one person, and goes back to the others only when that one arrived', async () => {
      const [first, second] = [newPhone(), newPhone()];
      const began = new Date(clock.at);
      await says(first, 'driver job', line('Okay, driver. Which side do you stay?'));
      await says(second, 'cook job', line('Okay, cook. Which side do you stay?'));
      await refuse(first, began);
      await refuse(second, began);
      const lost = clock.at.getTime();

      // Resting: nobody is written to, the AI company is not asked, and the message that came stays due.
      asked = [];
      clock.at = new Date(lost + 10 * 60_000);
      await receive(second, 'hello?');
      await bot.sweep(clock.at);
      expect(asked).toHaveLength(0);
      expect((await chatRow(second)).salesBotChat?.dueAt).not.toBeNull();

      // After 15 minutes: one.
      clock.at = new Date(lost + 20 * 60_000);
      drafts.push(line('Sorry for the wait. Which side do you stay?'));
      await bot.sweep(clock.at);
      expect(asked).toHaveLength(1);
      // It did not arrive yet: still only one at a time.
      await refuse(first, new Date(lost + 15 * 60_000));
      await refuse(second, new Date(lost + 15 * 60_000));
      clock.at = new Date(lost + 25 * 60_000);
      await bot.sweep(clock.at);
      expect(asked).toHaveLength(1);

      // The next try arrives: everybody who waits is answered.
      clock.at = new Date(lost + 40 * 60_000);
      drafts.push(line('Sorry for the wait. Which area?'));
      await bot.sweep(clock.at);
      expect(asked).toHaveLength(2);
      await arrived(first);
      await arrived(second);
      clock.at = new Date(lost + 42 * 60_000);
      drafts.push(line('Sorry for the wait. Which area is good?'));
      await bot.sweep(clock.at);
      expect(asked).toHaveLength(3);
      for (const phone of [first, second]) expect((await chatRow(phone)).messages.filter((m) => m.direction === 'out' && m.status !== 'failed')).toHaveLength(1);
      // Nobody hears it twice.
      await arrived(first);
      await arrived(second);
      clock.at = new Date(lost + 50 * 60_000);
      await bot.sweep(clock.at);
      expect(asked).toHaveLength(3);
    });

    it('who wrote while she was switched off is answered; a thank-you and a lost reminder are not', async () => {
      const [wrote, thanks, reminded] = [newPhone(), newPhone(), newPhone()];
      for (const phone of [wrote, thanks, reminded]) await says(phone, 'driver job', line('Which side do you stay?'));
      const quiet = new Date(clock.at.getTime() + 1000);
      await prisma.whatsAppMessage.create({ data: { conversationId: (await chatRow(reminded)).id, direction: 'out', kind: 'bot', body: 'Still looking?', status: 'failed', errorCode: '130429', createdAt: quiet } });
      await setSwitch('sales_bot', 'off');
      await receive(wrote, 'Hebbal');
      await receive(thanks, 'ok thanks');
      await setSwitch('sales_bot', 'on');
      for (const phone of [wrote, thanks, reminded]) await arrived(phone);
      // Another message arrived since: Meta is open.
      await prisma.whatsAppMessage.create({ data: { conversationId: (await chatRow(wrote)).id, direction: 'in', kind: 'text', body: 'Hebbal side', status: 'received', createdAt: clock.at } });
      const other = newPhone();
      await prisma.whatsAppConversation.create({ data: { phone: other, messages: { create: { direction: 'out', kind: 'template', body: 'x', status: 'delivered', createdAt: new Date(clock.at.getTime() + 1000) } } } });
      asked = [];
      clock.at = new Date(clock.at.getTime() + 10 * 60_000);
      drafts.push(line('Hebbal, good. What salary do you expect?'));
      await bot.sweep(clock.at);
      expect(asked).toHaveLength(1);
      expect((await ours(wrote)).at(-1)).toBe('Hebbal, good. What salary do you expect?');
      for (const phone of [thanks, reminded]) expect((await chatRow(phone)).salesBotChat?.dueAt).toBeNull();
    });

    it('a payment link Meta refused counts as never sent, and goes again', async () => {
      const phone = newPhone();
      await says(phone, 'driver job, charges?', line(TERMS, { details: RAVI }));
      const agent = staffIds[1];
      await prisma.whatsAppConversation.update({ where: { phone }, data: { assignedStaffId: agent } });
      const before = new Date(clock.at.getTime() + 500);
      await says(phone, 'yes send the link', line('The link is coming now.', { action: 'send_link', details: RAVI }));
      expect((await chatRow(phone)).salesBotChat).toMatchObject({ linkKind: 'payment', linksSent: 1 });
      await refuse(phone, before);
      clock.at = new Date(clock.at.getTime() + 20 * 60_000);
      drafts.push(line('The link is coming now.', { action: 'send_link', details: RAVI }));
      await bot.sweep(clock.at);
      const row = await chatRow(phone);
      expect(row.salesBotChat).toMatchObject({ linkKind: 'payment', linksSent: 1 });
      expect(row.messages.filter((m) => m.body?.startsWith('[link]')).map((m) => m.status)).toEqual(['failed', 'sent']);
    });

    it('reminders: three every 2 minutes, and none for three hours after Meta refused', async () => {
      await setSwitch('sales_bot_follow_ups', 'on');
      const people = Array.from({ length: 5 }, () => newPhone());
      for (const phone of people) await says(phone, 'driver job', line('Which side do you stay?'));
      for (const phone of people) await arrived(phone);
      const later = new Date(clock.at.getTime() + 3.2 * 3600_000);
      const reminded = async () => (await Promise.all(people.map(ours))).filter((m) => m.length === 2).length;
      const refusal = await prisma.whatsAppMessage.create({ data: { conversationId: (await chatRow(people[0])).id, direction: 'out', kind: 'template', body: 'x', status: 'failed', errorCode: '130429', createdAt: new Date(later.getTime() - 3600_000) } });
      const proof = await prisma.whatsAppMessage.create({ data: { conversationId: (await chatRow(people[0])).id, direction: 'out', kind: 'template', body: 'x', status: 'read', createdAt: new Date(later.getTime() - 1800_000) } });
      clock.at = later;
      asked = [];
      await bot.sweep(later);
      expect(asked).toHaveLength(0);
      await prisma.whatsAppMessage.deleteMany({ where: { id: { in: [refusal.id, proof.id] } } });
      drafts.push(...people.map(() => line('Tell me your area, and I will look for you.')));
      await bot.sweep(later);
      expect(await reminded()).toBe(3);
      await bot.sweep(new Date(later.getTime() + 120_000));
      expect(await reminded()).toBe(5);
      await setSwitch('sales_bot_follow_ups', 'off');
    });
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
    await says(phone, 'juggler job', line('No juggler job is open today.', { details: { work } }), line('There is one in JP Nagar, ₹18,000 to ₹20,000. Shall we go for this one?', { vacancyCode: vacancy.code, details: { work } }));
    // She knows every open job from the first message, and a draft that hides one is written again.
    expect(asked[0].system[1].text).toContain('in JP Nagar, Bengaluru, ₹18,000 to ₹20,000 a month');
    expect(asked[1].system.at(-1)!.text).toContain('Do not say that nothing is open');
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
    expect(asked[asked.length - 1].system.at(-1)!.text).toContain('People for this work: 2 registered with us');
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
    expect(asked.at(-1)!.system.at(-1)!.text).toContain('are still waiting');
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
