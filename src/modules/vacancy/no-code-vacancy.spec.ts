import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MessagingService } from '../message/messaging.service';
import { callCoversEdit, RECORDED_CALL_OPEN_CALL_MAX_MS } from './vacancy-recorded-call';

/**
 * NO_CODE_PROOF (owner decision, 13 Dec 2026), PR B2: a vacancy is confirmed on the agent's own recorded call (no code), and
 * the owner's vacancy link page uses the page gate. With the setting off nothing changes. The page gate and the proof lookup
 * are builder A's real services; a person's "Hi" is an inbound WhatsApp message stored the way the inbox stores it.
 */
describe('callCoversEdit (does a call carry the details of the last edit?)', () => {
  const edit = new Date('2026-12-13T10:00:00Z');
  const now = new Date('2026-12-13T11:00:00Z');
  const at = (iso: string) => new Date(iso);

  it('a call that ended after the edit counts; one that ended before it does not', () => {
    expect(callCoversEdit({ startedAt: at('2026-12-13T10:05:00Z'), createdAt: at('2026-12-13T10:05:00Z'), endedAt: at('2026-12-13T10:09:00Z') }, edit, now)).toBe(true);
    expect(callCoversEdit({ startedAt: at('2026-12-13T09:50:00Z'), createdAt: at('2026-12-13T09:50:00Z'), endedAt: at('2026-12-13T09:58:00Z') }, edit, now)).toBe(false);
  });

  it('a call still going on (no end reported) counts only for a few hours, and never before the edit', () => {
    const open = { startedAt: at('2026-12-13T10:30:00Z'), createdAt: at('2026-12-13T10:30:00Z'), endedAt: null };
    expect(callCoversEdit(open, edit, now)).toBe(true);
    expect(callCoversEdit(open, edit, new Date(open.startedAt.getTime() + RECORDED_CALL_OPEN_CALL_MAX_MS + 1))).toBe(false);
    expect(callCoversEdit(open, at('2026-12-13T10:45:00Z'), at('2026-12-13T10:40:00Z'))).toBe(false);
  });
});

describe('NO_CODE_PROOF vacancy confirmation (B2)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let messaging: MessagingService;
  const suffix = Date.now().toString().slice(-7);
  const saved = { on: process.env.NO_CODE_PROOF, gates: process.env.NO_CODE_GATES };
  const staff = { agent: '', other: '' };
  const tokens = { agent: '', other: '' };
  const ids = { business: '', otherBusiness: '', vacancies: [] as string[] };
  const hiPhones: string[] = [];
  let counter = 0;
  const businessPhone = `+9176${suffix}1`.slice(0, 13);
  const whatsappPhone = `+9177${suffix}2`.slice(0, 13);
  const server = () => app.getHttpServer();
  const agent = () => ({ Authorization: `Bearer ${tokens.agent}` });
  const on = () => { process.env.NO_CODE_PROOF = 'on'; delete process.env.NO_CODE_GATES; };
  const off = () => { delete process.env.NO_CODE_PROOF; delete process.env.NO_CODE_GATES; };

  async function sign(id: string, role: string, code: string) {
    return app.get(JwtService).signAsync({ sub: id, role, email: null, code });
  }

  async function newVacancy(businessId = ids.business) {
    const res = await request(server()).post(`/businesses/${businessId}/vacancies`).set(agent())
      .send({ tradeSkill: 'Electrician', salaryMinPaise: 2900000, headcount: 2, shift: 'day' });
    expect(res.status).toBe(201);
    ids.vacancies.push(res.body.id);
    return res.body as { id: string; code: string };
  }

  /** An answered call by this agent to this business, started and ended at the given times. */
  async function answeredCall(staffId: string, businessId: string, startedAt: Date, endedAt: Date | null, extra: { answered?: boolean } = {}) {
    counter += 1;
    const code = `NCV-CALL-${suffix}-${counter}`;
    return prisma.callRecord.create({
      data: {
        code, provider: 'mock', providerCallId: code, direction: 'outbound', staffId, subjectType: 'business', subjectId: businessId,
        providerStatus: 'completed', answered: extra.answered ?? true, answeredAt: extra.answered === false ? null : startedAt, startedAt, endedAt,
      },
    });
  }

  async function sayHi(phone: string): Promise<string> {
    const conversation = await prisma.whatsAppConversation.upsert({ where: { phone }, update: {}, create: { phone, status: 'open' } });
    hiPhones.push(phone);
    counter += 1;
    const id = `wamid.ncv.${suffix}.${counter}`;
    await prisma.whatsAppMessage.create({
      data: { conversationId: conversation.id, direction: 'in', kind: 'text', body: 'Hi', providerMessageId: id, status: 'received', createdAt: new Date(Date.now() - 60_000) },
    });
    return id;
  }

  /** Sends the vacancy link the way the agent does and returns the token the owner's phone receives. */
  async function sendLink(vacancyId: string): Promise<{ token: string; to: string }> {
    const spy = jest.spyOn(messaging, 'send');
    try {
      await request(server()).post(`/vacancies/${vacancyId}/confirmation-link`).set(agent()).expect(201);
      const call = spy.mock.calls.filter(([input]) => input.template === 'vacancy_confirm_link').pop();
      return { token: (call![0].variables!.link as string).split('/vacancy-confirm/')[1], to: call![0].recipientPhone as string };
    } finally {
      spy.mockRestore();
    }
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    messaging = app.get(MessagingService);
    const mk = (n: string) => prisma.staff.create({
      data: { code: `NCV-${n}-${suffix}`, name: `NCV ${n}`, email: `ncv_${n}_${suffix}@laboura.local`, passwordHash: 'hash', role: 'call_agent', city: 'Bengaluru' },
    });
    const a = await mk('A');
    const b = await mk('B');
    staff.agent = a.id;
    staff.other = b.id;
    tokens.agent = await sign(a.id, 'call_agent', a.code);
    tokens.other = await sign(b.id, 'call_agent', b.code);
    void jwt;
    const business = await prisma.business.create({
      data: {
        code: `BZ-NCV-${suffix}`, name: `NCV Bakery ${suffix}`, phone: businessPhone, phoneVerified: true, additionalContactName: 'Ganesh', contactRole: 'owner',
        locality: 'Jayanagar', verificationStatus: 'verified', accountAgentId: a.id,
      },
    });
    ids.business = business.id;
    const other = await prisma.business.create({
      data: {
        code: `BZ-NCV2-${suffix}`, name: `NCV Sweets ${suffix}`, phone: `+9178${suffix}3`.slice(0, 13), phoneVerified: true, additionalContactName: 'Mohan', contactRole: 'owner',
        locality: 'Indiranagar', verificationStatus: 'verified', accountAgentId: a.id,
      },
    });
    ids.otherBusiness = other.id;
  });

  afterEach(() => {
    if (saved.on === undefined) delete process.env.NO_CODE_PROOF; else process.env.NO_CODE_PROOF = saved.on;
    if (saved.gates === undefined) delete process.env.NO_CODE_GATES; else process.env.NO_CODE_GATES = saved.gates;
  });

  afterAll(async () => {
    try {
      const businesses = [ids.business, ids.otherBusiness];
      const links = await prisma.publicLink.findMany({ where: { subjectId: { in: ids.vacancies } }, select: { id: true } });
      await prisma.publicLinkPass.deleteMany({ where: { linkId: { in: links.map((l) => l.id) } } }).catch(() => undefined);
      await prisma.publicLink.deleteMany({ where: { subjectId: { in: ids.vacancies } } }).catch(() => undefined);
      await prisma.phoneProof.deleteMany({ where: { subjectId: { in: businesses } } }).catch(() => undefined);
      const conversations = await prisma.whatsAppConversation.findMany({ where: { phone: { in: hiPhones } }, select: { id: true } });
      await prisma.whatsAppConversation.deleteMany({ where: { id: { in: conversations.map((c) => c.id) } } }).catch(() => undefined);
      await prisma.callRecord.deleteMany({ where: { staffId: { in: [staff.agent, staff.other] } } }).catch(() => undefined);
      await prisma.notification.deleteMany({ where: { subjectId: { in: ids.vacancies } } }).catch(() => undefined);
      await prisma.reviewFlag.deleteMany({ where: { raisedForStaffId: { in: [staff.agent, staff.other] } } }).catch(() => undefined);
      await prisma.messageLog.deleteMany({ where: { subjectId: { in: [...businesses, ...ids.vacancies] } } }).catch(() => undefined);
      await prisma.statusHistory.deleteMany({ where: { subjectType: 'vacancy', subjectId: { in: ids.vacancies } } }).catch(() => undefined);
      await prisma.vacancy.deleteMany({ where: { id: { in: ids.vacancies } } }).catch(() => undefined);
      await prisma.business.deleteMany({ where: { id: { in: businesses } } }).catch(() => undefined);
      await prisma.auditLog.deleteMany({ where: { actorId: { in: [staff.agent, staff.other] } } }).catch(() => undefined);
      await prisma.staff.deleteMany({ where: { id: { in: [staff.agent, staff.other] } } }).catch(() => undefined);
    } finally {
      await app?.close();
    }
  });

  describe('recorded call confirmation (setting on)', () => {
    beforeEach(on);

    it('is refused with no call, with a note too short, with other people\'s calls, with a call to another business, and with an unanswered call', async () => {
      const vacancy = await newVacancy();
      const confirm = (body: Record<string, unknown>, token = tokens.agent) => request(server()).post(`/vacancies/${vacancy.id}/confirm`).set({ Authorization: `Bearer ${token}` }).send({ method: 'recorded_call', ...body });
      const NOTE = 'Owner said yes to all the details';
      const past = new Date(Date.now() - 5 * 60_000);
      const still = new Date(Date.now() - 60_000);

      expect((await confirm({ note: 'ok' })).status).toBe(400);
      expect((await confirm({ note: NOTE })).status).toBe(403);
      // Another agent's answered call to this business does not count for this agent.
      await answeredCall(staff.other, ids.business, past, still);
      expect((await confirm({ note: NOTE })).status).toBe(403);
      // His own call, but to another business.
      await answeredCall(staff.agent, ids.otherBusiness, past, still);
      expect((await confirm({ note: NOTE })).status).toBe(403);
      // His own call to this business that nobody picked up.
      await answeredCall(staff.agent, ids.business, past, still, { answered: false });
      expect((await confirm({ note: NOTE })).status).toBe(403);
      // He cannot name another agent's call either.
      const theirs = await answeredCall(staff.other, ids.business, past, still);
      expect((await confirm({ note: NOTE, callRecordId: theirs.id })).status).toBe(403);

      const row = await prisma.vacancy.findUniqueOrThrow({ where: { id: vacancy.id } });
      expect(row).toMatchObject({ status: 'awaiting_confirmation', confirmationCallRecordId: null, confirmationNote: null, confirmationMethod: null });
    });

    it('a call that ended before the last edit does not count; a call after the edit confirms, saving the call, the note and a fingerprint of the details', async () => {
      const vacancy = await newVacancy();
      const confirm = (body: Record<string, unknown>) => request(server()).post(`/vacancies/${vacancy.id}/confirm`).set(agent()).send({ method: 'recorded_call', ...body });
      const early = await answeredCall(staff.agent, ids.business, new Date(Date.now() - 40 * 60_000), new Date(Date.now() - 30 * 60_000));
      // The agent changes the details after that call: the call cannot have carried them.
      await new Promise((resolve) => setTimeout(resolve, 20));
      await request(server()).patch(`/vacancies/${vacancy.id}`).set(agent()).send({ headcount: 3, reason: 'owner asked for three' }).expect(200);
      expect((await confirm({ note: 'Owner agreed on the call' })).status).toBe(403);
      expect((await confirm({ note: 'Owner agreed on the call', callRecordId: early.id })).status).toBe(403);

      // Time passes: the edit is now 20 minutes old, and the agent calls the owner again and reads the new details out.
      const ago = new Date(Date.now() - 20 * 60_000);
      await prisma.vacancy.update({ where: { id: vacancy.id }, data: { updatedAt: ago } });
      await prisma.statusHistory.updateMany({ where: { subjectType: 'vacancy', subjectId: vacancy.id, changedAt: { gt: new Date(Date.now() - 5 * 60_000) } }, data: { changedAt: ago } });
      expect((await confirm({ note: 'Owner agreed on the call', callRecordId: early.id })).status).toBe(403);
      const later = await answeredCall(staff.agent, ids.business, new Date(Date.now() - 2 * 60_000), new Date(Date.now() - 30_000));
      const ok = await confirm({ note: 'Owner agreed to 3 people on the call' });
      expect(ok.status).toBe(201);
      expect(ok.body).toMatchObject({ status: 'open', confirmationMethod: 'recorded_call', confirmedByName: 'Ganesh', confirmationRecordedByStaffId: staff.agent });
      const row = await prisma.vacancy.findUniqueOrThrow({ where: { id: vacancy.id } });
      expect(row).toMatchObject({ confirmationCallRecordId: later.id, confirmationNote: 'Owner agreed to 3 people on the call' });
      expect(row.confirmationDetailsHash).toMatch(/^[0-9a-f]{32}$/);
      // Audit: ids and the method only, never the agent's note.
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'vacancy.confirmed', entityCode: vacancy.code } });
      expect(JSON.stringify(audit.after)).toContain(later.id);
      expect(JSON.stringify(audit)).not.toContain('Owner agreed to 3 people');
      expect(JSON.stringify(audit)).not.toMatch(/otp/i);
      // A second confirmation is refused.
      expect((await confirm({ note: 'Owner agreed on the call' })).status).toBe(400);

      // Editing the vacancy afterwards clears the old confirmation, the call and the note with it.
      await request(server()).patch(`/vacancies/${vacancy.id}`).set(agent()).send({ headcount: 4, reason: 'owner asked for four' }).expect(200);
      expect(await prisma.vacancy.findUniqueOrThrow({ where: { id: vacancy.id } })).toMatchObject({
        status: 'awaiting_confirmation', confirmationMethod: null, confirmationCallRecordId: null, confirmationNote: null, confirmationDetailsHash: null,
      });
    });

    it('a call still going on (the phone system has not reported its end) counts', async () => {
      const vacancy = await newVacancy();
      await answeredCall(staff.agent, ids.business, new Date(Date.now() - 60_000), null);
      const ok = await request(server()).post(`/vacancies/${vacancy.id}/confirm`).set(agent()).send({ method: 'recorded_call', note: 'Said yes while we were talking' });
      expect(ok.status).toBe(201);
    });

    it('the old code methods still work with the setting on', async () => {
      const vacancy = await newVacancy();
      const bad = await request(server()).post(`/vacancies/${vacancy.id}/confirm`).set(agent()).send({ method: 'code_on_call' });
      expect(bad.status).toBe(400);
      expect(bad.body.message).toContain('otpRequestId and code are required');
    });
  });

  describe('the owner\'s link page (setting on)', () => {
    beforeEach(on);

    it('is closed until the owner messages us from the number the link went to; then confirms with no code, and the proof is saved', async () => {
      const vacancy = await newVacancy();
      const { token, to } = await sendLink(vacancy.id);
      expect(to).toBe(businessPhone);
      process.env.WHATSAPP_DISPLAY_NUMBER = '9876543210';
      const closed = await request(server()).get(`/vacancy-confirm/${token}`).expect(200);
      expect(closed.body).toMatchObject({ pageClosed: true, maskedPhone: `******${businessPhone.slice(-4)}`, pageGate: { state: 'send_hi', whatsappNumber: '919876543210' } });
      expect(closed.body.vacancyCode).toBeUndefined();
      expect(closed.body.roleTitle).toBeUndefined();
      expect(JSON.stringify(closed.body)).not.toContain(businessPhone);
      const refused = await request(server()).post(`/vacancy-confirm/${token}`).send({});
      expect(refused.status).toBe(403);
      expect(refused.body.code).toBe('NUMBER_NOT_PROVED');
      expect((await prisma.vacancy.findUniqueOrThrow({ where: { id: vacancy.id } })).status).toBe('awaiting_confirmation');

      const wamid = await sayHi(businessPhone);
      const open = await request(server()).get(`/vacancy-confirm/${token}`).expect(200);
      expect(open.body).toMatchObject({ vacancyCode: vacancy.code, pageGate: { state: 'open' } });
      const pass = open.body.pageGate.pass as string;
      expect(pass).toMatch(/^[0-9a-f]{64}$/);
      const ok = await request(server()).post(`/vacancy-confirm/${token}`).set('x-page-pass', pass).set('User-Agent', 'OwnerPhone/3.0').send({});
      expect(ok.status).toBe(201);
      expect(ok.body).toMatchObject({ status: 'open', confirmationMethod: 'link_proved', confirmedByName: 'Ganesh' });
      expect(JSON.stringify(ok.body)).not.toContain(businessPhone);
      const row = await prisma.vacancy.findUniqueOrThrow({ where: { id: vacancy.id } });
      expect(row).toMatchObject({
        confirmationProofMethod: 'whatsapp_inbound', confirmationProofRef: wamid, confirmationDevice: 'OwnerPhone/3.0', confirmationCallRecordId: null,
      });
      expect(row.confirmationLinkId).toBeTruthy();
      expect(row.confirmationIpHash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.confirmationDetailsHash).toMatch(/^[0-9a-f]{32}$/);
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'vacancy.confirmed', entityCode: vacancy.code } });
      expect(JSON.stringify(audit)).not.toMatch(/otp/i);
    });

    it('the link goes to the business WhatsApp number when one is set, and the proof must be for that number', async () => {
      await prisma.business.update({ where: { id: ids.business }, data: { contactWhatsAppPhone: whatsappPhone } });
      try {
        const vacancy = await newVacancy();
        const { token, to } = await sendLink(vacancy.id);
        expect(to).toBe(whatsappPhone);
        await sayHi(businessPhone);
        const stillClosed = await request(server()).get(`/vacancy-confirm/${token}`).expect(200);
        expect(stillClosed.body).toMatchObject({ pageClosed: true, maskedPhone: `******${whatsappPhone.slice(-4)}` });
        await sayHi(whatsappPhone);
        const open = await request(server()).get(`/vacancy-confirm/${token}`).expect(200);
        expect(open.body.pageGate.state).toBe('open');
      } finally {
        await prisma.business.update({ where: { id: ids.business }, data: { contactWhatsAppPhone: null } });
      }
    });
  });

  describe('setting off: exactly as before', () => {
    beforeEach(off);

    it('"recorded_call" is refused like any unknown method, even with a good call and a note', async () => {
      const vacancy = await newVacancy();
      await answeredCall(staff.agent, ids.business, new Date(Date.now() - 60_000), null);
      const res = await request(server()).post(`/vacancies/${vacancy.id}/confirm`).set(agent()).send({ method: 'recorded_call', note: 'Owner said yes on the call' });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('method must be code_on_call or code_on_visit');
      expect((await prisma.vacancy.findUniqueOrThrow({ where: { id: vacancy.id } })).status).toBe('awaiting_confirmation');
    });

    it('the link goes to the contact phone, the page asks for a code, and a "Hi" opens nothing', async () => {
      await prisma.business.update({ where: { id: ids.business }, data: { contactWhatsAppPhone: whatsappPhone } });
      try {
        const vacancy = await newVacancy();
        const { token, to } = await sendLink(vacancy.id);
        expect(to).toBe(businessPhone);
        await sayHi(businessPhone);
        const details = await request(server()).get(`/vacancy-confirm/${token}`).expect(200);
        expect(details.body.pageGate).toBeUndefined();
        expect(details.body.pageClosed).toBeUndefined();
        expect(details.body.vacancyCode).toBe(vacancy.code);
        const noCode = await request(server()).post(`/vacancy-confirm/${token}`).send({});
        expect(noCode.status).toBe(400);
        expect(noCode.body.message).toBe('otpRequestId and code are required');
        expect((await prisma.vacancy.findUniqueOrThrow({ where: { id: vacancy.id } })).status).toBe('awaiting_confirmation');
      } finally {
        await prisma.business.update({ where: { id: ids.business }, data: { contactWhatsAppPhone: null } });
      }
    });
  });
});
