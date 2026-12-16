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

const WELCOME = 'Welcome to Laboura! Are you looking for a job or looking for staff? Reply 1 for a job, 2 for staff.';
const KEEP = 'You can keep messaging here if you want to add anything.';

describe('WhatsApp details bot (owner, 16 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let inbox: WhatsAppInboxService;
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

  /** One inbound message of a given type (text, or an image for "not an answer"). */
  function webhook(phone: string, text: string, type: 'text' | 'image' = 'text') {
    const from = phone.replace('+', '');
    const id = `wamid.BT.${stamp}.${(wamid += 1)}`;
    const base = { from, id, timestamp: String(Math.floor(clock.now().getTime() / 1000)) };
    const message = type === 'text' ? { ...base, type: 'text', text: { body: text } } : { ...base, type: 'image', image: { id: `media${wamid}`, mime_type: 'image/jpeg' } };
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

  async function say(phone: string, text: string, type: 'text' | 'image' = 'text') {
    // One millisecond per message, so saved messages keep their order under a frozen clock.
    clock.at = new Date(clock.at.getTime() + 1);
    const raw = webhook(phone, text, type);
    const sig = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    await api().post('/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(raw).expect(200);
  }

  const conversation = (phone: string) => prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone } });
  /** What the bot said in this chat, in order. */
  async function botSaid(phone: string): Promise<string[]> {
    const conv = await conversation(phone);
    const rows = await prisma.whatsAppMessage.findMany({ where: { conversationId: conv.id, direction: 'out', kind: 'bot' }, orderBy: { createdAt: 'asc' } });
    return rows.map((r) => r.body ?? '');
  }
  const sentTo = (phone: string) => provider.sentMessages.filter((m) => m.phone === phone).length;

  beforeAll(async () => {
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

  it('job path in office hours: asks one question at a time, saves every message, ends with "will call you shortly"', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'Hi');
    expect(await botSaid(phone)).toEqual([WELCOME]);
    await say(phone, '1');
    await say(phone, '  ravi   kumar ');
    await say(phone, 'Cook');
    await say(phone, 'JP Nagar');
    expect(await botSaid(phone)).toEqual([
      WELCOME,
      'What is your name?',
      'What work do you do? For example: cook, waiter, driver, housekeeping, security guard.',
      'Which area of Bengaluru do you live in?',
      `Thank you, ravi! Our team will call you shortly.\n\n${KEEP}`,
    ]);
    const conv = await conversation(phone);
    expect(conv.botStep).toBe('done');
    expect(conv.botDoneAt).not.toBeNull();
    expect(conv.botAnswers).toEqual({ kind: 'job', name: 'ravi kumar', work: 'Cook', area: 'JP Nagar' });
    // The bot is not an agent: the chat still waits for a person, and the off-shift reply never went.
    expect(conv.waitingSince).not.toBeNull();
    expect(conv.autoReplyAt).toBeNull();
    expect(await prisma.whatsAppMessage.count({ where: { conversationId: conv.id, kind: 'auto' } })).toBe(0);
    // Every bot message went out as free text and is saved as outbound with no staff sender.
    const outbound = await prisma.whatsAppMessage.findMany({ where: { conversationId: conv.id, direction: 'out' } });
    expect(outbound).toHaveLength(5);
    expect(outbound.every((m) => m.sentByStaffId === null && m.kind === 'bot')).toBe(true);

    // After the end the bot stays quiet, whatever they write.
    const sent = sentTo(phone);
    await say(phone, 'Also I can drive');
    expect(sentTo(phone)).toBe(sent);
    expect((await botSaid(phone)).length).toBe(5);
  });

  it('staff path when closed (Sunday): business name, staff needed and area, then "we are closed ... when we open"', async () => {
    clock.at = SUNDAY_11;
    const phone = newPhone();
    await say(phone, 'hello');
    await say(phone, '2');
    await say(phone, 'Meena Rao');
    await say(phone, 'Sri Sai Restaurant');
    await say(phone, '3 cooks and 2 waiters');
    await say(phone, 'Jayanagar');
    expect(await botSaid(phone)).toEqual([
      WELCOME,
      'What is your name?',
      'What is your business name?',
      'What staff do you need, and how many?',
      'Which area is your business in?',
      `Thank you, Meena! We are closed now (Mon–Sat, 9 AM–7 PM). Our team will call you when we open.\n\n${KEEP}`,
    ]);
    expect((await conversation(phone)).botAnswers).toEqual({ kind: 'staff', name: 'Meena Rao', businessName: 'Sri Sai Restaurant', staffNeeded: '3 cooks and 2 waiters', area: 'Jayanagar' });
  });

  it('the closing sentence follows the office hours at that moment (Saturday 19:00 is closed)', async () => {
    clock.at = SATURDAY_19;
    const phone = newPhone();
    await say(phone, 'hi');
    await say(phone, 'job');
    await say(phone, 'Asha');
    await say(phone, 'Driver');
    await say(phone, 'BTM');
    expect((await botSaid(phone)).pop()).toContain('We are closed now');
    clock.at = new Date(SATURDAY_19.getTime() - 60_000);
    const open = newPhone();
    await say(open, 'hi');
    await say(open, '1');
    await say(open, 'Asha');
    await say(open, 'Driver');
    await say(open, 'BTM');
    expect((await botSaid(open)).pop()).toContain('Our team will call you shortly.');
  });

  it('an unclear first answer is asked once more, then carried on as "not sure": name only, then the end message', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'hi');
    await say(phone, 'maybe');
    expect((await botSaid(phone)).pop()).toBe('Sorry, we did not understand. Are you looking for a job or looking for staff? Reply 1 for a job, 2 for staff.');
    await say(phone, 'what is this?');
    expect((await botSaid(phone)).pop()).toBe('What is your name?');
    await say(phone, 'Kiran');
    expect((await botSaid(phone)).pop()).toBe(`Thank you, Kiran! Our team will call you shortly.\n\n${KEEP}`);
    const conv = await conversation(phone);
    expect(conv.botAnswers).toMatchObject({ kind: 'unsure', name: 'Kiran' });
    expect(conv.botDoneAt).not.toBeNull();
  });

  it('a photo or voice note is not an answer: nothing changes and nothing is sent', async () => {
    const phone = newPhone();
    await say(phone, 'hi');
    const sent = sentTo(phone);
    await say(phone, '', 'image');
    expect(sentTo(phone)).toBe(sent);
    expect((await conversation(phone)).botStep).toBe('kind');
    await say(phone, '1');
    expect((await botSaid(phone)).pop()).toBe('What is your name?');
  });

  it('stops for good when any staff member sends a message', async () => {
    const phone = newPhone();
    await say(phone, 'hi');
    await say(phone, '1');
    const conv = await conversation(phone);
    await api().post(`/whatsapp/conversations/${conv.id}/reply`).set('Authorization', bearer(ceo)).send({ text: 'Hello, this is Laboura. Who is this?' }).expect(200);
    const said = (await botSaid(phone)).length;
    await say(phone, 'Ravi');
    await say(phone, 'Cook');
    expect((await botSaid(phone)).length).toBe(said);
    const after = await conversation(phone);
    expect(after.botDoneAt).not.toBeNull();
    expect(after.botStep).toBe('stopped');
    // What was answered before is kept for the agent; nothing was added after.
    expect(after.botAnswers).toEqual({ kind: 'job' });
  });

  it('stops when the conversation is linked to a record', async () => {
    const phone = newPhone();
    await say(phone, 'hi');
    await say(phone, '2');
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
    const raw = webhook(phone, 'hi');
    const sig = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    for (let i = 0; i < 2; i += 1) await api().post('/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(raw).expect(200);
    expect(await botSaid(phone)).toEqual([WELCOME]);
  });

  it('agents see the details: the thread carries a botDetails card, the Register prefill uses them', async () => {
    clock.at = WEDNESDAY_11;
    const phone = newPhone();
    await say(phone, 'hi');
    await say(phone, '2');
    await say(phone, 'Meena Rao');
    await say(phone, 'Sri Sai Restaurant');
    await say(phone, '3 cooks');
    await say(phone, 'Jayanagar');
    const conv = await conversation(phone);
    const thread = await api().get(`/whatsapp/conversations/${conv.id}`).set('Authorization', bearer(ceo)).expect(200);
    expect(thread.body.botDetails).toEqual({ lookingFor: 'staff', name: 'Meena Rao', workOrBusiness: 'Sri Sai Restaurant', staffNeeded: '3 cooks', area: 'Jayanagar', finished: true });
    expect(thread.body.messages.filter((m: { kind: string }) => m.kind === 'bot')).toHaveLength(6);
    const prefill = await inbox.registrationPrefill({ id: ceo.id, role: 'ceo' }, conv.id);
    expect(prefill).toMatchObject({ name: 'Meena Rao', businessName: 'Sri Sai Restaurant', heardFrom: 'whatsapp' });
    expect(JSON.stringify(prefill)).not.toContain(phone.slice(3));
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
    await say(phone, 'Secretname Person');
    await say(phone, 'Plumber');
    await say(phone, 'Uniquearea');
    expect(await prisma.auditLog.count({ where: { OR: [{ after: { string_contains: 'Secretname' } }, { before: { string_contains: 'Secretname' } }] } })).toBe(0);
    const conv = await conversation(phone);
    expect(conv.botAnswers).not.toBeNull();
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
    await say(phone, 'Someone');
    const conv = await conversation(phone);
    const old = new Date(clock.now().getTime() - 13 * 31 * 24 * 3600_000);
    await prisma.whatsAppMessage.updateMany({ where: { conversationId: conv.id }, data: { createdAt: old } });
    await prisma.whatsAppConversation.update({ where: { id: conv.id }, data: { lastInboundAt: old } });
    await cleanupWhatsAppData(prisma, clock.now(), false, async () => new Set());
    expect((await conversation(phone)).botAnswers).toBeNull();
  });
});
