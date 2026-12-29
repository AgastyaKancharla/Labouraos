import { MAX_BROWSERS_PER_LINK } from '../../common/number-proof/page-pass.service';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PublicLinkStoreService } from '../../common/public-link-store.service';
import { MessagingService } from '../message/messaging.service';
import { NumberProofService, PagePassService } from '../../common/number-proof';
import { withIssuedLinkToken } from '../../test-support/issued-link-token';
import { jobSeekerTermsHash } from '../../test-support/terms-hash';
import { seedOwnerPhotos } from '../../test-support/owner-photos';
import { JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from './consent.constants';
import { AGREEMENT_DOCUMENT_STORAGE, MemoryAgreementDocumentStorage } from './agreement-document.storage';

/**
 * NO_CODE_PROOF (owner decision, 13 Dec 2026), PR B1: the link pages (registration, agreement, partner terms) use the
 * page gate instead of the code, save the proof with every tick, name the signing honestly, and the codes that never
 * switch (payout details, the other-payer page, the partner's payout step) still ask for one with the setting on.
 * The page gate and the proof lookup are builder A's real services (nothing stubbed): a person's "Hi" is an inbound
 * WhatsApp message stored the way the inbox stores it, a recorded call is an answered CallRecord of the agent.
 */
describe('NO_CODE_PROOF=on: link pages use the page gate, not the code (B1)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admit: jest.SpyInstance;
  let proofs: NumberProofService;
  let sendPrefer: jest.SpyInstance;
  let agentToken = '';
  const hiPhones: string[] = [];
  let hiCount = 0;
  const savedEnv = { on: process.env.NO_CODE_PROOF, gates: process.env.NO_CODE_GATES };
  const suffix = Date.now().toString().slice(-7);
  const ids = { staff: '', seekers: [] as string[], business: '', referral: '', extraBusinesses: [] as string[] };
  const WHATSAPP = `+9195${suffix}1`.slice(0, 13);
  const server = () => app.getHttpServer();
  const auth = () => ({ Authorization: `Bearer ${agentToken}` });
  const savedWhatsappNumber = process.env.WHATSAPP_DISPLAY_NUMBER;

  /** The person's "Hi": an inbound WhatsApp message from this number, stored the way the inbox stores it. Returns its message id. */
  async function sayHi(phone: string, agoMs = 60_000): Promise<string> {
    const conversation = await prisma.whatsAppConversation.upsert({ where: { phone }, update: {}, create: { phone, status: 'open' } });
    hiPhones.push(phone);
    hiCount += 1;
    const id = `wamid.nc.${suffix}.${hiCount}`;
    await prisma.whatsAppMessage.create({
      data: { conversationId: conversation.id, direction: 'in', kind: 'text', body: 'Hi', providerMessageId: id, status: 'received', createdAt: new Date(Date.now() - agoMs) },
    });
    return id;
  }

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
    admit = jest.spyOn(app.get(PagePassService), 'admitWithProof');
    proofs = app.get(NumberProofService);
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
    admit.mockClear();
    sendPrefer.mockClear();
    if (savedWhatsappNumber === undefined) delete process.env.WHATSAPP_DISPLAY_NUMBER; else process.env.WHATSAPP_DISPLAY_NUMBER = savedWhatsappNumber;
  });

  afterAll(async () => {
    if (savedEnv.on === undefined) delete process.env.NO_CODE_PROOF; else process.env.NO_CODE_PROOF = savedEnv.on;
    if (savedEnv.gates === undefined) delete process.env.NO_CODE_GATES; else process.env.NO_CODE_GATES = savedEnv.gates;
    try {
      const subjects = [...ids.seekers, ids.business, ids.referral, ...ids.extraBusinesses];
      const linkRows = await prisma.publicLink.findMany({ where: { subjectId: { in: subjects } }, select: { id: true } });
      await prisma.publicLinkPass.deleteMany({ where: { linkId: { in: linkRows.map((l) => l.id) } } }).catch(() => undefined);
      await prisma.phoneProof.deleteMany({ where: { subjectId: { in: subjects } } }).catch(() => undefined);
      const conversations = await prisma.whatsAppConversation.findMany({ where: { phone: { in: hiPhones } }, select: { id: true } });
      await prisma.whatsAppConversation.deleteMany({ where: { id: { in: conversations.map((c) => c.id) } } }).catch(() => undefined);
      await prisma.callRecord.deleteMany({ where: { staffId: ids.staff } }).catch(() => undefined);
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
      const wamid = await sayHi(seeker.phone);
      const status = await request(server()).get(`/registration/${token}/status`).expect(200);
      expect(status.body.pageGate).toMatchObject({ state: 'open', pass: expect.stringMatching(/^[0-9a-f]{64}$/) });
      expect(admit).toHaveBeenCalledWith(expect.objectContaining({ gate: 'link_page', subjectType: 'job_seeker', subjectId: seeker.id }));
      const pass = status.body.pageGate.pass as string;
      // The same browser comes back with its pass: still open, and no second pass is handed out.
      const again = await request(server()).get(`/consent/${token}`).set('Accept', 'application/json').set('x-page-pass', pass).expect(200);
      expect(again.body).toMatchObject({ subjectType: 'job_seeker', otpRequired: false, pageGate: { state: 'open' } });
      expect(again.body.pageGate.pass).toBeUndefined();

      const submit = await request(server()).post('/consent/submit').set('User-Agent', 'TestPhone/1.0').set('x-page-pass', pass).send({
        token, purposes: [...JOB_SEEKER_REQUIRED_CONSENT_PURPOSES], language: 'en', textHash: await jobSeekerTermsHash(app, 'en'),
      });
      expect(submit.status).toBe(201);
      const consents = await prisma.consent.findMany({ where: { subjectId: seeker.id } });
      expect(consents.length).toBe(JOB_SEEKER_REQUIRED_CONSENT_PURPOSES.length);
      for (const c of consents) {
        expect(c).toMatchObject({ otpRequestId: null, proofMethod: 'whatsapp_inbound', proofRef: wamid, proofPhoneLast4: seeker.phone.slice(-4), proofDevice: 'TestPhone/1.0' });
        expect(c.proofLinkId).toBeTruthy();
        expect(c.proofIpHash).toMatch(/^[0-9a-f]{64}$/);
      }
      const acceptance = await prisma.legalAcceptance.findFirst({ where: { subjectId: seeker.id, documentKey: 'job_seeker_terms' } });
      expect(acceptance).toMatchObject({ otpRequestId: null, proofMethod: 'whatsapp_inbound', proofRef: wamid, proofPhoneLast4: seeker.phone.slice(-4), version: expect.any(String), textHash: expect.stringMatching(/^[0-9a-f]{64}$/) });
      expect(acceptance?.proofLinkId).toBeTruthy();
      expect(acceptance?.acceptedAt).toBeInstanceOf(Date);
    });

    it('with no proof on file the page is closed: only the masked number and what to do, and a tick is refused (403, nothing saved)', async () => {
      const seeker = await lead(4);
      const { token } = await withIssuedLinkToken(app, () => request(server()).post('/consent/links').set(auth()).send({ jobSeekerId: seeker.id }).expect(201));
      process.env.WHATSAPP_DISPLAY_NUMBER = '9876543210';
      const status = await request(server()).get(`/registration/${token}/status`).expect(200);
      expect(status.body.pageGate).toEqual({ state: 'send_hi', whatsappNumber: '919876543210' });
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

    it('a browser past the limit (MAX_BROWSERS_PER_LINK) is refused with its own state', async () => {
      const seeker = await lead(5);
      const { token } = await withIssuedLinkToken(app, () => request(server()).post('/consent/links').set(auth()).send({ jobSeekerId: seeker.id }).expect(201));
      await sayHi(seeker.phone);
      const passes: string[] = [];
      for (let browser = 0; browser < MAX_BROWSERS_PER_LINK; browser += 1) {
        const open = await request(server()).get(`/registration/${token}/status`).expect(200);
        expect(open.body.pageGate.state).toBe('open');
        passes.push(open.body.pageGate.pass as string);
      }
      const third = await request(server()).get(`/registration/${token}/status`).expect(200);
      expect(third.body.pageGate).toEqual({ state: 'too_many_browsers' });
      // A browser that sends its own pass back is the same browser: a refresh (status, details, a step) never takes a new
      // place, hands out no new pass, and still opens when both places are taken. A forged pass is a third browser.
      const linkRow = await prisma.publicLink.findFirstOrThrow({ where: { subjectId: seeker.id } });
      for (const pass of [passes[0], passes[1], passes[0], passes[1]]) {
        const refresh = await request(server()).get(`/registration/${token}/status`).set('x-page-pass', pass).expect(200);
        expect(refresh.body.pageGate).toEqual({ state: 'open' });
        const details = await request(server()).get(`/consent/${token}`).set('Accept', 'application/json').set('x-page-pass', pass).expect(200);
        expect(details.body.pageGate).toEqual({ state: 'open' });
      }
      const forged = await request(server()).get(`/registration/${token}/status`).set('x-page-pass', 'forged').expect(200);
      expect(forged.body.pageGate).toEqual({ state: 'too_many_browsers' });
      expect(await prisma.publicLinkPass.count({ where: { linkId: linkRow.id } })).toBe(MAX_BROWSERS_PER_LINK);
      const step = await request(server()).get(`/registration/${token}/terms`).query({ requestId: 'page-pass' }).expect(403);
      expect(step.body).toMatchObject({ code: 'NUMBER_NOT_PROVED', pageGate: { state: 'too_many_browsers' } });
    });

    it('a "Hi" that is too old proves nothing: the page stays closed and no tick is saved', async () => {
      const seeker = await lead(6);
      const { token } = await withIssuedLinkToken(app, () => request(server()).post('/consent/links').set(auth()).send({ jobSeekerId: seeker.id }).expect(201));
      await sayHi(seeker.phone, 25 * 3_600_000);
      const submit = await request(server()).post('/consent/submit').send({
        token, purposes: [...JOB_SEEKER_REQUIRED_CONSENT_PURPOSES], language: 'en', textHash: await jobSeekerTermsHash(app, 'en'),
      });
      expect(submit.status).toBe(403);
      expect(await prisma.consent.count({ where: { subjectId: seeker.id } })).toBe(0);
    });
  });

  describe('a link sent to a separate WhatsApp number', () => {
    it('a "Hi" from the main phone does not open it; a "Hi" from the WhatsApp number does', async () => {
      const wa = `+9196${suffix}8`.slice(0, 13);
      const seeker = await lead(8, { whatsappPhone: wa });
      const { token } = await withIssuedLinkToken(app, () => request(server()).post('/consent/links').set(auth()).send({ jobSeekerId: seeker.id }).expect(201));
      await sayHi(seeker.phone);
      const closed = await request(server()).get(`/registration/${token}/status`).expect(200);
      expect(closed.body.pageGate.state).toBe('send_hi');
      const wamid = await sayHi(wa);
      const open = await request(server()).get(`/registration/${token}/status`).expect(200);
      expect(open.body.pageGate.state).toBe('open');
      const submit = await request(server()).post('/consent/submit').set('x-page-pass', open.body.pageGate.pass).send({
        token, purposes: [...JOB_SEEKER_REQUIRED_CONSENT_PURPOSES], language: 'en', textHash: await jobSeekerTermsHash(app, 'en'),
      });
      expect(submit.status).toBe(201);
      const consent = await prisma.consent.findFirstOrThrow({ where: { subjectId: seeker.id } });
      expect(consent).toMatchObject({ proofMethod: 'whatsapp_inbound', proofRef: wamid, proofPhoneLast4: wa.slice(-4) });
    });

    it('a recorded call on the main phone, linked to this person, also opens it and is saved as a recorded call', async () => {
      const wa = `+9196${suffix}9`.slice(0, 13);
      const seeker = await lead(9, { whatsappPhone: wa });
      const { token } = await withIssuedLinkToken(app, () => request(server()).post('/consent/links').set(auth()).send({ jobSeekerId: seeker.id }).expect(201));
      const callCode = `NC-CALL-${suffix}`;
      const call = await prisma.callRecord.create({
        data: {
          code: callCode, provider: 'mock', providerCallId: callCode, direction: 'outbound', staffId: ids.staff, providerStatus: 'completed',
          answered: true, answeredAt: new Date(Date.now() - 60_000), customerPhoneHash: proofs.hashPhone(seeker.phone),
        },
      });
      const checked = await proofs.checkCall(ids.staff, seeker.phone);
      expect(checked.proved).toBe(true);
      if (!checked.proved) return;
      await proofs.linkRow(checked.proof, { subjectType: 'job_seeker', subjectId: seeker.id });
      const open = await request(server()).get(`/registration/${token}/status`).expect(200);
      expect(open.body.pageGate.state).toBe('open');
      const submit = await request(server()).post('/consent/submit').set('x-page-pass', open.body.pageGate.pass).send({
        token, purposes: [...JOB_SEEKER_REQUIRED_CONSENT_PURPOSES], language: 'en', textHash: await jobSeekerTermsHash(app, 'en'),
      });
      expect(submit.status).toBe(201);
      const consent = await prisma.consent.findFirstOrThrow({ where: { subjectId: seeker.id } });
      expect(consent).toMatchObject({ proofMethod: 'recorded_call', proofRef: call.id, proofPhoneLast4: seeker.phone.slice(-4) });
    });
  });

  describe('the business agreement', () => {
    it('signs with no code: honest audit name, no OTP line in the signed copy, proof saved, receipt held until Meta approves its template', async () => {
      const business = await prisma.business.findUniqueOrThrow({ where: { id: ids.business } });
      const wamid = await sayHi(business.phone);
      const { token } = await withIssuedLinkToken(app, () => request(server()).post(`/businesses/${ids.business}/agreement-links`).set(auth()).send({ language: 'en' }).expect(201));
      const sign = await request(server()).post('/consent/submit').set('User-Agent', 'OwnerPhone/2.0').send({
        token, signedName: 'NC Owner', purposes: ['agreement_terms', 'agreement_authority', 'call_recording'],
      });
      expect(sign.status).toBe(201);
      expect(admit).toHaveBeenCalledWith(expect.objectContaining({ gate: 'agreement', subjectType: 'business', subjectId: ids.business }));
      const agreement = await prisma.businessAgreement.findFirstOrThrow({ where: { businessId: ids.business } });
      expect(agreement).toMatchObject({ otpRequestId: null, proofMethod: 'whatsapp_inbound', proofRef: wamid, proofPhoneLast4: business.phone.slice(-4), proofDevice: 'OwnerPhone/2.0' });
      expect(agreement.proofLinkId).toBeTruthy();
      const copy = String((await app.get(AGREEMENT_DOCUMENT_STORAGE as never as new () => MemoryAgreementDocumentStorage).get(agreement.documentStoragePath)) ?? '');
      const record = copy.slice(copy.indexOf('lb-legal__record'));
      expect(record).toContain('How the number was proved');
      expect(record).toContain('Number proved: they messaged us on WhatsApp');
      expect(record).not.toMatch(/OTP|Verified mobile/);
      const audit = await prisma.auditLog.findMany({ where: { entityType: 'business_agreement', entityCode: agreement.id } });
      expect(audit.map((a) => a.action)).toEqual(['business_agreement.signed_by_owner_on_link']);
      expect(JSON.stringify(audit[0])).not.toMatch(/otpRequestId|OTP/);
      expect(JSON.stringify(audit[0].after)).toContain('"receipt":"not_sent"');
      const acceptance = await prisma.legalAcceptance.findFirstOrThrow({ where: { subjectId: ids.business, documentKey: 'business_agreement' } });
      expect(acceptance).toMatchObject({ otpRequestId: null, proofMethod: 'whatsapp_inbound' });
      // No open chat with him and the template is not approved yet: nothing goes out.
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
      const referral = await prisma.referral.findUniqueOrThrow({ where: { id: ids.referral } });
      const { token } = await withIssuedLinkToken(app, () => request(server()).post(`/referrals/${ids.referral}/terms-links`).set(auth()).send({ language: 'en' }).expect(201));
      // Not sent "Hi" yet: the status answer is the closed shape the partner page expects (a code-style answer with the masked
      // number, otpRequired true, never the open shape: no steps, nothing personal), plus the gate's state.
      process.env.WHATSAPP_DISPLAY_NUMBER = '9876543210';
      const closed = await request(server()).get(`/referral-registration/${token}/status`).expect(200);
      expect(closed.body).toMatchObject({ valid: true, otpRequired: true, maskedPhone: `******${referral.phone.slice(-4)}`, pageGate: { state: 'send_hi', whatsappNumber: '919876543210' } });
      expect(closed.body.steps).toBeUndefined();
      expect(closed.body.partnerName).toBeUndefined();
      expect(JSON.stringify(closed.body)).not.toContain(referral.phone);
      await sayHi(referral.phone);
      const status = await request(server()).get(`/referral-registration/${token}/status`).expect(200);
      expect(status.body).toMatchObject({ otpRequired: false, pageGate: { state: 'open' } });
      expect(admit).toHaveBeenCalledWith(expect.objectContaining({ gate: 'partner', subjectType: 'referral', subjectId: ids.referral }));
      const sign = await request(server()).post('/consent/submit').send({ token, purposes: ['agreement_terms', 'call_recording', 'aadhaar_verification'] });
      expect(sign.status).toBe(201);
      const consent = await prisma.consent.findFirstOrThrow({ where: { subjectId: ids.referral, purpose: 'agreement_terms' } });
      expect(consent).toMatchObject({ otpRequestId: null, proofMethod: 'whatsapp_inbound', proofPhoneLast4: referral.phone.slice(-4) });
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
    admit = jest.spyOn(app.get(PagePassService), 'admitWithProof');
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
