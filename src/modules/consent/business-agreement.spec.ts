import { createHash, randomUUID } from 'crypto';
import { withIssuedLinkToken } from '../../test-support/issued-link-token';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OtpService } from '../../common/otp/otp.service';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';
import { PricingService } from '../pricing/pricing.service';
import { ConsentClock } from './consent-clock';
import {
  AGREEMENT_DOCUMENT_STORAGE,
  MemoryAgreementDocumentStorage,
} from './agreement-document.storage';
import { ConsentLinkService } from './consent-link.service';
import { MessagingService } from '../message/messaging.service';
import { seedOwnerPhotos } from '../../test-support/owner-photos';
import { RegistrationStepsPolicy } from '../registration-steps/registration-steps.policy';
import { registrationStepsStub } from '../../test-support/registration-steps';

class AgreementTestClock extends ConsentClock {
  current = new Date('2026-11-05T10:00:00.000Z');

  override now(): Date {
    return new Date(this.current.getTime());
  }

  advance(ms: number) {
    this.current = new Date(this.current.getTime() + ms);
  }
}

describe('Phase 13 Task 4 — business agreement owner OTP', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let otpService: OtpService;
  let pricingService: PricingService;
  let clock: AgreementTestClock;
  let storage: MemoryAgreementDocumentStorage;
  let messagingService: MessagingService;
  let messagingSend: jest.SpyInstance;
  let agentToken: string;
  let staffId: string;
  let businessId: string;
  let ownerPhone: string;
  const suffix = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();
  // Mobile numbers must be +91 and 10 digits (no hex letters from the UUID).
  const phoneDigits = `${String(Date.now()).slice(-4)}${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`;

  beforeAll(async () => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.in';
    clock = new AgreementTestClock();
    storage = new MemoryAgreementDocumentStorage();
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConsentClock)
      .useValue(clock)
      .overrideProvider(AGREEMENT_DOCUMENT_STORAGE)
      .useValue(storage)
      // Owner, 21 Dec 2026: the call centre's link needs no owner photos while the selfie/ID switch is OFF; this spec is about the photos, so the switch is ON.
      .overrideProvider(RegistrationStepsPolicy)
      .useValue(registrationStepsStub(true))
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    otpService = app.get(OtpService);
    pricingService = app.get(PricingService);
    messagingService = app.get(MessagingService);
    messagingSend = jest.spyOn(messagingService, 'send');

    const staff = await prisma.staff.create({
      data: {
        code: `CA-AG-${suffix}`,
        name: 'Agreement Link Agent',
        email: `agreement_agent_${suffix.toLowerCase()}@laboura.local`,
        passwordHash: await bcrypt.hash('Agreement-Test-Password-1', 4),
        role: 'call_agent',
        status: 'active',
        city: 'Bengaluru',
      },
    });
    staffId = staff.id;
    agentToken = jwt.sign({ sub: staff.id, role: staff.role, code: staff.code, email: staff.email });

    ownerPhone = `+9198${phoneDigits}`;
    const business = await prisma.business.create({
      data: {
        code: `BZ-AG-${suffix}`,
        name: `Agreement Business ${suffix}`,
        phone: ownerPhone,
        phoneVerified: true,
        ownerName: 'Owner Test',
        contactRole: 'manager',
        leadCreatedByStaffId: staff.id,
        leadChannel: 'phone_call',
        verificationStatus: 'lead',
      },
    });
    businessId = business.id;
  }, 120000);

  afterAll(async () => {
    if (prisma) {
      await prisma.auditLog.deleteMany({ where: { actorId: staffId } });
      await prisma.consent.deleteMany({ where: { subjectType: 'business', subjectId: businessId } });
      await prisma.businessAgreement.deleteMany({ where: { businessId } });
      await prisma.messageLog.deleteMany({ where: { subjectType: 'business', subjectId: businessId } });
      await prisma.business.deleteMany({ where: { id: businessId } });
      await prisma.staff.deleteMany({ where: { id: staffId } });
      await app.close();
    }
  });

  it('sends fixed PricingPolicy terms and creates one agreement plus both owner consents from OTP', async () => {
    const policyAtSend = await pricingService.current();
    const changedPolicy = {
      ...policyAtSend,
      noBypassMonths: policyAtSend.noBypassMonths + 1,
      noBypassPenaltyPercent: policyAtSend.noBypassPenaltyPercent + 1,
      placementFeePercent: policyAtSend.placementFeePercent + 1,
      gstPercent: policyAtSend.gstPercent + 1,
    };
    const currentSpy = jest.spyOn(pricingService, 'current').mockResolvedValue(policyAtSend);

    const { res: link, token: linkToken } = await withIssuedLinkToken(app, () => request(app.getHttpServer())
      .post(`/businesses/${businessId}/agreement-links`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ language: 'en' })
      .expect(201));
    expect(currentSpy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(link.body)).not.toContain(ownerPhone);
    const agreementMessage = await prisma.messageLog.findFirst({
      where: { subjectType: 'business', subjectId: businessId, template: 'agreement_link' },
    });
    expect(agreementMessage).not.toBeNull();
    expect(messagingSend).toHaveBeenCalledWith(expect.objectContaining({
      template: 'agreement_link',
      variables: { token: linkToken, link: `https://app.laboura.in/p/agreement/${linkToken}` },
    }));

    // A browser opening the old link goes to the new phone page (P04); the page reads the
    // frozen numbers as JSON.
    const redirect = await request(app.getHttpServer())
      .get(`/consent/${linkToken}`)
      .set('Accept', 'text/html')
      .expect(302);
    expect(redirect.headers.location).toBe(`https://app.laboura.in/p/agreement/${linkToken}`);
    const page = await request(app.getHttpServer())
      .get(`/consent/${linkToken}`)
      .set('Accept', 'application/json')
      .expect(200);
    expect(page.body.agreementTermsHtml).toContain(`${policyAtSend.placementFeePercent}%`);
    expect(page.body.agreementTermsHtml).toContain(`${policyAtSend.gstPercent}%`);
    expect(page.body.terms).toMatchObject({
      feePercent: policyAtSend.placementFeePercent,
      gstPercent: policyAtSend.gstPercent,
    });

    currentSpy.mockResolvedValue(changedPolicy);
    const otp = await request(app.getHttpServer())
      .post('/consent/send-otp')
      .send({ token: linkToken })
      .expect(201);
    expect(otp.body.phone).toBe(`******${ownerPhone.replace(/\D/g, '').slice(-4)}`);
    const provider = otpService.getProvider() as MockOtpProvider;
    const code = provider.getCode(otp.body.requestId);
    expect(code).toBeDefined();

    // 25 Nov (rev 211, B1): no signing before the owner's live selfie and shop photo (the code is not used up).
    // No proofs on this business: the small-business path (rev 212) — the second photo may be the workspace.
    expect(page.body.ownerPhotos).toEqual({ selfie: false, shop: false, shopKind: 'shop_board', shopKinds: ['shop_board', 'workspace'], smallBusiness: true, fromFieldVisit: false });
    const noPhotos = await request(app.getHttpServer())
      .post('/consent/submit')
      .send({ token: linkToken, otpRequestId: otp.body.requestId, otpCode: code, signedName: 'Owner Test', purposes: ['agreement_terms', 'agreement_authority', 'call_recording'] })
      .expect(400);
    expect(noPhotos.body.code).toBe('OWNER_PHOTOS_REQUIRED');
    expect(noPhotos.body.message).toMatch(/selfie.*place you work from/);
    await seedOwnerPhotos(prisma, businessId);

    const signed = await request(app.getHttpServer())
      .post('/consent/submit')
      .send({
        token: linkToken,
        otpRequestId: otp.body.requestId,
        otpCode: code,
        signedName: 'Owner Test',
        purposes: ['agreement_terms', 'agreement_authority', 'call_recording'],
      })
      .expect(201);

    const agreement = await prisma.businessAgreement.findUniqueOrThrow({
      where: { id: signed.body.agreementId },
    });
    expect(agreement).toMatchObject({
      businessId,
      noBypassMonths: policyAtSend.noBypassMonths,
      noBypassPenaltyPercent: policyAtSend.noBypassPenaltyPercent,
      feePercent: policyAtSend.placementFeePercent,
      gstPercent: policyAtSend.gstPercent,
      signedName: 'Owner Test',
      signedPhone: `******${ownerPhone.replace(/\D/g, '').slice(-4)}`,
      signedRole: 'manager',
      otpRequestId: otp.body.requestId,
    });
    expect(agreement.feePercent).not.toBe(changedPolicy.placementFeePercent);
    expect(agreement.gstPercent).not.toBe(changedPolicy.gstPercent);

    const consents = await prisma.consent.findMany({
      where: { subjectType: 'business', subjectId: businessId },
      orderBy: { purpose: 'asc' },
    });
    expect(consents).toHaveLength(2);
    expect(consents.map(({ purpose, method, otpRequestId }) => ({ purpose, method, otpRequestId }))).toEqual([
      { purpose: 'agreement_terms', method: 'sms_link', otpRequestId: otp.body.requestId },
      { purpose: 'call_recording', method: 'sms_link', otpRequestId: otp.body.requestId },
    ]);

    // S1 (rev 176): the stored signed copy holds the FULL v1.1 agreement exactly as shown (its hash
    // frozen on the link), followed by the acceptance record (OTP reference, masked phone, ticks).
    expect(agreement.version).toBe('1.4');
    expect(page.body.version).toBe('1.4');
    expect(page.body.agreementSummaryHtml).toContain('In short');
    expect(createHash('sha256').update(page.body.agreementTermsHtml, 'utf8').digest('hex')).toBe(agreement.termsHash);
    const storedDocument = await storage.get(agreement.documentStoragePath);
    expect(storedDocument).toBeDefined();
    const stored = storedDocument!.toString('utf8');
    expect(stored).toContain(page.body.agreementTermsHtml);
    for (const clause of ['9. No bypass', '11. Claim reasons', '17. Changes, notices and law', 'Acceptance record (filled in by the system)']) {
      expect(stored).toContain(clause);
    }
    expect(stored).toContain(otp.body.requestId);
    expect(stored).not.toContain(ownerPhone.replace(/\D/g, '').slice(-10));
    const acceptance = await prisma.legalAcceptance.findFirstOrThrow({ where: { subjectType: 'business', subjectId: businessId } });
    expect(acceptance).toMatchObject({ documentKey: 'business_agreement', version: '1.4', language: 'en', textHash: agreement.termsHash, otpRequestId: otp.body.requestId, context: 'agreement' });
    // 1 Dec 2026: signing 1.3 brings in the ₹499 first hire (no candidates until it is paid).
    expect((await prisma.business.findUniqueOrThrow({ where: { id: agreement.businessId } })).firstHireRequired).toBe(true);
    expect(acceptance.purposes).toEqual(['agreement_terms', 'agreement_authority', 'call_recording']);
    await request(app.getHttpServer()).get(`/consent/${linkToken}`).expect(400);
    currentSpy.mockRestore();
  });

  it('refuses an OTP from any phone other than the business owner and exposes no staff signing route', async () => {
    // Rev 192 S2: every agreement link shares one per-business limit; earlier links in this suite are aged out of it.
    await prisma.publicLink.updateMany({ where: { purpose: 'business_agreement', subjectId: businessId }, data: { createdAt: new Date(clock.now().getTime() - 25 * 3600 * 1000) } });
    // 25 Nov (rev 211): signing above ran the automatic check (pending_tl_check); the call agent's lead scope needs a lead again.
    await prisma.business.update({ where: { id: businessId }, data: { verificationStatus: 'lead' } });
    const { token: linkToken } = await withIssuedLinkToken(app, () => request(app.getHttpServer())
      .post(`/businesses/${businessId}/agreement-links`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ language: 'en' })
      .expect(201));
    await request(app.getHttpServer())
      .post(`/businesses/${businessId}/agreements`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ signedName: 'Agent', purposes: ['agreement_terms', 'call_recording'] })
      .expect(404);

    const otherPhoneOtp = await otpService.sendOtp('+919700000001');
    const provider = otpService.getProvider() as MockOtpProvider;
    const code = provider.getCode(otherPhoneOtp.requestId);
    await request(app.getHttpServer())
      .post('/consent/submit')
      .send({
        token: linkToken,
        otpRequestId: otherPhoneOtp.requestId,
        otpCode: code,
        signedName: 'Impostor',
        purposes: ['agreement_terms', 'agreement_authority', 'call_recording'],
      })
      .expect(400);
    expect(await prisma.businessAgreement.count({ where: { businessId } })).toBe(1);
  });

  it('refuses an expired agreement link', async () => {
    // Rev 192 S2: every agreement link shares one per-business limit; earlier links in this suite are aged out of it.
    await prisma.publicLink.updateMany({ where: { purpose: 'business_agreement', subjectId: businessId }, data: { createdAt: new Date(clock.now().getTime() - 25 * 3600 * 1000) } });
    // 25 Nov (rev 211): signing above ran the automatic check (pending_tl_check); the call agent's lead scope needs a lead again.
    await prisma.business.update({ where: { id: businessId }, data: { verificationStatus: 'lead' } });
    const service = app.get(ConsentLinkService);
    service.setTtlMs(1);
    const { token: linkToken } = await withIssuedLinkToken(app, () => request(app.getHttpServer())
      .post(`/businesses/${businessId}/agreement-links`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ language: 'en' })
      .expect(201));
    clock.advance(2);
    await request(app.getHttpServer()).get(`/consent/${linkToken}`).expect(400);
    service.setTtlMs(24 * 60 * 60 * 1000);
  });

  it('22 Nov: the page fills in the contact person\'s name, and "Send code to sign" sends a code (test mode shows it)', async () => {
    const contactPhone = `+9197${phoneDigits}`;
    const contactBusiness = await prisma.business.create({
      data: {
        code: `BZ-AGC-${suffix}`, name: `Agreement Contact ${suffix}`, phone: contactPhone, phoneVerified: true,
        ownerName: null, additionalContactName: 'Contact Person Test', contactRole: 'manager',
        leadCreatedByStaffId: staffId, leadChannel: 'phone_call', verificationStatus: 'lead',
      },
    });
    await seedOwnerPhotos(prisma, contactBusiness.id);
    const before = process.env.OTP_TEST_MODE;
    process.env.OTP_TEST_MODE = 'on';
    try {
      const { token: linkToken } = await withIssuedLinkToken(app, () => request(app.getHttpServer())
        .post(`/businesses/${contactBusiness.id}/agreement-links`)
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ language: 'en' })
        .expect(201));
      const page = await request(app.getHttpServer()).get(`/consent/${linkToken}`).set('Accept', 'application/json').expect(200);
      expect(page.body.ownerName).toBe('Contact Person Test');
      const otp = await request(app.getHttpServer()).post('/consent/send-otp').send({ token: linkToken }).expect(201);
      expect(otp.body).toMatchObject({ success: true, requestId: expect.any(String), testModeCode: expect.stringMatching(/^\d{6}$/) });
      expect(otp.body.testModeBanner).toBe(`Test mode code: ${otp.body.testModeCode}`);
    } finally {
      if (before === undefined) delete process.env.OTP_TEST_MODE;
      else process.env.OTP_TEST_MODE = before;
      await prisma.messageLog.deleteMany({ where: { subjectType: 'business', subjectId: contactBusiness.id } });
      await prisma.auditLog.deleteMany({ where: { entityCode: contactBusiness.code } });
      await prisma.business.deleteMany({ where: { id: contactBusiness.id } });
    }
  });
});
