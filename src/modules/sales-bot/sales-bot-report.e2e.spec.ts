import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';
import { encryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { WhatsAppInboxClock } from '../whatsapp-inbox/whatsapp-inbox.clock';

/** Days nobody else's test data is on. In India (UTC+5:30) the 14th begins on the 13th at 18:30 UTC. */
const [DAY_BEFORE, DAY, DAY_AFTER] = ['2031-05-13', '2031-05-14', '2031-05-15'];
const ist = (day: string, time: string) => new Date(`${day}T${time}+05:30`);
/** Wednesday 14 May 2031, 6 PM in India. */
const NOW = ist(DAY, '18:00:00.000');
const minutesAgo = (n: number) => new Date(NOW.getTime() - n * 60_000);

const SEEKER = { name: 'Ravi', work: 'driver', yearsExperience: 4, area: 'Jayanagar', salaryRupees: 18000, dateOfBirth: '1997-08-15' };
const BUSINESS = { name: 'Suma', contactRole: 'owner', businessName: 'Suma Mess', area: 'Koramangala', work: 'cook', headcount: 1 };
const without = (all: Record<string, unknown>, field: string) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== field));

interface Row { conversationId: string; name: string | null; place: string; stoppedAt: string | null; handoverReason: string | null; waitingForTeam: boolean; startedAt: string }
interface Person {
  /** When she began with them. */
  began: Date;
  side?: string;
  details?: Record<string, unknown>;
  status?: string;
  test?: boolean;
  handoverReason?: string;
  waitingSince?: Date;
  profileName?: string;
  linkKind?: string;
  subject?: { type: string; id: string };
  /** Messages, each with who wrote it: 'in', 'bot' (hers), 'details_bot', 'staff'. */
  messages: [('in' | 'bot' | 'details_bot' | 'staff'), Date][];
}

describe('GET /sales-bot/report and /sales-bot/people (owner, 29 Dec 2026: the Inyora tab)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const stamp = String(Date.now()).slice(-6);
  const phones: string[] = [];
  const staffIds: Record<string, string> = {};
  const seekerIds: string[] = [];
  const who: Record<string, string> = {};

  async function add(key: string, p: Person) {
    const phone = `+9177${stamp}${String(phones.length + 10)}`;
    phones.push(phone);
    const last = (from: 'in' | 'bot') => p.messages.filter(([by]) => by === from).map(([, at]) => at).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    const conversation = await prisma.whatsAppConversation.create({
      data: {
        phone, profileName: p.profileName ?? `Person ${key}`, lastInboundAt: last('in'), lastMessageAt: p.messages.at(-1)?.[1] ?? null, waitingSince: p.waitingSince ?? null,
        subjectType: p.subject?.type, subjectId: p.subject?.id, createdAt: p.began,
        messages: {
          create: p.messages.map(([by, createdAt]) => ({
            direction: by === 'in' ? 'in' : 'out', kind: by === 'in' || by === 'staff' ? 'text' : 'bot', templateName: by === 'bot' ? 'sales_bot' : null,
            body: 'hello', status: by === 'in' ? 'received' : 'sent', sentByStaffId: by === 'staff' ? staffIds.call_agent : null, createdAt,
          })),
        },
        salesBotChat: {
          create: {
            side: p.side ?? 'unknown', details: (p.details ?? {}) as Prisma.InputJsonValue, status: p.status ?? 'active', test: p.test ?? false, handoverReason: p.handoverReason,
            lastBotAt: last('bot'), createdAt: p.began, linkKind: p.linkKind, linkSentAt: p.linkKind ? p.began : null,
          },
        },
      },
    });
    who[key] = conversation.id;
  }
  /** She answered at once, they wrote back after a minute, she asked the next thing, and nothing came: quiet since 5 hours. */
  const quiet = (side: string, details: Record<string, unknown>, more: Partial<Person> = {}): Person => ({
    began: minutesAgo(302), side, details, messages: [['in', minutesAgo(303)], ['bot', minutesAgo(302)], ['in', minutesAgo(301)], ['bot', minutesAgo(300)]], ...more,
  });
  const newSeeker = async (paidAt: Date | null) => {
    const seeker = await prisma.jobSeeker.create({
      data: {
        code: `JS-SBR${stamp}${seekerIds.length}`, name: 'Report Person', phone: `+9178${stamp}0${seekerIds.length}`, minSalary: 1_400_000, maxSalary: 1_600_000, preferredCallWindowStart: '10:00', preferredCallWindowEnd: '18:00',
        status: paidAt ? 'active' : 'consented', paymentReceivedAt: paidAt, createdAt: minutesAgo(170),
      },
    });
    seekerIds.push(seeker.id);
    return { type: 'job_seeker', id: seeker.id };
  };

  const get = (path: string, role = 'ceo') => request(app.getHttpServer()).get(`/sales-bot/${path}`).set('Authorization', `Bearer ${app.get(JwtService).sign({ sub: staffIds[role], role, code: 'x', email: null })}`);
  const report = async (from: string, to = from) => (await get(`report?from=${from}&to=${to}`).expect(200)).body;
  const people = async (line: string, from: string, to = from): Promise<{ count: number; people: Row[] }> => (await get(`people?from=${from}&to=${to}&line=${line}`).expect(200)).body;
  const sum = (list: Record<string, unknown>[], key: string) => list.reduce((total, item) => total + Number(item[key]), 0);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(WhatsAppInboxClock).useValue({ now: () => NOW }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    for (const role of ['ceo', 'call_agent', 'team_lead']) {
      staffIds[role] = (await prisma.staff.create({ data: { code: `SBR-${role}-${stamp}`, name: `Report ${role}`, email: `sbr-${role}-${stamp}@laboura.local`, passwordHash: 'x', role, status: 'active' } })).id;
    }

    // One person for each thing she can wait for.
    await add('first', quiet('unknown', {}, { messages: [['in', minutesAgo(303)], ['bot', minutesAgo(302)]] }));
    await add('side', quiet('unknown', {}));
    await add('name', quiet('job_seeker', without(SEEKER, 'name')));
    await add('work', quiet('job_seeker', without(SEEKER, 'work')));
    await add('experience', quiet('job_seeker', without(SEEKER, 'yearsExperience')));
    await add('area', quiet('job_seeker', without(SEEKER, 'area')));
    await add('salary', quiet('job_seeker', without(SEEKER, 'salaryRupees')));
    await add('date_of_birth', quiet('job_seeker', without(SEEKER, 'dateOfBirth')));
    await add('business_details', quiet('business', without(BUSINESS, 'headcount')));
    await add('charges', quiet('job_seeker', SEEKER));
    // Known to us before: she asks for no details, so only the charges are left.
    await add('known', quiet('job_seeker', {}, { subject: await newSeeker(null) }));

    // Talking now: she began 30 minutes ago. WhatsApp name = a phone number. The details bot and a colleague wrote too.
    await add('talking', { began: minutesAgo(30), side: 'job_seeker', profileName: '+91 98765 43210', messages: [['in', minutesAgo(31)], ['details_bot', minutesAgo(30)], ['bot', minutesAgo(29)], ['staff', minutesAgo(28)], ['in', minutesAgo(27)]] });
    // With the team: two still wait (the longer one is added last), one was answered.
    const handed = { began: minutesAgo(200), status: 'handed_over' };
    await add('waits_short', { ...handed, handoverReason: 'refund', waitingSince: minutesAgo(20), messages: [['bot', minutesAgo(200)], ['in', minutesAgo(20)]] });
    await add('answered', { ...handed, handoverReason: 'unsure', messages: [['bot', minutesAgo(200)], ['staff', minutesAgo(100)]] });
    await add('waits_long', { ...handed, handoverReason: 'asked_for_person', waitingSince: minutesAgo(190), messages: [['bot', minutesAgo(200)], ['in', minutesAgo(190)]] });
    await add('said_no', { began: minutesAgo(180), status: 'stopped', messages: [['bot', minutesAgo(180)]] });

    // Links: paid, free one done, not done.
    const [paid, agreed, open] = [await newSeeker(minutesAgo(100)), await newSeeker(null), await newSeeker(null)];
    const link = (subject: { type: string; id: string }, linkKind: string): Person => ({ began: minutesAgo(171), side: 'job_seeker', details: SEEKER, subject, linkKind, messages: [['bot', minutesAgo(171)]] });
    await add('paid', link(paid, 'payment'));
    await add('free_done', link(agreed, 'registration'));
    await add('link_open', link(open, 'registration'));
    await prisma.payment.create({ data: { code: `PY-SBR${stamp}`, type: 'activation', amount: 9900, status: 'succeeded', subjectType: 'job_seeker', subjectId: paid.id, jobSeekerId: paid.id, confirmedAt: minutesAgo(100) } });
    await prisma.consent.createMany({ data: [
      ...JOB_SEEKER_REQUIRED_CONSENT_PURPOSES.map((purpose) => ({ subjectId: agreed.id, purpose })),
      // One consent of five is not "consent given".
      { subjectId: open.id, purpose: JOB_SEEKER_REQUIRED_CONSENT_PURPOSES[0] },
    ].map((c) => ({ ...c, subjectType: 'job_seeker', granted: true, noticeVersion: '1.3', language: 'en', method: 'sms_link', grantedAt: minutesAgo(150) })) });

    // The edges of the India day: its first moment, its last one, and the moments just outside.
    await add('first_moment', { began: ist(DAY, '00:00:00.000'), status: 'stopped', messages: [['bot', ist(DAY, '00:00:00.000')]] });
    await add('last_moment', { began: ist(DAY, '23:59:59.999'), status: 'stopped', messages: [['bot', ist(DAY, '23:59:59.999')]] });
    await add('next_day', { began: ist(DAY_AFTER, '00:00:00.000'), status: 'stopped', messages: [['bot', ist(DAY_AFTER, '00:00:00.000')]] });
    // Begun the day before, and they went on writing on the 14th: her messages of the 14th count, the person does not.
    await add('day_before', { began: ist(DAY_BEFORE, '23:59:59.999'), status: 'stopped', messages: [['bot', ist(DAY_BEFORE, '23:59:59.999')], ['in', ist(DAY, '09:10:00.000')], ['bot', ist(DAY, '09:11:00.000')]] });

    // One of the switch's test numbers: never counted.
    await add('test', quiet('job_seeker', SEEKER, { test: true, began: minutesAgo(10), messages: [['bot', minutesAgo(10)], ['in', minutesAgo(9)]], status: 'handed_over', waitingSince: minutesAgo(9) }));

    const call = (usd: number, createdAt: Date) => ({ model: `pretend-${stamp}`, inputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 0, costMicros: usd * 1_000_000, createdAt });
    await prisma.salesBotCall.createMany({ data: [call(1.25, ist(DAY, '00:00:00.000')), call(0.5, minutesAgo(5)), call(3, ist(DAY_BEFORE, '23:59:59.999'))] });
  }, 120000);

  afterAll(async () => {
    await prisma.salesBotCall.deleteMany({ where: { model: `pretend-${stamp}` } });
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { in: phones } } });
    await prisma.payment.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.consent.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: Object.values(staffIds) } } });
    await app.close();
  });

  it('is for the CEO only', async () => {
    for (const role of ['call_agent', 'team_lead']) for (const path of ['report', 'people', 'people?line=needs_team']) await get(path, role).expect(403);
    await request(app.getHttpServer()).get('/sales-bot/report').expect(401);
  });

  it('refuses a wrong date and an unknown line', async () => {
    for (const path of ['report?from=yesterday', 'report?from=2031-02-30', `report?from=${DAY}&to=${DAY_BEFORE}`, 'report?from=2029-01-01&to=2031-01-01', 'people?from=yesterday', 'people?line=everything', 'people?line=stoppedAt']) await get(path).expect(400);
  });

  it('has every field of the tile with the same value, and the tile itself is as before', async () => {
    const { body: tile } = await get(`tile?from=${DAY}&to=${DAY}`).expect(200);
    expect(Object.keys(tile).sort()).toEqual(['backlog', 'lines', 'receivedPaise', 'spentUsd', 'stopsAtUsd', 'switches', 'talkedTo']);
    expect(Object.keys(tile.backlog).sort()).toEqual(['canAnswer', 'tooOld']);
    expect(tile.lines).not.toHaveProperty('needs_team');
    const full = await report(DAY);
    expect(full).toMatchObject(tile);
    expect(Object.keys(full).sort()).toEqual([...Object.keys(tile), 'flow', 'messages', 'needsTeam', 'spentTodayUsd', 'stoppedAt'].sort());
  });

  it('the places add up to the people talked to, and the test number is nowhere', async () => {
    const { talkedTo, lines, receivedPaise } = await report(DAY);
    // 11 quiet, 1 talking, 3 with the team, 3 with a link, 1 said no, and the first and last moment of the day.
    expect(talkedTo).toBe(21);
    expect(lines).toMatchObject({ quiet: 11, talking: 1, with_team: 3, paid: 1, free_done: 1, link_open: 1, said_no: 3, registered: 3, consent: 2, consent_done: 1, consent_not_done: 1, payment: 1, payment_done: 1 });
    expect(lines.quiet + lines.talking + lines.with_team + lines.paid + lines.free_done + lines.link_open + lines.said_no).toBe(talkedTo);
    expect(receivedPaise).toBe(9900);
  });

  it('every number equals its list', async () => {
    const { lines, needsTeam } = await report(DAY);
    for (const [line, count] of Object.entries({ ...lines, needs_team: needsTeam })) {
      const list = await people(line, DAY);
      expect([line, list.count, list.people.length]).toEqual([line, count, count]);
      expect(list.people.map((p) => p.conversationId)).not.toContain(who.test);
    }
  });

  it('says what she was waiting for from each person who went quiet', async () => {
    const { stoppedAt, lines } = await report(DAY);
    const list = (await people('quiet', DAY)).people;
    const keys = ['first', 'side', 'name', 'work', 'experience', 'area', 'salary', 'date_of_birth', 'business_details', 'charges'];
    for (const key of keys) expect([key, list.find((p) => p.conversationId === who[key])?.stoppedAt]).toEqual([key, key]);
    expect(list.find((p) => p.conversationId === who.known)?.stoppedAt).toBe('charges');
    expect(stoppedAt).toEqual(keys.map((key) => ({ key, count: key === 'charges' ? 2 : 1 })));
    expect(sum(stoppedAt, 'count')).toBe(lines.quiet);
    for (const s of stoppedAt) expect(list.filter((p) => p.stoppedAt === s.key)).toHaveLength(s.count);
    expect((await people('with_team', DAY)).people.every((p) => p.stoppedAt === null)).toBe(true);
  });

  it('the chats our team must answer: the longest wait first, with the reason', async () => {
    const list = await people('needs_team', DAY);
    expect(list.people.map((p) => [p.conversationId, p.handoverReason, p.waitingForTeam])).toEqual([[who.waits_long, 'asked_for_person', true], [who.waits_short, 'refund', true]]);
    expect((await report(DAY)).needsTeam).toBe(2);
    const answered = (await people('with_team', DAY)).people.find((p) => p.conversationId === who.answered);
    expect(answered).toMatchObject({ handoverReason: 'unsure', waitingForTeam: false, startedAt: minutesAgo(200).toISOString() });
    expect(Object.keys(list.people[0]).sort()).toEqual(['code', 'conversationId', 'handoverReason', 'lastAt', 'lastCall', 'link', 'linkDone', 'name', 'paidPaise', 'place', 'registered', 'startedAt', 'stoppedAt', 'waitingForTeam']);
  });

  it('one day: 24 hours of India, and the messages are hers and theirs since she began', async () => {
    const { flow, messages, talkedTo } = await report(DAY);
    expect(flow.by).toBe('hour');
    expect(flow.points).toHaveLength(24);
    expect(flow.points[0].at).toBe('2031-05-13T18:30:00.000Z');
    expect(flow.points[0]).toMatchObject({ newPeople: 1, messagesOut: 1 });
    expect(flow.points[23]).toMatchObject({ newPeople: 1, messagesOut: 1 });
    // 9 AM: only the person of the day before wrote and was answered.
    expect(flow.points[9]).toMatchObject({ newPeople: 0, messagesOut: 1 });
    expect(sum(flow.points, 'newPeople')).toBe(talkedTo);
    expect(sum(flow.points, 'messagesOut')).toBe(messages.out);
    // Hers: first 1, ten others who went quiet 2 each, talking 1, team 3, said no 1, links 3, the day's edges 2, the day before's 1.
    // Theirs: ten quiet ones 1 each (their opening message came before she began), talking 1, team 2, the day before's 1.
    expect(messages).toEqual({ in: 14, out: 32 });
  });

  it('several days: one point for each day of India', async () => {
    const all = await report(DAY_BEFORE, DAY_AFTER);
    expect(all.flow).toEqual({ by: 'day', points: [
      { at: '2031-05-12T18:30:00.000Z', newPeople: 1, messagesOut: 1 },
      { at: '2031-05-13T18:30:00.000Z', newPeople: 21, messagesOut: 32 },
      { at: '2031-05-14T18:30:00.000Z', newPeople: 1, messagesOut: 1 },
    ] });
    expect(all.talkedTo).toBe(23);
    expect(all.messages).toEqual({ in: 14, out: 34 });
  });

  it('what is true right now does not follow the chosen days: the last hour and today\'s Claude money', async () => {
    for (const day of [DAY, DAY_BEFORE]) {
      const body = await report(day);
      expect(body.backlog).toEqual({ canAnswer: expect.any(Number), tooOld: expect.any(Number), startedLastHour: 1 });
      expect(body.spentTodayUsd).toBe(1.75);
    }
  });

  it('no phone number in any answer, also when a person\'s WhatsApp name is one', async () => {
    const answers = [await report(DAY), await people('', DAY), await people('needs_team', DAY)];
    // Ids and times are not names: only what is left is looked at.
    const words = JSON.stringify(answers).replace(/[0-9a-f]{8}-[0-9a-f-]{27}|\d{4}-\d\d-\d\dT[\d:.]+Z/g, '');
    expect(words).not.toMatch(/\d(?:[\s-]?\d){8,}/);
    for (const phone of phones) expect(words).not.toContain(phone.slice(-10));
    expect((await people('talking', DAY)).people).toMatchObject([{ conversationId: who.talking, name: null }]);
  });

  /** On a day of their own, so the numbers above stay as they are. */
  describe('calls and "We contacted them" (owner, 30 Dec 2026)', () => {
    const OTHER = '2031-05-20';
    const at = (time: string) => ist(OTHER, `${time}:00.000`);
    const callIds: string[] = [];
    const call = async (over: Partial<Prisma.CallRecordUncheckedCreateInput>) => {
      const code = `CL-SBR${stamp}${callIds.length}`;
      const row = await prisma.callRecord.create({ data: { code, provider: 'mock', providerCallId: code, direction: 'outbound', providerStatus: 'completed', answered: true, createdAt: at('12:00'), ...over } });
      callIds.push(row.id);
    };
    const waits = (handoverReason: string, more: Partial<Person> = {}): Person => ({ began: at('09:00'), status: 'handed_over', handoverReason, waitingSince: at('10:00'), messages: [['bot', at('09:00')], ['in', at('10:00')]], ...more });
    const list = async () => (await people('needs_team', OTHER)).people as (Row & { lastCall: { at: string; answered: boolean } | null })[];
    const names = async () => (await list()).map((p) => Object.keys(who).find((key) => who[key] === p.conversationId)).sort();
    const contacted = (key: string, role: string) => request(app.getHttpServer()).post(`/whatsapp/conversations/${who[key]}/contacted`).set('Authorization', `Bearer ${app.get(JwtService).sign({ sub: staffIds[role], role, code: 'x', email: null })}`);
    const last4 = (key: string) => phones[Object.keys(who).indexOf(key)].slice(-4);

    beforeAll(async () => {
      const onRecord = await newSeeker(null);
      const paid = await newSeeker(at('11:00'));
      await add('c_chat', waits('unsure'));
      await add('c_record', waits('asked_for_person', { subject: onRecord }));
      await add('c_dialled', waits('unsure'));
      await add('c_no_answer', waits('unsure'));
      await add('c_before', waits('unsure'));
      await add('c_says_paid', waits('says_paid'));
      await add('c_paid', waits('says_paid', { subject: paid }));
      await add('c_button', waits('angry_or_unsafe'));
      await call({ relatedType: 'whatsapp_conversation', relatedId: who.c_chat });
      await call({ subjectType: 'job_seeker', subjectId: onRecord.id });
      await call({ dialledPhoneEncrypted: encryptDialledNumber(phones[Object.keys(who).indexOf('c_dialled')]), dialledPhoneLast4: last4('c_dialled') });
      // Somebody else with the same last four digits: not a call with "c_button".
      await call({ dialledPhoneEncrypted: encryptDialledNumber(`+91600000${last4('c_button')}`), dialledPhoneLast4: last4('c_button') });
      await call({ relatedType: 'whatsapp_conversation', relatedId: who.c_no_answer, answered: false });
      await call({ relatedType: 'whatsapp_conversation', relatedId: who.c_before, createdAt: at('09:30') });
      await call({ relatedType: 'whatsapp_conversation', relatedId: who.c_says_paid });
    });
    afterAll(async () => {
      await prisma.callRecord.deleteMany({ where: { id: { in: callIds } } });
    });

    it('an answered call takes them off; no answer, a call before they wrote and "I paid" do not', async () => {
      expect(await names()).toEqual(['c_before', 'c_button', 'c_no_answer', 'c_says_paid']);
      expect((await report(OTHER)).needsTeam).toBe(4);
      const calls = Object.fromEntries((await list()).map((p) => [Object.keys(who).find((key) => who[key] === p.conversationId), p.lastCall]));
      expect(calls).toEqual({ c_before: null, c_button: null, c_no_answer: { at: at('12:00').toISOString(), answered: false }, c_says_paid: { at: at('12:00').toISOString(), answered: true } });
    });

    it('the button: off the list, nothing sent, the unread message stays; another agent may not; they write again and wait again', async () => {
      await prisma.whatsAppConversation.update({ where: { id: who.c_button }, data: { unreadCount: 2 } });
      const messages = await prisma.whatsAppMessage.count({ where: { conversationId: who.c_button } });
      await contacted('c_button', 'call_agent').expect(403);
      await prisma.whatsAppConversation.update({ where: { id: who.c_button }, data: { assignedStaffId: staffIds.ceo } });
      // WhatsApp contacted: another agent's conversation is 404
      await contacted('c_button', 'call_agent').expect(404);
      await contacted('c_button', 'team_lead').expect(404);
      await prisma.whatsAppConversation.update({ where: { id: who.c_button }, data: { assignedStaffId: null } });
      expect(await names()).toContain('c_button');
      await contacted('c_button', 'ceo').expect(200, { contacted: true });
      await contacted('c_button', 'ceo').expect(200);
      expect(await names()).toEqual(['c_before', 'c_no_answer', 'c_says_paid']);
      expect(await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: who.c_button } })).toMatchObject({ status: 'open', waitingSince: null, unreadCount: 2 });
      expect(await prisma.whatsAppMessage.count({ where: { conversationId: who.c_button } })).toBe(messages);
      expect(await prisma.auditLog.count({ where: { action: 'whatsapp.conversation_contacted', entityCode: who.c_button } })).toBe(1);
      await prisma.whatsAppConversation.update({ where: { id: who.c_button }, data: { waitingSince: at('13:00'), lastInboundAt: at('13:00') } });
      expect(await names()).toContain('c_button');
    });
  });
});
