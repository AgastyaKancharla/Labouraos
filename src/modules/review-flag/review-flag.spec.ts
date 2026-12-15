import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { OtpService } from '../../common/otp/otp.service';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';
import { ReviewFlagService } from './review-flag.service';
import { REVIEW_FLAG_KINDS, ReviewFlagKind } from './review-flag.constants';

describe('Phase 9 Task 8: Review Flags', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;
  let otpService: OtpService;
  let reviewFlagService: ReviewFlagService;

  let ceoToken: string;
  let managerToken: string;
  let teamLead1Token: string;
  let teamLead2Token: string;
  let callAgentToken: string;
  let fieldAgent1Token: string;
  let fieldAgent2Token: string;
  let financeToken: string;

  let teamLead1StaffId: string;
  let fieldAgent1StaffId: string;
  let fieldAgent2StaffId: string;

  const KORA_LAT = 12.9352;
  const KORA_LON = 77.6245;
  const KORA_NEAR_LAT = 12.9354;
  const KORA_NEAR_LON = 77.6246;
  const KORA_FAR_LAT = 12.9716;
  const KORA_FAR_LON = 77.5946;

  function mkToken(staff: {
    id: string;
    role: string;
    code?: string;
  }) {
    return jwtService.sign({
      sub: staff.id,
      email: `${staff.id}@laboura.local`,
      role: staff.role,
      code: staff.code ?? staff.id,
    });
  }

  async function getVerifiedOtp(phone: string): Promise<string> {
    const otpRes = await otpService.sendOtp(phone);
    const mockProvider = otpService.getProvider() as unknown as MockOtpProvider;
    const code = mockProvider.getCode(otpRes.requestId)!;
    await otpService.verifyOtp(otpRes.requestId, code);
    return otpRes.requestId;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    prisma = app.get(PrismaService);
    jwtService = app.get(JwtService);
    otpService = app.get(OtpService);
    reviewFlagService = app.get(ReviewFlagService);

    // Clean review flags
    await prisma.reviewFlag.deleteMany();

    const timestamp = Date.now();

    // CEO
    const ceo = await prisma.staff.create({
      data: {
        code: `CEO-RF-${timestamp}`,
        name: 'CEO ReviewFlags',
        email: `ceo.rf.${timestamp}@laboura.local`,
        passwordHash: 'dummyhash',
        role: 'ceo',
        status: 'active',
      },
    });
    ceoToken = mkToken(ceo);

    // Manager
    const manager = await prisma.staff.create({
      data: {
        code: `MGR-RF-${timestamp}`,
        name: 'Manager ReviewFlags',
        email: `mgr.rf.${timestamp}@laboura.local`,
        passwordHash: 'dummyhash',
        role: 'manager',
        status: 'active',
      },
    });
    managerToken = mkToken(manager);

    // Team Lead 1 & Field Agent 1
    const tl1 = await prisma.staff.create({
      data: {
        code: `TL1-RF-${timestamp}`,
        name: 'Team Lead 1',
        email: `tl1.rf.${timestamp}@laboura.local`,
        passwordHash: 'dummyhash',
        role: 'team_lead',
        status: 'active',
        // Team Lead 1's team is in the Manager's tree; Team Lead 2's is not.
        reportsToId: manager.id,
      },
    });
    teamLead1StaffId = tl1.id;
    teamLead1Token = mkToken(tl1);

    const fa1 = await prisma.staff.create({
      data: {
        code: `FA1-RF-${timestamp}`,
        name: 'Field Agent 1 Under TL1',
        email: `fa1.rf.${timestamp}@laboura.local`,
        passwordHash: 'dummyhash',
        role: 'field_agent',
        status: 'active',
        teamLeadId: tl1.id,
      },
    });
    fieldAgent1StaffId = fa1.id;
    fieldAgent1Token = mkToken(fa1);

    // Team Lead 2 & Field Agent 2
    const tl2 = await prisma.staff.create({
      data: {
        code: `TL2-RF-${timestamp}`,
        name: 'Team Lead 2',
        email: `tl2.rf.${timestamp}@laboura.local`,
        passwordHash: 'dummyhash',
        role: 'team_lead',
        status: 'active',
      },
    });
    teamLead2Token = mkToken(tl2);

    const fa2 = await prisma.staff.create({
      data: {
        code: `FA2-RF-${timestamp}`,
        name: 'Field Agent 2 Under TL2',
        email: `fa2.rf.${timestamp}@laboura.local`,
        passwordHash: 'dummyhash',
        role: 'field_agent',
        status: 'active',
        teamLeadId: tl2.id,
      },
    });
    fieldAgent2StaffId = fa2.id;
    fieldAgent2Token = mkToken(fa2);

    // Call Agent
    const ca = await prisma.staff.create({
      data: {
        code: `CA-RF-${timestamp}`,
        name: 'Call Agent ReviewFlags',
        email: `ca.rf.${timestamp}@laboura.local`,
        passwordHash: 'dummyhash',
        role: 'call_agent',
        status: 'active',
      },
    });
    callAgentToken = mkToken(ca);

    // Finance
    const fin = await prisma.staff.create({
      data: {
        code: `FIN-RF-${timestamp}`,
        name: 'Finance ReviewFlags',
        email: `fin.rf.${timestamp}@laboura.local`,
        passwordHash: 'dummyhash',
        role: 'finance',
        status: 'active',
      },
    });
    financeToken = mkToken(fin);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Producer: Business GPS Mismatch', () => {
    it('does not raise a review flag when business is created within geofence', async () => {
      const phone = `94${Date.now().toString().slice(-8)}`;
      const otpRequestId = await getVerifiedOtp(phone);

      const res = await request(app.getHttpServer())
        .post('/businesses')
        .set('Authorization', `Bearer ${fieldAgent1Token}`)
        .send({ locality: 'Koramangala',
          name: 'Close Cafe',
          contactPersonName: 'Close Contact',
          contactPersonRole: 'owner', heardFrom: 'field_visit',
          address: 'Koramangala 4th Block',
          phone,
          otpRequestId,
          latitude: KORA_LAT,
          longitude: KORA_LON,
          visitLatitude: KORA_NEAR_LAT,
          visitLongitude: KORA_NEAR_LON,
        })
        .expect(201);

      expect(res.body.geofenceFlag).toBe(false);

      const flag = await prisma.reviewFlag.findFirst({
        where: { subjectId: res.body.id },
      });
      expect(flag).toBeNull();
    });

    it('raises a gps_mismatch review flag for the agent when business is created with GPS mismatch', async () => {
      const phone = `95${Date.now().toString().slice(-8)}`;
      const otpRequestId = await getVerifiedOtp(phone);

      const res = await request(app.getHttpServer())
        .post('/businesses')
        .set('Authorization', `Bearer ${fieldAgent1Token}`)
        .send({ locality: 'Koramangala',
          name: 'Far Away Cafe',
          contactPersonName: 'Far Contact',
          contactPersonRole: 'owner', heardFrom: 'field_visit',
          address: 'Koramangala 4th Block',
          phone,
          otpRequestId,
          latitude: KORA_LAT,
          longitude: KORA_LON,
          visitLatitude: KORA_FAR_LAT,
          visitLongitude: KORA_FAR_LON,
        })
        .expect(201);

      expect(res.body.geofenceFlag).toBe(true);

      const flag = await prisma.reviewFlag.findFirst({
        where: { subjectId: res.body.id },
      });
      expect(flag).toBeDefined();
      expect(flag?.kind).toBe('gps_mismatch');
      expect(flag?.subjectType).toBe('business');
      expect(flag?.raisedForStaffId).toBe(fieldAgent1StaffId);
      expect(flag?.status).toBe('open');
      expect(flag?.code).toMatch(/^FL-\d{5}$/);
    });
  });

  describe('Closed list of kinds', () => {
    it('includes payment_mismatch and other closed list items', async () => {
      expect(REVIEW_FLAG_KINDS).toContain('payment_mismatch');
      expect(REVIEW_FLAG_KINDS).toContain('gps_mismatch');
      expect(REVIEW_FLAG_KINDS).toContain('duplicate_business');

      const flag = await reviewFlagService.raise({
        kind: 'payment_mismatch',
        subjectType: 'payment',
        subjectId: 'pay-uuid-test',
        raisedForStaffId: fieldAgent2StaffId,
        details: { expectedPaise: 49900, receivedPaise: 45000 },
      });

      expect(flag.kind).toBe('payment_mismatch');
      expect(flag.status).toBe('open');
      expect(flag.raisedForStaffId).toBe(fieldAgent2StaffId);
    });

    it('refuses invalid flag kinds with BadRequestException', async () => {
      await expect(
        reviewFlagService.raise({
          kind: 'unsupported_random_kind' as unknown as ReviewFlagKind,
          subjectType: 'business',
          subjectId: 'biz-test',
        }),
      ).rejects.toThrow();
    });
  });

  describe('RBAC for GET /review-flags', () => {
    it('refuses Call Agent with 403', async () => {
      await request(app.getHttpServer())
        .get('/review-flags')
        .set('Authorization', `Bearer ${callAgentToken}`)
        .expect(403);
    });

    it('allows Field Agents to see only notices assigned to themselves', async () => {
      const ownFlags = await request(app.getHttpServer())
        .get('/review-flags')
        .set('Authorization', `Bearer ${fieldAgent1Token}`)
        .expect(200);
      expect(ownFlags.body.every((flag: { raisedForStaffId: string }) => flag.raisedForStaffId === fieldAgent1StaffId)).toBe(true);

      const otherFlags = await request(app.getHttpServer())
        .get('/review-flags')
        .set('Authorization', `Bearer ${fieldAgent2Token}`)
        .expect(200);
      expect(otherFlags.body.every((flag: { raisedForStaffId: string }) => flag.raisedForStaffId === fieldAgent2StaffId)).toBe(true);
    });

    it('refuses Finance with 403', async () => {
      await request(app.getHttpServer())
        .get('/review-flags')
        .set('Authorization', `Bearer ${financeToken}`)
        .expect(403);
    });

    it('allows CEO to see all review flags', async () => {
      const res = await request(app.getHttpServer())
        .get('/review-flags')
        .set('Authorization', `Bearer ${ceoToken}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      // We created flags for fa1 (gps_mismatch) and fa2 (payment_mismatch)
      const staffIds = res.body.map((f: { raisedForStaffId: string }) => f.raisedForStaffId);
      expect(staffIds).toContain(fieldAgent1StaffId);
      expect(staffIds).toContain(fieldAgent2StaffId);
    });

    // Changed (guide: a Manager acts only inside their own reporting tree and
    // sees no money): this test used to expect a Manager to see every flag.
    it("scopes a Manager to their own tree and never shows them a money flag", async () => {
      const res = await request(app.getHttpServer())
        .get('/review-flags')
        .set('Authorization', `Bearer ${managerToken}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      const staffIds = res.body.map((f: { raisedForStaffId: string }) => f.raisedForStaffId);
      expect(staffIds).toContain(fieldAgent1StaffId);
      expect(staffIds).not.toContain(fieldAgent2StaffId);
      expect(res.body.some((f: { kind: string }) => f.kind === 'payment_mismatch')).toBe(false);
    });

    it('scopes Team Lead 1 to only see their own team members flags', async () => {
      const res = await request(app.getHttpServer())
        .get('/review-flags')
        .set('Authorization', `Bearer ${teamLead1Token}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThan(0);
      for (const flag of res.body) {
        expect(flag.raisedForStaffId).toBe(fieldAgent1StaffId);
        expect(flag.raisedForStaffId).not.toBe(fieldAgent2StaffId);
      }
    });

    it('scopes Team Lead 2 to only see their own team members flags', async () => {
      const res = await request(app.getHttpServer())
        .get('/review-flags')
        .set('Authorization', `Bearer ${teamLead2Token}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThan(0);
      for (const flag of res.body) {
        expect(flag.raisedForStaffId).toBe(fieldAgent2StaffId);
        expect(flag.raisedForStaffId).not.toBe(fieldAgent1StaffId);
      }
    });
  });

  describe('POST /review-flags/:id/resolve', () => {
    it('refuses resolving without a written resolution text (400)', async () => {
      const flag = await prisma.reviewFlag.findFirst({
        where: { raisedForStaffId: fieldAgent1StaffId },
      });
      expect(flag).toBeDefined();

      await request(app.getHttpServer())
        .post(`/review-flags/${flag!.id}/resolve`)
        .set('Authorization', `Bearer ${teamLead1Token}`)
        .send({
          resolution: '',
        })
        .expect(400);

      await request(app.getHttpServer())
        .post(`/review-flags/${flag!.id}/resolve`)
        .set('Authorization', `Bearer ${teamLead1Token}`)
        .send({
          resolution: '   ',
        })
        .expect(400);
    });

    it('refuses an unauthorized role (Call Agent, Field Agent, Finance) with 403', async () => {
      const flag = await prisma.reviewFlag.findFirst({
        where: { raisedForStaffId: fieldAgent1StaffId },
      });

      await request(app.getHttpServer())
        .post(`/review-flags/${flag!.id}/resolve`)
        .set('Authorization', `Bearer ${callAgentToken}`)
        .send({ resolution: 'Looks okay' })
        .expect(403);

      await request(app.getHttpServer())
        .post(`/review-flags/${flag!.id}/resolve`)
        .set('Authorization', `Bearer ${fieldAgent1Token}`)
        .send({ resolution: 'I fixed it' })
        .expect(403);

      await request(app.getHttpServer())
        .post(`/review-flags/${flag!.id}/resolve`)
        .set('Authorization', `Bearer ${financeToken}`)
        .send({ resolution: 'Finance approved' })
        .expect(403);
    });

    it('refuses Team Lead 2 from resolving a flag raised for Team Lead 1s agent (403)', async () => {
      const flag = await prisma.reviewFlag.findFirst({
        where: { raisedForStaffId: fieldAgent1StaffId },
      });
      expect(flag).toBeDefined();

      await request(app.getHttpServer())
        .post(`/review-flags/${flag!.id}/resolve`)
        .set('Authorization', `Bearer ${teamLead2Token}`)
        .send({ resolution: 'TL2 trying to resolve TL1 flag' })
        .expect(403);
    });

    it('allows Team Lead 1 to resolve their agents flag with written resolution and audits it', async () => {
      const flag = await prisma.reviewFlag.findFirst({
        where: { raisedForStaffId: fieldAgent1StaffId, status: 'open' },
      });
      expect(flag).toBeDefined();

      const res = await request(app.getHttpServer())
        .post(`/review-flags/${flag!.id}/resolve`)
        .set('Authorization', `Bearer ${teamLead1Token}`)
        .send({
          resolution: 'Called shop owner directly and confirmed physical visit occurred',
          status: 'resolved',
        })
        .expect(201);

      expect(res.body.status).toBe('resolved');
      expect(res.body.resolution).toBe(
        'Called shop owner directly and confirmed physical visit occurred',
      );
      expect(res.body.resolvedByStaffId).toBe(teamLead1StaffId);
      expect(res.body.resolvedAt).toBeDefined();

      // Check audit row
      const audit = await prisma.auditLog.findFirst({
        where: {
          entityType: 'review_flag',
          entityCode: flag!.code,
          action: 'review_flag.resolved',
        },
      });
      expect(audit).toBeDefined();
      expect(audit?.actorId).toBe(teamLead1StaffId);
    });

    // Changed (guide: money flags are decided by the CEO; a Manager acts only in
    // their own tree): this test used to let a Manager dismiss any flag.
    it('refuses a Manager on a money flag or a flag outside their tree; the CEO dismisses it and it is audited', async () => {
      const flag = await prisma.reviewFlag.findFirst({
        where: { raisedForStaffId: fieldAgent2StaffId, status: 'open' },
      });
      expect(flag).toBeDefined();

      await request(app.getHttpServer())
        .post(`/review-flags/${flag!.id}/resolve`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ resolution: 'Manager trying', status: 'dismissed' })
        .expect(403);
      const outside = await reviewFlagService.raise({ kind: 'odd_hour_login', subjectType: 'staff', subjectId: fieldAgent2StaffId, raisedForStaffId: fieldAgent2StaffId });
      await request(app.getHttpServer())
        .post(`/review-flags/${outside.id}/resolve`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ resolution: 'Not my team' })
        .expect(403);

      const res = await request(app.getHttpServer())
        .post(`/review-flags/${flag!.id}/resolve`)
        .set('Authorization', `Bearer ${ceoToken}`)
        .send({
          resolution: 'Manual bank adjustment made, verified transaction hash',
          status: 'dismissed',
        })
        .expect(201);

      expect(res.body.status).toBe('dismissed');
      expect(res.body.resolution).toBe(
        'Manual bank adjustment made, verified transaction hash',
      );

      const audit = await prisma.auditLog.findFirst({
        where: {
          entityType: 'review_flag',
          entityCode: flag!.code,
          action: 'review_flag.resolved',
        },
      });
      expect(audit).toBeDefined();
      expect(audit?.after).toMatchObject({ status: 'dismissed' });
    });

    it("lets a Manager resolve a flag in their tree, but not a bypass; a Team Lead neither a bypass nor one sent to the Manager", async () => {
      const inTree = await reviewFlagService.raise({ kind: 'odd_hour_login', subjectType: 'staff', subjectId: fieldAgent1StaffId, raisedForStaffId: fieldAgent1StaffId });
      await request(app.getHttpServer())
        .post(`/review-flags/${inTree.id}/resolve`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ resolution: 'Spoke to him' })
        .expect(201);

      const bypass = await reviewFlagService.raise({ kind: 'bypass_suspected', subjectType: 'business', subjectId: 'b-x', raisedForStaffId: fieldAgent1StaffId });
      expect(bypass.ownerRole).toBe('ceo');
      for (const token of [teamLead1Token, managerToken]) {
        await request(app.getHttpServer())
          .post(`/review-flags/${bypass.id}/resolve`)
          .set('Authorization', `Bearer ${token}`)
          .send({ resolution: 'Looks fine' })
          .expect(403);
      }

      const sentUp = await reviewFlagService.raise({
        kind: 'visit_short',
        subjectType: 'business_visit',
        subjectId: 'v-x',
        raisedForStaffId: fieldAgent1StaffId,
        owner: { role: 'manager', staffId: null },
      });
      await request(app.getHttpServer())
        .post(`/review-flags/${sentUp.id}/resolve`)
        .set('Authorization', `Bearer ${teamLead1Token}`)
        .send({ resolution: 'Mine after all' })
        .expect(403);
    });
  });

  /**
   * QA BUG-MGR-03 / BUG-MGR-04 / BUG-TL-04 (14 Dec 2026): a check that re-runs and still finds the
   * same problem on the same entity (e.g. the Aadhaar QR name check, run again on a later scan)
   * must never create a second open flag row — "Name check needed" and "Same Aadhaar as another
   * person" were each showing as several identical rows for the same job seeker.
   */
  describe('Idempotent raise: one open flag per (entity, flag kind)', () => {
    it('re-running the same check twice does not create two flag rows', async () => {
      const subjectId = `js-dedup-${Date.now()}`;
      const first = await reviewFlagService.raise({ kind: 'name_check', subjectType: 'job_seeker', subjectId, raisedForStaffId: fieldAgent1StaffId });
      const second = await reviewFlagService.raise({ kind: 'name_check', subjectType: 'job_seeker', subjectId, raisedForStaffId: fieldAgent1StaffId });
      const third = await reviewFlagService.raise({ kind: 'name_check', subjectType: 'job_seeker', subjectId, raisedForStaffId: fieldAgent1StaffId });

      expect(second.id).toBe(first.id);
      expect(third.id).toBe(first.id);
      const rows = await prisma.reviewFlag.findMany({ where: { kind: 'name_check', subjectType: 'job_seeker', subjectId } });
      expect(rows).toHaveLength(1);
      expect(rows[0].status).toBe('open');
    });

    it('a different flag kind on the same entity is its own row (dedup is per kind, not per entity alone)', async () => {
      const subjectId = `js-dedup-kind-${Date.now()}`;
      const nameCheck = await reviewFlagService.raise({ kind: 'name_check', subjectType: 'job_seeker', subjectId, raisedForStaffId: fieldAgent1StaffId });
      const duplicateAadhaar = await reviewFlagService.raise({ kind: 'aadhaar_duplicate_person', subjectType: 'job_seeker', subjectId, raisedForStaffId: fieldAgent1StaffId });
      expect(duplicateAadhaar.id).not.toBe(nameCheck.id);
      const rows = await prisma.reviewFlag.findMany({ where: { subjectType: 'job_seeker', subjectId } });
      expect(rows).toHaveLength(2);
    });

    it('once the open flag is resolved, the check running again raises a fresh one', async () => {
      const subjectId = `js-dedup-resolved-${Date.now()}`;
      const first = await reviewFlagService.raise({ kind: 'name_check', subjectType: 'job_seeker', subjectId, raisedForStaffId: fieldAgent1StaffId });
      const ceo = await prisma.staff.findFirstOrThrow({ where: { role: 'ceo' } });
      await reviewFlagService.resolve(first.id, { id: ceo.id, role: 'ceo' }, { resolution: 'Checked by hand', status: 'resolved' });

      const second = await reviewFlagService.raise({ kind: 'name_check', subjectType: 'job_seeker', subjectId, raisedForStaffId: fieldAgent1StaffId });
      expect(second.id).not.toBe(first.id);
      const rows = await prisma.reviewFlag.findMany({ where: { kind: 'name_check', subjectType: 'job_seeker', subjectId }, orderBy: { raisedAt: 'asc' } });
      expect(rows).toHaveLength(2);
      expect(rows[0].status).toBe('resolved');
      expect(rows[1].status).toBe('open');
    });

    it('raised concurrently (a race between two parallel checks), only one open row survives', async () => {
      const subjectId = `js-dedup-race-${Date.now()}`;
      const [a, b, c] = await Promise.all([
        reviewFlagService.raise({ kind: 'name_check', subjectType: 'job_seeker', subjectId, raisedForStaffId: fieldAgent1StaffId }),
        reviewFlagService.raise({ kind: 'name_check', subjectType: 'job_seeker', subjectId, raisedForStaffId: fieldAgent1StaffId }),
        reviewFlagService.raise({ kind: 'name_check', subjectType: 'job_seeker', subjectId, raisedForStaffId: fieldAgent1StaffId }),
      ]);
      expect(new Set([a.id, b.id, c.id]).size).toBe(1);
      const rows = await prisma.reviewFlag.findMany({ where: { kind: 'name_check', subjectType: 'job_seeker', subjectId } });
      expect(rows).toHaveLength(1);
    });
  });
});
