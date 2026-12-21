import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';
import { OtpService } from '../../common/otp/otp.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { completeJobSeekerRegistration } from '../../test-support/job-seeker-registration';

jest.setTimeout(180000);

/**
 * Owner, 21 Dec 2026: the CEO, a Manager or a Team Lead registers a job seeker, a business, a referral
 * partner or a vacancy FOR an agent ("Who will handle this?"). Saving without the agent is 400; the agent
 * becomes the registrar (scorecard credit and follow-up); the audit names who typed it; the agent gets a bell.
 * The CEO's Assign button reassigns any record to any active agent.
 */
describe('Register for an agent and the CEO Assign button (21 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let otp: OtpService;
  const ts = Date.now();
  const tail = String(ts).slice(-7);
  const staffIds: string[] = [];
  const people: Record<string, { id: string; token: string; name: string }> = {};
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  const referralIds: string[] = [];
  let counter = 0;

  async function mk(key: string, role: string, extra: Record<string, unknown> = {}) {
    const staff = await prisma.staff.create({
      data: { code: `RFA-${key}-${ts}`, name: `Reg ${key}`, email: `rfa_${key}_${ts}@laboura.local`, role, passwordHash: 'hash', status: 'active', city: 'Bengaluru', ...extra },
    });
    staffIds.push(staff.id);
    const session = await prisma.staffSession.create({
      data: { staffId: staff.id, expiresAt: new Date(Date.now() + 15 * 60 * 1000), absoluteExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000), lastActivityAt: new Date() },
    });
    const payload: JwtPayload = { sub: staff.id, role, email: staff.email, code: staff.code, teamLeadId: staff.teamLeadId, sid: session.id };
    people[key] = { id: staff.id, token: jwt.sign(payload, { expiresIn: '15m' }), name: staff.name };
    return staff;
  }
  const post = (who: string, path: string, body: Record<string, unknown> = {}) =>
    request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${people[who].token}`).send(body);
  const get = (who: string, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${people[who].token}`);

  async function verifiedPhone(prefix: string) {
    counter += 1;
    const phone = `${prefix}${tail.slice(-5)}${String(counter).padStart(3, '0')}`;
    const { requestId } = await otp.sendOtp(phone);
    await otp.verifyOtp(requestId, (otp.getProvider() as MockOtpProvider).getCode(requestId)!);
    return { phone, requestId };
  }
  async function seekerBody(extra: Record<string, unknown> = {}) {
    const { phone, requestId } = await verifiedPhone('71');
    return completeJobSeekerRegistration({ name: `Reg Seeker ${counter}`, phone, otpRequestId: requestId, tradeSkill: 'Electrician', ...extra });
  }
  async function businessBody(extra: Record<string, unknown> = {}) {
    const { phone, requestId } = await verifiedPhone('72');
    return {
      sendAgreementLink: false, name: `Reg Household ${counter}`, phone, businessType: 'household', familyName: 'Family',
      contactPersonName: 'Owner', contactPersonRole: 'owner', heardFrom: 'walk_in', ownerName: 'Owner',
      address: 'Test address', locality: 'Test locality', latitude: 12.9716, longitude: 77.5946, otpRequestId: requestId, ...extra,
    };
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    otp = app.get(OtpService);

    const ceo = await mk('ceo', 'ceo');
    const mgr = await mk('mgr', 'manager', { reportsToId: ceo.id });
    const mgrB = await mk('mgrB', 'manager', { reportsToId: ceo.id });
    const tlA = await mk('tlA', 'team_lead', { reportsToId: mgr.id });
    const tlB = await mk('tlB', 'team_lead', { reportsToId: mgrB.id });
    await mk('caA', 'call_agent', { teamLeadId: tlA.id, reportsToId: tlA.id });
    await mk('caA2', 'call_agent', { teamLeadId: tlA.id, reportsToId: tlA.id });
    await mk('faA', 'field_agent', { teamLeadId: tlA.id, reportsToId: tlA.id });
    await mk('caB', 'call_agent', { teamLeadId: tlB.id, reportsToId: tlB.id });
    await mk('caGone', 'call_agent', { teamLeadId: tlA.id, reportsToId: tlA.id, status: 'deactivated' });
    await mk('hr', 'hr');
  });

  afterAll(async () => {
    const subjects = [...seekerIds, ...businessIds, ...referralIds];
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } }).catch(() => undefined);
    await prisma.publicLink.deleteMany({ where: { subjectId: { in: subjects } } }).catch(() => undefined);
    await prisma.messageLog?.deleteMany?.({ where: { subjectId: { in: subjects } } }).catch(() => undefined);
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businessIds } } }).catch(() => undefined);
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } }).catch(() => undefined);
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } }).catch(() => undefined);
    await prisma.referral.deleteMany({ where: { id: { in: referralIds } } }).catch(() => undefined);
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } }).catch(() => undefined);
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } }).catch(() => undefined);
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
  });

  describe('the picker list', () => {
    it('lists active call and field agents in scope: CEO all, Team Lead own team, Manager own tree; agents and HR refused', async () => {
      const ids = async (who: string) => (await get(who, '/register-for-agent/agents').expect(200)).body.rows.map((r: { id: string }) => r.id);
      const ceo = await ids('ceo');
      expect(ceo).toEqual(expect.arrayContaining([people.caA.id, people.faA.id, people.caB.id]));
      expect(ceo).not.toContain(people.caGone.id);
      expect(ceo).not.toContain(people.tlA.id);
      const tl = await ids('tlA');
      expect(tl).toEqual(expect.arrayContaining([people.caA.id, people.faA.id]));
      expect(tl).not.toContain(people.caB.id);
      expect(await ids('mgr')).not.toContain(people.caB.id);
      for (const who of ['caA', 'hr']) expect(await get(who, '/register-for-agent/agents').then((r) => r.status)).toBe(403);
    });
  });

  describe('job seeker', () => {
    it('a senior cannot save without picking an agent (400), and nothing is saved', async () => {
      for (const who of ['ceo', 'mgr', 'tlA']) {
        const res = await post(who, '/job-seekers', await seekerBody());
        expect([who, res.status]).toEqual([who, 400]);
        expect(String(res.body.message)).toContain('Pick who will handle');
      }
    });

    it('the agent becomes the registrar; the audit names the CEO who typed it; the agent gets a bell', async () => {
      const res = await post('ceo', '/job-seekers', await seekerBody({ forStaffId: people.caA.id }));
      expect(res.status).toBe(201);
      seekerIds.push(res.body.id);
      const row = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(row.registeredByStaffId).toBe(people.caA.id);
      const created = await prisma.auditLog.findFirstOrThrow({ where: { action: 'job_seeker.create', entityCode: row.code } });
      expect(created.actorId).toBe(people.ceo.id);
      const proxy = await prisma.auditLog.findFirstOrThrow({ where: { action: 'record_registered_for_agent', entityCode: row.code } });
      expect(proxy.actorId).toBe(people.ceo.id);
      expect(proxy.reason).toBe(`Registered by ${people.ceo.name} for ${people.caA.name}`);
      const bell = await prisma.notification.findMany({ where: { recipientStaffId: people.caA.id, subjectId: row.id } });
      expect(bell).toHaveLength(1);
    });

    it('a Team Lead can pick an agent of their own team, not another team, not a left agent, not a senior', async () => {
      const ok = await post('tlA', '/job-seekers', await seekerBody({ forStaffId: people.faA.id }));
      expect(ok.status).toBe(201);
      seekerIds.push(ok.body.id);
      expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: ok.body.id } })).registeredByStaffId).toBe(people.faA.id);
      expect((await post('tlA', '/job-seekers', await seekerBody({ forStaffId: people.caB.id }))).status).toBe(403);
      expect((await post('tlA', '/job-seekers', await seekerBody({ forStaffId: people.caGone.id }))).status).toBe(400);
      expect((await post('tlA', '/job-seekers', await seekerBody({ forStaffId: people.tlA.id }))).status).toBe(400);
      expect((await post('ceo', '/job-seekers', await seekerBody({ forStaffId: 'not-a-person' }))).status).toBe(400);
    });

    it('a Manager picks inside their own tree only', async () => {
      const ok = await post('mgr', '/job-seekers', await seekerBody({ forStaffId: people.caA2.id }));
      expect(ok.status).toBe(201);
      seekerIds.push(ok.body.id);
      expect((await post('mgr', '/job-seekers', await seekerBody({ forStaffId: people.caB.id }))).status).toBe(403);
    });

    it("an agent's own form is unchanged: no field needed, and sending one is refused (400)", async () => {
      const own = await post('caA', '/job-seekers', await seekerBody());
      expect(own.status).toBe(201);
      seekerIds.push(own.body.id);
      expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: own.body.id } })).registeredByStaffId).toBe(people.caA.id);
      expect((await post('caA', '/job-seekers', await seekerBody({ forStaffId: people.caA2.id }))).status).toBe(400);
    });

    it('the picked agent gets the scorecard credit (credit owner is the registrar)', async () => {
      const res = await post('ceo', '/job-seekers', await seekerBody({ forStaffId: people.caA2.id }));
      seekerIds.push(res.body.id);
      const row = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: res.body.id }, select: { registeredByStaffId: true, assignedStaffId: true } });
      const { creditOwner } = await import('../target/work-credit');
      expect(creditOwner(row)).toBe(people.caA2.id);
    });
  });

  describe('business', () => {
    it('a senior must pick a call agent; a field agent is optional and only a field agent', async () => {
      expect((await post('ceo', '/businesses', await businessBody())).status).toBe(400);
      expect((await post('ceo', '/businesses', await businessBody({ forStaffId: people.faA.id }))).status).toBe(400);
      expect((await post('ceo', '/businesses', await businessBody({ forStaffId: people.caA.id, fieldAgentId: people.caA2.id }))).status).toBe(400);
      const res = await post('ceo', '/businesses', await businessBody({ forStaffId: people.caA.id, fieldAgentId: people.faA.id }));
      expect(res.status).toBe(201);
      businessIds.push(res.body.id);
      const row = await prisma.business.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(row.leadCreatedByStaffId).toBe(people.caA.id);
      expect(row.accountAgentId).toBe(people.faA.id);
      const proxy = await prisma.auditLog.findFirstOrThrow({ where: { action: 'record_registered_for_agent', entityCode: row.code } });
      expect(proxy.actorId).toBe(people.ceo.id);
    });

    it('without a field agent the account agent stays empty; an agent sending forStaffId is refused', async () => {
      const res = await post('mgr', '/businesses', await businessBody({ forStaffId: people.caA2.id }));
      expect(res.status).toBe(201);
      businessIds.push(res.body.id);
      const row = await prisma.business.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(row.leadCreatedByStaffId).toBe(people.caA2.id);
      expect(row.accountAgentId).toBeNull();
      expect((await post('caA', '/businesses', await businessBody({ forStaffId: people.caA2.id }))).status).toBe(400);
    });

    it('a vacancy added by a senior needs the agent too', async () => {
      const biz = businessIds[0];
      const res = await post('ceo', '/vacancies', { businessId: biz, tradeSkill: 'Cook', headcount: 1 });
      expect(res.status).toBe(400);
      expect(String(res.body.message)).toContain('Pick who will handle');
    });
  });

  describe('referral partner', () => {
    const partner = async (extra: Record<string, unknown> = {}) => {
      const { phone, requestId } = await verifiedPhone('73');
      return { name: `Reg Partner ${counter}`, phone, type: 'individual', whatsappPhone: phone, language: 'en', individualRole: 'shop_staff', locality: 'Indiranagar', pincode: '560038', heardFrom: 'field_visit', otpRequestId: requestId, ...extra };
    };
    it('needs the agent from a senior; the agent is the registrar', async () => {
      expect((await post('ceo', '/referrals', await partner())).status).toBe(400);
      const res = await post('ceo', '/referrals', await partner({ forStaffId: people.caA.id }));
      expect(res.status).toBe(201);
      referralIds.push(res.body.id);
      expect((await prisma.referral.findUniqueOrThrow({ where: { id: res.body.id } })).registeredByStaffId).toBe(people.caA.id);
      expect((await post('caA', '/referrals', await partner({ forStaffId: people.caA2.id }))).status).toBe(400);
    });
  });

  describe('a Team Lead cannot check the registration they typed (self-check rule)', () => {
    it('is refused as their own', async () => {
      const res = await post('tlA', '/job-seekers', await seekerBody({ forStaffId: people.caA.id }));
      seekerIds.push(res.body.id);
      const mine = await post('tlA', `/team-lead/registrations/${res.body.id}/check`, { verdict: 'ok' });
      expect(mine.status).toBe(403);
    });
  });

  describe('links: every senior and agent may send; HR never', () => {
    it('LINK_SENDING_ROLES holds agents and seniors, not HR or Finance', async () => {
      const { LINK_SENDING_ROLES } = await import('../message/link-channel');
      expect([...LINK_SENDING_ROLES].sort()).toEqual(['call_agent', 'ceo', 'field_agent', 'manager', 'team_lead']);
    });
    it('HR is refused the send routes', async () => {
      const id = seekerIds[0];
      expect((await post('hr', '/consent/links', { jobSeekerId: id, kind: 'registration' })).status).toBe(403);
      expect((await post('hr', `/job-seekers/${id}/activation-payment`, {})).status).toBe(403);
    });
  });

  describe('CEO Assign', () => {
    it('only the CEO has the CEO routes', async () => {
      for (const who of ['mgr', 'tlA', 'caA', 'hr']) {
        expect([who, (await get(who, '/ceo/assignees')).status]).toEqual([who, 403]);
        expect([who, (await post(who, '/ceo/assign', {})).status]).toEqual([who, 403]);
      }
    });

    it('lists every active agent (not the left one) and reassigns a job seeker of any team; audited with a bell', async () => {
      const list = await get('ceo', '/ceo/assignees').expect(200);
      const ids = list.body.rows.map((r: { id: string }) => r.id);
      expect(ids).toEqual(expect.arrayContaining([people.caA.id, people.caB.id, people.faA.id]));
      expect(ids).not.toContain(people.caGone.id);
      const target = seekerIds[0]; // registered for caA
      const res = await post('ceo', '/ceo/assign', { kind: 'job_seeker', id: target, toStaffId: people.caB.id });
      expect(res.status).toBe(200);
      const row = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: target } });
      expect(row.assignedStaffId).toBe(people.caB.id);
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'record_assigned', entityCode: row.code } });
      expect(audit.actorId).toBe(people.ceo.id);
      expect(audit.reason).toBe('Assigned on the CEO portal');
      expect(await prisma.notification.count({ where: { recipientStaffId: people.caB.id, subjectType: 'job_seeker' } })).toBeGreaterThan(0);
      // Assigning to the same agent again is refused; a left agent is refused.
      expect((await post('ceo', '/ceo/assign', { kind: 'job_seeker', id: target, toStaffId: people.caB.id })).status).toBe(400);
      expect((await post('ceo', '/ceo/assign', { kind: 'job_seeker', id: target, toStaffId: people.caGone.id })).status).toBe(400);
    });

    it('a business goes to a call agent (follow-up) or a field agent (shop visit); a referral partner to an agent', async () => {
      const biz = businessIds[0];
      expect((await post('ceo', '/ceo/assign', { kind: 'business', id: biz, toStaffId: people.caA2.id })).status).toBe(200);
      expect((await prisma.business.findUniqueOrThrow({ where: { id: biz } })).leadCreatedByStaffId).toBe(people.caA2.id);
      const other = businessIds[1];
      expect((await post('ceo', '/ceo/assign', { kind: 'business', id: other, toStaffId: people.faA.id })).status).toBe(200);
      expect((await prisma.business.findUniqueOrThrow({ where: { id: other } })).accountAgentId).toBe(people.faA.id);
      const partnerId = referralIds[0];
      expect((await post('ceo', '/ceo/assign', { kind: 'referral', id: partnerId, toStaffId: people.caB.id })).status).toBe(200);
      expect((await prisma.referral.findUniqueOrThrow({ where: { id: partnerId } })).assignedStaffId).toBe(people.caB.id);
    });
  });
});
