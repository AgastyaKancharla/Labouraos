import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * Owner, 18 Dec 2026: "like how the Registration status is shown in CEO, same in Agent console."
 * GET /call-work/people/:ref/registration-status gives a call agent the same steps as the CEO's
 * profile, for the records the agent may open, and nothing the agent may not see: no amount, no
 * ID last 4 digits, and for a business the agent does not hold (M2) no signer and no proofs.
 */
describe('Call agent registration status (scoping)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  let seq = 0;
  const unique = () => `${tag}${(seq += 1)}`;
  const staffIds: string[] = [];
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const cleanup: Array<() => Promise<unknown>> = [];

  async function staff(key: string, role: string, extra: { callLane?: string; lead?: string } = {}) {
    const row = await prisma.staff.create({
      data: {
        code: `RGS-${key}-${tag}`,
        name: `RGS ${key}`,
        email: `rgs_${key.toLowerCase()}_${tag.toLowerCase()}@laboura.local`,
        passwordHash: await bcrypt.hash('Reg-Status-123!', 4),
        role,
        status: 'active',
        teamLeadId: extra.lead ?? null,
        reportsToId: extra.lead ?? null,
        callLane: extra.callLane ?? null,
      },
    });
    staffIds.push(row.id);
    ids[key] = row.id;
    tokens[key] = jwt.sign({ sub: row.id, role: row.role, code: row.code, email: row.email });
  }

  const get = (key: string, path: string) => request(app.getHttpServer()).get(path).set({ Authorization: `Bearer ${tokens[key]}` });

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await staff('TL', 'team_lead');
    await staff('CA', 'call_agent', { lead: ids.TL });
    await staff('HOLDER', 'call_agent', { lead: ids.TL });
    await staff('MM', 'call_agent', { lead: ids.TL, callLane: 'matchmaker' });
    await staff('FIN', 'finance');
  });

  afterAll(async () => {
    for (const run of cleanup.reverse()) await run().catch(() => undefined);
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } }).catch(() => undefined);
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
  });

  async function paidVerifiedSeeker() {
    const digits = String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
    const now = Date.now();
    const seeker = await prisma.jobSeeker.create({
      data: {
        code: `JS-RGS-${unique()}`, name: 'RGS Seeker', phone: `+9196${digits}`, minSalary: 1500000, maxSalary: 2000000,
        preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', registeredByStaffId: ids.HOLDER,
        phoneVerified: true, photoTakenAt: new Date(now - 3_600_000), paymentReceivedAt: new Date(now - 1_800_000),
        guaranteeStartsAt: new Date(now - 1_800_000), guaranteeFloorPaise: 1500000, status: 'active',
      },
    });
    cleanup.push(() => prisma.jobSeeker.delete({ where: { id: seeker.id } }));
    await prisma.identityVerification.create({
      data: { jobSeekerId: seeker.id, method: 'aadhaar_qr', vendor: 'uidai_secure_qr', status: 'verified', last4: '4321', nameMatches: true, isAdult: true, verifiedAt: new Date(now - 1_800_000) },
    });
    const consent = await prisma.consent.create({
      data: { subjectType: 'job_seeker', subjectId: seeker.id, purpose: 'job_matching', granted: true, grantedAt: new Date(now - 3_000_000), noticeVersion: '1.3', language: 'en', method: 'sms_link' },
    });
    cleanup.push(() => prisma.consent.delete({ where: { id: consent.id } }));
    return seeker;
  }

  async function signedBusiness(accountAgentId: string) {
    const digits = String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
    const business = await prisma.business.create({
      data: {
        code: `BZ-RGS-${unique()}`, name: 'RGS Shop', phone: `+9197${digits}`, city: 'Bengaluru', verificationStatus: 'verified', accountAgentId,
        gstNumber: '29ABCDE1234F1Z5', mapsLink: 'https://maps.example/x', mapsLatitude: 12.9, mapsLongitude: 77.6, mapsPlaceName: 'RGS Shop Place',
        autoCheckStatus: 'passed', autoCheckedAt: new Date(), autoCheckReasons: [{ code: 'proofs', ok: true, detail: '2 of 3 proofs valid' }],
      },
    });
    cleanup.push(() => prisma.business.delete({ where: { id: business.id } }));
    await prisma.businessAgreement.create({
      data: {
        businessId: business.id, version: '1.3', termsHash: 'x', noBypassMonths: 12, noBypassPenaltyPercent: 50, feePercent: 15, gstPercent: 0,
        signedName: 'Owner Signer', signedPhone: business.phone, signedRole: 'owner', signedAt: new Date(), documentStoragePath: 'agreements/x.html',
      },
    });
    return business;
  }

  it('job seeker: a call agent gets the CEO steps with no amount and no ID last 4', async () => {
    const seeker = await paidVerifiedSeeker();
    const res = await get('CA', `/call-work/people/${seeker.code}/registration-status`).expect(200);
    expect(res.body.type).toBe('job_seeker');
    expect(res.body.code).toBe(seeker.code);
    expect(res.body.registration.phoneVerified).toBe(true);
    expect(res.body.registration.consentsGranted).toBe(1);
    expect(res.body.registration.consentsAsked).toBeGreaterThanOrEqual(1);
    expect(res.body.registration.selfieAt).toBeTruthy();
    expect(res.body.registration.paymentAt).toBeTruthy();
    expect(res.body.registration.idCheck).toMatchObject({ method: 'aadhaar_qr', last4: null, adult: true });
    expect(res.body.guarantee.daysLeft).not.toBeNull();
    expect(Array.isArray(res.body.consents)).toBe(true);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('4321');
    expect(text).not.toMatch(/Paise|activation|refund|floor|history|phone"/);
  });

  it('the CEO profile keeps the same steps (and the ID last 4) after the shared helper', async () => {
    await staff('CEO', 'ceo');
    const seeker = await paidVerifiedSeeker();
    const res = await get('CEO', `/ceo/job-seekers/${seeker.id}`).expect(200);
    expect(res.body.registration).toMatchObject({ phoneVerified: true, consentsGranted: 1, idCheck: { method: 'aadhaar_qr', last4: '4321', adult: true } });
    expect(res.body.guarantee.floorPaise).toBe(1500000);
  });

  // GET /call-work/people/:ref/registration-status: for call agents only (403 to a Team Lead)
  it('other roles are refused; a matchmaker-lane agent reads no job seeker; an unknown ref is 404', async () => {
    const seeker = await paidVerifiedSeeker();
    expect((await get('TL', `/call-work/people/${seeker.id}/registration-status`)).status).toBe(403);
    expect((await get('FIN', `/call-work/people/${seeker.id}/registration-status`)).status).toBe(403);
    expect((await get('MM', `/call-work/people/${seeker.id}/registration-status`)).status).toBe(403);
    expect((await get('CA', `/call-work/people/JS-NOPE-${tag}/registration-status`)).status).toBe(404);
    const business = await signedBusiness(ids.HOLDER);
    expect((await get('MM', `/call-work/people/${business.code}/registration-status`)).status).toBe(200);
  });

  it('business held by the agent: agreement, consent and automatic check, no fee terms', async () => {
    const business = await signedBusiness(ids.HOLDER);
    const res = await get('HOLDER', `/call-work/people/${business.code}/registration-status`).expect(200);
    expect(res.body).toMatchObject({ type: 'business', status: 'verified', detailsLimited: false, agreement: { version: '1.3', signedName: 'Owner Signer', noBypassMonths: 12 } });
    expect(res.body.verification.autoCheck.status).toBe('passed');
    expect(res.body.verification.proofs.length).toBe(3);
    expect(res.body.agreement.feePercent).toBeUndefined();
    expect(res.body.agreement.gstPercent).toBeUndefined();
    expect(res.body.agreement.noBypassPenaltyPercent).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toMatch(/Paise|29ABCDE1234F1Z5|ownerPhotos/);
  });

  it('business the agent does not hold (M2): no signer, no proofs, no reasons', async () => {
    const business = await signedBusiness(ids.HOLDER);
    const res = await get('CA', `/call-work/people/${business.id}/registration-status`).expect(200);
    expect(res.body.detailsLimited).toBe(true);
    expect(res.body.agreement).toMatchObject({ version: '1.3', signedName: null, signedRole: null });
    expect(res.body.verification.autoCheck).toMatchObject({ status: 'passed', reasons: [], failed: [] });
    expect(res.body.verification.proofs).toEqual([]);
    expect(JSON.stringify(res.body)).not.toMatch(/Owner Signer|RGS Shop Place|29ABCDE1234F1Z5/);
  });
});
