import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { AnonymisationService } from '../../common/anonymisation/anonymisation.service';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';
import { OtpService } from '../../common/otp/otp.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { readPublicLinkPhone } from '../../common/public-link-store.service';
import { MockWhatsAppProvider } from '../../common/whatsapp/mock-whatsapp.provider';
import { WHATSAPP_PROVIDER } from '../../common/whatsapp/whatsapp.interface';
import { completeJobSeekerRegistration } from '../../test-support/job-seeker-registration';
import { SMS_PROVIDER, type SmsProvider } from '../message/sms.provider';
import { InboundCallRouter } from '../telephony/inbound-call-router.service';
import { TELEPHONY_PROVIDER } from '../telephony/telephony.interface';
import type { MockTelephonyProvider } from '../telephony/mock-telephony.provider';
import { WhatsAppInboxService } from '../whatsapp-inbox/whatsapp-inbox.service';

/**
 * Extra numbers and "send to another number" (owner, 21 Dec 2026).
 * - Up to 3 extra numbers per business and job seeker, each with a name and who it is; never the main number again,
 *   never twice; the 4th is refused by the server; every add / change / remove is audited with the last 4 digits only.
 * - A call or WhatsApp chat from an extra number is that record; a call can be placed to a saved extra number.
 * - A link sent to another number goes ONLY to that number, once: the record's numbers never change, the person's other
 *   live links keep working, and every refusal of the usual send still refuses.
 * - Anonymising the record removes its extra numbers.
 */
describe('Extra numbers and send to another number (owner, 21 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let otp: OtpService;
  let whatsapp: MockWhatsAppProvider;
  let sms: SmsProvider;
  const suffix = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const seed = Number(String(Date.now()).slice(-6)) % 900000;
  // Unique mobiles for this run: 9 + 9 digits.
  let counter = 0;
  const mobile = () => `+919${String((seed * 37 + counter++ * 7919 + 100000000) % 1000000000).padStart(9, '0')}`;
  const ten = (p: string) => p.replace(/\D/g, '').slice(-10);
  const shown = (p: string) => `${ten(p).slice(0, 5)} ${ten(p).slice(5)}`;
  const staffIds: string[] = [];
  const businessIds: string[] = [];
  const seekerIds: string[] = [];
  const tokens: Record<string, string> = {};
  const server = () => app.getHttpServer();
  const auth = (role: string) => ({ Authorization: `Bearer ${tokens[role]}` });
  const ownerPhone = mobile();

  const mkStaff = async (role: string) => {
    const staff = await prisma.staff.create({
      data: {
        code: `XN-${role.slice(0, 3).toUpperCase()}-${suffix}`, name: `Extra ${role}`, email: `xn_${role}_${suffix.toLowerCase()}@laboura.local`,
        passwordHash: await bcrypt.hash('Extra-Numbers-Password-1', 4), role: role as 'call_agent', status: 'active', city: 'Bengaluru',
      },
    });
    staffIds.push(staff.id);
    tokens[role] = jwt.sign({ sub: staff.id, role: staff.role, code: staff.code, email: staff.email });
    return staff;
  };

  const mkBusiness = async (tag: string, phone: string) => {
    const business = await prisma.business.create({
      data: {
        code: `BZ-XN${tag}-${suffix}`, name: `Extra Numbers Shop ${tag}`, phone, phoneVerified: true, ownerName: 'Extra Owner',
        contactRole: 'owner', leadCreatedByStaffId: staffIds[0], leadChannel: 'phone_call', verificationStatus: 'lead', journeyStartedAt: new Date(),
      },
    });
    businessIds.push(business.id);
    return business;
  };

  async function registerSeeker(): Promise<{ id: string; phone: string }> {
    const phone = mobile();
    const sent = await otp.sendOtp(phone);
    const code = (otp.getProvider() as MockOtpProvider).getCode(sent.requestId);
    await otp.verifyOtp(sent.requestId, code!);
    const created = await request(server())
      .post('/job-seekers')
      .set(auth('call_agent'))
      .send(completeJobSeekerRegistration({ name: 'Extra Candidate', phone, otpRequestId: sent.requestId, trades: [{ trade: 'Housekeeping', yearsExperience: 2 }], minSalary: 1600000, maxSalary: 1800000, shiftPreference: 'day' }))
      .expect(201);
    seekerIds.push(created.body.id);
    return { id: created.body.id as string, phone };
  }


  beforeAll(async () => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.in';
    process.env.CALL_ROUTING_KEY = process.env.CALL_ROUTING_KEY || 'extra_numbers_routing_key_32_chars_x';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    otp = app.get(OtpService);
    whatsapp = app.get(WHATSAPP_PROVIDER);
    sms = app.get(SMS_PROVIDER);
    for (const role of ['call_agent', 'field_agent', 'finance', 'ceo']) await mkStaff(role);
  }, 120000);

  afterAll(async () => {
    try {
      if (prisma) {
        const subjects = [...businessIds, ...seekerIds];
        await prisma.otherNumberSend.deleteMany({ where: { subjectId: { in: subjects } } });
        await prisma.extraContactNumber.deleteMany({ where: { subjectId: { in: subjects } } });
        await prisma.callRecord.deleteMany({ where: { staffId: { in: staffIds } } });
        await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { contains: suffix } }] } });
        await prisma.payment.deleteMany({ where: { OR: [{ businessId: { in: businessIds } }, { jobSeekerId: { in: seekerIds } }] } });
        await prisma.consent.deleteMany({ where: { subjectId: { in: subjects } } });
        await prisma.messageLog.deleteMany({ where: { subjectId: { in: subjects } } });
        await prisma.statusHistory.deleteMany({ where: { subjectId: { in: subjects } } });
        await prisma.publicLink.deleteMany({ where: { subjectId: { in: subjects } } });
        await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: subjects } } });
        await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
        await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
        await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } }).catch(() => undefined);
        await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
      }
    } finally {
      if (app) await app.close();
    }
  });

  describe('a business', () => {
    let businessId: string;
    const extras = [mobile(), mobile(), mobile()];

    beforeAll(async () => {
      businessId = (await mkBusiness('A', ownerPhone)).id;
    });

    it('keeps up to 3 extra numbers with a name and who it is; the 4th, the main number and a repeat are refused', async () => {
      const add = (phone: string, name = 'Ravi', relation = 'manager') =>
        request(server()).post(`/businesses/${businessId}/extra-numbers`).set(auth('call_agent')).send({ phone: ten(phone), name, relation });

      const first = await add(extras[0]).expect(201);
      expect(first.body).toMatchObject({ name: 'Ravi', relation: 'manager', phone: shown(extras[0]), phoneLast4: ten(extras[0]).slice(-4) });
      expect((await add(ownerPhone).expect(409)).body.code).toBe('NUMBER_ALREADY_ON_RECORD');
      expect((await add(extras[0], 'Again').expect(409)).body.code).toBe('EXTRA_NUMBER_DUPLICATE');
      await add('12345', 'Bad').expect(400);
      await add(extras[1], 'Wife', 'family').expect(400); // job seeker words are not business relations
      await add(extras[1], '9876543210', 'partner').expect(400); // a number is not a name
      await add(extras[1], 'Suresh', 'partner').expect(201);
      await add(extras[2], 'Counter boy', 'staff').expect(201);
      const full = await add(mobile(), 'One more', 'other').expect(409);
      expect(full.body.code).toBe('EXTRA_NUMBERS_FULL');

      const list = await request(server()).get(`/businesses/${businessId}/extra-numbers`).set(auth('call_agent')).expect(200);
      expect(list.body.max).toBe(3);
      expect(list.body.numbers.map((n: { phone: string }) => n.phone)).toEqual(extras.map(shown));
      expect(await prisma.extraContactNumber.count({ where: { subjectType: 'business', subjectId: businessId } })).toBe(3);
      // The record's own numbers are untouched.
      expect(await prisma.business.findUnique({ where: { id: businessId }, select: { phone: true, contactWhatsAppPhone: true, additionalContactPhone: true } }))
        .toEqual({ phone: ownerPhone, contactWhatsAppPhone: null, additionalContactPhone: null });

      // Audited, with the last 4 digits only.
      const rows = await prisma.auditLog.findMany({ where: { action: 'business.extra_number_added', entityCode: `BZ-XNA-${suffix}` } });
      expect(rows).toHaveLength(3);
      for (const row of rows) {
        const text = JSON.stringify(row);
        for (const p of extras) expect(text).not.toContain(ten(p));
      }
      expect(rows.map((r) => (r.after as { phoneLast4: string }).phoneLast4).sort()).toEqual(extras.map((p) => ten(p).slice(-4)).sort());
    });

    it('changes and removes an extra number (audited); a field agent and Finance cannot change them', async () => {
      const [first] = (await request(server()).get(`/businesses/${businessId}/extra-numbers`).set(auth('ceo')).expect(200)).body.numbers;
      const changed = await request(server()).patch(`/businesses/${businessId}/extra-numbers/${first.id}`).set(auth('call_agent')).send({ name: 'Ravi Kumar' }).expect(200);
      expect(changed.body).toMatchObject({ name: 'Ravi Kumar', relation: 'manager', phone: shown(extras[0]) });
      // Changing the number to another extra number is a repeat.
      const twin = await request(server()).patch(`/businesses/${businessId}/extra-numbers/${first.id}`).set(auth('call_agent')).send({ phone: extras[1] }).expect(409);
      expect(twin.body.code).toBe('EXTRA_NUMBER_DUPLICATE');

      await request(server()).post(`/businesses/${businessId}/extra-numbers`).set(auth('field_agent')).send({ phone: mobile(), name: 'X', relation: 'other' }).expect(403);
      await request(server()).delete(`/businesses/${businessId}/extra-numbers/${first.id}`).set(auth('field_agent')).expect(403);
      await request(server()).get(`/businesses/${businessId}/extra-numbers`).set(auth('finance')).expect(403);

      const temp = await request(server()).post(`/businesses/${businessId}/extra-numbers`).set(auth('ceo')).send({ phone: mobile(), name: 'Temp', relation: 'other' });
      expect(temp.status).toBe(409); // still full
      const last = (await request(server()).get(`/businesses/${businessId}/extra-numbers`).set(auth('ceo')).expect(200)).body.numbers[2];
      await request(server()).delete(`/businesses/${businessId}/extra-numbers/${last.id}`).set(auth('call_agent')).expect(200);
      await request(server()).delete(`/businesses/${businessId}/extra-numbers/${last.id}`).set(auth('call_agent')).expect(404);
      expect(await prisma.extraContactNumber.count({ where: { subjectType: 'business', subjectId: businessId } })).toBe(2);
      // Put it back for the tests below.
      await request(server()).post(`/businesses/${businessId}/extra-numbers`).set(auth('call_agent')).send({ phone: extras[2], name: 'Counter boy', relation: 'staff' }).expect(201);

      const actions = (await prisma.auditLog.findMany({ where: { entityCode: `BZ-XNA-${suffix}`, action: { in: ['business.extra_number_changed', 'business.extra_number_removed'] } } })).map((r) => r.action).sort();
      expect(actions).toEqual(['business.extra_number_changed', 'business.extra_number_removed']);
    });

    it('a call or a WhatsApp chat from an extra number is recognised as the business', async () => {
      const caller = await app.get(InboundCallRouter).identify(`0${ten(extras[1])}`);
      expect(caller).toMatchObject({ type: 'business', id: businessId });
      const chat = await app.get(WhatsAppInboxService).matchByPhone(`91${ten(extras[1])}`);
      expect(chat).toMatchObject({ type: 'business', id: businessId });
      // A number on nobody's record is still nobody.
      expect(await app.get(InboundCallRouter).identify(mobile())).toBeNull();
    });

    it('places a recorded call to a saved extra number of the record, never to anything else', async () => {
      await request(server()).put(`/staff/${staffIds[3]}/call-routing-phone`).set(auth('ceo')).send({ phone: mobile() }).expect(200);
      const provider = app.get<MockTelephonyProvider>(TELEPHONY_PROVIDER);
      const spy = jest.spyOn(provider, 'initiateOutboundCall');
      const [manager] = (await request(server()).get(`/businesses/${businessId}/extra-numbers`).set(auth('ceo')).expect(200)).body.numbers;
      const placed = await request(server()).post('/calls').set(auth('ceo')).send({ subjectType: 'business', subjectId: businessId, purpose: 'general', extraNumberId: manager.id }).expect(201);
      expect(spy.mock.calls[spy.mock.calls.length - 1][0]).toMatchObject({ customerPhone: extras[0], recordCall: true });
      const call = await prisma.callRecord.findUnique({ where: { id: placed.body.callRecordId } });
      expect(call).toMatchObject({ subjectType: 'business', subjectId: businessId, extraNumberId: manager.id });

      // An extra number of another record is refused before anything is dialled.
      const other = await mkBusiness('B', mobile());
      const foreign = await prisma.extraContactNumber.create({ data: { subjectType: 'business', subjectId: other.id, phone: mobile(), name: 'Other', relation: 'other' } });
      const before = spy.mock.calls.length;
      await request(server()).post('/calls').set(auth('ceo')).send({ subjectType: 'business', subjectId: businessId, purpose: 'general', extraNumberId: foreign.id }).expect(404);
      expect(spy.mock.calls.length).toBe(before);
      spy.mockRestore();
    });

    it('sends the agreement link ONCE to an extra number: only that number gets it, the business keeps its numbers, earlier links keep working', async () => {
      // The usual link first (to the owner's own number).
      await request(server()).post(`/businesses/${businessId}/agreement-links`).set(auth('call_agent')).send({ channel: 'sms' }).expect(201);
      const usual = await prisma.publicLink.findFirst({ where: { purpose: 'business_agreement', subjectId: businessId }, orderBy: { createdAt: 'desc' } });
      const [manager] = (await request(server()).get(`/businesses/${businessId}/extra-numbers`).set(auth('call_agent')).expect(200)).body.numbers;
      // The agreement link's own limit still applies (a minute between two links).
      const tooSoon = await request(server()).post(`/businesses/${businessId}/send-to-other-number`).set(auth('call_agent'))
        .send({ purpose: 'agreement', extraNumberId: manager.id, channel: 'whatsapp' }).expect(429);
      expect(tooSoon.body.code).toBe('AGREEMENT_RESEND_TOO_SOON');
      await prisma.publicLink.updateMany({ where: { purpose: 'business_agreement', subjectId: businessId }, data: { createdAt: new Date(Date.now() - 5 * 60_000) } });
      const sentBefore = whatsapp.sentMessages.length;

      const res = await request(server()).post(`/businesses/${businessId}/send-to-other-number`).set(auth('call_agent'))
        .send({ purpose: 'agreement', extraNumberId: manager.id, channel: 'whatsapp' }).expect(201);
      expect(res.body).toMatchObject({ purpose: 'agreement', sentBy: 'whatsapp', sentToPhone: shown(extras[0]), recordNumbersChanged: false, otherLinksKept: true });
      expect(res.body.token).toBeUndefined();
      const fresh = whatsapp.sentMessages.slice(sentBefore);
      expect(fresh).toHaveLength(1);
      expect(ten(fresh[0].phone)).toBe(ten(extras[0]));
      expect(fresh.some((m) => ten(m.phone) === ten(ownerPhone))).toBe(false);

      expect(await prisma.business.findUnique({ where: { id: businessId }, select: { phone: true, contactWhatsAppPhone: true } })).toEqual({ phone: ownerPhone, contactWhatsAppPhone: null });
      expect((await prisma.publicLink.findUnique({ where: { id: usual!.id } }))?.revokedAt).toBeNull();

      const log = await prisma.otherNumberSend.findFirst({ where: { subjectId: businessId, purpose: 'agreement' } });
      expect(readPublicLinkPhone(log?.phone)).toBe(extras[0]);
      expect(log).toMatchObject({ phoneLast4: ten(extras[0]).slice(-4), extraNumberId: manager.id, channel: 'whatsapp', sentBy: 'whatsapp' });
      expect(log?.linkId).toBeTruthy();
      const audit = await prisma.auditLog.findFirst({ where: { action: 'business.link_sent_to_other_number', entityCode: `BZ-XNA-${suffix}` } });
      expect(audit?.after).toMatchObject({ purpose: 'agreement', phoneLast4: ten(extras[0]).slice(-4) });
      expect(JSON.stringify(audit)).not.toContain(ten(extras[0]));
    });

    it('the payment link to another number keeps the usual refusals (agreement not signed yet)', async () => {
      const [manager] = (await request(server()).get(`/businesses/${businessId}/extra-numbers`).set(auth('call_agent')).expect(200)).body.numbers;
      const refused = await request(server()).post(`/businesses/${businessId}/send-to-other-number`).set(auth('call_agent'))
        .send({ purpose: 'payment', extraNumberId: manager.id, channel: 'whatsapp' }).expect(400);
      expect(refused.body.message).toContain('signs the agreement first');
      // A typed number that is the business's own is refused: the usual button is for that.
      const own = await request(server()).post(`/businesses/${businessId}/send-to-other-number`).set(auth('call_agent')).send({ purpose: 'agreement', phone: ten(ownerPhone) }).expect(409);
      expect(own.body.code).toBe('NUMBER_ALREADY_ON_RECORD');
      // An extra number of another record cannot be used.
      const other = await prisma.extraContactNumber.findFirst({ where: { subjectType: 'business', subjectId: { not: businessId } } });
      await request(server()).post(`/businesses/${businessId}/send-to-other-number`).set(auth('call_agent')).send({ purpose: 'agreement', extraNumberId: other!.id }).expect(404);
      await request(server()).post(`/businesses/${businessId}/send-to-other-number`).set(auth('call_agent')).send({ purpose: 'registration', extraNumberId: manager.id }).expect(400);
      await request(server()).post(`/businesses/${businessId}/send-to-other-number`).set(auth('finance')).send({ purpose: 'agreement', extraNumberId: manager.id }).expect(403);
    });
  });

  it('sends the ₹499 payment link once to an extra number of a signed business; the payment request stays the business\'s', async () => {
    const business = await mkBusiness('D', mobile());
    await prisma.businessAgreement.create({ data: {
      businessId: business.id, version: '1.3', termsHash: 'x'.repeat(64), noBypassMonths: 12, noBypassPenaltyPercent: 50, feePercent: 15, gstPercent: 0,
      signedName: 'Extra Owner', signedPhone: business.phone, signedAt: new Date(), documentStoragePath: `agreements/${business.id}.html`,
    } });
    await prisma.business.update({ where: { id: business.id }, data: { firstHireRequired: true, firstHireFeePaise: 49900 } });
    const partner = mobile();
    const sentBefore = whatsapp.sentMessages.length;
    const res = await request(server()).post(`/businesses/${business.id}/send-to-other-number`).set(auth('call_agent'))
      .send({ purpose: 'payment', phone: ten(partner), channel: 'whatsapp', save: { name: 'Partner', relation: 'partner' } }).expect(201);
    expect(res.body).toMatchObject({ purpose: 'payment', sentBy: 'whatsapp', sentToPhone: shown(partner), savedAsExtraNumber: true, codeGoesToMainPhone: false });
    expect(whatsapp.sentMessages.slice(sentBefore).map((m) => ten(m.phone))).toEqual([ten(partner)]);
    expect(await prisma.extraContactNumber.count({ where: { subjectId: business.id } })).toBe(1);
    // A typed number without saving it is refused, and nothing is sent.
    const refused = await request(server()).post(`/businesses/${business.id}/send-to-other-number`).set(auth('call_agent')).send({ purpose: 'payment', phone: ten(mobile()) }).expect(400);
    expect(refused.body.code).toBe('SAVE_NUMBER_FIRST');
    expect(whatsapp.sentMessages.length).toBe(sentBefore + 1);
    const payment = await prisma.payment.findFirst({ where: { businessId: business.id, status: 'pending' } });
    const sendRow = await prisma.otherNumberSend.findFirst({ where: { subjectId: business.id } });
    expect(sendRow).toMatchObject({ purpose: 'payment', paymentId: payment!.id });
    expect(readPublicLinkPhone(sendRow?.phone)).toBe(partner);
    expect((await prisma.business.findUnique({ where: { id: business.id }, select: { phone: true } }))?.phone).toBe(business.phone);
    await prisma.businessAgreement.deleteMany({ where: { businessId: business.id } });
  });

  describe('a job seeker', () => {
    it('sends the registration link once to a typed number, saves it as an extra number, and changes nothing else', async () => {
      const seeker = await registerSeeker();
      // His usual link by SMS first: a send to another number must not cancel it.
      await request(server()).post('/consent/links').set(auth('call_agent')).send({ jobSeekerId: seeker.id, channel: 'sms' }).expect(201);
      const usual = await prisma.publicLink.findFirst({ where: { purpose: 'registration', subjectId: seeker.id }, orderBy: { createdAt: 'desc' } });

      const brother = mobile();
      const smsSpy = jest.spyOn(sms, 'sendTemplate');
      const res = await request(server()).post(`/job-seekers/${seeker.id}/send-to-other-number`).set(auth('call_agent'))
        .send({ purpose: 'registration', phone: ten(brother), save: { name: 'Brother Raju', relation: 'family' }, channel: 'sms' }).expect(201);
      expect(res.body).toMatchObject({ purpose: 'registration', sentBy: 'sms', sentToPhone: shown(brother), savedAsExtraNumber: true, recordNumbersChanged: false });
      expect(smsSpy).toHaveBeenCalledTimes(1);
      expect(ten(smsSpy.mock.calls[0][0])).toBe(ten(brother));
      smsSpy.mockRestore();

      expect((await prisma.publicLink.findUnique({ where: { id: usual!.id } }))?.revokedAt).toBeNull();
      const latest = await prisma.publicLink.findFirst({ where: { purpose: 'registration', subjectId: seeker.id }, orderBy: { createdAt: 'desc' } });
      expect(latest?.id).not.toBe(usual!.id);
      expect(latest?.metadata).toMatchObject({ registrationOnly: true });
      // NO_CODE_PROOF off (codes): the link's code still goes to his own number, as for a separate WhatsApp number today.
      expect(readPublicLinkPhone(latest?.phone)).toBe(seeker.phone);
      expect(res.body.codeGoesToMainPhone).toBe(true);
      expect(await prisma.jobSeeker.findUnique({ where: { id: seeker.id }, select: { phone: true, whatsappPhone: true } })).toEqual({ phone: seeker.phone, whatsappPhone: null });

      const saved = await request(server()).get(`/job-seekers/${seeker.id}/extra-numbers`).set(auth('call_agent')).expect(200);
      expect(saved.body.numbers).toEqual([expect.objectContaining({ name: 'Brother Raju', relation: 'family', phone: shown(brother) })]);
      const logged = await prisma.otherNumberSend.findMany({ where: { subjectId: seeker.id, purpose: 'registration' } });
      expect(logged.map((r) => readPublicLinkPhone(r.phone))).toEqual([brother]);
      expect(logged[0].phone).not.toContain(ten(brother)); // sealed at rest, like the link's own number

      // Calls and chats from that number are him.
      expect(await app.get(InboundCallRouter).identify(brother)).toMatchObject({ type: 'job_seeker', id: seeker.id });
      expect(await app.get(WhatsAppInboxService).matchByPhone(brother)).toMatchObject({ type: 'job_seeker', id: seeker.id });

      // The payment link to the same saved number goes there too, on WhatsApp.
      const sentBefore = whatsapp.sentMessages.length;
      await request(server()).post(`/job-seekers/${seeker.id}/send-to-other-number`).set(auth('call_agent'))
        .send({ purpose: 'payment', extraNumberId: saved.body.numbers[0].id, channel: 'whatsapp' }).expect(201);
      const fresh = whatsapp.sentMessages.slice(sentBefore);
      expect(fresh.map((m) => ten(m.phone))).toEqual([ten(brother)]);

      // NO_CODE_PROOF on: the link row holds the number it went to, so the "Hi" from that number (or a recorded call on his
      // main phone) opens it — exactly the rule for a separate WhatsApp number.
      const previous = process.env.NO_CODE_PROOF;
      process.env.NO_CODE_PROOF = 'on';
      try {
        const on = await request(server()).post(`/job-seekers/${seeker.id}/send-to-other-number`).set(auth('call_agent'))
          .send({ purpose: 'registration', extraNumberId: saved.body.numbers[0].id, channel: 'whatsapp' }).expect(201);
        expect(on.body.codeGoesToMainPhone).toBe(false);
        const row = await prisma.publicLink.findFirst({ where: { purpose: 'registration', subjectId: seeker.id }, orderBy: { createdAt: 'desc' } });
        expect(readPublicLinkPhone(row?.phone)).toBe(brother);
      } finally {
        if (previous === undefined) delete process.env.NO_CODE_PROOF;
        else process.env.NO_CODE_PROOF = previous;
      }
    });

    it('the refusals of the usual payment link still refuse (already paid, waiting for trade); his own number is refused', async () => {
      const seeker = await registerSeeker();
      const cousin = mobile();
      await request(server()).post(`/job-seekers/${seeker.id}/extra-numbers`).set(auth('call_agent')).send({ phone: cousin, name: 'Cousin', relation: 'family' }).expect(201);
      const [extra] = (await request(server()).get(`/job-seekers/${seeker.id}/extra-numbers`).set(auth('call_agent')).expect(200)).body.numbers;
      const send = (body: Record<string, unknown>) => request(server()).post(`/job-seekers/${seeker.id}/send-to-other-number`).set(auth('call_agent')).send(body);

      const sentBefore = whatsapp.sentMessages.length;
      await prisma.jobSeeker.update({ where: { id: seeker.id }, data: { guaranteeFloorPaise: null } });
      expect((await send({ purpose: 'payment', extraNumberId: extra.id }).expect(409)).body.reason).toBe('waiting_for_trade');
      await prisma.jobSeeker.update({ where: { id: seeker.id }, data: { guaranteeFloorPaise: 1500000, paymentReceivedAt: new Date() } });
      expect((await send({ purpose: 'payment', extraNumberId: extra.id }).expect(409)).body.reason).toBe('already_paid');
      expect(whatsapp.sentMessages.length).toBe(sentBefore);
      expect(await prisma.otherNumberSend.count({ where: { subjectId: seeker.id } })).toBe(0);

      expect((await send({ purpose: 'registration', phone: ten(seeker.phone) }).expect(409)).body.code).toBe('NUMBER_ALREADY_ON_RECORD');
      await send({ purpose: 'agreement', extraNumberId: extra.id }).expect(400);
      // Owner rule (5 Dec, link roles): all agents and all seniors may send links; HR and Finance may not.
      await request(server()).post(`/job-seekers/${seeker.id}/send-to-other-number`).set(auth('finance')).send({ purpose: 'registration', extraNumberId: extra.id }).expect(403);
      // A typed number with save, on a full list, fails before anything is sent.
      for (const n of ['A', 'B']) await request(server()).post(`/job-seekers/${seeker.id}/extra-numbers`).set(auth('call_agent')).send({ phone: mobile(), name: `Friend ${n}`, relation: 'friend' }).expect(201);
      await prisma.jobSeeker.update({ where: { id: seeker.id }, data: { paymentReceivedAt: null } });
      expect((await send({ purpose: 'registration', phone: ten(mobile()), save: { name: 'Fourth', relation: 'friend' } }).expect(409)).body.code).toBe('EXTRA_NUMBERS_FULL');
      expect(whatsapp.sentMessages.length).toBe(sentBefore);
    });
  });

  it('anonymising a record removes its extra numbers and the number a link was sent to', async () => {
    const business = await mkBusiness('C', mobile());
    const extra = mobile();
    await request(server()).post(`/businesses/${business.id}/extra-numbers`).set(auth('call_agent')).send({ phone: extra, name: 'Partner', relation: 'partner' }).expect(201);
    await prisma.otherNumberSend.create({ data: { subjectType: 'business', subjectId: business.id, purpose: 'agreement', phone: extra, phoneLast4: ten(extra).slice(-4), channel: 'sms', staffId: staffIds[0] } });
    await app.get(AnonymisationService).anonymise('business', business.id, 'test', staffIds[3]);
    expect(await prisma.extraContactNumber.count({ where: { subjectId: business.id } })).toBe(0);
    expect(await prisma.otherNumberSend.findFirst({ where: { subjectId: business.id } })).toMatchObject({ phone: null, phoneLast4: ten(extra).slice(-4) });
    expect(await app.get(InboundCallRouter).identify(extra)).toBeNull();
    await request(server()).get(`/businesses/${business.id}/extra-numbers`).set(auth('ceo')).expect(409);
  });
});
