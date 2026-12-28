import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';

// These cases follow the rule with the business check on. The rule with it off (the default since
// 27 Dec 2026) is covered in business/no-business-check*.spec.ts.
process.env.BUSINESS_CHECK_REQUIRED = 'on';

jest.setTimeout(240000);

const DAY = 24 * 3600 * 1000;

/** Every key in an answer. */
function keysOf(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) { out.push(k); keysOf(v, out); }
  return out;
}

/**
 * The Vacancies tab of the call agent console (owner, 18 Dec 2026): GET /call-work/vacancies lists open vacancies that
 * still have an opening, newest first, with the business and whether profiles can be sent; filters; the role table's
 * vacancy scope for Team Leads and Managers; no phone number and no fee.
 */
describe('Call agent Vacancies tab (GET /call-work/vacancies)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const ts = Date.now();
  const tail = String(ts).slice(-6);
  const trade = `VbTrade${tail}`;
  const staffIds: string[] = [];
  const people: Record<string, { id: string; token: string }> = {};
  const businesses: string[] = [];
  const seekers: string[] = [];
  const rec: Record<string, string> = {};
  let n = 0;

  async function mk(key: string, role: string, extra: Record<string, unknown> = {}) {
    const staff = await prisma.staff.create({
      data: { code: `VB-${key}-${ts}`, name: `Vb ${key}`, email: `vb_${key}_${ts}@laboura.local`, role, passwordHash: 'hash', status: 'active', ...extra },
    });
    staffIds.push(staff.id);
    const session = await prisma.staffSession.create({
      data: { staffId: staff.id, expiresAt: new Date(Date.now() + 15 * 60 * 1000), absoluteExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000), lastActivityAt: new Date() },
    });
    const payload: JwtPayload = { sub: staff.id, role, email: staff.email, code: staff.code, teamLeadId: staff.teamLeadId, sid: session.id };
    people[key] = { id: staff.id, token: jwt.sign(payload, { expiresIn: '15m' }) };
    return staff;
  }
  const get = (who: string, path: string, query: Record<string, string> = {}) =>
    request(app.getHttpServer()).get(path).query({ trade, ...query }).set('Authorization', `Bearer ${people[who].token}`);
  const phone = () => `+917${tail}${String(++n).padStart(3, '0')}`.slice(0, 13);

  async function business(key: string, accountAgentId: string, extra: Record<string, unknown> = {}) {
    const row = await prisma.business.create({
      data: { code: `BZ-VB-${tail}-${key}`, name: `Vb Shop ${key}`, phone: phone(), ownerName: 'Owner', accountAgentId, verificationStatus: 'verified', locality: 'Jayanagar', pincode: '560041', ...extra },
    });
    businesses.push(row.id);
    return row.id;
  }
  async function vacancy(key: string, businessId: string, daysAgo: number, extra: Record<string, unknown> = {}) {
    const row = await prisma.vacancy.create({
      data: {
        code: `VC-VB-${tail}-${key}`, businessId, tradeSkill: trade, status: 'open', locality: 'Jayanagar', headcount: 1,
        salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', shift: 'Morning 07:00–15:00', weeklyOff: 'Tuesday',
        extras: ['food'], createdAt: new Date(Date.now() - daysAgo * DAY), ...extra,
      },
    });
    return row.id;
  }

  const quickBefore = process.env.BUSINESS_QUICK_ONBOARDING;
  beforeAll(async () => {
    // The lists below are the open vacancies only; the quick-onboarding test switches it on for itself.
    process.env.BUSINESS_QUICK_ONBOARDING = 'off';
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    const ceo = await mk('ceo', 'ceo');
    const mgr = await mk('mgr', 'manager', { reportsToId: ceo.id });
    const mgr2 = await mk('mgr2', 'manager', { reportsToId: ceo.id });
    const tl = await mk('tl', 'team_lead', { reportsToId: mgr.id });
    const tl2 = await mk('tl2', 'team_lead', { reportsToId: mgr2.id });
    await mk('ca', 'call_agent', { teamLeadId: tl.id, reportsToId: tl.id });
    await mk('mm', 'call_agent', { teamLeadId: tl.id, reportsToId: tl.id, callLane: 'matchmaker' });
    const fa = await mk('fa', 'field_agent', { teamLeadId: tl.id, reportsToId: tl.id });
    const fa2 = await mk('fa2', 'field_agent', { teamLeadId: tl2.id, reportsToId: tl2.id });
    await mk('fin', 'finance');

    // Signed and paid: profiles can be sent.
    rec.bReady = await business('A', fa.id, { firstHireRequired: true, firstHirePaidAt: new Date() });
    await prisma.businessAgreement.create({
      data: {
        businessId: rec.bReady, version: '1.3', termsHash: 'x'.repeat(64), noBypassMonths: 12, noBypassPenaltyPercent: 50, feePercent: 15, gstPercent: 0,
        signedName: 'Owner', signedPhone: phone(), signedAt: new Date(), documentStoragePath: `agreements/vb-${tail}.html`,
      },
    });
    // Signed agreement 1.3 but the ₹499 is not paid: listed, profiles blocked.
    rec.bUnpaid = await business('B', fa.id, { firstHireRequired: true, firstHirePaidAt: null, locality: 'BTM Layout', pincode: '560076' });
    // Another tree's business (field agent under tl2 / mgr2).
    rec.bOther = await business('C', fa2.id);

    rec.vNew = await vacancy('NEW', rec.bReady, 1, { genderRequirement: 'male', experienceRequiredYears: 2, headcount: 3 });
    // No area of its own: it shows (and is filtered by) its business's area, BTM Layout (review fix).
    rec.vOld = await vacancy('OLD', rec.bUnpaid, 10, { locality: null, salaryMinPaise: 70000, salaryMaxPaise: 80000, salaryPeriod: 'daily' });
    rec.vOther = await vacancy('OTH', rec.bOther, 5);
    rec.vFull = await vacancy('FULL', rec.bReady, 2);
    rec.vClosed = await vacancy('CLOSED', rec.bReady, 3, { status: 'filled' });
    // Owner, 19 Dec 2026: typed on a call before quick onboarding (a draft); a customer-app draft never shows.
    rec.vDraftCall = await vacancy('DCALL', rec.bReady, 4, { status: 'draft', capturedByStaffId: people.ca.id, capturedChannel: 'phone_call' });
    rec.vDraftApp = await vacancy('DAPP', rec.bReady, 4, { status: 'draft', capturedChannel: 'laboura_app' });

    // One placement holds a place on vNew (3 → 2 left); one fills vFull.
    for (const [key, vacancyId] of [['P1', rec.vNew], ['P2', rec.vFull]] as const) {
      const js = await prisma.jobSeeker.create({ data: { code: `JS-VB-${tail}-${key}`, name: `Vb Seeker ${key}`, phone: phone(), status: 'placed', city: 'Bengaluru', minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00' } });
      seekers.push(js.id);
      await prisma.placement.create({
        data: { code: `PL-VB-${tail}-${key}`, vacancyId, jobSeekerId: js.id, businessId: rec.bReady, placementFee: 270000, gstAmount: 0, agreedSalary: 1800000, status: 'active' },
      });
    }
  });

  afterAll(async () => {
    await prisma.candidateIntroduction.deleteMany({ where: { businessId: { in: businesses } } });
    await prisma.placement.deleteMany({ where: { businessId: { in: businesses } } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businesses } } });
    await prisma.businessAgreement.deleteMany({ where: { businessId: { in: businesses } } });
    await prisma.business.deleteMany({ where: { id: { in: businesses } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekers } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { teamLeadId: null, reportsToId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
    if (quickBefore === undefined) delete process.env.BUSINESS_QUICK_ONBOARDING;
    else process.env.BUSINESS_QUICK_ONBOARDING = quickBefore;
  });

  it('a call agent sees every open vacancy with an opening left, newest first, with the business and whether profiles can be sent', async () => {
    const res = await get('ca', '/call-work/vacancies').expect(200);
    const codes = res.body.rows.map((r: { code: string }) => r.code);
    // Open with openings, newest first; the full one and the filled one are left out.
    expect(codes).toEqual([`VC-VB-${tail}-NEW`, `VC-VB-${tail}-OTH`, `VC-VB-${tail}-OLD`]);
    expect(res.body.total).toBe(3);
    expect(res.body.lane).toBeNull();
    const first = res.body.rows[0];
    expect(first).toMatchObject({
      trade, area: 'Jayanagar', pincode: '560041', salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly',
      shift: 'Morning 07:00–15:00', weeklyOff: 'Tuesday', extras: ['food'], genderRequirement: 'male', experienceRequiredYears: 2,
      headcount: 3, openingsLeft: 2, daysOpen: 1,
      business: { id: rec.bReady, code: `BZ-VB-${tail}-A`, name: 'Vb Shop A' },
      profiles: { canSend: true, blockedReason: null, agreementSigned: true, firstHire: 'paid' },
    });
    const old = res.body.rows[2];
    expect(old).toMatchObject({ area: 'BTM Layout', pincode: '560076', salaryPeriod: 'daily', daysOpen: 10, openingsLeft: 1 });
    expect(old.profiles).toEqual({ canSend: false, blockedReason: 'first_hire_unpaid', agreementSigned: false, firstHire: 'unpaid' });
    // The filter lists come from the open vacancies in scope.
    expect(res.body.filters.trades).toContain(trade);
    expect(res.body.filters.areas).toEqual(expect.arrayContaining(['BTM Layout', 'Jayanagar']));
    // No phone number and no fee or payment amount reaches the agent.
    const keys = keysOf(res.body);
    expect(keys.filter((k) => /phone|mobile|whatsapp/i.test(k))).toEqual([]);
    expect(keys.filter((k) => /fee|amount|gst|refund|payment/i.test(k))).toEqual([]);
  });

  it('owner, 20 Dec 2026: a business on "15% at selection" shows firstHire "at_selection" and its profiles are not blocked by the ₹499', async () => {
    await prisma.business.update({ where: { id: rec.bUnpaid }, data: { firstHirePlan: 'full_at_selection' } });
    try {
      const res = await get('ca', '/call-work/vacancies').expect(200);
      const row = res.body.rows.find((r: { code: string }) => r.code === `VC-VB-${tail}-OLD`);
      expect(row.profiles.firstHire).toBe('at_selection');
      expect(row.profiles.blockedReason).not.toBe('first_hire_unpaid');
    } finally {
      await prisma.business.update({ where: { id: rec.bUnpaid }, data: { firstHirePlan: 'starter' } });
    }
  });

  it('owner, 20 Dec 2026: each card carries live counts (fit · shown once each · interviews · filled), numbers only', async () => {
    const before = await get('ca', '/call-work/vacancies').expect(200);
    const row = (body: { rows: Array<{ code: string; progress: unknown }> }) => body.rows.find((r) => r.code === `VC-VB-${tail}-NEW`)!;
    expect(row(before.body).progress).toMatchObject({ shown: 0, interviews: 0, filled: 0 });
    expect(typeof (row(before.body).progress as { fit: unknown }).fit).toBe('number');
    // One job seeker shown twice counts once.
    const placedSeeker = seekers[0]!;
    for (const rank of [1, 2]) {
      await prisma.candidateIntroduction.create({
        data: { businessId: rec.bReady, vacancyId: rec.vNew, jobSeekerId: placedSeeker, shownByStaffId: people.ca.id, rank, score: 0, matchReasons: [], channel: 'in_person' },
      });
    }
    await prisma.placement.updateMany({ where: { vacancyId: rec.vNew }, data: { paidAt: new Date() } });
    const after = await get('ca', '/call-work/vacancies').expect(200);
    expect(row(after.body).progress).toMatchObject({ shown: 1, interviews: 0, filled: 1 });
    await prisma.placement.updateMany({ where: { vacancyId: rec.vNew }, data: { paidAt: null } });
  });

  it('filters by area, search text and "ready for profiles", and pages', async () => {
    const byArea = await get('ca', '/call-work/vacancies', { area: 'btm layout' }).expect(200);
    expect(byArea.body.rows.map((r: { code: string }) => r.code)).toEqual([`VC-VB-${tail}-OLD`]);
    const byText = await get('ca', '/call-work/vacancies', { q: `Shop C` }).expect(200);
    expect(byText.body.rows.map((r: { code: string }) => r.code)).toEqual([`VC-VB-${tail}-OTH`]);
    const byCode = await get('ca', '/call-work/vacancies', { q: `BZ-VB-${tail}-B` }).expect(200);
    expect(byCode.body.rows.map((r: { code: string }) => r.code)).toEqual([`VC-VB-${tail}-OLD`]);
    const ready = await get('ca', '/call-work/vacancies', { ready: '1' }).expect(200);
    expect(ready.body.rows.map((r: { code: string }) => r.code)).toEqual([`VC-VB-${tail}-NEW`, `VC-VB-${tail}-OTH`]);
    const page2 = await get('ca', '/call-work/vacancies', { offset: '1', limit: '1' }).expect(200);
    expect(page2.body.rows.map((r: { code: string }) => r.code)).toEqual([`VC-VB-${tail}-OTH`]);
    expect(page2.body.total).toBe(3);
    await get('ca', '/call-work/vacancies', { offset: '-1' }).expect(400);
    // A trade nobody has: an empty list, not an error.
    const none = await get('ca', '/call-work/vacancies', { trade: `Nobody${tail}` }).expect(200);
    expect(none.body.rows).toEqual([]);
  });

  it('a matchmaker-lane call agent sees the list too, with his lane', async () => {
    const res = await get('mm', '/call-work/vacancies').expect(200);
    expect(res.body.rows).toHaveLength(3);
    expect(res.body.lane).toBe('matchmaker');
  });

  it('a Team Lead and a Manager see only their own team\'s / tree\'s vacancies; the CEO sees all', async () => {
    const tl = await get('tl', '/call-work/vacancies').expect(200);
    expect(tl.body.rows.map((r: { code: string }) => r.code)).toEqual([`VC-VB-${tail}-NEW`, `VC-VB-${tail}-OLD`]);
    const tl2 = await get('tl2', '/call-work/vacancies').expect(200);
    expect(tl2.body.rows.map((r: { code: string }) => r.code)).toEqual([`VC-VB-${tail}-OTH`]);
    const mgr2 = await get('mgr2', '/call-work/vacancies').expect(200);
    expect(mgr2.body.rows.map((r: { code: string }) => r.code)).toEqual([`VC-VB-${tail}-OTH`]);
    // A Manager sees the vacancy's salary (a job detail), never a fee.
    expect(mgr2.body.rows[0].salaryMinPaise).toBe(1500000);
    const ceo = await get('ceo', '/call-work/vacancies').expect(200);
    expect(ceo.body.rows).toHaveLength(3);
  });

  it('owner, 19 Dec 2026: with quick onboarding on, drafts saved on a call are listed as "saved on a call"; app drafts never', async () => {
    const before = process.env.BUSINESS_QUICK_ONBOARDING;
    try {
      process.env.BUSINESS_QUICK_ONBOARDING = 'off';
      const off = await get('ca', '/call-work/vacancies').expect(200);
      expect(off.body.rows.map((r: { code: string }) => r.code)).not.toContain(`VC-VB-${tail}-DCALL`);
      process.env.BUSINESS_QUICK_ONBOARDING = 'on';
      const on = await get('ca', '/call-work/vacancies').expect(200);
      const rows = on.body.rows as Array<{ code: string; savedOnCall: boolean }>;
      expect(rows.find((r) => r.code === `VC-VB-${tail}-DCALL`)?.savedOnCall).toBe(true);
      expect(rows.find((r) => r.code === `VC-VB-${tail}-NEW`)?.savedOnCall).toBe(false);
      expect(rows.map((r) => r.code)).not.toContain(`VC-VB-${tail}-DAPP`);
    } finally {
      process.env.BUSINESS_QUICK_ONBOARDING = before;
    }
  });

  it('refuses a field agent and Finance (403)', async () => {
    await get('fa', '/call-work/vacancies').expect(403);
    await get('fin', '/call-work/vacancies').expect(403);
  });
});
