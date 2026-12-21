import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OtpService } from '../../common/otp/otp.service';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';
import { ConsentLinkService } from '../consent/consent-link.service';
import { BUSINESS_PHOTO_STORAGE, MemoryBusinessPhotoStorage } from './storefront-photo.storage';
import { gstinCheckCharacter } from './business-proofs';
import { businessCandidateAccess } from './business-candidate-access';
import { seedOwnerPhotos } from '../../test-support/owner-photos';
import { confirmVacancyForTest } from '../../test-support/confirm-vacancy';
import { FirstHireService } from '../first-hire/first-hire.service';
import { BusinessAutoCheckService } from './business-auto-check.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';

/**
 * Business automatic verification (Master Guide rev 211–212, 25 Nov): B1 owner photos, B3 the
 * automatic decision (pass, 200 m, duplicates, re-run when a proof is added), B4 the vacancy
 * check, B5 no visit request after a pass, B6 the shop check after the first interview, B9 the
 * small-business path, and the Team Lead's queue showing every item.
 */
describe('Business automatic verification (rev 211–212)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let otp: OtpService;
  let consentLinks: ConsentLinkService;
  const photoStorage = new MemoryBusinessPhotoStorage();
  const suffix = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const digits = String(Date.now()).slice(-6);
  let seq = 0;
  const staffIds: string[] = [];
  const businessIds: string[] = [];
  let teamLead: { id: string; token: string };
  let otherLead: { id: string; token: string };
  let callAgent: { id: string; token: string };
  let otherAgent: { id: string; token: string };
  let fieldAgent: { id: string; token: string };
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  // A tiny real JPEG header so the image type check passes.
  const jpeg = (n: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`photo-${suffix}-${n}-${Math.random()}`)]);

  /** A valid GSTIN with a fresh PAN part (state 29). */
  function gstin(): string {
    seq += 1;
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const pan = `${suffix.replace(/[^A-Z]/g, 'Q').slice(0, 3).padEnd(3, 'Q')}${letters[seq % letters.length]}${letters[(seq * 7) % letters.length]}${String(1000 + seq).slice(-4)}${letters[(seq * 3) % letters.length]}`;
    const first14 = `29${pan}1Z`;
    return `${first14}${gstinCheckCharacter(first14)}`;
  }

  async function makeBusiness(fields: Partial<{ gstNumber: string | null; mapsLatitude: number | null; mapsLongitude: number | null; fssaiNumber: string | null; businessType: string; runsFromHome: boolean; leadCreatedByStaffId: string }> = {}) {
    seq += 1;
    const business = await prisma.business.create({
      data: {
        code: `BZ-AV-${suffix}-${seq}`,
        name: `Auto Verify Shop ${suffix} ${seq}`,
        phone: `+9195${digits}${String(seq).padStart(2, '0')}`.slice(0, 13),
        phoneVerified: true,
        city: 'Bengaluru',
        ownerName: 'Ravi Kumar',
        contactRole: 'owner',
        latitude: 12.95,
        longitude: 77.6,
        verificationStatus: 'lead',
        leadChannel: 'phone_call',
        leadCreatedByStaffId: fields.leadCreatedByStaffId ?? callAgent.id,
        businessType: fields.businessType ?? 'restaurant',
        runsFromHome: fields.runsFromHome ?? false,
        gstNumber: fields.gstNumber === undefined ? gstin() : fields.gstNumber,
        fssaiNumber: fields.fssaiNumber ?? null,
        mapsLink: fields.mapsLatitude === null ? null : 'https://www.google.com/maps/place/Shop/@12.95,77.6,17z',
        mapsLatitude: fields.mapsLatitude === undefined ? 12.95 + seq * 0.01 : fields.mapsLatitude,
        mapsLongitude: fields.mapsLongitude === undefined ? 77.6 : fields.mapsLongitude,
      },
    });
    businessIds.push(business.id);
    return business;
  }

  /**
   * 18 Dec 2026 (owner: no Team Lead check): a business still waiting in pending_tl_check is one left
   * from before the decision. The tests of that queue (routing, Approve) put a business there directly.
   */
  async function leftFromBefore(businessId: string, extra: { documentsStatus?: string } = {}) {
    await prisma.business.update({ where: { id: businessId }, data: { verificationStatus: 'pending_tl_check', ...extra } });
  }

  /** A field agent's visit at the shop with GPS at the pin, the live board photo and his selfie (rule of 18 Dec 2026). */
  async function agentVisitAtShop(businessId: string, staffId: string, at: { latitude: number; longitude: number }) {
    return prisma.businessVisit.create({
      data: {
        businessId, staffId, latitude: at.latitude, longitude: at.longitude, shopName: 'Field shop', geofenceFlag: false,
        boardPhotoPath: `visits/${businessId}/board-fa.jpg`, selfieUrl: `visits/${businessId}/selfie-fa.jpg`, selfieHash: `hash-${businessId}`, photoLive: true,
        visitedAt: new Date(),
      },
    });
  }

  async function sign(businessId: string) {
    const link = await consentLinks.createAgreementLink(businessId, callAgent.id, 'en');
    const sent = await consentLinks.sendOtp(link.token);
    const code = (otp.getProvider() as MockOtpProvider).getCode(sent.requestId)!;
    await consentLinks.submitConsent({ token: link.token, otpRequestId: sent.requestId, otpCode: code, signedName: 'Ravi Kumar', purposes: ['agreement_terms', 'agreement_authority', 'call_recording'] });
    return link.token;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(BUSINESS_PHOTO_STORAGE)
      .useValue(photoStorage)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    otp = app.get(OtpService);
    consentLinks = app.get(ConsentLinkService);
    const createStaff = async (role: string, tag: string, lead?: string) => {
      const staff = await prisma.staff.create({
        data: { code: `AV-${tag}-${suffix}`, name: `Auto ${tag}`, email: `av_${tag.toLowerCase()}_${suffix.toLowerCase()}@laboura.local`, passwordHash: 'x', role, status: 'active', city: 'Bengaluru', teamLeadId: lead ?? null },
      });
      staffIds.push(staff.id);
      return { id: staff.id, token: jwt.sign({ sub: staff.id, role: staff.role, code: staff.code, email: staff.email }) };
    };
    teamLead = await createStaff('team_lead', 'TL');
    otherLead = await createStaff('team_lead', 'TL2');
    callAgent = await createStaff('call_agent', 'CA', teamLead.id);
    otherAgent = await createStaff('call_agent', 'CA2', otherLead.id);
    fieldAgent = await createStaff('field_agent', 'FA', teamLead.id);
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: businessIds } } });
    await prisma.payment.deleteMany({ where: { businessId: { in: businessIds } } }).catch(() => undefined);
    await prisma.callRecord.deleteMany({ where: { subjectType: 'business', subjectId: { in: businessIds }, provider: 'mock', providerCallId: { startsWith: 'av-' } } });
    await prisma.statusHistory.deleteMany({ where: { subjectType: 'business', subjectId: { in: businessIds } } });
    await prisma.visitAssignment.deleteMany({ where: { businessId: { in: businessIds } } }).catch(() => undefined);
    // The businesses stay (other rows point at them), so they are marked anonymised: the duplicate check skips
    // anonymised businesses, and a second run in the same database is not matched against this run's pins and addresses.
    await prisma.business.updateMany({ where: { id: { in: businessIds } }, data: { anonymisedAt: new Date() } }).catch(() => undefined);
    await app.close();
  });

  it('B1: the owner photo on the agreement link is camera only; the shop photo carries the location', async () => {
    const business = await makeBusiness();
    const link = await consentLinks.createAgreementLink(business.id, callAgent.id, 'en');
    await request(app.getHttpServer()).post(`/consent/${link.token}/owner-photo`)
      .field('kind', 'selfie').field('captureSource', 'gallery').attach('photo', jpeg(1), 'a.jpg').expect(400);
    await request(app.getHttpServer()).post(`/consent/${link.token}/owner-photo`)
      .field('kind', 'selfie').field('captureSource', 'live_camera').attach('photo', jpeg(2), 'a.jpg').expect(201);
    const shop = await request(app.getHttpServer()).post(`/consent/${link.token}/owner-photo`)
      .field('kind', 'shop').field('captureSource', 'live_camera').field('latitude', '12.9501').field('longitude', '77.6001').attach('photo', jpeg(3), 'b.jpg').expect(201);
    expect(shop.body).toMatchObject({ locationStatus: 'recorded', ownerPhotos: { selfie: true, shop: true } });
    const rows = await prisma.businessOwnerPhoto.findMany({ where: { businessId: business.id } });
    expect(rows.map((r) => r.kind).sort()).toEqual(['owner_selfie', 'shop_board']);
    expect(rows.every((r) => photoStorage.has(r.storagePath))).toBe(true);
    // Refused location: the photo is still taken.
    const refused = await request(app.getHttpServer()).post(`/consent/${link.token}/owner-photo`)
      .field('kind', 'shop').field('captureSource', 'live_camera').field('locationStatus', 'refused').attach('photo', jpeg(4), 'c.jpg').expect(201);
    expect(refused.body.locationStatus).toBe('refused');
  });

  it('B3 pass: signed with photos within 200 m of the Maps pin and 2 proofs → verified automatically, no visit request', async () => {
    const business = await makeBusiness();
    await prisma.visitAssignment.create({ data: { businessId: business.id, purpose: 'verification', status: 'pending' } });
    await seedOwnerPhotos(prisma, business.id, { at: { latitude: business.mapsLatitude! + 0.0005, longitude: business.mapsLongitude! } });
    await sign(business.id);
    const after = await prisma.business.findUniqueOrThrow({ where: { id: business.id } });
    expect(after).toMatchObject({ verificationStatus: 'verified', autoCheckStatus: 'passed', verifiedByStaffId: null, verificationPath: 'standard' });
    expect(after.autoVerifiedAt).not.toBeNull();
    expect(after.autoCheckDistanceMeters).toBeLessThan(200);
    // 1 Dec 2026: verified, but agreement 1.3 asks the ₹499 first hire before any candidate is shown.
    expect(businessCandidateAccess(after)).toEqual({ allowed: false, reason: 'first_hire_unpaid' });
    expect(businessCandidateAccess({ ...after, firstHirePaidAt: new Date() }).allowed).toBe(true);
    // No field visit is needed: the open request was cancelled and none was made.
    expect(await prisma.visitAssignment.count({ where: { businessId: business.id, status: { in: ['pending', 'assigned'] } } })).toBe(0);
    const history = await prisma.statusHistory.findFirst({ where: { subjectType: 'business', subjectId: business.id, toStatus: 'verified' } });
    expect(history).toMatchObject({ changedByStaffId: null });
    expect(history?.reason).toMatch(/Verified automatically/);
    expect(await prisma.auditLog.count({ where: { action: 'business.verified_automatically', entityCode: business.code, actorId: 'system' } })).toBe(1);
  });

  it("5 Dec 2026 (owner): a business a CEO account onboarded waits in the CEO queue, says so everywhere, and a CEO approves it", async () => {
    const ceo = await prisma.staff.create({
      data: { code: `AV-CEO-${suffix}`, name: `Auto CEO ${suffix}`, email: `av_ceo_${suffix.toLowerCase()}@laboura.local`, passwordHash: 'x', role: 'ceo', status: 'active', city: 'Bengaluru' },
    });
    staffIds.push(ceo.id);
    const ceoAuth = auth(jwt.sign({ sub: ceo.id, role: ceo.role, code: ceo.code, email: ceo.email }));
    const business = await makeBusiness({ leadCreatedByStaffId: ceo.id });
    await seedOwnerPhotos(prisma, business.id, { at: { latitude: business.mapsLatitude! + 260 / 111_195, longitude: business.mapsLongitude! } });
    await sign(business.id);
    // 18 Dec 2026: a failed check now waits for a field visit, not for a check; this one is left from before.
    expect((await prisma.business.findUniqueOrThrow({ where: { id: business.id } })).verificationStatus).toBe('pending_visit');
    await leftFromBefore(business.id);

    // The CEO's "To check": his own, first, with who onboarded it.
    const queue = await request(app.getHttpServer()).get('/ceo/business-checks').set(ceoAuth).expect(200);
    const row = queue.body.businesses.find((b: { id: string }) => b.id === business.id);
    expect(row).toMatchObject({ canDecide: true, waitingForYou: true, checkBy: { to: 'ceo', label: "Waiting for the CEO's check" }, onboardedBy: { name: `Auto CEO ${suffix}`, role: 'ceo' } });
    expect(queue.body.businesses[0].waitingForYou).toBe(true);
    // No Team Lead sees it (it is in nobody's team).
    const tlQueue = await request(app.getHttpServer()).get('/team-lead/business-checks').set(auth(teamLead.token)).expect(200);
    expect(tlQueue.body.businesses.some((b: { id: string }) => b.id === business.id)).toBe(false);
    // The status says whose check it is: list, profile, the "Waiting" tab.
    const list = await request(app.getHttpServer()).get('/ceo/businesses').query({ status: 'tl_review', search: business.code }).set(ceoAuth).expect(200);
    expect(list.body.rows.find((b: { id: string }) => b.id === business.id)).toMatchObject({ status: 'pending_tl_check', checkWaitingFor: "Waiting for the CEO's check" });
    const detail = await request(app.getHttpServer()).get(`/ceo/businesses/${business.id}`).set(ceoAuth).expect(200);
    expect(detail.body.check).toMatchObject({ to: 'ceo', label: "Waiting for the CEO's check", onboardedBy: { role: 'ceo' } });
    const waiting = await request(app.getHttpServer()).get('/ceo/businesses/waiting').set(ceoAuth).expect(200);
    expect(waiting.body.rows.find((b: { id: string }) => b.id === business.id)).toMatchObject({ waitingFor: 'tl_review', checkWaitingFor: "Waiting for the CEO's check" });

    // An agent's business still waits for his Team Lead (and is not the CEO's own).
    const agentBusiness = await makeBusiness();
    await seedOwnerPhotos(prisma, agentBusiness.id, { at: { latitude: agentBusiness.mapsLatitude! + 260 / 111_195, longitude: agentBusiness.mapsLongitude! } });
    await sign(agentBusiness.id);
    await leftFromBefore(agentBusiness.id);
    const again = await request(app.getHttpServer()).get('/ceo/business-checks').set(ceoAuth).expect(200);
    expect(again.body.businesses.find((b: { id: string }) => b.id === agentBusiness.id)).toMatchObject({ waitingForYou: false, checkBy: { to: 'team_lead', label: "Waiting for the Team Lead's check (Auto TL)" } });
    const tlAgain = await request(app.getHttpServer()).get('/team-lead/business-checks').set(auth(teamLead.token)).expect(200);
    expect(tlAgain.body.businesses.find((b: { id: string }) => b.id === agentBusiness.id)).toMatchObject({ waitingForYou: true, canDecide: true });

    // A CEO may approve one a CEO account onboarded; nothing was approved by itself.
    await request(app.getHttpServer()).post(`/businesses/${business.id}/verification/approve`).set(ceoAuth).send({}).expect(201);
    expect(await prisma.business.findUniqueOrThrow({ where: { id: business.id } })).toMatchObject({ verificationStatus: 'verified', verifiedByStaffId: ceo.id });
    expect((await prisma.business.findUniqueOrThrow({ where: { id: agentBusiness.id } })).verificationStatus).toBe('pending_tl_check');
  });

  it('C2-15 (owner, 5 Dec 2026): a check routed to the CEO is cleared by a CEO with a written reason (override, audited); nobody else can', async () => {
    const mk = async (role: string, tag: string, extra: { reportsToId?: string; isOwnerAccount?: boolean } = {}) => {
      const staff = await prisma.staff.create({
        data: { code: `AV-${tag}-${suffix}`, name: `Auto ${tag} ${suffix}`, email: `av_${tag.toLowerCase()}_${suffix.toLowerCase()}@laboura.local`, passwordHash: 'x', role, status: 'active', city: 'Bengaluru', reportsToId: extra.reportsToId ?? null, isOwnerAccount: extra.isOwnerAccount ?? false },
      });
      staffIds.push(staff.id);
      return { id: staff.id, auth: auth(jwt.sign({ sub: staff.id, role: staff.role, code: staff.code, email: staff.email })) };
    };
    const ceo = await mk('ceo', 'OVCEO');
    const manager = await mk('manager', 'OVMG', { reportsToId: ceo.id });
    const owner = await mk('field_agent', 'OVOWN', { reportsToId: ceo.id, isOwnerAccount: true });
    // Like Reddy mess: an owner account's small business without documents.
    const business = await makeBusiness({ gstNumber: null, mapsLatitude: null, mapsLongitude: null, leadCreatedByStaffId: owner.id });
    await seedOwnerPhotos(prisma, business.id, { at: { latitude: 12.95, longitude: 77.6 } });
    await sign(business.id);
    expect(await prisma.business.findUniqueOrThrow({ where: { id: business.id } })).toMatchObject({ verificationStatus: 'pending_visit', verificationPath: 'small_business' });
    // Left from before 18 Dec 2026, waiting in the CEO queue.
    await leftFromBefore(business.id, { documentsStatus: 'no_documents' });
    const approve = (who: Record<string, string>, body: object, id = business.id) => request(app.getHttpServer()).post(`/businesses/${id}/verification/approve`).set(who).send(body);

    // The CEO's queue still offers the override for it.
    const row = (await request(app.getHttpServer()).get('/ceo/business-checks').set(ceo.auth).expect(200)).body.businesses.find((b: { id: string }) => b.id === business.id);
    expect(row).toMatchObject({ checkBy: { to: 'ceo' }, waitingForYou: true, ceoOverride: { minReason: 10 } });
    expect(row.ceoOverride.checks.map((c: { key: string }) => c.key)).toContain('spoke_to_owner');
    // A Manager cannot override; a short reason or an unknown tick is refused.
    // (A business outside the Manager's tree is already 404 for him; the service refuses any Manager with CEO_OVERRIDE_ONLY.)
    const byManager = await approve(manager.auth, { override: { reason: 'Known to me personally for years' } });
    expect([403, 404]).toContain(byManager.status);
    if (byManager.status === 403) expect(byManager.body.code).toBe('CEO_OVERRIDE_ONLY');
    expect((await prisma.business.findUniqueOrThrow({ where: { id: business.id } })).verificationStatus).toBe('pending_tl_check');
    expect((await approve(ceo.auth, { override: { reason: 'ok' } }).expect(400)).body.message).toMatch(/at least 10/);
    await approve(ceo.auth, { override: { reason: 'Known to me personally for years', verified: ['made_up'] } }).expect(400);
    // A business whose check waits for a Team Lead keeps the usual path, even for the CEO.
    const agentBusiness = await makeBusiness({ gstNumber: null, mapsLatitude: null, mapsLongitude: null });
    await seedOwnerPhotos(prisma, agentBusiness.id, { at: { latitude: 12.95, longitude: 77.6 } });
    await sign(agentBusiness.id);
    await leftFromBefore(agentBusiness.id, { documentsStatus: 'no_documents' });
    expect((await approve(ceo.auth, { override: { reason: 'Known to me personally for years' } }, agentBusiness.id).expect(403)).body.code).toBe('CHECK_NOT_ROUTED_TO_CEO');
    const tlRow = (await request(app.getHttpServer()).get('/ceo/business-checks').set(ceo.auth).expect(200)).body.businesses.find((b: { id: string }) => b.id === agentBusiness.id);
    expect(tlRow.ceoOverride).toBeNull();

    // The CEO approves with a reason and what he verified: verified, audited as an override.
    await approve(ceo.auth, { override: { reason: 'Spoke to the owner and visited the mess myself', verified: ['spoke_to_owner', 'workplace_seen'] } }).expect(201);
    expect(await prisma.business.findUniqueOrThrow({ where: { id: business.id } })).toMatchObject({ verificationStatus: 'verified', verifiedByStaffId: ceo.id });
    const overrideRow = await prisma.auditLog.findFirst({ where: { action: 'business.verification_ceo_override', entityCode: business.code } });
    expect(overrideRow).toMatchObject({ actorId: ceo.id, reason: 'Spoke to the owner and visited the mess myself' });
    const approved = await prisma.auditLog.findFirst({ where: { action: 'business.verification_approved', entityCode: business.code } });
    expect(approved?.after).toMatchObject({ ceoOverride: true, verifiedByCeo: ['Spoke to the owner', 'Saw the workplace (visit, photo or video)'] });
    // 18 Dec 2026: nothing is skipped any more — Approve no longer needs the call or the small-business steps.
    expect(approved?.after).not.toHaveProperty('overrideSkipped');
    expect((await prisma.business.findUniqueOrThrow({ where: { id: agentBusiness.id } })).verificationStatus).toBe('pending_tl_check');
    // ... so its Team Lead approves the agent's no-documents small business with a plain Approve: no call, no steps.
    await approve(auth(teamLead.token), {}, agentBusiness.id).expect(201);
    expect(await prisma.business.findUniqueOrThrow({ where: { id: agentBusiness.id } })).toMatchObject({ verificationStatus: 'verified', verifiedByStaffId: teamLead.id });
  });

  it("B3 fail (18 Dec 2026): the shop photo 260 m from the pin → recorded, pending_visit with one visit request, no Team Lead item; the field agent's visit verifies it", async () => {
    const business = await makeBusiness();
    await seedOwnerPhotos(prisma, business.id, { at: { latitude: business.mapsLatitude! + 260 / 111_195, longitude: business.mapsLongitude! } });
    await sign(business.id);
    const after = await prisma.business.findUniqueOrThrow({ where: { id: business.id } });
    expect(after).toMatchObject({ verificationStatus: 'pending_visit', autoCheckStatus: 'failed' });
    expect(JSON.stringify(after.autoCheckReasons)).toMatch(/more than 200 m/);
    expect(await prisma.reviewFlag.count({ where: { kind: 'business_auto_check_failed', subjectId: business.id, status: 'open' } })).toBe(0);
    expect(await prisma.visitAssignment.count({ where: { businessId: business.id, purpose: 'verification', status: 'pending' } })).toBe(1);
    expect(businessCandidateAccess(after).allowed).toBe(false);
    // Nothing waits for a Team Lead.
    const queue = await request(app.getHttpServer()).get('/team-lead/business-checks').set(auth(teamLead.token)).expect(200);
    expect(queue.body.businesses.some((b: { id: string }) => b.id === business.id)).toBe(false);
    // TL owner photos: another team's business is 404
    await request(app.getHttpServer()).get(`/team-lead/businesses/${business.id}/owner-photos`).set(auth(otherLead.token)).expect(404);
    const photos = await request(app.getHttpServer()).get(`/team-lead/businesses/${business.id}/owner-photos`).set(auth(teamLead.token)).expect(200);
    expect(photos.body).toMatchObject({ selfie: { kind: 'owner_selfie' }, shop: { kind: 'shop_board' } });

    // The field agent visits the shop (GPS at the pin, live photos): verified, no Team Lead.
    await agentVisitAtShop(business.id, fieldAgent.id, { latitude: 12.95, longitude: 77.6 });
    const verifying = app.get((await import('./business-verification.service')).BusinessVerificationService);
    await verifying.advanceToPendingTlCheckIfReady(business.id, fieldAgent.id);
    expect(await prisma.business.findUniqueOrThrow({ where: { id: business.id } })).toMatchObject({ verificationStatus: 'verified', verifiedByStaffId: fieldAgent.id, accountAgentId: fieldAgent.id });
    expect(await prisma.visitAssignment.count({ where: { businessId: business.id, status: { in: ['pending', 'assigned'] } } })).toBe(0);
  });

  /** Rev 213: a field agent's in-person visit — board photo with GPS and his selfie at the board. */
  async function fieldVisit(businessId: string, at: { latitude: number; longitude: number }, extra: { gpsSuspect?: boolean } = {}) {
    return prisma.businessVisit.create({
      data: {
        businessId, staffId: callAgent.id, latitude: at.latitude, longitude: at.longitude, shopName: 'Field shop',
        boardPhotoPath: `visits/${businessId}/board.jpg`, selfieUrl: `visits/${businessId}/selfie.jpg`, photoLive: true,
        gpsSuspect: extra.gpsSuspect ?? false, visitedAt: new Date(),
      },
    });
  }

  it('rev 213: onboarded in the field — the visit photos count; no owner photos, signing works, verified automatically', async () => {
    const business = await makeBusiness();
    await fieldVisit(business.id, { latitude: business.mapsLatitude! + 0.0005, longitude: business.mapsLongitude! });
    const link = await consentLinks.createAgreementLink(business.id, callAgent.id, 'en');
    const page = await request(app.getHttpServer()).get(`/consent/${link.token}`).expect(200);
    expect(page.body.ownerPhotos).toMatchObject({ selfie: true, shop: true, fromFieldVisit: true });
    // Sign on the same link (a second link within a minute is refused).
    const sent = await consentLinks.sendOtp(link.token);
    const code = (otp.getProvider() as MockOtpProvider).getCode(sent.requestId)!;
    await consentLinks.submitConsent({ token: link.token, otpRequestId: sent.requestId, otpCode: code, signedName: 'Ravi Kumar', purposes: ['agreement_terms', 'agreement_authority', 'call_recording'] });
    const after = await prisma.business.findUniqueOrThrow({ where: { id: business.id } });
    expect(after).toMatchObject({ verificationStatus: 'verified', autoCheckStatus: 'passed' });
    expect(JSON.stringify(after.autoCheckReasons)).toMatch(/in-person visit/);
    expect(await prisma.businessOwnerPhoto.count({ where: { businessId: business.id } })).toBe(0);
  });

  it('rev 213: the visit GPS is checked against the Maps pin; a GPS-suspect visit does not count', async () => {
    const far = await makeBusiness();
    await fieldVisit(far.id, { latitude: far.mapsLatitude! + 400 / 111_195, longitude: far.mapsLongitude! });
    await sign(far.id);
    const farAfter = await prisma.business.findUniqueOrThrow({ where: { id: far.id } });
    // 18 Dec 2026: no field agent's proof (the visit is far from the Maps pin and not a field agent's) → a visit, not a check.
    expect(farAfter.verificationStatus).toBe('pending_visit');
    expect(JSON.stringify(farAfter.autoCheckReasons)).toMatch(/more than 200 m/);

    const suspect = await makeBusiness();
    await fieldVisit(suspect.id, { latitude: suspect.mapsLatitude!, longitude: suspect.mapsLongitude! }, { gpsSuspect: true });
    const link = await consentLinks.createAgreementLink(suspect.id, callAgent.id, 'en');
    const page = await request(app.getHttpServer()).get(`/consent/${link.token}`).expect(200);
    expect(page.body.ownerPhotos).toMatchObject({ selfie: false, shop: false, fromFieldVisit: false });
  });

  it('B3 duplicates: the same GST as another business fails the check', async () => {
    const first = await makeBusiness();
    const twin = await makeBusiness({ gstNumber: first.gstNumber });
    await seedOwnerPhotos(prisma, twin.id, { at: { latitude: twin.mapsLatitude!, longitude: twin.mapsLongitude! } });
    await sign(twin.id);
    const after = await prisma.business.findUniqueOrThrow({ where: { id: twin.id } });
    expect(after).toMatchObject({ verificationStatus: 'pending_visit', autoCheckStatus: 'failed' });
    expect(JSON.stringify(after.autoCheckReasons)).toContain(`Same GST number as ${first.code}`);
  });

  it('21 Dec 2026: a second business at the same address (other phone, no documents) raises the duplicate flag and holds the ₹499 first hire for a Team Lead; 15% stays open', async () => {
    // A street of this run only, and pins away from every other test's, so earlier runs never match.
    const street = `${suffix} Main Road, Jayanagar`;
    // The first owner typed the PIN code with a space; the relative without one.
    const address = { pincode: '560 041', shopNumber: '12', street };
    const away = () => ({ latitude: 14 + Math.random(), longitude: 76 + Math.random() });
    const first = await makeBusiness({ mapsLatitude: null });
    await prisma.business.update({ where: { id: first.id }, data: { ...address, ...away() } });
    const twin = await makeBusiness({ gstNumber: null, mapsLatitude: null });
    // The relative types it a little differently: "No. 12", "9th cross jayanagar".
    await prisma.business.update({ where: { id: twin.id }, data: { pincode: '560041', shopNumber: 'No 12', street: street.toLowerCase().replace(',', ''), ...away() } });
    // A different shop at the same PIN code stays clear.
    const neighbour = await makeBusiness({ gstNumber: null, mapsLatitude: null });
    await prisma.business.update({ where: { id: neighbour.id }, data: { pincode: '560041', shopNumber: '40', street: `${suffix} Cross, Jayanagar`, ...away() } });
    for (const b of [twin, neighbour]) await seedOwnerPhotos(prisma, b.id, { at: { latitude: 12.95, longitude: 77.6 } });
    await sign(twin.id);
    await sign(neighbour.id);

    const after = await prisma.business.findUniqueOrThrow({ where: { id: twin.id } });
    expect(after).toMatchObject({ autoCheckStatus: 'failed' });
    expect(JSON.stringify(after.autoCheckReasons)).toContain(`Same address as ${first.code}`);
    expect(after.verificationStatus).not.toBe('rejected');
    const flag = await prisma.reviewFlag.findFirstOrThrow({ where: { kind: 'duplicate_business', subjectId: twin.id, status: 'open' } });
    expect(flag.details).toMatchObject({ matchedBusinessCode: first.code, matchTypes: ['same_address'], holdsFirstHire: true });
    expect(flag.raisedForStaffId).toBe(callAgent.id);
    expect(await prisma.reviewFlag.count({ where: { kind: 'duplicate_business', subjectId: neighbour.id } })).toBe(0);
    // The check running again (a proof added later) raises no second flag.
    await app.get(BusinessAutoCheckService).run(twin.id, 'proof added');
    expect(await prisma.reviewFlag.count({ where: { kind: 'duplicate_business', subjectId: twin.id } })).toBe(1);
    // The first owner signing after the twin sees the same-address reason, but his ₹499 is not held: he came first.
    await seedOwnerPhotos(prisma, first.id, { at: { latitude: 12.95, longitude: 77.6 } });
    await sign(first.id);
    expect(JSON.stringify((await prisma.business.findUniqueOrThrow({ where: { id: first.id } })).autoCheckReasons)).toContain(`Same address as ${twin.code}`);
    expect(await prisma.reviewFlag.count({ where: { kind: 'duplicate_business', subjectId: first.id } })).toBe(0);
    expect(await app.get(FirstHireService).status(first.id)).toMatchObject({ heldForReview: false });

    const firstHire = app.get(FirstHireService);
    const agent = { id: callAgent.id, role: 'call_agent' };
    expect(await firstHire.status(twin.id)).toMatchObject({ heldForReview: true, plan: 'starter', paid: false });
    const held = await firstHire.requestPayment(twin.id, agent).catch((e: { getResponse: () => unknown }) => e.getResponse());
    expect(held).toMatchObject({ statusCode: 409, code: 'FIRST_HIRE_HELD_FOR_REVIEW' });
    expect(await prisma.payment.count({ where: { businessId: twin.id } })).toBe(0);
    // The neighbour is asked the ₹499 as usual.
    expect(await firstHire.status(neighbour.id)).toMatchObject({ heldForReview: false });
    // 15% with the guarantee is open meanwhile (the ₹499 then counts toward the 15%); going back to ₹499 waits.
    await firstHire.choosePlan(twin.id, 'guarantee', agent);
    await expect(firstHire.requestPayment(twin.id, agent)).resolves.toMatchObject({ amountPaise: expect.any(Number) });
    await expect(firstHire.choosePlan(twin.id, 'starter', agent)).rejects.toThrow('Team Lead checks it');
    // The Team Lead finds two real shops and dismisses the flag: the ₹499 plan opens again.
    await app.get(ReviewFlagService).resolve(flag.id, { id: teamLead.id, role: 'team_lead' }, { status: 'dismissed', resolution: 'Two different shops in the same building, checked on a call' });
    await expect(firstHire.choosePlan(twin.id, 'starter', agent)).resolves.toMatchObject({ plan: 'starter', heldForReview: false });
  });

  it('21 Dec 2026: two shops of one area with no pin of their own (the app sent the area\'s centre) are not the same address', async () => {
    const centre = { latitude: 15 + Math.random(), longitude: 75 + Math.random() };
    const area = await prisma.area.create({ data: { name: `AV Area ${suffix}`, nameKey: `av area ${suffix.toLowerCase()}`, pincode: '560041', ...centre } });
    try {
      const one = await makeBusiness({ gstNumber: null, mapsLatitude: null });
      const two = await makeBusiness({ gstNumber: null, mapsLatitude: null });
      await prisma.business.update({ where: { id: one.id }, data: { pincode: '560041', shopNumber: '3', street: `${suffix} Bazaar Street`, ...centre } });
      await prisma.business.update({ where: { id: two.id }, data: { pincode: '560041', shopNumber: '88', street: `${suffix} Temple Road`, ...centre } });
      await seedOwnerPhotos(prisma, two.id, { at: { latitude: 12.95, longitude: 77.6 } });
      await sign(two.id);
      const after = await prisma.business.findUniqueOrThrow({ where: { id: two.id } });
      expect(JSON.stringify(after.autoCheckReasons)).not.toContain(one.code);
      expect(await prisma.reviewFlag.count({ where: { kind: 'duplicate_business', subjectId: two.id } })).toBe(0);
      expect(await app.get(FirstHireService).status(two.id)).toMatchObject({ heldForReview: false });
    } finally {
      await prisma.area.delete({ where: { id: area.id } });
    }
  });

  it('B3 again when a missing proof is added: 1 proof fails, adding the Maps link verifies it automatically', async () => {
    const business = await makeBusiness({ mapsLatitude: null, mapsLongitude: null });
    await seedOwnerPhotos(prisma, business.id, { at: { latitude: 12.9716, longitude: 77.5946 } });
    await sign(business.id);
    expect((await prisma.business.findUniqueOrThrow({ where: { id: business.id } })).verificationStatus).toBe('pending_visit');
    // An agent of another team cannot add it; the business's Team Lead can.
    await request(app.getHttpServer()).post(`/businesses/${business.id}/proofs`).set(auth(otherAgent.token)).send({ mapsLink: 'https://www.google.com/maps/place/X/@12.9716,77.5946,17z' }).expect(403);
    await request(app.getHttpServer()).post(`/businesses/${business.id}/proofs`).set(auth(teamLead.token))
      .send({ mapsLink: 'https://www.google.com/maps/place/X/@12.9716,77.5946,17z' }).expect(201);
    const after = await prisma.business.findUniqueOrThrow({ where: { id: business.id } });
    expect(after).toMatchObject({ verificationStatus: 'verified', autoCheckStatus: 'passed', mapsLatitude: 12.9716 });
    expect(await prisma.reviewFlag.count({ where: { kind: 'business_auto_check_failed', subjectId: business.id, status: 'open' } })).toBe(0);
    // The visit asked for while it waited is no longer needed.
    expect(await prisma.visitAssignment.count({ where: { businessId: business.id, status: { in: ['pending', 'assigned'] } } })).toBe(0);
  });

  it('B4: a vacancy with more than 5 openings waits for the Team Lead before candidates; approved, it opens', async () => {
    const business = await makeBusiness();
    await prisma.business.update({ where: { id: business.id }, data: { verificationStatus: 'verified', verifiedAt: new Date() } });
    const vacancy = await prisma.vacancy.create({
      data: { code: `VC-AV-${suffix}`, city: 'Bengaluru', businessId: business.id, capturedByStaffId: callAgent.id, tradeSkill: 'Helper', headcount: 6, salaryMinPaise: 1500000, salaryMaxPaise: 1600000, salaryPeriod: 'monthly', shift: 'day', status: 'awaiting_confirmation' },
    });
    await confirmVacancyForTest(app, vacancy);
    const held = await prisma.vacancy.findUniqueOrThrow({ where: { id: vacancy.id } });
    expect(held.status).toBe('pending_tl_check');
    expect(JSON.stringify(held.tlCheckReasons)).toMatch(/6 openings/);
    await request(app.getHttpServer()).get(`/vacancies/${vacancy.id}/candidates`).set(auth(callAgent.token)).expect(400);
    const queue = await request(app.getHttpServer()).get('/team-lead/business-checks').set(auth(teamLead.token)).expect(200);
    expect(queue.body.vacancies.some((v: { id: string }) => v.id === vacancy.id)).toBe(true);
    await request(app.getHttpServer()).post(`/vacancies/${vacancy.id}/tl-check`).set(auth(otherLead.token)).send({ decision: 'approve' }).expect(403);
    await request(app.getHttpServer()).post(`/vacancies/${vacancy.id}/tl-check`).set(auth(teamLead.token)).send({ decision: 'approve' }).expect(201);
    expect((await prisma.vacancy.findUniqueOrThrow({ where: { id: vacancy.id } })).status).toBe('open');
  });

  it('B6: "No" to the shop question pauses the business, raises the Team Lead item and asks for a visit', async () => {
    const business = await makeBusiness();
    await prisma.business.update({ where: { id: business.id }, data: { verificationStatus: 'verified', verifiedAt: new Date() } });
    const vacancy = await prisma.vacancy.create({ data: { code: `VC-AV6-${suffix}`, city: 'Bengaluru', businessId: business.id, tradeSkill: 'Helper', headcount: 1, salaryMinPaise: 1500000, status: 'open' } });
    const seeker = await prisma.jobSeeker.create({ data: { code: `JS-AV-${suffix}`, name: 'Shop Check Candidate', phone: `+9194${digits}11`.slice(0, 13), status: 'active', minSalary: 1000000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00' } });
    const slot = await prisma.vacancyInterviewSlot.create({ data: { vacancyId: vacancy.id, startsAt: new Date(Date.now() - 3 * 3600_000), endsAt: new Date(Date.now() - 2 * 3600_000), capacity: 1 } });
    const interview = await prisma.interview.create({
      data: {
        code: `IV-AV-${suffix}`, vacancyId: vacancy.id, businessId: business.id, jobSeekerId: seeker.id, vacancyInterviewSlotId: slot.id,
        slotStartsAt: slot.startsAt, slotEndsAt: slot.endsAt, proposedByStaffId: callAgent.id, suitabilitySnapshot: {}, offerSentAt: new Date(),
        replyDueAt: new Date(), resultDueAt: new Date(Date.now() + 3600_000), status: 'confirmed', resultRequestSentAt: new Date(), candidateCheckAnswer: 'no_answer', shopCheckAsked: true,
      },
    });
    // shop check: another agent's call is refused (403)
    const call = await prisma.callRecord.create({ data: { code: `CL-AV-${suffix}`, provider: 'mock', providerCallId: `pc-${suffix}`, providerStatus: 'completed', staffId: callAgent.id, subjectType: 'job_seeker', subjectId: seeker.id, direction: 'outbound', purpose: 'general', answered: true, startedAt: new Date() } });
    await request(app.getHttpServer()).post(`/interviews/${interview.id}/shop-check`).set(auth(otherAgent.token)).send({ answer: 'no', note: 'Said no shop', callRecordId: call.id }).expect(403);

    const token = await consentLinks.createInterviewActionToken(interview.id, 'candidate_check', seeker.phone, new Date(Date.now() + 3600_000));
    const page = await request(app.getHttpServer()).get(`/interviews/check/${token}`).set('Accept', 'application/json').expect(200);
    expect(page.body.askShopCheck).toBe(true);
    await request(app.getHttpServer()).post(`/interviews/check/${token}`).send({ answer: 'yes', shopAnswer: 'no' }).expect(201);
    const after = await prisma.business.findUniqueOrThrow({ where: { id: business.id } });
    expect(after.pausedAt).not.toBeNull();
    expect(after.pausedByStaffId).toBeNull();
    expect(businessCandidateAccess(after)).toEqual({ allowed: false, reason: 'paused' });
    expect(await prisma.reviewFlag.count({ where: { kind: 'candidate_shop_report', subjectId: business.id } })).toBe(1);
    expect(await prisma.visitAssignment.count({ where: { businessId: business.id, purpose: 'candidate_report', status: 'pending' } })).toBe(1);
    expect((await prisma.interview.findUniqueOrThrow({ where: { id: interview.id } }))).toMatchObject({ shopCheckAnswer: 'no', shopCheckChannel: 'link' });
    await prisma.interview.deleteMany({ where: { id: interview.id } });
    await prisma.vacancyInterviewSlot.deleteMany({ where: { id: slot.id } });
    await prisma.callRecord.deleteMany({ where: { id: call.id } });
  });

  it('B9 (18 Dec 2026): fewer than 2 proofs → the small-business path; a visit is asked for, and a business left in the check is approved with no Team Lead steps', async () => {
    const business = await makeBusiness({ gstNumber: null, mapsLatitude: null, mapsLongitude: null });
    const link = await consentLinks.createAgreementLink(business.id, callAgent.id, 'en');
    const state0 = await request(app.getHttpServer()).get(`/consent/${link.token}/small-business`).expect(200);
    expect(state0.body).toMatchObject({ required: true });
    // The workspace photo counts as the second photo here.
    await request(app.getHttpServer()).post(`/consent/${link.token}/owner-photo`).field('kind', 'selfie').field('captureSource', 'live_camera').attach('photo', jpeg(10), 'a.jpg').expect(201);
    await request(app.getHttpServer()).post(`/consent/${link.token}/owner-photo`).field('kind', 'shop').field('shopVariant', 'workspace').field('captureSource', 'live_camera')
      .field('latitude', '12.95').field('longitude', '77.6').attach('photo', jpeg(11), 'b.jpg').expect(201);
    const sent = await consentLinks.sendOtp(link.token);
    const code = (otp.getProvider() as MockOtpProvider).getCode(sent.requestId)!;
    await consentLinks.submitConsent({ token: link.token, otpRequestId: sent.requestId, otpCode: code, signedName: 'Ravi Kumar', purposes: ['agreement_terms', 'agreement_authority', 'call_recording'] });
    const signed = await prisma.business.findUniqueOrThrow({ where: { id: business.id } });
    expect(signed).toMatchObject({ verificationStatus: 'pending_visit', verificationPath: 'small_business' });
    expect(JSON.stringify(signed.autoCheckReasons)).toMatch(/small business checks instead/);
    expect(await prisma.visitAssignment.count({ where: { businessId: business.id, purpose: 'verification', status: 'pending' } })).toBe(1);

    // The owner's steps still work on the signed (used) link.
    await request(app.getHttpServer()).post(`/consent/${link.token}/small-business/other-id`).field('idType', 'pan').field('idNumber', 'ABCDE1234F').field('nameOnId', 'Ravi Kumar')
      .field('captureSource', 'live_camera').attach('photo', jpeg(12), 'id.jpg').expect(201);
    await request(app.getHttpServer()).post(`/consent/${link.token}/small-business/address-proof`).field('docType', 'electricity_bill').field('captureSource', 'live_camera').attach('photo', jpeg(13), 'bill.jpg').expect(201);
    await request(app.getHttpServer()).post(`/consent/${link.token}/small-business/business-proof`).send({ kind: 'bank_upi', value: '123456789012' }).expect(201);
    const check = await prisma.businessOwnerCheck.findUniqueOrThrow({ where: { businessId: business.id } });
    expect(check).toMatchObject({ idType: 'pan', idLast4: '234F', idResult: 'pending', addressResult: 'pending', businessProofValue: 'Account ending 9012' });
    expect(photoStorage.has(check.idPhotoPath!)).toBe(true);
    // Still pending_visit, with the one request (the owner's steps never make a second one).
    expect(await prisma.visitAssignment.count({ where: { businessId: business.id, status: { in: ['pending', 'assigned'] } } })).toBe(1);
    // Left from before 18 Dec 2026 in the Team Lead's check (no documents at all):
    await leftFromBefore(business.id, { documentsStatus: 'no_documents' });

    const queue = await request(app.getHttpServer()).get('/team-lead/business-checks').set(auth(teamLead.token)).expect(200);
    const row = queue.body.businesses.find((b: { id: string }) => b.id === business.id);
    expect(row.smallBusiness).toMatchObject({ idPhotoWaiting: true, addressPhotoWaiting: true });
    expect(row.smallBusiness.missing).toEqual(expect.arrayContaining(['the video call with the Team Lead']));
    // 1 Dec (owner): another business owner with the same ID (type + last 4) is a warning on the check.
    expect(row.smallBusiness.sameIdAs).toBeNull();
    const twin = await makeBusiness();
    await prisma.businessOwnerCheck.create({ data: { businessId: twin.id, idMethod: 'other_id', idType: 'pan', idLast4: '234F', idResult: 'verified' } });
    const twinRow = (await request(app.getHttpServer()).get('/team-lead/business-checks').set(auth(teamLead.token)).expect(200)).body.businesses.find((b: { id: string }) => b.id === business.id);
    expect(twinRow.smallBusiness.sameIdAs.businesses.length + twinRow.smallBusiness.sameIdAs.otherBusinesses).toBe(1);
    await prisma.businessOwnerCheck.delete({ where: { businessId: twin.id } });

    // ... the queue no longer asks for a verification call, and Approve needs none of the Team Lead's steps.
    expect(row).not.toHaveProperty('verificationCall');
    await request(app.getHttpServer()).post(`/businesses/${business.id}/verification/approve`).set(auth(teamLead.token)).send({}).expect(201);
    expect(await prisma.business.findUniqueOrThrow({ where: { id: business.id } })).toMatchObject({ verificationStatus: 'verified', verifiedByStaffId: teamLead.id });
    expect(await prisma.businessOwnerCheck.findUniqueOrThrow({ where: { businessId: business.id } })).toMatchObject({ idResult: 'pending', addressResult: 'pending', videoCallDoneAt: null });
  });

  it('households keep the visit: never checked automatically; signed, a visit is asked for (18 Dec 2026) and the field agent\'s visit verifies it', async () => {
    const household = await makeBusiness({ businessType: 'household' });
    await seedOwnerPhotos(prisma, household.id, { at: { latitude: household.mapsLatitude!, longitude: household.mapsLongitude! } });
    await sign(household.id);
    const after = await prisma.business.findUniqueOrThrow({ where: { id: household.id } });
    expect(after.verificationStatus).toBe('pending_visit');
    expect(after.autoCheckStatus).toBeNull();
    expect(await prisma.visitAssignment.count({ where: { businessId: household.id, purpose: 'verification', status: 'pending' } })).toBe(1);
    await agentVisitAtShop(household.id, fieldAgent.id, { latitude: 12.95, longitude: 77.6 });
    const verifying = app.get((await import('./business-verification.service')).BusinessVerificationService);
    expect(await verifying.advanceToPendingTlCheckIfReady(household.id, fieldAgent.id)).toMatchObject({ verificationStatus: 'verified' });
    expect(await prisma.business.findUniqueOrThrow({ where: { id: household.id } })).toMatchObject({ verificationStatus: 'verified', verifiedByStaffId: fieldAgent.id });
  });
});
