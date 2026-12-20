import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OtpService } from '../../common/otp/otp.service';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';
import { withIssuedLinkToken } from '../../test-support/issued-link-token';
import { seedOwnerPhotos } from '../../test-support/owner-photos';
import { firstHireRequestAmount } from '../first-hire/first-hire.rules';
import { ConsentLinkService } from '../consent/consent-link.service';
import { publicOtpPhoneHash } from '../../common/public-otp-limiter.service';
import { JOURNEY_PROOF_HEADER } from './journey-proof';

/** One-link business onboarding (16 Dec 2026): sign, proofs, vacancies, ₹499 and done, resumed from server state. */
describe('one-link business journey', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let otp: OtpService;
  const suffix = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const phoneDigits = `${String(Date.now()).slice(-4)}${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`;
  const ownerPhone = `+9197${phoneDigits}`;
  const staffIds: string[] = [];
  let callAgentId: string;
  let callToken: string;
  let businessId: string;
  let vacancyId: string;
  let linkToken = '';
  let proof = '';
  const server = () => app.getHttpServer();
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const ageLinks = () => prisma.publicLink.updateMany({ where: { purpose: 'business_agreement', subjectId: businessId }, data: { createdAt: new Date(Date.now() - 25 * 3600 * 1000) } });
  const mkStaff = async (role: string, tag: string) => {
    const staff = await prisma.staff.create({
      data: { code: `${tag}-J-${suffix}`, name: `Journey ${role}`, email: `journey_${tag.toLowerCase()}_${suffix.toLowerCase()}@laboura.local`, passwordHash: await bcrypt.hash('Journey-Test-Password-1', 4), role: role as 'call_agent', status: 'active', city: 'Bengaluru' },
    });
    staffIds.push(staff.id);
    return { id: staff.id, token: jwt.sign({ sub: staff.id, role: staff.role, code: staff.code, email: staff.email }) };
  };

  beforeAll(async () => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.in';
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    otp = app.get(OtpService);
    const agent = await mkStaff('call_agent', 'CA');
    callAgentId = agent.id;
    callToken = agent.token;
    const business = await prisma.business.create({
      data: {
        code: `BZ-J-${suffix}`, name: `Journey Business ${suffix}`, phone: ownerPhone, phoneVerified: true, ownerName: 'Journey Owner',
        contactRole: 'owner', leadCreatedByStaffId: callAgentId, leadChannel: 'phone_call', verificationStatus: 'lead', journeyStartedAt: new Date(),
      },
    });
    businessId = business.id;
    const vacancy = await prisma.vacancy.create({ data: {
      code: `VC-J-${suffix}`, businessId, capturedByStaffId: callAgentId, tradeSkill: 'Cook', headcount: 2,
      salaryMinPaise: 2500000, salaryMaxPaise: 3000000, salaryPeriod: 'monthly', shift: '9 AM - 6 PM',
      startDate: new Date('2026-12-28T00:00:00.000Z'), status: 'awaiting_confirmation',
    } });
    vacancyId = vacancy.id;
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: [`BZ-J-${suffix}`, `VC-J-${suffix}`] } }] } });
    await prisma.payment.deleteMany({ where: { businessId } });
    await prisma.consent.deleteMany({ where: { subjectType: 'business', subjectId: businessId } });
    await prisma.legalAcceptance.deleteMany({ where: { subjectType: 'business', subjectId: businessId } });
    await prisma.businessAgreement.deleteMany({ where: { businessId } });
    await prisma.businessOwnerCheck.deleteMany({ where: { businessId } });
    await prisma.businessOwnerPhoto.deleteMany({ where: { businessId } });
    await prisma.messageLog.deleteMany({ where: { subjectType: 'business', subjectId: businessId } });
    await prisma.statusHistory.deleteMany({ where: { subjectType: 'vacancy' } }).catch(() => undefined);
    await prisma.vacancy.deleteMany({ where: { businessId } });
    await prisma.publicLink.deleteMany({ where: { subjectId: businessId } });
    await prisma.business.deleteMany({ where: { id: businessId } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('sends one link; the page starts at Step 1 of 4 and the agent sees where the owner is', async () => {
    // A link with the ₹499 inside, as a field agent's (owner, 20 Dec 2026: the office's link is onboarding only, below).
    const { token } = await app.get(ConsentLinkService).createAgreementLink(businessId, callAgentId, undefined, { sms: false });
    linkToken = token;
    const page = await request(server()).get(`/consent/${linkToken}/journey`).expect(200);
    expect(page.body).toMatchObject({ current: 'sign', index: 1, total: 4 });
    expect(page.body.steps.map((s: { key: string }) => s.key)).toEqual(['sign', 'proofs', 'vacancies', 'pay']);
    expect(page.body.proof).toMatchObject({ mode: 'code', ready: false });
    const view = await request(server()).get(`/businesses/${businessId}/journey`).set(auth(callToken)).expect(200);
    expect(view.body).toMatchObject({ active: true, current: 'sign', ownerIsOn: 'Owner is on: Agree and sign', canResend: true, coveredVacancyIds: [vacancyId], hidesFirstHireLink: true });
  });

  it('signing by code keeps the proof for this session and moves the owner to the ID and proofs step', async () => {
    await seedOwnerPhotos(prisma, businessId);
    const sent = await request(server()).post('/consent/send-otp').send({ token: linkToken }).expect(201);
    const code = (otp.getProvider() as MockOtpProvider).getCode(sent.body.requestId);
    const signed = await request(server()).post('/consent/submit')
      .send({ token: linkToken, otpRequestId: sent.body.requestId, otpCode: code, signedName: 'Journey Owner', purposes: ['agreement_terms', 'agreement_authority', 'call_recording'] })
      .expect(201);
    proof = signed.body.journeyProof;
    expect(proof).toEqual(expect.any(String));
    // The link is used now, and still opens the journey.
    const page = await request(server()).get(`/consent/${linkToken}/journey`).set(JOURNEY_PROOF_HEADER, proof).expect(200);
    expect(page.body).toMatchObject({ current: 'proofs', index: 2, total: 4, signedName: 'Journey Owner' });
    expect(page.body.proof.ready).toBe(true);
    // No proof from another link or none at all.
    const without = await request(server()).get(`/consent/${linkToken}/journey`).expect(200);
    expect(without.body.proof.ready).toBe(false);
  });

  it('shows the vacancies only after the proofs, and refuses to confirm without his number proved', async () => {
    await prisma.businessOwnerCheck.upsert({
      where: { businessId },
      create: { businessId, idMethod: 'aadhaar_qr', idType: 'aadhaar', idResult: 'verified', businessProofKind: 'bank_upi', addressSubmittedAt: new Date(), addressDocType: 'electricity_bill', addressResult: 'checked' },
      update: { idMethod: 'aadhaar_qr', idType: 'aadhaar', idResult: 'verified', businessProofKind: 'bank_upi', addressSubmittedAt: new Date(), addressDocType: 'electricity_bill', addressResult: 'checked' },
    });
    const page = await request(server()).get(`/consent/${linkToken}/journey`).expect(200);
    expect(page.body).toMatchObject({ current: 'vacancies', index: 3, total: 4 });
    const list = await request(server()).get(`/consent/${linkToken}/journey/vacancies`).expect(200);
    expect(list.body.vacancies).toHaveLength(1);
    expect(list.body.vacancies[0]).toMatchObject({ id: vacancyId, trade: 'Cook', headcount: 2, salaryMinPaise: 2500000, shift: '9 AM - 6 PM', startDate: '2026-12-28' });
    const refused = await request(server()).post(`/consent/${linkToken}/journey/vacancies/confirm`)
      .send({ vacancies: [{ id: vacancyId, round: list.body.vacancies[0].round }] }).expect(403);
    expect(refused.body.code).toBe('JOURNEY_PROOF_REQUIRED');
    expect((await prisma.vacancy.findUniqueOrThrow({ where: { id: vacancyId } })).status).toBe('awaiting_confirmation');
  });

  it('a later session asks for the code the same way, and the code proves the number for that session', async () => {
    // The code that signed was sent less than 30 seconds ago: age it out of the per-phone gap.
    await prisma.publicOtpSend.deleteMany({ where: { phoneHash: publicOtpPhoneHash(ownerPhone) } });
    const sent = await request(server()).post(`/consent/${linkToken}/journey/send-otp`).send({}).expect(201);
    const code = (otp.getProvider() as MockOtpProvider).getCode(sent.body.requestId);
    await request(server()).post(`/consent/${linkToken}/journey/proof`).send({ otpRequestId: sent.body.requestId, code: '000000' }).expect(400);
    const proved = await request(server()).post(`/consent/${linkToken}/journey/proof`).send({ otpRequestId: sent.body.requestId, code }).expect(201);
    expect(proved.body.journeyProof).toEqual(expect.any(String));
    // A code is single use.
    await request(server()).post(`/consent/${linkToken}/journey/proof`).send({ otpRequestId: sent.body.requestId, code }).expect(400);
    proof = proved.body.journeyProof;
  });

  it('confirms the vacancy on the page exactly as the vacancy link does, and a vacancy of another business cannot be', async () => {
    const list = await request(server()).get(`/consent/${linkToken}/journey/vacancies`).expect(200);
    const other = await prisma.business.create({ data: { code: `BZ-J2-${suffix}`, name: 'Other', phone: `+9196${phoneDigits}`, phoneVerified: true, ownerName: 'X', contactRole: 'owner', leadCreatedByStaffId: callAgentId, leadChannel: 'phone_call', verificationStatus: 'lead' } });
    const foreign = await prisma.vacancy.create({ data: { code: `VC-J2-${suffix}`, businessId: other.id, capturedByStaffId: callAgentId, tradeSkill: 'Cook', headcount: 1, salaryMinPaise: 2500000, salaryMaxPaise: 2500000, salaryPeriod: 'monthly', shift: 'day', startDate: new Date('2026-12-28T00:00:00.000Z'), status: 'awaiting_confirmation' } });
    await request(server()).post(`/consent/${linkToken}/journey/vacancies/confirm`).set(JOURNEY_PROOF_HEADER, proof)
      .send({ vacancies: [{ id: foreign.id, round: 'first' }] }).expect(400);
    // An edit since he saw it is refused for that vacancy.
    const stale = await request(server()).post(`/consent/${linkToken}/journey/vacancies/confirm`).set(JOURNEY_PROOF_HEADER, proof)
      .send({ vacancies: [{ id: vacancyId, round: 'not-the-round' }] }).expect(201);
    expect(stale.body).toMatchObject({ confirmed: 0 });
    const done = await request(server()).post(`/consent/${linkToken}/journey/vacancies/confirm`).set(JOURNEY_PROOF_HEADER, proof)
      .send({ vacancies: [{ id: vacancyId, round: list.body.vacancies[0].round }] }).expect(201);
    expect(done.body).toMatchObject({ confirmed: 1 });
    const vacancy = await prisma.vacancy.findUniqueOrThrow({ where: { id: vacancyId } });
    expect(['open', 'pending_tl_check']).toContain(vacancy.status);
    expect(vacancy).toMatchObject({ confirmationMethod: 'sms_link', confirmedPhoneLast4: ownerPhone.slice(-4) });
    expect(vacancy.confirmedAt).not.toBeNull();
    expect(await prisma.auditLog.count({ where: { entityCode: `VC-J-${suffix}`, action: 'vacancy.confirmed' } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { entityCode: `VC-J-${suffix}`, action: 'vacancy.confirmed_on_business_journey' } })).toBe(1);
    await prisma.vacancy.deleteMany({ where: { id: foreign.id } });
    await prisma.business.deleteMany({ where: { id: other.id } });
    const page = await request(server()).get(`/consent/${linkToken}/journey`).expect(200);
    // The step stays counted once done: still "of 4".
    expect(page.body).toMatchObject({ current: 'pay', index: 4, total: 4 });
  });

  it('shows the ₹499 inline (amount, pay link and QR) from the same payment request, and the agent sees "Pay"', async () => {
    const view = await request(server()).get(`/businesses/${businessId}/journey`).set(auth(callToken)).expect(200);
    expect(view.body).toMatchObject({ current: 'pay', ownerIsOn: 'Owner is on: Pay ₹499', hidesFirstHireLink: true });
    // Owner, 19 Dec 2026: the agent sets the plan; never set = the default ₹499. The link pays at once, no choice.
    const pay = await request(server()).post(`/consent/${linkToken}/journey/payment`).expect(201);
    expect(pay.body).toMatchObject({ paid: false, choice: { plan: 'starter', chosen: false, locked: false, percent: expect.any(Number) } });
    // The old choose route stays for pages still open: the plan already set is answered, any other is refused.
    await request(server()).post(`/consent/${linkToken}/journey/first-hire-plan`).send({ plan: 'half' }).expect(400);
    await request(server()).post(`/consent/${linkToken}/journey/first-hire-plan`).send({ plan: 'guarantee' }).expect(409);
    const same = await request(server()).post(`/consent/${linkToken}/journey/first-hire-plan`).send({ plan: 'starter' }).expect(201);
    expect(same.body.upiUri).toMatch(/^upi:\/\/pay\?/);
    expect((await prisma.business.findUniqueOrThrow({ where: { id: businessId } })).firstHirePlan).not.toBe('guarantee');
    expect(await prisma.auditLog.count({ where: { action: 'business.first_hire_plan_chosen', entityCode: (await prisma.business.findUniqueOrThrow({ where: { id: businessId } })).code } })).toBe(0);
    // The same amount an agent's ₹499 request carries: the ₹499 plus GST at the agreement's rate (0 until registered).
    const agreement = await prisma.businessAgreement.findFirstOrThrow({ where: { businessId }, orderBy: { signedAt: 'desc' } });
    expect(pay.body.amountPaise).toBe(firstHireRequestAmount(49900, agreement.gstPercent).amountPaise);
    expect(pay.body.upiUri).toMatch(/^upi:\/\/pay\?/);
    expect(pay.body.qrSvg).toContain('<svg');
    // The same row is reused: one pending ₹499 request.
    await request(server()).post(`/consent/${linkToken}/journey/payment`).expect(201);
    expect(await prisma.payment.count({ where: { businessId, status: 'pending' } })).toBe(1);
  });

  it('resend after the link ran out opens at the same step; nothing done is asked again', async () => {
    await ageLinks();
    const { token, res } = await withIssuedLinkToken(app, () => request(server()).post(`/businesses/${businessId}/journey/resend`).set(auth(callToken)).send({}).expect(201));
    expect(res.body).toMatchObject({ step: 'pay', stepLabel: 'Pay ₹499' });
    expect(JSON.stringify(res.body)).not.toContain(token);
    const page = await request(server()).get(`/consent/${token}/journey`).expect(200);
    expect(page.body).toMatchObject({ current: 'pay', index: 4, total: 4 });
    // Expired link: nothing opens.
    await prisma.publicLink.updateMany({ where: { purpose: 'business_agreement', subjectId: businessId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await request(server()).get(`/consent/${token}/journey`).expect(400);
    const view = await request(server()).get(`/businesses/${businessId}/journey`).set(auth(callToken)).expect(200);
    expect(view.body.linkState).toBe('expired');
  });

  it('when the ₹499 reaches the bank the journey is done for good; a vacancy added later keeps its own link', async () => {
    await prisma.business.update({ where: { id: businessId }, data: { firstHirePaidAt: new Date() } });
    await ageLinks();
    const { token } = await withIssuedLinkToken(app, () => app.get(ConsentLinkService).createAgreementLink(businessId, callAgentId, undefined, { sms: false }).then((r) => r as never));
    const done = await request(server()).get(`/consent/${token}/journey`).expect(200);
    expect(done.body).toMatchObject({ current: 'done', index: 4, total: 4 });
    expect((await prisma.business.findUniqueOrThrow({ where: { id: businessId } })).journeyDoneAt).not.toBeNull();
    const later = await prisma.vacancy.create({ data: { code: `VC-J3-${suffix}`, businessId, capturedByStaffId: callAgentId, tradeSkill: 'Cook', headcount: 1, salaryMinPaise: 2500000, salaryMaxPaise: 2500000, salaryPeriod: 'monthly', shift: 'day', startDate: new Date('2026-12-30T00:00:00.000Z'), status: 'awaiting_confirmation' } });
    const view = await request(server()).get(`/businesses/${businessId}/journey`).set(auth(callToken)).expect(200);
    expect(view.body).toMatchObject({ active: false, done: true, canResend: false, coveredVacancyIds: [], hidesFirstHireLink: false });
    const page = await request(server()).get(`/consent/${token}/journey`).expect(200);
    expect(page.body.current).toBe('done');
    await request(server()).post(`/businesses/${businessId}/journey/resend`).set(auth(callToken)).send({}).expect(409);
    await prisma.vacancy.deleteMany({ where: { id: later.id } });
  });
});
