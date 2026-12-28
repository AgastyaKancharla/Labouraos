import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { BusinessVerificationService, FIELD_VISIT_VERIFIED_REASON } from './business-verification.service';

// These cases follow the rule with the business check on. The rule with it off (the default since
// 27 Dec 2026) is covered in business/no-business-check*.spec.ts.
process.env.BUSINESS_CHECK_REQUIRED = 'on';

/**
 * Owner decision, 18 Dec 2026: no Team Lead check for businesses. A field agent's visit proof at the
 * shop (live photo or selfie, GPS not flagged away from the pin) and the signed agreement verify a
 * business straight away (rule 1); without that proof the business waits for one verification visit
 * (rule 2); the business-check flags close on verification (rule 3); and every business left in
 * pending_tl_check is swept by the same rules, idempotently (rule 4).
 */
describe('Business verified by a field agent\'s visit (owner, 18 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let verifying: BusinessVerificationService;
  const suffix = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const digits = String(Date.now()).slice(-6);
  let seq = 0;
  const staffIds: string[] = [];
  const businessIds: string[] = [];
  let teamLeadId: string;
  let fieldAgentId: string;
  let callAgentId: string;
  const SHOP = { latitude: 12.9352, longitude: 77.6245 };

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    verifying = app.get(BusinessVerificationService);
    const createStaff = async (role: string, tag: string, lead?: string) => {
      const staff = await prisma.staff.create({
        data: { code: `FV-${tag}-${suffix}`, name: `Field Verify ${tag}`, email: `fv_${tag.toLowerCase()}_${suffix.toLowerCase()}@laboura.local`, passwordHash: 'x', role, status: 'active', city: 'Bengaluru', teamLeadId: lead ?? null },
      });
      staffIds.push(staff.id);
      return staff.id;
    };
    teamLeadId = await createStaff('team_lead', 'TL');
    fieldAgentId = await createStaff('field_agent', 'FA', teamLeadId);
    callAgentId = await createStaff('call_agent', 'CA', teamLeadId);
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: businessIds } } });
    await prisma.statusHistory.deleteMany({ where: { subjectType: 'business', subjectId: { in: businessIds } } });
    await prisma.visitAssignment.deleteMany({ where: { businessId: { in: businessIds } } });
    await app.close();
  });

  async function makeBusiness(fields: { verificationStatus: string; documentsStatus?: string; businessType?: string }) {
    seq += 1;
    const business = await prisma.business.create({
      data: {
        code: `BZ-FV-${suffix}-${seq}`,
        name: `Field Verify Shop ${suffix} ${seq}`,
        phone: `+9194${digits}${String(seq).padStart(2, '0')}`.slice(0, 13),
        phoneVerified: true,
        city: 'Bengaluru',
        ownerName: 'Suresh',
        contactRole: 'owner',
        latitude: SHOP.latitude,
        longitude: SHOP.longitude,
        verificationStatus: fields.verificationStatus,
        documentsStatus: fields.documentsStatus ?? 'no_documents',
        businessType: fields.businessType ?? 'restaurant',
        leadChannel: 'phone_call',
        leadCreatedByStaffId: callAgentId,
        gstNumber: null,
      },
    });
    businessIds.push(business.id);
    return business;
  }

  async function signAgreement(business: { id: string; phone: string }) {
    await prisma.businessAgreement.create({
      data: {
        businessId: business.id, version: 'v1', termsHash: 'h', noBypassMonths: 12, noBypassPenaltyPercent: 25, feePercent: 50, gstPercent: 18,
        signedName: 'Suresh', signedPhone: business.phone, otpRequestId: `otp-sign-${business.id}`, signedAt: new Date(), documentStoragePath: 'a/b.html',
      },
    });
  }

  async function visitAtShop(businessId: string, staffId = fieldAgentId, extra: { geofenceFlag?: boolean; photoLive?: boolean } = {}) {
    return prisma.businessVisit.create({
      data: {
        businessId, staffId, latitude: SHOP.latitude, longitude: SHOP.longitude, purpose: 'verification',
        selfieUrl: `visits/${businessId}/selfie.jpg`, selfieHash: `h-${businessId}`, boardPhotoPath: extra.photoLive === false ? null : `visits/${businessId}/board.jpg`,
        geofenceFlag: extra.geofenceFlag ?? false, photoLive: extra.photoLive ?? true,
      },
    });
  }

  async function raiseFlag(businessId: string, kind: string) {
    seq += 1;
    return prisma.reviewFlag.create({ data: { code: `RF-FV-${suffix}-${seq}`, kind, subjectType: 'business', subjectId: businessId, raisedForStaffId: callAgentId } });
  }

  const openRequests = (businessId: string) => prisma.visitAssignment.count({
    where: { businessId, purpose: { in: ['verification', 'business_signup'] }, status: { in: ['pending', 'assigned'] } },
  });

  it('rule 1 + 3: a no-documents business a field agent visited at the shop, once signed, is verified by that agent and its check flags close', async () => {
    const business = await makeBusiness({ verificationStatus: 'pending_visit' });
    await visitAtShop(business.id);
    const flags = await Promise.all(['in_person_onboarding_review', 'no_documents_check', 'business_auto_check_failed'].map(kind => raiseFlag(business.id, kind)));
    await signAgreement(business);

    const outcome = await verifying.advanceToPendingTlCheckIfReady(business.id, fieldAgentId);
    expect(outcome).toMatchObject({ verificationStatus: 'verified' });
    const after = await prisma.business.findUniqueOrThrow({ where: { id: business.id } });
    expect(after).toMatchObject({ verificationStatus: 'verified', verifiedByStaffId: fieldAgentId, accountAgentId: fieldAgentId });
    expect(after.verifiedAt).not.toBeNull();
    expect(after.fieldVerifiedAt).not.toBeNull();

    for (const flag of flags) {
      const closed = await prisma.reviewFlag.findUniqueOrThrow({ where: { id: flag.id } });
      expect(closed.status).toBe('resolved');
      expect(closed.resolution).toBeTruthy();
    }
    const history = await prisma.statusHistory.findFirst({ where: { subjectType: 'business', subjectId: business.id, toStatus: 'verified' } });
    expect(history?.reason).toBe(FIELD_VISIT_VERIFIED_REASON);
    expect(await prisma.auditLog.count({ where: { action: 'business.verified_by_field_visit', entityCode: business.code } })).toBe(1);

    // Running it again changes nothing.
    expect(await verifying.verifyByFieldVisitIfReady(business.id, fieldAgentId)).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: 'business.verified_by_field_visit', entityCode: business.code } })).toBe(1);
  });

  it('rule 1: a visit flagged away from the pin, without a live photo, or by a call agent is no proof', async () => {
    const far = await makeBusiness({ verificationStatus: 'pending_visit' });
    await visitAtShop(far.id, fieldAgentId, { geofenceFlag: true });
    const notLive = await makeBusiness({ verificationStatus: 'pending_visit' });
    await visitAtShop(notLive.id, fieldAgentId, { photoLive: false });
    const byCallAgent = await makeBusiness({ verificationStatus: 'pending_visit' });
    await visitAtShop(byCallAgent.id, callAgentId);
    for (const business of [far, notLive, byCallAgent]) {
      await signAgreement(business);
      await verifying.advanceToPendingTlCheckIfReady(business.id, fieldAgentId);
      expect((await prisma.business.findUniqueOrThrow({ where: { id: business.id } })).verificationStatus).toBe('pending_visit');
    }
  });

  it('rule 2: signed with no visit and the automatic check failed → pending_visit with exactly one visit request, also when it runs again', async () => {
    const business = await makeBusiness({ verificationStatus: 'lead' });
    await signAgreement(business);
    const first = await verifying.advanceToPendingTlCheckIfReady(business.id, callAgentId);
    expect(first).toMatchObject({ verificationStatus: 'pending_visit' });
    const after = await prisma.business.findUniqueOrThrow({ where: { id: business.id } });
    expect(after.verificationStatus).toBe('pending_visit');
    expect(after.autoCheckStatus).toBe('failed');
    expect(await openRequests(business.id)).toBe(1);
    // No Team Lead item for it.
    expect(await prisma.reviewFlag.count({ where: { subjectType: 'business', subjectId: business.id, status: 'open', kind: 'business_auto_check_failed' } })).toBe(0);

    await verifying.advanceToPendingTlCheckIfReady(business.id, callAgentId);
    await verifying.advanceToPendingTlCheckIfReady(business.id, null);
    expect(await openRequests(business.id)).toBe(1);
    expect(await prisma.statusHistory.count({ where: { subjectType: 'business', subjectId: business.id, toStatus: 'pending_visit' } })).toBe(1);

    // The field agent then visits: verified, and the open request is cancelled.
    await visitAtShop(business.id);
    await verifying.advanceToPendingTlCheckIfReady(business.id, fieldAgentId);
    expect((await prisma.business.findUniqueOrThrow({ where: { id: business.id } })).verificationStatus).toBe('verified');
    expect(await openRequests(business.id)).toBe(0);
  });

  it('rule 4: the sweep verifies a business left in the Team Lead check that has the proof, sends one without it for a visit, leaves an unsigned one; a second run changes nothing', async () => {
    const withProof = await makeBusiness({ verificationStatus: 'pending_tl_check' });
    await signAgreement(withProof);
    await visitAtShop(withProof.id);
    const proofFlag = await raiseFlag(withProof.id, 'no_documents_check');
    const household = await makeBusiness({ verificationStatus: 'pending_tl_check', businessType: 'household' });
    await signAgreement(household);
    await visitAtShop(household.id);
    const withoutProof = await makeBusiness({ verificationStatus: 'pending_tl_check', documentsStatus: 'documented' });
    await signAgreement(withoutProof);
    const withoutFlag = await raiseFlag(withoutProof.id, 'business_auto_check_failed');
    const unsigned = await makeBusiness({ verificationStatus: 'pending_tl_check' });
    // Onboarded in person before 18 Dec, so it already sees candidates, but has no visit proof that counts now.
    const seesCandidates = await makeBusiness({ verificationStatus: 'pending_tl_check', documentsStatus: 'documented' });
    await signAgreement(seesCandidates);
    await prisma.business.update({ where: { id: seesCandidates.id }, data: { inPersonOnboardedAt: new Date() } });

    await verifying.sweepTeamLeadChecks();
    const status = async (id: string) => (await prisma.business.findUniqueOrThrow({ where: { id } })).verificationStatus;
    expect(await status(withProof.id)).toBe('verified');
    expect((await prisma.business.findUniqueOrThrow({ where: { id: withProof.id } })).verifiedByStaffId).toBe(fieldAgentId);
    expect((await prisma.reviewFlag.findUniqueOrThrow({ where: { id: proofFlag.id } })).status).toBe('resolved');
    expect(await status(household.id)).toBe('verified');
    expect(await status(withoutProof.id)).toBe('pending_visit');
    expect(await openRequests(withoutProof.id)).toBe(1);
    // It stays open until the visit verifies it.
    expect((await prisma.reviewFlag.findUniqueOrThrow({ where: { id: withoutFlag.id } })).status).toBe('open');
    expect(await status(unsigned.id)).toBe('pending_tl_check');
    // It keeps its status, so it keeps its candidates, and gets one visit request.
    expect(await status(seesCandidates.id)).toBe('pending_tl_check');
    expect(await openRequests(seesCandidates.id)).toBe(1);

    const ours = [withProof.id, household.id, withoutProof.id, unsigned.id, seesCandidates.id];
    const counts = async () => ({
      history: await prisma.statusHistory.count({ where: { subjectType: 'business', subjectId: { in: ours } } }),
      requests: await prisma.visitAssignment.count({ where: { businessId: { in: ours } } }),
      audits: await prisma.auditLog.count({ where: { entityCode: { in: [withProof.code, household.code, withoutProof.code, unsigned.code, seesCandidates.code] } } }),
    });
    const before = await counts();
    const second = await verifying.sweepTeamLeadChecks();
    expect(await counts()).toEqual(before);
    expect(second.verified + second.sentForVisit).toBe(0);
    expect(await status(unsigned.id)).toBe('pending_tl_check');
  });
});
