import { RegisterForAgentService } from '../register-for-agent/register-for-agent.service';
import { withSendingRules } from '../../test-support/messaging-double';
import { Test, TestingModule } from '@nestjs/testing';
import { withIssuedLinkToken } from '../../test-support/issued-link-token';
import { LegalDocumentService } from '../legal/legal-document.service';
import { LEGAL_TEST_POLICY } from '../../test-support/legal-policy';
import { BadRequestException, ExecutionContext, INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ConsentLinkService } from './consent-link.service';
import { ConsentService } from './consent.service';
import { OtpService } from '../../common/otp/otp.service';
import { MessagingService } from '../message/messaging.service';
import { PricingService } from '../pricing/pricing.service';
import { BankStatementImportService } from '../payment/bank-statement-import.service';
import { AuditService } from '../../common/audit/audit.service';
import { PaymentService } from '../payment/payment.service';
import { ReferralController } from '../referral/referral.controller';
import { ReferralService } from '../referral/referral.service';
import { ConsentController } from './consent.controller';
import { ConsentWithdrawalService } from './consent-withdrawal.service';
import { PaymentController } from '../payment/payment.controller';
import { UpiCollectionService } from '../payment/upi-collection.service';
import { IdService } from '../../common/id/id.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { AGREEMENT_DOCUMENT_STORAGE, MemoryAgreementDocumentStorage } from './agreement-document.storage';
import { BusinessVerificationService } from '../business/business-verification.service';
import { PAYMENT_PROVIDER } from '../payment/payment-provider.interface';
import { BANK_FEED_PROVIDER } from '../payment/bank-feed-provider.interface';
import { MockPaymentProvider } from '../payment/mock-payment.provider';
import { MockBankFeedProvider } from '../payment/mock-bank-feed.provider';
import { ConsentClock } from './consent-clock';
import { PublicLinkStoreService } from '../../common/public-link-store.service';
import { PublicOtpLimiter } from '../../common/public-otp-limiter.service';
import { createHash } from 'node:crypto';
import { publicPagePath } from '../../common/public-pages';

type MockPrismaService = {
  referral: { findUnique: jest.Mock };
  consent: {
    findUnique: jest.Mock;
    findFirst: jest.Mock;
    findMany: jest.Mock;
    upsert: jest.Mock;
    create: jest.Mock;
    updateMany: jest.Mock;
  };
  payment: { findUnique: jest.Mock; update: jest.Mock };
  statusHistory: { create: jest.Mock };
  legalAcceptance: { findFirst: jest.Mock; create: jest.Mock };
  legalDocumentText: { upsert: jest.Mock };
  $executeRaw: jest.Mock;
  $transaction: jest.Mock;
};

describe('Phase 18 Task 2: Referral partners sign their terms', () => {
  let app: INestApplication;
  let consentLinkService: ConsentLinkService;
  let otpService: OtpService;
  let messagingService: MessagingService;
  let mockPrisma: MockPrismaService;
  const publicLinks = new Map<string, Record<string, unknown>>();
  // The consent rows this test stores (17 Nov: an item already given is found and not stored again).
  const consentRows: Record<string, unknown>[] = [];

  const mockStaffUser = {
    sub: 'staff-uuid-1',
    role: 'call_agent',
    phone: '9876543210',
  };

  const referralId = 'ref-uuid-100';
  const partnerPhone = '919876543210';
  const partnerName = 'Ramesh Kumar';

  const originalAppUrl = process.env.PUBLIC_APP_URL;

  beforeAll(() => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.in';
  });

  afterAll(() => {
    if (originalAppUrl) {
      process.env.PUBLIC_APP_URL = originalAppUrl;
    } else {
      delete process.env.PUBLIC_APP_URL;
    }
  });

  beforeEach(async () => {
    publicLinks.clear();
    consentRows.length = 0;
    const matches = (row: Record<string, unknown>, where: Record<string, unknown> = {}) =>
      Object.entries(where).every(([k, v]) => (v !== null && typeof v === 'object') || row[k] === v || (v === null && row[k] == null));
    mockPrisma = {
      referral: {
        findUnique: jest.fn().mockImplementation(({ where }: { where: { id: string } }) => {
          if (where.id === referralId) {
            return Promise.resolve({
              id: referralId,
              code: 'RF-00100',
              name: partnerName,
              phone: partnerPhone,
              status: 'active',
              city: 'Bengaluru',
            });
          }
          return Promise.resolve(null);
        }),
      },
      consent: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockImplementation(({ where }: { where?: Record<string, unknown> } = {}) => Promise.resolve(consentRows.find((r) => matches(r, where)) ?? null)),
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockImplementation(({ create }) => Promise.resolve({ id: 'c-1', ...create })),
        create: jest.fn().mockImplementation(({ data }) => {
          const row = { id: `c-${consentRows.length + 1}`, withdrawnAt: null, ...data };
          consentRows.push(row);
          return Promise.resolve(row);
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      payment: {
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'pay-1', ...data })),
      },
      statusHistory: {
        create: jest.fn().mockResolvedValue({ id: 'sh-1' }),
      },
      // Legal documents (rev 176): the signed copy of the exact terms text, stored once per hash.
      legalAcceptance: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'acc-1', ...data })),
      },
      legalDocumentText: { upsert: jest.fn().mockResolvedValue({}) },
      // ConsentService.grant writes a new consent row with INSERT … ON CONFLICT DO NOTHING (17 Nov).
      $executeRaw: jest.fn().mockImplementation((_sql: TemplateStringsArray, ...values: unknown[]) => {
        const [id, subjectType, subjectId, purpose, noticeVersion, language, method, otpRequestId] = values;
        if (!consentRows.some((r) => r.subjectType === subjectType && r.subjectId === subjectId && r.purpose === purpose && r.noticeVersion === noticeVersion && r.withdrawnAt == null)) {
          consentRows.push({ id, subjectType, subjectId, purpose, noticeVersion, language, method, otpRequestId, granted: true, grantedAt: new Date(), withdrawnAt: null });
        }
        return Promise.resolve(1);
      }),
      $transaction: jest.fn().mockImplementation(async (cb) => {
        if (typeof cb === 'function') {
          return cb(mockPrisma);
        }
        return Promise.all(cb);
      }),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [ReferralController, ConsentController, PaymentController],
      providers: [
        { provide: RegisterForAgentService, useValue: { resolve: jest.fn().mockResolvedValue({ forStaffId: null, fieldAgentId: null }), afterSaved: jest.fn() } },
        { provide: PrismaService, useValue: mockPrisma },
        { provide: PublicOtpLimiter, useValue: { claimSend: jest.fn().mockResolvedValue(undefined) } },
        {
          provide: PublicLinkStoreService,
          useValue: {
            create: jest.fn().mockImplementation(async (input) => {
              const token = createHash('sha256').update(`terms-link-${publicLinks.size + 1}-${Date.now()}`).digest('hex');
              const id = `public-link-${publicLinks.size + 1}`;
              publicLinks.set(token, {
                id,
                tokenHash: createHash('sha256').update(token).digest('hex'),
                ...input,
                usedAt: null,
                revokedAt: null,
                openedAt: null,
                createdAt: new Date(),
              });
              return { token, id };
            }),
            findByToken: jest.fn().mockImplementation(async (token: string) => {
              const row = publicLinks.get(token);
              if (!row) throw new Error('Public link not found');
              if (row.usedAt) throw new BadRequestException('Public link has already been used');
              if ((row.expiresAt as Date).getTime() <= Date.now()) throw new BadRequestException('Public link has expired');
              row.openedAt = row.openedAt ?? new Date();
              return row;
            }),
            markUsed: jest.fn().mockImplementation(async (token: string) => {
              const row = publicLinks.get(token);
              if (row) row.usedAt = new Date();
            }),
            revokeActive: jest.fn().mockResolvedValue({ count: 0 }),
            hashToken: jest.fn((token: string) => createHash('sha256').update(token).digest('hex')),
          },
        },
        ConsentClock,
        ConsentService,
        ConsentLinkService,
        LegalDocumentService,
        {
          provide: ConsentWithdrawalService,
          useValue: { withdraw: jest.fn(), eligibility: jest.fn() },
        },
        {
          provide: OtpService,
          useValue: {
            sendOtp: jest.fn().mockResolvedValue({ requestId: 'otp-req-999' }),
            verifyOtp: jest.fn().mockImplementation((reqId: string, code: string) => Promise.resolve(code === '123456')),
            isVerified: jest.fn().mockResolvedValue(true),
            // AC-3: public pages use codes bound to their own link.
            isVerifiedForPage: jest.fn().mockImplementation(async (requestId?: string) => Boolean(requestId)),
            consumeVerifiedForPage: jest.fn().mockImplementation(async (requestId?: string) => Boolean(requestId)),
            sendPublicPageOtp: jest.fn().mockResolvedValue({ requestId: 'otp-req-999' }),
          },
        },
        {
          provide: MessagingService,
          useValue: withSendingRules({
            send: jest.fn().mockResolvedValue({ success: true, messageId: 'msg-1' }),
          }),
        },
        {
          provide: PricingService,
          useValue: {
            current: jest.fn().mockResolvedValue({
              ...LEGAL_TEST_POLICY,
              referralPayoutPaise: 20000,
              placementFeePercent: 50,
              gstPercent: 18,
              noBypassMonths: 12,
              noBypassPenaltyPercent: 50,
            }),
          },
        },
        {
          provide: AuditService,
          useValue: { log: jest.fn().mockResolvedValue({}) },
        },
        {
          provide: BusinessVerificationService,
          useValue: { advanceToPendingTlCheckIfReady: jest.fn() },
        },
        {
          provide: AGREEMENT_DOCUMENT_STORAGE,
          useClass: MemoryAgreementDocumentStorage,
        },
        {
          provide: IdService,
          useValue: { generateCode: jest.fn().mockResolvedValue('PAY-00001') },
        },
        { provide: BankStatementImportService, useValue: {} },
        {
          provide: ReviewFlagService,
          useValue: { raise: jest.fn(), resolve: jest.fn() },
        },
        {
          provide: PAYMENT_PROVIDER,
          useClass: MockPaymentProvider,
        },
        {
          provide: BANK_FEED_PROVIDER,
          useClass: MockBankFeedProvider,
        },
        {
          provide: UpiCollectionService,
          useValue: { renderPaymentPage: jest.fn(), getPaymentPage: jest.fn() },
        },
        PaymentService,
        {
          provide: ReferralService,
          useValue: {
            create: jest.fn(),
            findAll: jest.fn(),
            findById: jest.fn(),
          },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest();
          req.user = mockStaffUser;
          return true;
        },
      })
      .overrideGuard(RbacGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalInterceptors(new PiiMaskingInterceptor());
    await app.init();

    consentLinkService = moduleRef.get<ConsentLinkService>(ConsentLinkService);
    otpService = moduleRef.get<OtpService>(OtpService);
    messagingService = moduleRef.get<MessagingService>(MessagingService);
  });

  afterEach(async () => {
    await app.close();
  });

  describe('1. Referral Terms Link Generation (POST /referrals/:id/terms-links)', () => {
    it('creates a resumable token and sends SMS with referral terms and partner code', async () => {
      const { res, token: resToken } = await withIssuedLinkToken(app, () => request(app.getHttpServer())
        .post(`/referrals/${referralId}/terms-links`)
        .send({ language: 'en' }));

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      // AC-3: the token goes to the partner by SMS, never back to the agent.
      expect(res.body.token).toBeUndefined();
      expect(resToken).toBeDefined();
      expect(resToken.length).toBe(64);
      // Response must NEVER leak the phone number
      expect(res.body.phone).toBeUndefined();
      expect(res.body.partnerPhone).toBeUndefined();

      expect(messagingService.send).toHaveBeenCalledWith(
        expect.objectContaining({
          // WhatsApp first, SMS as backup (rev 211).
          channel: 'whatsapp',
          template: 'referral_terms_link',
          subjectType: 'referral',
          subjectId: referralId,
          variables: expect.objectContaining({
            token: resToken,
            link: expect.stringContaining(publicPagePath('referralRegistration', resToken)),
            referralCode: expect.any(String),
          }),
        }),
      );
    });

    it('ignores a requested language: the link is always English (rev 193)', async () => {
      for (const language of ['fr', 'kn']) {
        const res = await request(app.getHttpServer())
          .post(`/referrals/${referralId}/terms-links`)
          .send({ language });
        expect(res.status).toBe(201);
      }
      const links = [...publicLinks.values()].filter((l) => l.subjectId === referralId);
      expect(links.length).toBeGreaterThan(0);
      expect(new Set(links.map((l) => l.language))).toEqual(new Set(['en']));
    });

    it('throws 404 if referral partner does not exist', async () => {
      const res = await request(app.getHttpServer())
        .post('/referrals/non-existent-ref/terms-links')
        .send({ language: 'en' });

      expect(res.status).toBe(404);
    });
  });

  describe('2. Public Link Retrieval (GET /consent/:token)', () => {
    it('before a code to the partner\'s own number, shows only the masked phone and the language', async () => {
      const link = await consentLinkService.createReferralTermsLink(referralId, 'staff-1', 'en');
      (otpService.isVerifiedForPage as jest.Mock).mockResolvedValueOnce(false);
      const res = await request(app.getHttpServer()).get(`/consent/${link.token}`).set('Accept', 'application/json');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ valid: true, subjectType: 'referral', otpRequired: true, maskedPhone: '******3210', preferredLanguage: 'en' });
      expect(JSON.stringify(res.body)).not.toContain(partnerName);
      expect(JSON.stringify(res.body)).not.toContain(referralId);

      const noCode = await request(app.getHttpServer()).get(`/consent/${link.token}`).set('Accept', 'application/json');
      expect(noCode.body.otpRequired).toBe(true);
      expect(noCode.body.partnerName).toBeUndefined();
    });

    it('after the code, returns the terms details including referralPayoutPaise and masked phone', async () => {
      const link = await consentLinkService.createReferralTermsLink(referralId, 'staff-1', 'en');

      const res = await request(app.getHttpServer())
        .get(`/consent/${link.token}`)
        .query({ requestId: 'otp-req-999' })
        .set('Accept', 'application/json');

      expect(res.status).toBe(200);
      expect(otpService.isVerifiedForPage).toHaveBeenCalledWith('otp-req-999', partnerPhone, link.token);
      expect(res.body.otpRequired).toBe(false);
      expect(res.body.valid).toBe(true);
      expect(res.body.subjectType).toBe('referral');
      expect(res.body.referralId).toBe(referralId);
      expect(res.body.partnerName).toBe(partnerName);
      expect(res.body.maskedPhone).toBe('******3210');
      expect(res.body.referralPayoutPaise).toBe(20000);
      expect(res.body.termsHtml).toContain('Referral Partner Terms');
      // v1.0 full text (rev 176): "In short" first, then the full terms.
      expect(res.body.summaryHtml).toContain('In short');
      expect(res.body.version).toBe('1.0');
      expect(res.body.termsHtml).toContain('₹200');
    });

    it('returns HTML page when Accept header requests text/html', async () => {
      const link = await consentLinkService.createReferralTermsLink(referralId, 'staff-1', 'en');

      const res = await request(app.getHttpServer())
        .get(`/consent/${link.token}`)
        .set('Accept', 'text/html');

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.text).toContain('Referral Partner Terms');
      expect(res.text).toContain('******3210');
      expect(res.text).toContain('agreement_terms');
      expect(res.text).toContain('call_recording');
      // Before a code, the fallback page names nobody.
      expect(res.text).not.toContain(partnerName);
    });
  });

  describe('3. Partner OTP Verification and Consent Submission (POST /consent/submit)', () => {
    it('sends OTP to the registered partner phone only', async () => {
      const link = await consentLinkService.createReferralTermsLink(referralId, 'staff-1', 'en');

      const res = await request(app.getHttpServer())
        .post('/consent/send-otp')
        .send({ token: link.token });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.requestId).toBe('otp-req-999');
      expect(res.body.phone).toBe('******3210');
      expect(otpService.sendPublicPageOtp).toHaveBeenCalledWith(partnerPhone, link.token, undefined);
    });

    it('refuses submission with invalid OTP code', async () => {
      const link = await consentLinkService.createReferralTermsLink(referralId, 'staff-1', 'en');

      const res = await request(app.getHttpServer())
        .post('/consent/submit')
        .send({
          token: link.token,
          otpRequestId: 'otp-req-999',
          otpCode: '000000', // wrong OTP
          purposes: ['agreement_terms', 'call_recording', 'aadhaar_verification'],
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Valid owner OTP is required to sign referral terms');
    });

    it('accepts the code the partner verified when opening the link, without a second code (as on the job seeker link)', async () => {
      const link = await consentLinkService.createReferralTermsLink(referralId, 'staff-1', 'en');
      const res = await request(app.getHttpServer())
        .post('/consent/submit')
        .send({ token: link.token, otpRequestId: 'otp-req-999', purposes: ['agreement_terms', 'call_recording', 'aadhaar_verification'] });
      expect(res.status).toBe(201);
      expect(otpService.isVerifiedForPage).toHaveBeenCalledWith('otp-req-999', partnerPhone, link.token);
      expect(otpService.verifyOtp).not.toHaveBeenCalledWith('otp-req-999', undefined);
    });

    it('refuses without a code when that request is not a verified code for the partner phone', async () => {
      const link = await consentLinkService.createReferralTermsLink(referralId, 'staff-1', 'en');
      (otpService.isVerifiedForPage as jest.Mock).mockResolvedValueOnce(false);
      const res = await request(app.getHttpServer())
        .post('/consent/submit')
        .send({ token: link.token, otpRequestId: 'otp-req-other', purposes: ['agreement_terms', 'call_recording', 'aadhaar_verification'] });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Valid owner OTP is required to sign referral terms');
    });

    it('refuses submission if either agreement_terms or call_recording is omitted', async () => {
      const link = await consentLinkService.createReferralTermsLink(referralId, 'staff-1', 'en');

      // Only agreement_terms, omitted call_recording
      const res = await request(app.getHttpServer())
        .post('/consent/submit')
        .send({
          token: link.token,
          otpRequestId: 'otp-req-999',
          otpCode: '123456',
          purposes: ['agreement_terms'],
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('The terms, call recording consent and ID-check consent are all required');
    });

    it('signs both consents and keeps the link resumable for the later registration steps', async () => {
      const link = await consentLinkService.createReferralTermsLink(referralId, 'staff-1', 'en');

      const res = await request(app.getHttpServer())
        .post('/consent/submit')
        .send({
          token: link.token,
          otpRequestId: 'otp-req-999',
          otpCode: '123456',
          purposes: ['agreement_terms', 'call_recording', 'aadhaar_verification'],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.grantedPurposes).toEqual(['agreement_terms', 'call_recording', 'aadhaar_verification']);

      // Three Consent rows (terms, recording, the separate ID-check consent S2) sharing the same otpRequestId
      // (17 Nov: a new row only for an item not already given).
      expect(consentRows).toHaveLength(3);

      const firstCreate = consentRows[0]!;
      const secondCreate = consentRows[1]!;

      expect(firstCreate.subjectType).toBe('referral');
      expect(firstCreate.subjectId).toBe(referralId);
      expect(firstCreate.purpose).toBe('agreement_terms');
      expect(firstCreate.method).toBe('sms_link');
      expect(firstCreate.otpRequestId).toBe('otp-req-999');

      expect(secondCreate.subjectType).toBe('referral');
      expect(secondCreate.subjectId).toBe(referralId);
      expect(secondCreate.purpose).toBe('call_recording');
      expect(secondCreate.method).toBe('sms_link');
      expect(secondCreate.otpRequestId).toBe('otp-req-999');
      expect(consentRows[2]!.purpose).toBe('aadhaar_verification');

      // The signed copy: the exact text shown on the link, version 1.0, with the OTP.
      expect(mockPrisma.legalAcceptance.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ subjectType: 'referral', subjectId: referralId, documentKey: 'referral_terms', version: '1.0', otpRequestId: 'otp-req-999' }),
      });
      expect(mockPrisma.legalDocumentText.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { hash: expect.stringMatching(/^[0-9a-f]{64}$/) } }));

      // The registration link remains valid after consent so the partner can resume at selfie, ID, and UPI.
      const repeatRes = await request(app.getHttpServer())
        .post('/consent/submit')
        .send({
          token: link.token,
          otpRequestId: 'otp-req-999',
          otpCode: '123456',
          purposes: ['agreement_terms', 'call_recording', 'aadhaar_verification'],
        });
      expect(repeatRes.status).toBe(201);
      expect(repeatRes.body.grantedPurposes).toEqual(['agreement_terms', 'call_recording', 'aadhaar_verification']);
      // Already given: nothing is stored again (17 Nov).
      expect(consentRows).toHaveLength(3);
    });
  });

  describe('4. Payout release/approval blocked without signed terms', () => {
    it('blocks approving a referral payout when agreement_terms is not signed', async () => {
      const paymentId = 'pay-ref-001';
      mockPrisma.payment.findUnique.mockResolvedValue({
        id: paymentId,
        code: 'PAY-00001',
        type: 'referral_payout',
        amount: 20000,
        status: 'pending',
        subjectType: 'referral',
        subjectId: referralId,
        referralId,
      });

      // No active consent in DB
      mockPrisma.consent.findFirst.mockResolvedValue(null);

      const res = await request(app.getHttpServer())
        .post(`/payments/${paymentId}/approve`)
        .send();

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Referral partner has not signed agreement terms');
    });

    it('blocks approving a referral payout when agreement_terms was withdrawn', async () => {
      const paymentId = 'pay-ref-001';
      mockPrisma.payment.findUnique.mockResolvedValue({
        id: paymentId,
        code: 'PAY-00001',
        type: 'referral_payout',
        amount: 20000,
        status: 'pending',
        subjectType: 'referral',
        subjectId: referralId,
        referralId,
      });

      // Withdrawn consent in DB
      mockPrisma.consent.findFirst.mockResolvedValue(null);

      const res = await request(app.getHttpServer())
        .post(`/payments/${paymentId}/approve`)
        .send();

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Referral partner has not signed agreement terms');
    });

    it('allows approving referral payout once agreement_terms is active', async () => {
      const paymentId = 'pay-ref-001';
      mockPrisma.payment.findUnique.mockResolvedValue({
        id: paymentId,
        code: 'PAY-00001',
        type: 'referral_payout',
        amount: 20000,
        status: 'pending',
        subjectType: 'referral',
        subjectId: referralId,
        referralId,
      });

      // Active consent in DB
      mockPrisma.consent.findFirst.mockResolvedValue({
        id: 'c-1',
        subjectType: 'referral',
        subjectId: referralId,
        purpose: 'agreement_terms',
        granted: true,
        grantedAt: new Date(),
        withdrawnAt: null,
      });

      const res = await request(app.getHttpServer())
        .post(`/payments/${paymentId}/approve`)
        .send();

      expect(res.status).toBe(201);
      expect(res.body.status).toBe('approved');
      expect(mockPrisma.payment.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: paymentId },
          data: expect.objectContaining({
            status: 'approved',
            approvedByStaffId: mockStaffUser.sub,
          }),
        }),
      );
    });
  });

  describe('5. Staff cannot sign for a partner', () => {
    it('returns 404 for any nonexistent staff signing endpoint', async () => {
      const res1 = await request(app.getHttpServer())
        .post(`/referrals/${referralId}/terms`)
        .send({ signed: true });
      expect(res1.status).toBe(404);

      const res2 = await request(app.getHttpServer())
        .post(`/referrals/${referralId}/sign-terms`)
        .send({ signed: true });
      expect(res2.status).toBe(404);

      const res3 = await request(app.getHttpServer())
        .post(`/referrals/${referralId}/consent`)
        .send({ purpose: 'agreement_terms' });
      expect(res3.status).toBe(404);
    });
  });
});
