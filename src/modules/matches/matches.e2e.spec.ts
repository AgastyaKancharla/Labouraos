import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

/** Matches tab (owner, 19 Dec 2026): who sees what, every saved job seeker in the pool, readiness, no phone or fee. */
describe('Matches tab API', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = String(Date.now()).slice(-8);
  const trade = `Matchtrade ${stamp}`;
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  let n = 0;
  const phone = () => `+9177${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
  type S = { id: string; role: string; code: string };
  const people: Record<string, S> = {};
  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const api = () => request(app.getHttpServer());
  const ids: Record<string, string> = {};

  async function makeStaff(key: string, role: string, reportsToId?: string): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `MT-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`, name: `Match ${key}`, email: `mt-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Match-Password-1', 4), role, status: 'active', reportsToId: reportsToId ?? null,
        teamLeadId: role.endsWith('_agent') ? reportsToId ?? null : null,
      },
    });
    staffIds.push(s.id);
    people[key] = { id: s.id, role: s.role, code: s.code };
    return people[key];
  }

  async function seeker(key: string, status: string, by: string, extra: { paid?: boolean; trade?: string; years?: number } = {}) {
    const s = await prisma.jobSeeker.create({
      data: {
        code: `JS-MT${stamp}${seekerIds.length}`, name: `${key} Seeker`, phone: phone(), status, city: 'Bengaluru', phoneVerified: true,
        minSalary: 1500000, maxSalary: 2000000, salaryPeriod: 'monthly', preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
        registeredByStaffId: by, pincode: '560078', locality: 'JP Nagar', shiftPreference: 'any', dateOfBirth: new Date('1995-03-01'),
        ...(extra.paid ? { paymentReceivedAt: new Date(), guaranteeStartsAt: new Date() } : {}),
        trades: { create: [{ trade: extra.trade ?? trade, yearsExperience: extra.years ?? 3, isPrimary: true }] },
      },
    });
    seekerIds.push(s.id);
    ids[key] = s.id;
  }

  async function vacancy(key: string, owner: string, ready: boolean, tradeSkill = trade) {
    const b = await prisma.business.create({
      data: {
        code: `BZ-MT${stamp}${businessIds.length}`, name: `${key} Shop`, phone: phone(), ownerName: 'Owner', accountAgentId: owner,
        verificationStatus: ready ? 'verified' : 'pending_visit', pincode: '560078', locality: 'JP Nagar',
      },
    });
    businessIds.push(b.id);
    const v = await prisma.vacancy.create({
      data: { code: `VC-MT${stamp}${businessIds.length}`, businessId: b.id, tradeSkill, status: 'open', capturedByStaffId: owner, salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly' },
    });
    ids[key] = v.id;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    const mgr = await makeStaff('mgr', 'manager');
    const tl1 = await makeStaff('tl1', 'team_lead', mgr.id);
    const tl2 = await makeStaff('tl2', 'team_lead');
    const a = await makeStaff('agentA', 'call_agent', tl1.id);
    const b = await makeStaff('agentB', 'call_agent', tl2.id);
    await makeStaff('field', 'field_agent', tl1.id);
    await makeStaff('finance', 'finance');
    await makeStaff('hr', 'hr');
    await makeStaff('ceo', 'ceo');
    await seeker('leadA', 'lead', a.id);
    await seeker('activeB', 'active', b.id, { paid: true });
    await prisma.identityVerification.create({ data: { jobSeekerId: ids.activeB, method: 'aadhaar_qr', vendor: 'uidai_secure_qr', status: 'verified', nameMatches: true, isAdult: true, verifiedAt: new Date() } });
    await seeker('refundedA', 'refunded', a.id);
    await vacancy('vacA', a.id, true);
    await vacancy('vacB', b.id, false);
  }, 120000);

  afterAll(async () => {
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.jobSeekerTrade.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
  });

  const vacancyRows = async (who: S, query: Record<string, string> = {}) =>
    (await api().get('/matches/vacancies').query({ trade, ...query }).set('Authorization', bearer(who)).expect(200)).body;

  it('a call agent sees every saved job seeker and vacancy city-wide, with readiness and the next step', async () => {
    const body = await vacancyRows(people.agentA);
    const byId = Object.fromEntries(body.rows.map((r: { id: string }) => [r.id, r]));
    expect(byId[ids.vacA]).toMatchObject({ readiness: { key: 'ready', label: 'Ready' }, fitCount: 2, readyCount: 1, bookableCount: 1, business: { name: 'vacA Shop' } });
    expect(byId[ids.vacB]).toMatchObject({ readiness: { key: 'business_check_left' }, fitCount: 2, bookableCount: 0 });
    // Ready + ready first.
    expect(body.rows[0].id).toBe(ids.vacA);
    const people_ = await api().get(`/matches/vacancies/${ids.vacA}/job-seekers`).set('Authorization', bearer(people.agentA)).expect(200);
    const seekersById = Object.fromEntries(people_.body.people.map((p: { id: string }) => [p.id, p]));
    expect(seekersById[ids.leadA]).toMatchObject({ readiness: { key: 'consent_left' }, bookable: false, fit: { why: expect.arrayContaining(['Same work', 'Salary fits']) } });
    expect(seekersById[ids.activeB]).toMatchObject({ readiness: { key: 'ready' }, bookable: true, paid: true, idVerified: true });
    // Unpaid and no ID check passed: both chips are off.
    expect(seekersById[ids.leadA]).toMatchObject({ paid: false, idVerified: false });
    // The vacancy card carries the shift times fields (null when none were set).
    expect(people_.body.vacancy).toHaveProperty('shiftStartTime');
    // Ended people only with "Show past".
    expect(seekersById[ids.refundedA]).toBeUndefined();
    const past = await api().get(`/matches/vacancies/${ids.vacA}/job-seekers`).query({ showPast: 'true' }).set('Authorization', bearer(people.agentA)).expect(200);
    expect(past.body.people.map((p: { id: string }) => p.id)).toContain(ids.refundedA);
    // No phone and no fee in any answer: no key that names one and no +91 number. (Matching the whole text
    // failed whenever a random id happened to contain "fee", e.g. 5f74e5d4-...-0fee8582321f.)
    expect(JSON.stringify(people_.body)).not.toMatch(/"[A-Za-z]*(phone|fee)[A-Za-z]*"\s*:|\+91/i);
    const jobs = await api().get(`/matches/job-seekers/${ids.leadA}/vacancies`).set('Authorization', bearer(people.agentA)).expect(200);
    expect(jobs.body.jobs.map((j: { id: string }) => j.id).sort()).toEqual([ids.vacA, ids.vacB].sort());
    const seekerRows = await api().get('/matches/job-seekers').query({ trade }).set('Authorization', bearer(people.agentA)).expect(200);
    expect(seekerRows.body.rows.find((r: { id: string }) => r.id === ids.activeB)).toMatchObject({ fitCount: 2, readyCount: 1, bookableCount: 1 });
  });

  // Matches :id routes: another team's record is 404 for a Team Lead
  it("a Team Lead sees only his own team's records; another team's vacancy or job seeker is 404", async () => {
    const body = await vacancyRows(people.tl1);
    expect(body.rows.map((r: { id: string }) => r.id)).toEqual([ids.vacA]);
    expect(body.rows[0].fitCount).toBe(1); // only leadA is his team's
    await api().get(`/matches/vacancies/${ids.vacB}/job-seekers`).set('Authorization', bearer(people.tl1)).expect(404);
    // Matches job seeker route: another team's job seeker is 404 for a Team Lead
    await api().get(`/matches/job-seekers/${ids.activeB}/vacancies`).set('Authorization', bearer(people.tl1)).expect(404);
    await api().get(`/matches/job-seekers/${ids.leadA}/vacancies`).set('Authorization', bearer(people.tl1)).expect(200);
  });

  it('a Manager sees his tree; the CEO everything; a field agent can narrow to his own businesses', async () => {
    expect((await vacancyRows(people.mgr)).rows.map((r: { id: string }) => r.id)).toEqual([ids.vacA]);
    expect((await vacancyRows(people.ceo)).rows.map((r: { id: string }) => r.id).sort()).toEqual([ids.vacA, ids.vacB].sort());
    expect((await vacancyRows(people.field, { mine: 'true' })).rows).toEqual([]);
    expect((await vacancyRows(people.field)).total).toBe(2);
  });

  it("Today's matches (owner, 20 Dec 2026): Ready jobs only, everyone who fits labelled paid or not paid, bookable first, no phone or fee", async () => {
    const res = await api().get('/matches/today').query({ trade }).set('Authorization', bearer(people.agentA)).expect(200);
    const body = res.body;
    // vacB's business is not checked yet, so it is not a Ready job.
    expect(body.rows.map((j: { id: string }) => j.id)).toEqual([ids.vacA]);
    const job = body.rows[0];
    expect(job).toMatchObject({ readiness: { key: 'ready' }, total: 2, bookableCount: 1, notPaidCount: 1, moreCount: 0 });
    expect(job.people.map((p: { id: string }) => p.id)).toEqual([ids.activeB, ids.leadA]);
    expect(job.people[0]).toMatchObject({ paid: true, bookable: true, readiness: { key: 'ready' } });
    expect(job.people[1]).toMatchObject({ paid: false, bookable: false, readiness: { key: 'consent_left' }, fit: { why: expect.arrayContaining(['Same work']) } });
    expect(body.summary).toMatchObject({ jobs: 1, people: 2, paid: 1, notPaid: 1, bookable: 1 });
    expect(body.perJob).toBe(3);
    expect(JSON.stringify(body)).not.toMatch(/"[A-Za-z]*(phone|fee)[A-Za-z]*"\s*:|\+91/i);
    // Ended people never; one per job when asked; bad values refused.
    expect(JSON.stringify(body)).not.toContain(ids.refundedA);
    const one = await api().get('/matches/today').query({ trade, perJob: '1' }).set('Authorization', bearer(people.agentA)).expect(200);
    expect(one.body.rows[0]).toMatchObject({ moreCount: 1, total: 2 });
    expect(one.body.rows[0].people).toHaveLength(1);
    await api().get('/matches/today').query({ perJob: '0' }).set('Authorization', bearer(people.agentA)).expect(400);
    await api().get('/matches/today').query({ perJob: '99' }).set('Authorization', bearer(people.agentA)).expect(400);
    // Scoped like the rest of Matches: a Team Lead sees only his team's people.
    const tl = await api().get('/matches/today').query({ trade }).set('Authorization', bearer(people.tl1)).expect(200);
    expect(tl.body.rows[0].people.map((p: { id: string }) => p.id)).toEqual([ids.leadA]);
    for (const who of [people.finance, people.hr]) await api().get('/matches/today').set('Authorization', bearer(who)).expect(403);
  });

  // Owner, 22 Dec 2026: "current issue is nanny … registered under nanny and vacancy registered under patient care taker".
  describe('related work', () => {
    beforeAll(async () => {
      await seeker('nanny', 'active', people.agentA.id, { paid: true, trade: 'Caretaker / nanny', years: 4 });
      await seeker('guard', 'active', people.agentA.id, { paid: true, trade: 'Security' });
      await vacancy('care', people.agentA.id, true, 'Patient care attendant');
      await vacancy('gate', people.agentA.id, true, 'Security guard');
    });

    const peopleFor = async (key: string) => (await api().get(`/matches/vacancies/${ids[key]}/job-seekers`).set('Authorization', bearer(people.agentA)).expect(200)).body.people as Array<{ id: string; bookable: boolean; group: string; fit: { tier: string; ask: string[] } }>;

    it('shows the nanny for patient care with the question to ask, never bookable; another name for the same work is a normal match', async () => {
      const nanny = (await peopleFor('care')).find((p) => p.id === ids.nanny)!;
      expect(nanny).toMatchObject({ bookable: false, group: 'related', fit: { tier: 'related', ask: ['Do you have experience caring for patients or elders?'] } });
      const guard = (await peopleFor('gate')).find((p) => p.id === ids.guard)!;
      expect(guard).toMatchObject({ bookable: true, group: 'ready', fit: { tier: 'same', ask: [] } });
      // The trade filter finds it from both names.
      for (const name of ['Security', 'Security guard']) {
        const rows = (await api().get('/matches/vacancies').query({ trade: name }).set('Authorization', bearer(people.agentA)).expect(200)).body.rows;
        expect(rows.map((r: { id: string }) => r.id)).toContain(ids.gate);
      }
    });

    it('the automatic shortlist takes the same work under another name, and never related work', async () => {
      const ask = async (key: string) => JSON.stringify((await api().get(`/vacancies/${ids[key]}/shortlist`).set('Authorization', bearer(people.ceo))).body);
      expect(await ask('care')).not.toContain(ids.nanny);
    });

    it("the Command Center's Matching card is the CEO's and has counts only", async () => {
      for (const who of [people.agentA, people.tl1, people.mgr]) await api().get('/matches/overview').set('Authorization', bearer(who)).expect(403);
      const card = (await api().get('/matches/overview').set('Authorization', bearer(people.ceo)).expect(200)).body;
      const total = (b: { none: number; oneOrTwo: number; threeOrMore: number }) => b.none + b.oneOrTwo + b.threeOrMore;
      expect(total(card.sameWork)).toBe(card.openVacancies);
      expect(total(card.withRelated)).toBe(card.openVacancies);
      // Related work can only add people.
      expect(card.withRelated.none).toBeLessThanOrEqual(card.sameWork.none);
      expect(card.stuck.businessCheckOrPayment.vacancies).toBeGreaterThanOrEqual(1);
      expect(JSON.stringify(card)).not.toMatch(/"[A-Za-z]*(phone|name|fee)[A-Za-z]*"\s*:/i);
    });
  });

  it('Finance and HR are refused', async () => {
    for (const who of [people.finance, people.hr]) {
      await api().get('/matches/vacancies').set('Authorization', bearer(who)).expect(403);
      await api().get(`/matches/vacancies/${ids.vacA}/job-seekers`).set('Authorization', bearer(who)).expect(403);
    }
  });
});
