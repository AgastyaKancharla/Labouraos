import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { JwtPayload } from '../auth/jwt-payload.interface';
import { PrismaService } from '../prisma/prisma.service';
import { isJobSalaryKey, isMoneyKey } from './money-visibility';
import { AGREEMENT_DOCUMENT_STORAGE, AgreementDocumentStorage } from '../../modules/consent/agreement-document.storage';

jest.setTimeout(180000);

/** Every money key with a value left anywhere in an answer (job salaries are work details and allowed). */
function moneyKeys(data: unknown, path = '$', found: string[] = []): string[] {
  if (Array.isArray(data)) data.forEach((item, i) => moneyKeys(item, `${path}[${i}]`, found));
  else if (data && typeof data === 'object') {
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      if (isMoneyKey(key) && !isJobSalaryKey(key) && value !== null && value !== undefined) found.push(`${path}.${key}`);
      moneyKeys(value, `${path}.${key}`, found);
    }
  }
  return found;
}

/**
 * Role-scope audit (4 Dec 2026, docs/audits/role-scope-2026-12-04.md), before
 * Stage 4 (Team Lead alone) and Stage 5 (Manager alone):
 *  - a Manager reads only his own teams' records and records with no owner
 *    yet (AGENTS.md §7, rev 182) on the shared routes too, not only on
 *    /manager/*: another tree's record by a typed id or code is 404, and the
 *    lists, the export, the search and the calls leave it out;
 *  - a Team Lead (like the agents) gets no payment amounts on the job seeker
 *    and referral partner records ("Payments: none");
 *  - the signed agreement (a raw HTML answer the interceptor never sees)
 *    shows a Manager no rupee amount.
 */
describe('Role scope on the shared routes (Manager tree, Team Lead money)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const ts = Date.now();
  const tail = String(ts).slice(-6);
  const staffIds: string[] = [];
  const people: Record<string, { id: string; token: string }> = {};
  const rec: Record<string, string> = {};

  async function mk(key: string, role: string, extra: Record<string, unknown> = {}) {
    const staff = await prisma.staff.create({
      data: { code: `RSA-${key}-${ts}`, name: `RoleScope ${key}`, email: `rsa_${key}_${ts}@laboura.local`, role, passwordHash: 'hash', status: 'active', city: 'Bengaluru', ...extra },
    });
    staffIds.push(staff.id);
    const session = await prisma.staffSession.create({
      data: { staffId: staff.id, expiresAt: new Date(Date.now() + 30 * 60 * 1000), absoluteExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000), lastActivityAt: new Date() },
    });
    const payload: JwtPayload = { sub: staff.id, role, email: staff.email, code: staff.code, teamLeadId: staff.teamLeadId, sid: session.id };
    people[key] = { id: staff.id, token: jwt.sign(payload, { expiresIn: '30m' }) };
    return staff;
  }

  const get = (who: string, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${people[who].token}`);
  const post = (who: string, path: string, body: object = {}) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${people[who].token}`).send(body);
  const phone = (n: number) => `+919${tail}${n}${n}${n}`.slice(0, 13);
  const ids = (body: unknown): string[] => {
    const rows = Array.isArray(body) ? body : ((body as { rows?: unknown[] })?.rows ?? []);
    return (rows as Array<{ id?: string; code?: string; placementCode?: string }>).map((r) => r.id ?? r.placementCode ?? r.code ?? '');
  };

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);

    const ceo = await mk('ceo', 'ceo');
    const mgrA = await mk('mgrA', 'manager', { reportsToId: ceo.id });
    const mgrB = await mk('mgrB', 'manager', { reportsToId: ceo.id });
    const tlA = await mk('tlA', 'team_lead', { reportsToId: mgrA.id });
    const tlB = await mk('tlB', 'team_lead', { reportsToId: mgrB.id });
    await mk('caA', 'call_agent', { teamLeadId: tlA.id, reportsToId: tlA.id });
    await mk('caB', 'call_agent', { teamLeadId: tlB.id, reportsToId: tlB.id });
    await mk('faB', 'field_agent', { teamLeadId: tlB.id, reportsToId: tlB.id });
    // An agent of team A who has left (deactivated) but still owns a job seeker.
    await mk('caLeft', 'call_agent', { teamLeadId: tlA.id, reportsToId: tlA.id, status: 'deactivated' });

    const seeker = (key: string, n: number, owner: string | null) =>
      prisma.jobSeeker.create({
        data: {
          code: `JS-RSA-${tail}-${key}`, name: `RoleScope Seeker ${key}`, phone: phone(n), status: 'active', city: 'Bengaluru', paymentReceivedAt: new Date(),
          minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', registeredByStaffId: owner,
        },
      });
    rec.sA = (await seeker('A', 1, people.caA.id)).id;
    rec.sB = (await seeker('B', 2, people.caB.id)).id;
    rec.sNone = (await seeker('N', 3, null)).id;
    rec.sLeft = (await seeker('L', 8, people.caLeft.id)).id;
    // Customer-app sign-ups (no registering agent) whose sign-up tracker was given to an agent.
    rec.sAppB = (await seeker('PB', 9, null)).id;
    rec.sAppA = (await seeker('PA', 0, null)).id;
    await prisma.signupTracker.create({ data: { profileKind: 'job_seeker', subjectType: 'job_seeker', subjectId: rec.sAppB, assignedStaffId: people.caB.id } });
    await prisma.signupTracker.create({ data: { profileKind: 'job_seeker', subjectType: 'job_seeker', subjectId: rec.sAppA, assignedStaffId: people.caA.id } });
    await prisma.payment.create({ data: { code: `PAY-RSA-${tail}-1`, type: 'activation', amount: 49900, status: 'confirmed', subjectType: 'job_seeker', subjectId: rec.sA, jobSeekerId: rec.sA, confirmedAt: new Date() } });

    const business = (key: string, n: number, owner: string) =>
      prisma.business.create({ data: { code: `BZ-RSA-${tail}-${key}`, name: `RoleScope Shop ${key}`, phone: phone(n), ownerName: 'Owner', accountAgentId: owner, verificationStatus: 'verified', city: 'Bengaluru' } });
    rec.bA = (await business('A', 4, people.tlA.id)).id;
    rec.bB = (await business('B', 5, people.faB.id)).id;
    rec.vA = (await prisma.vacancy.create({ data: { code: `VC-RSA-${tail}-A`, businessId: rec.bA, tradeSkill: 'Cook', status: 'open', capturedByStaffId: people.tlA.id } })).id;
    rec.vB = (await prisma.vacancy.create({ data: { code: `VC-RSA-${tail}-B`, businessId: rec.bB, tradeSkill: 'Cook', status: 'open', capturedByStaffId: people.faB.id } })).id;
    rec.pA = (await prisma.placement.create({ data: { code: `PL-RSA-${tail}-A`, vacancyId: rec.vA, jobSeekerId: rec.sA, businessId: rec.bA, placementFee: 900000, gstAmount: 0, agreedSalary: 1800000, status: 'active' } })).id;
    rec.pB = (await prisma.placement.create({ data: { code: `PL-RSA-${tail}-B`, vacancyId: rec.vB, jobSeekerId: rec.sB, businessId: rec.bB, placementFee: 900000, gstAmount: 0, agreedSalary: 1800000, status: 'active' } })).id;
    rec.rA = (await prisma.referral.create({ data: { code: `RF-RSA-${tail}-A`, name: 'RoleScope Partner A', phone: phone(6), registeredByStaffId: people.caA.id, city: 'Bengaluru' } })).id;
    rec.rB = (await prisma.referral.create({ data: { code: `RF-RSA-${tail}-B`, name: 'RoleScope Partner B', phone: phone(7), registeredByStaffId: people.caB.id, city: 'Bengaluru' } })).id;
    await prisma.payment.create({ data: { code: `PAY-RSA-${tail}-2`, type: 'referral_payout', amount: 15000, status: 'pending', subjectType: 'referral', subjectId: rec.rA, referralId: rec.rA } });
    const now = Date.now();
    const slot = await prisma.vacancyInterviewSlot.create({ data: { vacancyId: rec.vB, startsAt: new Date(now + 86400000), endsAt: new Date(now + 90000000) } });
    rec.iB = (
      await prisma.interview.create({
        data: {
          code: `INT-RSA-${tail}-B`, vacancyId: rec.vB, businessId: rec.bB, jobSeekerId: rec.sB, vacancyInterviewSlotId: slot.id, slotStartsAt: slot.startsAt, slotEndsAt: slot.endsAt,
          proposedByStaffId: people.caB.id, suitabilitySnapshot: {}, status: 'confirmed', offerSentAt: new Date(now), replyDueAt: new Date(now + 86400000), resultDueAt: new Date(now + 2 * 86400000),
        },
      })
    ).id;
    const call = (key: string, staffId: string, subjectId: string) =>
      prisma.callRecord.create({
        data: { code: `CALL-RSA-${tail}-${key}`, provider: 'mock', providerCallId: `rsa-${tail}-${key}`, providerStatus: 'completed', staffId, subjectType: 'job_seeker', subjectId, recordingStoragePath: `calls/rsa-${tail}-${key}.mp3` },
      });
    rec.cA = (await call('A', people.caA.id, rec.sA)).id;
    rec.cB = (await call('B', people.caB.id, rec.sB)).id;
    // A signed copy each for A's and B's job seekers, with the fee in rupees and in percent.
    const textHash = `rsa-${tail}-${'h'.repeat(40)}`;
    await prisma.legalDocumentText.create({ data: { hash: textHash, documentKey: 'job_seeker_terms', version: '1.3', language: 'en', html: '<html><head><style>p{width:100%}</style></head><body><p>Pay ₹499. The business pays 15% of the salary.</p></body></html>' } });
    const acceptance = (subjectId: string) =>
      prisma.legalAcceptance.create({ data: { subjectType: 'job_seeker', subjectId, documentKey: 'job_seeker_terms', version: '1.3', language: 'en', textHash, context: 'registration', method: 'sms_link', acceptedAt: new Date() } });
    rec.accA = (await acceptance(rec.sA)).id;
    rec.accB = (await acceptance(rec.sB)).id;
    const path = `business-agreements/${rec.bA}/rsa-${tail}.html`;
    await app.get<AgreementDocumentStorage>(AGREEMENT_DOCUMENT_STORAGE).put(path, Buffer.from('<html><body><p>The first hire costs ₹499 and later hires 15% of the salary.</p><p>Verified mobile ******1234</p></body></html>', 'utf8'), 'text/html');
    await prisma.businessAgreement.create({
      data: {
        businessId: rec.bA, version: '1.3', termsHash: 'a'.repeat(64), noBypassMonths: 12, noBypassPenaltyPercent: 50, feePercent: 15, gstPercent: 0,
        signedName: 'Owner', signedPhone: '******1234', otpRequestId: `otp-rsa-${tail}`, signedAt: new Date(), documentStoragePath: path,
      },
    });
  });

  afterAll(async () => {
    await prisma.legalAcceptance.deleteMany({ where: { id: { in: [rec.accA, rec.accB].filter(Boolean) } } });
    await prisma.legalDocumentText.deleteMany({ where: { hash: { startsWith: `rsa-${tail}-` } } });
    await prisma.callRecord.deleteMany({ where: { code: { startsWith: `CALL-RSA-${tail}` } } });
    await prisma.interview.deleteMany({ where: { code: `INT-RSA-${tail}-B` } });
    await prisma.vacancyInterviewSlot.deleteMany({ where: { vacancyId: rec.vB } });
    await prisma.payment.deleteMany({ where: { code: { startsWith: `PAY-RSA-${tail}` } } });
    await prisma.placement.deleteMany({ where: { id: { in: [rec.pA, rec.pB].filter(Boolean) } } });
    await prisma.vacancy.deleteMany({ where: { id: { in: [rec.vA, rec.vB].filter(Boolean) } } });
    await prisma.businessAgreement.deleteMany({ where: { businessId: { in: [rec.bA, rec.bB].filter(Boolean) } } });
    await prisma.business.deleteMany({ where: { id: { in: [rec.bA, rec.bB].filter(Boolean) } } });
    await prisma.referral.deleteMany({ where: { id: { in: [rec.rA, rec.rB].filter(Boolean) } } });
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } });
    await prisma.signupTracker.deleteMany({ where: { subjectId: { in: [rec.sAppA, rec.sAppB].filter(Boolean) } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: [rec.sA, rec.sB, rec.sNone, rec.sLeft, rec.sAppA, rec.sAppB].filter(Boolean) } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { teamLeadId: null, reportsToId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it("a Manager opening another tree's record by id or code on a shared route gets 404; his own and unowned ones open", async () => {
    const theirs = [
      `/job-seekers/${rec.sB}`,
      `/job-seekers/JS-RSA-${tail}-B`,
      `/job-seekers/${rec.sB}/registration-status`,
      `/businesses/${rec.bB}`,
      `/businesses/${rec.bB}/vacancies`,
      `/businesses/${rec.bB}/introductions`,
      `/businesses/${rec.bB}/agreement`,
      `/vacancies/${rec.vB}`,
      `/vacancies/${rec.vB}/shortlist`,
      `/placements/${rec.pB}`,
      `/placements/PL-RSA-${tail}-B`,
      `/referrals/${rec.rB}`,
      `/referrals/${rec.rB}/share-link`,
      `/screens/call-registration/job-seekers/${rec.sB}`,
      `/screens/call-registration/businesses/${rec.bB}`,
      `/screens/call-registration/referrals/${rec.rB}`,
    ];
    for (const path of theirs) expect([path, (await get('mgrA', path)).status]).toEqual([path, 404]);
    for (const path of [`/job-seekers/${rec.sA}`, `/job-seekers/${rec.sNone}`, `/businesses/${rec.bA}`, `/vacancies/${rec.vA}`, `/placements/${rec.pA}`, `/referrals/${rec.rA}`]) {
      expect([path, (await get('mgrA', path)).status]).toEqual([path, 200]);
    }
    // The other tree's Manager and the CEO still open it.
    expect((await get('mgrB', `/job-seekers/${rec.sB}`)).status).toBe(200);
    expect((await get('ceo', `/job-seekers/${rec.sB}`)).status).toBe(200);
  });

  it("leaves another tree's records out of a Manager's lists and export", async () => {
    for (const [path, mine, theirs] of [
      ['/job-seekers?limit=500', rec.sA, rec.sB],
      ['/businesses', rec.bA, rec.bB],
      ['/vacancies', rec.vA, rec.vB],
      ['/referrals', rec.rA, rec.rB],
      ['/placements', rec.pA, rec.pB],
    ]) {
      const listed = ids((await get('mgrA', path).expect(200)).body);
      expect([path, listed.includes(mine), listed.includes(theirs)]).toEqual([path, true, false]);
    }
    expect(ids((await get('mgrA', '/job-seekers?limit=500').expect(200)).body)).toContain(rec.sNone);
    const interviews = (await get('mgrA', '/interviews').expect(200)).body as Array<{ id: string }>;
    expect(interviews.map((i) => i.id)).not.toContain(rec.iB);

    const exported = await get('mgrA', '/placements/export').set('Accept', 'application/json').expect(200);
    const codes = (exported.body as Array<{ placementCode: string }>).map((r) => r.placementCode);
    expect(codes).toContain(`PL-RSA-${tail}-A`);
    expect(codes).not.toContain(`PL-RSA-${tail}-B`);
    const csv = await get('mgrA', '/placements/export').expect(200);
    expect(csv.text).not.toContain(`PL-RSA-${tail}-B`);
    const ceoCodes = ((await get('ceo', '/placements/export').set('Accept', 'application/json').expect(200)).body as Array<{ placementCode: string }>).map((r) => r.placementCode);
    expect(ceoCodes).toContain(`PL-RSA-${tail}-B`);
  });

  it("finds no record of another tree in a Manager's search, by name or by ID", async () => {
    for (const q of ['RoleScope Seeker B', `JS-RSA-${tail}-B`, 'RoleScope Shop B', 'RoleScope Partner B', `PL-RSA-${tail}-B`, `VC-RSA-${tail}-B`]) {
      const res = await get('mgrA', `/search?q=${encodeURIComponent(q)}`).expect(200);
      expect([q, res.body.counts.all]).toEqual([q, 0]);
    }
    const own = await get('mgrA', `/search?q=${encodeURIComponent('RoleScope Seeker')}`).expect(200);
    const found = (own.body.results as Array<{ id: string }>).map((r) => r.id);
    expect(found).toContain(rec.sA);
    expect(found).toContain(rec.sNone);
    expect(found).not.toContain(rec.sB);
    const ceo = await get('ceo', `/search?q=${encodeURIComponent('RoleScope Seeker B')}`).expect(200);
    expect(ceo.body.counts.job_seeker).toBe(1);
  });

  it("refuses a Manager another tree's calls and recordings; his own tree's open", async () => {
    expect((await get('mgrA', `/calls/${rec.cB}`)).status).toBe(403);
    expect((await get('mgrA', `/calls/${rec.cB}/recording`)).status).toBe(403);
    expect((await get('mgrA', `/calls/${rec.cA}`)).status).toBe(200);
    const listed = await get('mgrA', `/calls?subjectType=job_seeker&subjectId=${rec.sB}`).expect(200);
    expect(listed.body).toEqual([]);
    expect((await get('mgrB', `/calls/${rec.cB}`)).status).toBe(200);
  });

  it('gives a Team Lead no payment amounts on job seeker and partner records; the CEO keeps them', async () => {
    const seeker = await get('tlA', `/job-seekers/${rec.sA}`).expect(200);
    expect(seeker.body.payments.length).toBe(1);
    expect(moneyKeys(seeker.body)).toEqual([]);
    expect(seeker.body.minSalary).toBe(1500000); // a job salary is a work detail
    const partner = await get('tlA', `/referrals/${rec.rA}`).expect(200);
    expect(partner.body.payments.length).toBe(1);
    expect(moneyKeys(partner.body)).toEqual([]);
    // Agents have "Payments: none" too.
    expect(moneyKeys((await get('caA', `/job-seekers/${rec.sA}`).expect(200)).body)).toEqual([]);

    expect((await get('ceo', `/job-seekers/${rec.sA}`).expect(200)).body.payments[0].amount).toBe(49900);
    expect((await get('ceo', `/referrals/${rec.rA}`).expect(200)).body.payments[0].amount).toBe(15000);
  });

  it('shows a Manager the signed agreement with its rupee amounts hidden; the CEO and the Team Lead see the text as signed', async () => {
    const mgr = await get('mgrA', `/businesses/${rec.bA}/agreement`).expect(200);
    expect(mgr.text).not.toContain('₹499');
    expect(mgr.text).toContain('₹ (hidden)');
    expect(mgr.headers['x-content-sha256']).toBe('a'.repeat(64));
    expect((await get('ceo', `/businesses/${rec.bA}/agreement`).expect(200)).text).toContain('₹499');
    expect((await get('tlA', `/businesses/${rec.bA}/agreement`).expect(200)).text).toContain('₹499');
    expect((await get('mgrA', `/businesses/${rec.bB}/agreement`)).status).toBe(404);
  });

  // ---------------------------------------------------------------- owner decisions, 4 Dec 2026

  it("Q1: refuses a Manager's writes on another tree's records (404), not on his own", async () => {
    const theirs: Array<[string, object]> = [
      [`/businesses/${rec.bB}/pause`, { reason: 'RSA audit' }],
      [`/vacancies/${rec.vB}/close`, { reason: 'RSA audit' }],
      [`/job-seekers/${rec.sB}/hits`, { reason: 'no_pickup' }],
      ['/vacancies', { businessId: rec.bB, tradeSkill: 'Cook', salaryMinPaise: 1500000, headcount: 1 }],
    ];
    for (const [path, body] of theirs) expect([path, (await post('mgrA', path, body)).status]).toEqual([path, 404]);
    // His own tree's business is not refused by the scope (the service decides the rest).
    expect((await post('mgrA', `/businesses/${rec.bA}/pause`, { reason: 'RSA audit' })).status).not.toBe(404);
    // The other tree's Manager is not refused by the scope.
    expect((await post('mgrB', `/vacancies/${rec.vB}/close`, { reason: 'RSA audit' })).status).not.toBe(404);
  });

  it('Q1: the registration pickers list only his tree and unowned records', async () => {
    const shops = ((await get('mgrA', `/screens/call-registration/businesses?q=${encodeURIComponent('RoleScope Shop')}`).expect(200)).body as Array<{ id: string }>).map((b) => b.id);
    expect(shops).toContain(rec.bA);
    expect(shops).not.toContain(rec.bB);
    expect((await get('mgrA', `/screens/call-registration/referral-partners?q=RF-RSA-${tail}-B`).expect(200)).body.partner).toBeNull();
    expect((await get('mgrA', `/screens/call-registration/referral-partners?q=RF-RSA-${tail}-A`).expect(200)).body.partner.id).toBe(rec.rA);
    expect((await get('mgrA', `/screens/call-registration/records/JS-RSA-${tail}-B`)).status).toBe(404);
    expect((await get('mgrA', `/screens/call-registration/records/JS-RSA-${tail}-A`)).status).toBe(200);
  });

  it("Q3: a Manager opens only his tree's acceptances and signed copies, with rupees and percentages hidden", async () => {
    expect((await get('mgrA', `/legal/acceptances/job_seeker/${rec.sB}`)).status).toBe(404);
    expect((await get('mgrA', `/legal/acceptance-text/${rec.accB}`)).status).toBe(404);
    expect((await get('mgrA', `/legal/acceptances/job_seeker/${rec.sA}`)).status).toBe(200);
    const copy = await get('mgrA', `/legal/acceptance-text/${rec.accA}`).expect(200);
    expect(copy.text).not.toContain('₹499');
    expect(copy.text).not.toContain('15%');
    expect(copy.text).toContain('(hidden) %');
    expect(copy.text).toContain('width:100%'); // markup is left alone
    const ceo = await get('ceo', `/legal/acceptance-text/${rec.accB}`).expect(200);
    expect(ceo.text).toContain('₹499');
    expect(ceo.text).toContain('15%');
    // The business agreement copy hides the percentage too.
    const agreement = await get('mgrA', `/businesses/${rec.bA}/agreement`).expect(200);
    expect(agreement.text).not.toContain('15%');
    expect((await get('ceo', `/businesses/${rec.bA}/agreement`).expect(200)).text).toContain('15%');
  });

  it('Q4: "Export record" is Manager and above: audited for the Manager and the CEO, no route for a Team Lead', async () => {
    const mine = await get('mgrA', `/manager/job-seekers/${rec.sA}/export`).expect(200);
    expect(mine.body.code).toBe(`JS-RSA-${tail}-A`);
    expect(moneyKeys(mine.body)).toEqual([]);
    expect((await get('mgrA', `/manager/job-seekers/${rec.sB}/export`)).status).toBe(404);
    expect((await get('ceo', `/ceo/job-seekers/${rec.sB}/export`)).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: 'job_seeker.record_exported', actorId: { in: [people.mgrA.id, people.ceo.id] } } })).toBe(2);
    expect((await get('tlA', `/team-lead/job-seekers/${rec.sA}/export`)).status).toBe(404);
    expect((await get('tlA', `/manager/job-seekers/${rec.sA}/export`)).status).toBe(403);
    expect((await get('tlA', `/ceo/job-seekers/${rec.sA}/export`)).status).toBe(403);
  });

  it('Q5: a leaver\'s job seeker stays in "My team", marked ownerLeft, for the Manager and the Team Lead', async () => {
    for (const [who, base] of [['mgrA', '/manager'], ['tlA', '/team-lead']]) {
      const team = (await get(who, `${base}/job-seekers?pageSize=100`).expect(200)).body.rows as Array<{ id: string; ownerLeft?: boolean }>;
      expect([who, team.find((r) => r.id === rec.sLeft)?.ownerLeft]).toEqual([who, true]);
      expect([who, team.find((r) => r.id === rec.sA)?.ownerLeft]).toEqual([who, false]);
      const unassigned = (await get(who, `${base}/job-seekers?section=unassigned&pageSize=100`).expect(200)).body.rows as Array<{ id: string }>;
      expect(unassigned.map((r) => r.id)).not.toContain(rec.sLeft);
      const profile = await get(who, `${base}/job-seekers/${rec.sLeft}`).expect(200);
      expect(profile.body.assignment).toMatchObject({ section: 'team', ownerLeft: true });
    }
  });

  it('a Team Lead reminds his agent only about a job seeker of his own team (another team\'s is 404)', async () => {
    expect((await post('tlA', '/team-lead/remind', { staffId: people.caA.id, jobSeekerId: rec.sB })).status).toBe(404);
    expect((await post('tlA', '/team-lead/remind', { staffId: people.caA.id, jobSeekerId: rec.sA })).status).toBe(200);
  });

  it("treats an app sign-up given to another tree's agent as that tree's, not as unowned (Codex review on #262)", async () => {
    expect((await get('mgrA', `/job-seekers/${rec.sAppB}`)).status).toBe(404);
    expect((await get('mgrA', `/job-seekers/${rec.sAppA}`)).status).toBe(200);
    const listed = ids((await get('mgrA', '/job-seekers?limit=500').expect(200)).body);
    expect(listed).toContain(rec.sAppA);
    expect(listed).not.toContain(rec.sAppB);
    const found = ((await get('mgrA', `/search?q=${encodeURIComponent('RoleScope Seeker P')}`).expect(200)).body.results as Array<{ id: string }>).map((r) => r.id);
    expect(found).toContain(rec.sAppA);
    expect(found).not.toContain(rec.sAppB);
    expect((await get('mgrB', `/job-seekers/${rec.sAppB}`)).status).toBe(200);
  });
});
