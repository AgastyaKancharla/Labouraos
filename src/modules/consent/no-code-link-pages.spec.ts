import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PublicLinkStoreService } from '../../common/public-link-store.service';
import { MessagingService } from '../message/messaging.service';
import { NumberProofService, PagePassService, type PagePassState } from '../../common/number-proof';
import { withIssuedLinkToken } from '../../test-support/issued-link-token';
import { jobSeekerTermsHash } from '../../test-support/terms-hash';
import { seedOwnerPhotos } from '../../test-support/owner-photos';
import { JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from './consent.constants';
import { AGREEMENT_DOCUMENT_STORAGE, MemoryAgreementDocumentStorage } from './agreement-document.storage';

/**
 * NO_CODE_PROOF (owner decision, 13 Dec 2026), PR B1: the link pages (registration, agreement, partner terms) use the
 * page gate instead of the code, save the proof with every tick, name the signing honestly, and the codes that never
 * switch (payout details, the other-payer page, the partner's payout step) still ask for one with the setting on.
 * The page gate and the proof lookup are stubbed here: their own tests are builder A's.
 */
describe('NO_CODE_PROOF=on: link pages use the page gate, not the code (B1)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admit: jest.SpyInstance;
  let proofOnFile: jest.SpyInstance;
  let sendPrefer: jest.SpyInstance;
  let agentToken = '';
  let gateState: PagePassState = 'open';
  let gatePass: string | undefined;
  const savedEnv = { on: process.env.NO_CODE_PROOF, gates: process.env.NO_CODE_GATES };
  const suffix = Date.now().toString().slice(-7);
  const ids = { staff: '', seekers: [] as string[], business: '', referral: '', extraBusinesses: [] as string[] };
  const WHATSAPP = `+9195${suffix}1`.slice(0, 13);
  const server = () => app.getHttpServer();
  const auth = () => ({ Authorization: `Bearer ${agentToken}` });
  const PROOF = { id: 'proof-1', method: 'whatsapp_inbound' as const, label: 'x', proofRef: 'wamid.TEST123', provedAt: new Date(), phoneLast4: '5551' };

  async function lead(n: number, extra: { whatsappPhone?: string } = {}) {
    const seeker = await prisma.jobSeeker.create({
      data: {
        code: `JS-NC-${suffix}-${n}`, name: `NC Lead ${n}`, phone: `+9193${suffix}${n}`.slice(0, 13), status: 'lead', city: 'Bengaluru',
        minSalary: 1400000, maxSalary: 2400000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
        registeredByStaffId: ids.staff, whatsappPhone: extra.whatsappPhone ?? null,
      },
    });
    ids.seekers.push(seeker.id);
    return seeker;
  }

  beforeAll(async () => {
    process.env.NO_CODE_PROOF = 'on';
    delete process.env.NO_CODE_GATES;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AGREEMENT_DOCUMENT_STORAGE)
      .useValue(new MemoryAgreementDocumentStorage())
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    admit = jest.spyOn(app.get(PagePassService), 'admit').mockImplementation(async () => ({ state: gateState, ...(gatePass ? { pass: gatePass } : {}) }));
    proofOnFile = jest.spyOn(app.get(NumberProofService), 'proofOnFile').mockImplementation(async () => ({ proved: true, proof: PROOF }));
    sendPrefer = jest.spyOn(app.get(MessagingService), 'sendPreferWhatsApp');
    const staff = await prisma.staff.create({
      data: { code: `NCCA-${suffix}`, name: 'NC Agent', email: `nc_${suffix}@laboura.local`, passwordHash: 'hash', role: 'call_agent', city: 'Bengaluru' },
    });
    ids.staff = staff.id;
    agentToken = await app.get(JwtService).signAsync({ sub: staff.id, role: 'call_agent', email: staff.email, code: staff.code });
    const business = await prisma.business.create({
      data: {
        code: `BZ-NC-${suffix}`, name: `NC Shop ${suffix}`, phone: `+9192${suffix}1`.slice(0, 13), phoneVerified: true,
        ownerName: 'NC Owner', contactRole: 'owner', leadCreatedByStaffId: staff.id, leadChannel: 'phone_call', verificationStatus: 'lead',
      },
    });
    ids.business = business.id;
    await seedOwnerPhotos(prisma, business.id);
    const referral = await prisma.referral.create({
      data: { code: `RF-NC-${suffix}`, name: 'NC Partner', phone: `+9191${suffix}1`.slice(0, 13), phoneVerified: true, language: 'en', registeredByStaffId: staff.id },
    });
    ids.referral = referral.id;
  });

  beforeEach(() => {
    gateState = 'open';
    gatePass = undefined;
    admit.mockClear();
    proofOnFile.mockClear();
    sendPrefer.mockClear();
  });

  afterAll(async () => {
    if (savedEnv.on === undefined) delete process.env.NO_CODE_PROOF; else process.env.NO_CODE_PROOF = savedEnv.on;
    if (savedEnv.gates === undefined) delete process.env.NO_CODE_GATES; else process.env.NO_CODE_GATES = savedEnv.gates;
    try {
      const subjects = [...ids.seekers, ids.business, ids.referral];
      await prisma.consent.deleteMany({ where: { subjectId: { in: subjects } } }).catch(() => undefined);
      await prisma.legalAcceptance.deleteMany({ where: { subjectId: { in: subjects } } }).catch(() => undefined);
      await prisma.businessAgreement.deleteMany({ where: { businessId: ids.business } }).catch(() => undefined);
      await prisma.statusHistory.deleteMany({ where: { subjectId: { in: ids.seekers } } }).catch(() => undefined);
      await prisma.messageLog.deleteMany({ where: { subjectId: { in: subjects } } }).catch(() => undefined);
      await prisma.publicLink.deleteMany({ where: { subjectId: { in: subjects } } }).catch(() => undefined);
      await prisma.jobSeeker.deleteMany({ where: { id: { in: ids.seekers } } }).catch(() => undefined);
      await prisma.businessAgreement.deleteMany({ where: { businessId: { in: ids.extraBusinesses } } }).catch(() => undefined);
      await prisma.publicLink.deleteMany({ where: { subjectId: { in: ids.extraBusinesses } } }).catch(() => undefined);
      await prisma.messageLog.deleteMany({ where: { subjectId: { in: ids.extraBusinesses } } }).catch(() => undefined);
      await prisma.business.deleteMany({ where: { id: { in: [ids.business, ...ids.extraBusinesses] } } }).catch(() => undefined);
      await prisma.referral.deleteMany({ where: { id: ids.referral } }).catch(() => undefined);
      await prisma.auditLog.deleteMany({ where: { actorId: ids.staff } }).catch(() => undefined);
      await prisma.staff.deleteMany({ where: { id: ids.staff } }).catch(() => undefined);
    } finally {
      await app?.close();
    }
  });

  describe('where the link goes (owner NEW RULE)', () => {
    it('a job seeker with a WhatsApp number: the link row and the message go to it, and the agent sees only a masked warning', async () => {
      const seeker = await lead(1, { whatsappPhone: WHATSAPP });
      const { res, token } = await withIssuedLinkToken(app, () => request(server()).post('/consent/links').set(auth()).send({ jobSeekerId: seeker.id }).expect(201));
      expect(res.body.token).toBeUndefined();
      expect(res.body.linkGoesTo).toMatchObject({ separateNumber: true });
      expect(res.body.linkGoesTo.warning).toContain('XXXXXX');
      expect(JSON.stringify(res.body)).not.toContain(WHATSAPP);
      expect(JSON.stringify(res.body)).not.toContain(token);
      const row = await app.get(PublicLinkStoreService).findByToken(token);
      expect(row.phone).toBe(WHATSAPP);
      expect(sendPrefer).toHaveBeenCalledWith(expect.objectContaining({ template: 'consent_link', recipientPhone: WHATSAPP }));
    });

    it('with no WhatsApp number the link goes to the main phone and there is no warning', async () => {
      const seeker = await lead(2);
      const { res, token } = await withIssuedLinkToken(app, () => request(server()).post('/consent/links').set(auth()).send({ jobSeekerId: seeker.id }).expect(201));
      expect(res.body.linkGoesTo).toMatchObject({ separateNumber: false, warning: null });
      expect((await app.get(PublicLinkStoreService).findByToken(token)).phone).toBe(seeker.phone);
    });
  });

  describe('the job seeker page', () => {
    it('opens on the gate with no code, saves the proof on every tick, and never reads a code', async () => {
      const seeker = await lead(3);
      const { token } = await withIssuedLinkToken(app, () => request(server()).post('/consent/links').set(auth()).send({ jobSeekerId: seeker.id }).expect(201));
      gatePass = 'new-pass-1';
      const status = await request(server()).get(`/registration/${token}/status`).set('x-page-pass', 'old').expect(200);
      expect(status.body.pageGate).toEqual({ state: 'open', pass: 'new-pass-1' });
      expect(admit).toHaveBeenCalledWith(expect.objectContaining({ gate: 'link_page', subjectType: 'job_seeker', subjectId: seeker.id, pass: 'old' }));
      gatePass = undefined;
      const details = await request(server()).get(`/consent/${token}`).set('Accept', 'application/json').expect(200);
      expect(details.body).toMatchObject({ subjectType: 'job_seeker', otpRequired: false, pageGate: { state: 'open' } });

      const submit = await request(server()).post('/consent/submit').set('User-Agent', 'TestPhone/1.0').set('x-page-pass', 'p').send({
        token, purposes: [...JOB_SEEKER_REQUIRED_CONSENT_PURPOSES], language: 'en', textHash: await jobSeekerTermsHash(app, 'en'),
      });
      expect(submit.status).toBe(201);
      const consents = await prisma.consent.findMany({ where: { subjectId: seeker.id } });
      expect(consents.length).toBe(JOB_SEEKER_REQUIRED_CONSENT_PURPOSES.length);
      for (const c of consents) {
        expect(c).toMatchObject({ otpRequestId: null, proofMethod: 'whatsapp_inbound', proofRef: 'wamid.TEST123', proofPhoneLast4: '5551', proofDevice: 'TestPhone/1.0' });
        expect(c.proofLinkId).toBeTruthy();
        expect(c.proofIpHash).toMatch(/^[0-9a-f]{64}$/);
      }
      const acceptance = await prisma.legalAcceptance.findFirst({ where: { subjectId: seeker.id, documentKey: 'job_seeker_terms' } });
      expect(acceptance).toMatchObject({ otpRequestId: null, proofMethod: 'whatsapp_inbound', proofRef: 'wamid.TEST123', proofPhoneLast4: '5551', version: expect.any(String), textHash: expect.stringMatching(/^[0-9a-f]{64}$/) });
      expect(acceptance?.proofLinkId).toBeTruthy();
      expect(acceptance?.acceptedAt).toBeInstanceOf(Date);
    });

    it('with no proof on file the page is closed: only the masked number and what to do, and a tick is refused (403, nothing saved)', async () => {
      const seeker = await lead(4);
      const { token } = await withIssuedLinkToken(app, () => request(server()).post('/consent/links').set(auth()).send({ jobSeekerId: seeker.id }).expect(201));
      gateState = 'send_hi';
      const status = await request(server()).get(`/registration/${token}/status`).expect(200);
      expect(status.body.pageGate).toEqual({ state: 'send_hi' });
      const details = await request(server()).get(`/consent/${token}`).set('Accept', 'application/json').expect(200);
      expect(details.body).toMatchObject({ pageClosed: true, otpRequired: false, pageGate: { state: 'send_hi' } });
      expect(JSON.stringify(details.body)).not.toContain(seeker.phone);
      expect(details.body.candidateName).toBeUndefined();
      const step = await request(server()).post(`/registration/${token}/selfie`).field('requestId', 'page-pass').field('captureSource', 'live_camera').expect(403);
      expect(step.body.code).toBe('NUMBER_NOT_PROVED');
      const submit = await request(server()).post('/consent/submit').send({
        token, requestId: 'page-pass', purposes: [...JOB_SEEKER_REQUIRED_CONSENT_PURPOSES], language: 'en', textHash: await jobSeekerTermsHash(app, 'en'),
      });
      expect(submit.status).toBe(403);
      expect(submit.body.code).toBe('NUMBER_NOT_PROVED');
      expect(await prisma.consent.count({ where: { subjectId: seeker.id } })).toBe(0);
    });

    it('a third browser is refused with its own state', async () => {
      const seeker = await lead(5);
      const { token } = await withIssuedLinkToken(app, () => request(server()).post('/consent/links').set(auth()).send({ jobSeekerId: seeker.id }).expect(201));
      gateState = 'too_many_browsers';
      const step = await request(server()).get(`/registration/${token}/terms`).query({ requestId: 'page-pass' }).expect(403);
      expect(step.body).toMatchObject({ code: 'NUMBER_NOT_PROVED', pageGate: { state: 'too_many_browsers' } });
    });

    it('the proof must be on file, not just an open page: no proof, no tick', async () => {
      const seeker = await lead(6);
      const { token } = await withIssuedLinkToken(app, () => request(server()).post('/consent/links').set(auth()).send({ jobSeekerId: seeker.id }).expect(201));
      proofOnFile.mockResolvedValueOnce({ proved: false, reason: 'none' });
      const submit = await request(server()).post('/consent/submit').send({
        token, purposes: [...JOB_SEEKER_REQUIRED_CONSENT_PURPOSES], language: 'en', textHash: await jobSeekerTermsHash(app, 'en'),
      });
      expect(submit.status).toBe(403);
      expect(await prisma.consent.count({ where: { subjectId: seeker.id } })).toBe(0);
    });
  });

  describe('the business agreement', () => {
    it('signs with no code: honest audit name, no OTP line in the signed copy, proof saved, receipt text pending a template', async () => {
      const { token } = await withIssuedLinkToken(app, () => request(server()).post(`/businesses/${ids.business}/agreement-links`).set(auth()).send({ language: 'en' }).expect(201));
      const sign = await request(server()).post('/consent/submit').set('User-Agent', 'OwnerPhone/2.0').send({
        token, signedName: 'NC Owner', purposes: ['agreement_terms', 'agreement_authority', 'call_recording'],
      });
      expect(sign.status).toBe(201);
      expect(admit).toHaveBeenCalledWith(expect.objectContaining({ gate: 'agreement', subjectType: 'business', subjectId: ids.business }));
      const agreement = await prisma.businessAgreement.findFirstOrThrow({ where: { businessId: ids.business } });
      expect(agreement).toMatchObject({ otpRequestId: null, proofMethod: 'whatsapp_inbound', proofRef: 'wamid.TEST123', proofPhoneLast4: '5551', proofDevice: 'OwnerPhone/2.0' });
      expect(agreement.proofLinkId).toBeTruthy();
      const copy = String((await app.get(AGREEMENT_DOCUMENT_STORAGE as never as new () => MemoryAgreementDocumentStorage).get(agreement.documentStoragePath)) ?? '');
      const record = copy.slice(copy.indexOf('lb-legal__record'));
      expect(record).toContain('How the number was proved');
      expect(record).toContain('Number proved: they messaged us on WhatsApp');
      expect(record).not.toMatch(/OTP|Verified mobile/);
      const audit = await prisma.auditLog.findMany({ where: { entityType: 'business_agreement', entityCode: agreement.id } });
      expect(audit.map((a) => a.action)).toEqual(['business_agreement.signed_by_owner_on_link']);
      expect(JSON.stringify(audit[0])).not.toMatch(/otpRequestId|OTP/);
      expect(JSON.stringify(audit[0].after)).toContain('pending_template');
      const acceptance = await prisma.legalAcceptance.findFirstOrThrow({ where: { subjectId: ids.business, documentKey: 'business_agreement' } });
      expect(acceptance).toMatchObject({ otpRequestId: null, proofMethod: 'whatsapp_inbound' });
      // No approved template fits the receipt: nothing is invented or sent (reported as a TODO).
      expect(sendPrefer).not.toHaveBeenCalledWith(expect.objectContaining({ subjectId: ids.business, contactAttempt: false, template: expect.stringMatching(/receipt/) }));
    });

    it('a closed page does not show the business and does not sign', async () => {
      const other = await prisma.business.create({
        data: {
          code: `BZ-NC2-${suffix}`, name: `NC Shop Two ${suffix}`, phone: `+9192${suffix}2`.slice(0, 13), phoneVerified: true,
          ownerName: 'NC Owner Two', contactRole: 'owner', leadCreatedByStaffId: ids.staff, leadChannel: 'phone_call', verificationStatus: 'lead',
        },
      });
      ids.extraBusinesses.push(other.id);
      await seedOwnerPhotos(prisma, other.id);
      const { token } = await withIssuedLinkToken(app, () => request(server()).post(`/businesses/${other.id}/agreement-links`).set(auth()).send({ language: 'en' }).expect(201));
      gateState = 'send_hi';
      const details = await request(server()).get(`/consent/${token}`).set('Accept', 'application/json').expect(200);
      expect(details.body).toMatchObject({ pageClosed: true, subjectType: 'business' });
      expect(details.body.businessName).toBeUndefined();
      const before = await prisma.businessAgreement.count({ where: { businessId: other.id } });
      const sign = await request(server()).post('/consent/submit').send({ token, signedName: 'NC Owner', purposes: ['agreement_terms', 'agreement_authority', 'call_recording'] });
      expect(sign.status).toBe(403);
      expect(await prisma.businessAgreement.count({ where: { businessId: other.id } })).toBe(before);
    });
  });

  describe('the partner terms link', () => {
    it('opens and signs on the gate; the payout step still needs a real code', async () => {
      const { token } = await withIssuedLinkToken(app, () => request(server()).post(`/referrals/${ids.referral}/terms-links`).set(auth()).send({ language: 'en' }).expect(201));
      const status = await request(server()).get(`/referral-registration/${token}/status`).expect(200);
      expect(status.body).toMatchObject({ otpRequired: false, pageGate: { state: 'open' } });
      expect(admit).toHaveBeenCalledWith(expect.objectContaining({ gate: 'partner', subjectType: 'referral', subjectId: ids.referral }));
      const sign = await request(server()).post('/consent/submit').send({ token, purposes: ['agreement_terms', 'call_recording', 'aadhaar_verification'] });
      expect(sign.status).toBe(201);
      const consent = await prisma.consent.findFirstOrThrow({ where: { subjectId: ids.referral, purpose: 'agreement_terms' } });
      expect(consent).toMatchObject({ otpRequestId: null, proofMethod: 'whatsapp_inbound' });
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'referral_terms_signed', entityCode: `RF-NC-${suffix}` } });
      expect(JSON.stringify(audit)).not.toMatch(/OTP|otpRequestId/);
      // Payout details keep their code (never switchable): no code, no payout details.
      await prisma.referralIdentityVerification.create({
        data: { referralId: ids.referral, method: 'aadhaar_qr', vendor: 'in_house', status: 'verified', nameMatches: true, isAdult: true, verifiedAt: new Date() },
      });
      const upi = await request(server()).post(`/referral-registration/${token}/upi`).send({ otpRequestId: 'page-pass', method: 'upi', upiId: 'nc@upi' });
      expect(upi.status).toBe(400);
      expect(upi.body.message).toBe('OTP to the registered mobile is required');
      expect(await prisma.payoutAccount.count({ where: { ownerType: 'referral', ownerId: ids.referral } })).toBe(0);
    });
  });

  describe('the codes that never switch', () => {
    it('payout details link and the other-payer page still want a code, and never ask the page gate', async () => {
      const seeker = await lead(7);
      const links = app.get(PublicLinkStoreService);
      const payout = await links.create({ purpose: 'payout_details', subjectType: 'referral', subjectId: ids.referral, phone: `+9191${suffix}1`.slice(0, 13), expiresAt: new Date(Date.now() + 3600_000), metadata: { ownerName: 'NC Partner' } });
      const submit = await request(server()).post('/payout-accounts/submit').send({ token: payout.token, otpRequestId: 'page-pass', otpCode: '', method: 'upi', upiId: 'nc@upi' });
      expect(submit.status).toBe(400);
      expect(String(submit.body.message)).toMatch(/OTP|code/i);
      expect(await prisma.payoutAccount.count({ where: { ownerType: 'referral', ownerId: ids.referral } })).toBe(0);
      const payer = await links.create({ purpose: 'payment_only', subjectType: 'job_seeker', subjectId: seeker.id, phone: `+9194${suffix}1`.slice(0, 13), expiresAt: new Date(Date.now() + 3600_000), metadata: {} });
      const page = await request(server()).get(`/registration/payment/${payer.token}`).query({ requestId: 'page-pass' }).set('Accept', 'application/json');
      expect(page.status).toBe(400);
      expect(page.body.message).toContain('OTP');
      expect(admit).not.toHaveBeenCalled();
      await prisma.publicLink.deleteMany({ where: { id: { in: [payout.id, payer.id] } } });
    });
  });
});

describe('NO_CODE_PROOF=off (default): link pages and links behave exactly as before (B1)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admit: jest.SpyInstance;
  let agentToken = '';
  const saved = process.env.NO_CODE_PROOF;
  const suffix = (Date.now() + 7).toString().slice(-7);
  const ids = { staff: '', seeker: '' };

  beforeAll(async () => {
    delete process.env.NO_CODE_PROOF;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    admit = jest.spyOn(app.get(PagePassService), 'admit');
    const staff = await prisma.staff.create({
      data: { code: `NCOFF-${suffix}`, name: 'NC Off Agent', email: `ncoff_${suffix}@laboura.local`, passwordHash: 'hash', role: 'call_agent', city: 'Bengaluru' },
    });
    ids.staff = staff.id;
    agentToken = await app.get(JwtService).signAsync({ sub: staff.id, role: 'call_agent', email: staff.email, code: staff.code });
    const seeker = await prisma.jobSeeker.create({
      data: {
        code: `JS-NCOFF-${suffix}`, name: 'NC Off Lead', phone: `+9193${suffix}1`.slice(0, 13), whatsappPhone: `+9195${suffix}1`.slice(0, 13), status: 'lead', city: 'Bengaluru',
        minSalary: 1400000, maxSalary: 2400000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', registeredByStaffId: staff.id,
      },
    });
    ids.seeker = seeker.id;
  });

  afterAll(async () => {
    if (saved === undefined) delete process.env.NO_CODE_PROOF; else process.env.NO_CODE_PROOF = saved;
    try {
      await prisma.messageLog.deleteMany({ where: { subjectId: ids.seeker } }).catch(() => undefined);
      await prisma.publicLink.deleteMany({ where: { subjectId: ids.seeker } }).catch(() => undefined);
      await prisma.jobSeeker.deleteMany({ where: { id: ids.seeker } }).catch(() => undefined);
      await prisma.auditLog.deleteMany({ where: { actorId: ids.staff } }).catch(() => undefined);
      await prisma.staff.deleteMany({ where: { id: ids.staff } }).catch(() => undefined);
    } finally {
      await app?.close();
    }
  });

  it('the link still goes to the main phone (never the WhatsApp number), the page still asks for its code, and the gate is never asked', async () => {
    const seeker = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: ids.seeker } });
    const { res, token } = await withIssuedLinkToken(app, () => request(app.getHttpServer()).post('/consent/links').set({ Authorization: `Bearer ${agentToken}` }).send({ jobSeekerId: seeker.id }).expect(201));
    expect(res.body.linkGoesTo).toBeUndefined();
    expect((await app.get(PublicLinkStoreService).findByToken(token)).phone).toBe(seeker.phone);
    const details = await request(app.getHttpServer()).get(`/consent/${token}`).set('Accept', 'application/json').expect(200);
    expect(details.body).toMatchObject({ subjectType: 'job_seeker', otpRequired: true });
    expect(details.body.pageGate).toBeUndefined();
    const status = await request(app.getHttpServer()).get(`/registration/${token}/status`).expect(200);
    expect(status.body.pageGate).toBeUndefined();
    const step = await request(app.getHttpServer()).get(`/registration/${token}/terms`).query({ requestId: 'page-pass' }).expect(400);
    expect(step.body.message).toContain('OTP');
    const submit = await request(app.getHttpServer()).post('/consent/submit').send({ token, purposes: [...JOB_SEEKER_REQUIRED_CONSENT_PURPOSES], language: 'en', textHash: await jobSeekerTermsHash(app, 'en') });
    expect(submit.status).toBe(400);
    expect(admit).not.toHaveBeenCalled();
    expect(await prisma.consent.count({ where: { subjectId: seeker.id } })).toBe(0);
  });
});
