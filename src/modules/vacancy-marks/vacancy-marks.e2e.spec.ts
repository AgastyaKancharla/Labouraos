import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MatchingService } from '../vacancy/matching.service';

/**
 * The vacancy work card (owner, 26 Dec 2026): the Result button, tries, "hard to reach", taking a person off ONE vacancy,
 * "not looking now", undo by role, the audit rows, and the distance wording on the people of a vacancy.
 */
describe('Vacancy work card: results, tries, removal, undo, distance', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = String(Date.now()).slice(-8);
  const trade = `Marktrade ${stamp}`;
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  const vacancyIds: string[] = [];
  const areaIds: string[] = [];
  const callIds: string[] = [];
  const ids: Record<string, string> = {};
  const codes: Record<string, string> = {};
  const people: Record<string, { id: string; role: string; code: string }> = {};
  let n = 0;
  const phone = () => `+9179${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
  const bearer = (key: string) => `Bearer ${jwt.sign({ sub: people[key].id, role: people[key].role, code: people[key].code, email: null })}`;
  const api = () => request(app.getHttpServer());

  async function staff(key: string, role: string, reportsToId?: string) {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `VM-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`, name: `Mark ${key}`, email: `vm-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Mark-Password-1', 4), role, status: 'active', reportsToId: reportsToId ?? null,
        teamLeadId: role.endsWith('_agent') ? reportsToId ?? null : null,
      },
    });
    staffIds.push(s.id);
    people[key] = { id: s.id, role: s.role, code: s.code };
  }

  async function seeker(key: string, extra: { lat?: number; lon?: number; locality?: string } = {}) {
    const s = await prisma.jobSeeker.create({
      data: {
        code: `JS-VM${stamp}${seekerIds.length}`, name: `${key} Person`, phone: phone(), status: 'active', city: 'Bengaluru', phoneVerified: true,
        preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', minSalary: 1500000, maxSalary: 2000000, salaryPeriod: 'monthly',
        registeredByStaffId: people.agentA.id, pincode: '560078', locality: extra.locality ?? 'JP Nagar', shiftPreference: 'any', dateOfBirth: new Date('1995-03-01'),
        travelDistanceKm: 20, paymentReceivedAt: new Date(), guaranteeStartsAt: new Date(),
        ...(extra.lat !== undefined && extra.lon !== undefined ? { latitude: extra.lat, longitude: extra.lon } : {}),
        trades: { create: [{ trade, yearsExperience: 3, isPrimary: true }] },
      },
    });
    seekerIds.push(s.id);
    ids[key] = s.id;
    codes[key] = s.code;
  }

  async function vacancy(key: string, geo?: { lat: number; lon: number }) {
    const b = await prisma.business.create({
      data: {
        code: `BZ-VM${stamp}${businessIds.length}`, name: `${key} Shop`, phone: phone(), ownerName: 'Owner', accountAgentId: people.agentA.id,
        verificationStatus: 'verified', pincode: '560078', locality: 'JP Nagar',
      },
    });
    businessIds.push(b.id);
    const v = await prisma.vacancy.create({
      data: {
        code: `VC-VM${stamp}${vacancyIds.length}`, businessId: b.id, tradeSkill: trade, status: 'open', headcount: 2, capturedByStaffId: people.agentA.id,
        salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', ...(geo ? { latitude: geo.lat, longitude: geo.lon } : {}),
      },
    });
    vacancyIds.push(v.id);
    ids[key] = v.id;
    codes[key] = v.code;
  }

  const mark = (who: string, body: Record<string, unknown>) => api().post('/vacancy-marks').set('Authorization', bearer(who)).send(body);
  const listOf = async (who: string, key = 'V1') => (await api().get(`/matches/vacancies/${ids[key]}/job-seekers`).set('Authorization', bearer(who)).expect(200)).body;
  type Person = { id: string; distance: { kind: string; km: number | null; text: string }; group: string; tries: { count: number; days: number; hardToReach: boolean } | null; marks: unknown[] };
  const personOf = (body: { people: Person[] }, key: string) => body.people.find((p) => p.id === ids[key]);
  const todayJobs = async (who: string) => (await api().get('/matches/today').query({ trade, perJob: '20' }).set('Authorization', bearer(who)).expect(200)).body;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await staff('mgr', 'manager');
    await staff('tl', 'team_lead', people.mgr.id);
    await staff('tl2', 'team_lead', people.mgr.id);
    await staff('agentA', 'call_agent', people.tl.id);
    await staff('agentB', 'call_agent', people.tl.id);
    await staff('field', 'field_agent', people.tl.id);
    await staff('ceo', 'ceo');
    await staff('finance', 'finance');
    await staff('hr', 'hr');
    // A real home pin (6.2 km or so from the shop), an area-centre pin, and no pin at all.
    await prisma.area.create({ data: { name: `Markarea ${stamp}`, nameKey: `markarea ${stamp}`, pincode: '560078', latitude: 12.9000, longitude: 77.5900 } }).then((a) => areaIds.push(a.id));
    await vacancy('V1', { lat: 12.9716, lon: 77.5946 });
    await vacancy('V2', { lat: 12.9716, lon: 77.5946 });
    await seeker('real', { lat: 12.9130, lon: 77.6100 });
    await seeker('centre', { lat: 12.9000, lon: 77.5900, locality: `Markarea ${stamp}` });
    await seeker('nopin');
    await seeker('p4');
    await seeker('p5');
  }, 120000);

  afterAll(async () => {
    await prisma.vacancyMatchMark.deleteMany({ where: { vacancyId: { in: vacancyIds } } });
    await prisma.callTask.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.contactOutcome.deleteMany({ where: { subjectId: { in: seekerIds } } }).catch(() => undefined);
    await prisma.contactBlock.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: callIds } } });
    await prisma.vacancy.deleteMany({ where: { id: { in: vacancyIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.area.deleteMany({ where: { id: { in: areaIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
  });

  it('the distance is worded by how good the pins are: straight line, area centre, not known', async () => {
    const body = await listOf('agentA');
    expect(personOf(body, 'real')!).toMatchObject({ distance: { kind: 'exact', text: expect.stringMatching(/^\d+\.\d km straight line$/) } });
    expect(personOf(body, 'centre')!).toMatchObject({ distance: { kind: 'area', text: expect.stringMatching(/^about \d+ km \(his area to the shop\)$/) } });
    expect(personOf(body, 'nopin')!.distance).toEqual({ kind: 'unknown', km: null, text: 'Distance not known, ask his area' });
  });

  it('the vacancy header carries what the card shows; the person row carries languages, shift and interviews', async () => {
    const body = await listOf('agentA');
    expect(body.vacancy).toMatchObject({ code: codes.V1, wanted: 2, filled: 0, left: 2, status: 'open', ownerConfirmed: false, fieldChecked: false, daysOpen: 0 });
    expect(body.vacancy.businessPayment).toMatchObject({ paid: false });
    expect(personOf(body, 'real')).toMatchObject({ shiftPreference: 'any', liveInterviews: 0, languages: [], tries: null, marks: [] });
  });

  it('Interested is a mark only: he stays on the list, with the mark, and a second tap is the same mark', async () => {
    const first = await mark('agentA', { vacancyId: ids.V1, jobSeekerId: ids.real, result: 'interested' }).expect(201);
    expect(first.body).toMatchObject({ result: 'interested', removed: false });
    const again = await mark('agentA', { vacancyId: ids.V1, jobSeekerId: codes.real, result: 'interested' }).expect(201);
    expect(again.body.mark.id).toBe(first.body.mark.id);
    expect(await prisma.vacancyMatchMark.count({ where: { vacancyId: ids.V1, jobSeekerId: ids.real, kind: 'interested', liftedAt: null } })).toBe(1);
    const person = personOf(await listOf('agentA'), 'real')!;
    expect(person).toBeDefined();
    expect(person.marks).toEqual([expect.objectContaining({ kind: 'interested', canUndo: true })]);
  });

  it('No answer is one more try: no hit, no money, and three tries on three different days is hard to reach (sorted last)', async () => {
    const hitsBefore = await prisma.jobSeekerHit.count({ where: { jobSeekerId: ids.nopin } });
    const day = 86_400_000;
    for (const ago of [2 * day, day, 0]) {
      const res = await mark('agentA', { vacancyId: ids.V1, jobSeekerId: ids.nopin, result: 'no_answer' }).expect(201);
      expect(res.body.removed).toBe(false);
      await prisma.vacancyMatchMark.update({ where: { id: res.body.mark.id }, data: { createdAt: new Date(Date.now() - ago) } });
    }
    const body = await listOf('agentA');
    const person = personOf(body, 'nopin')!;
    expect(person.tries).toMatchObject({ count: 3, days: 3, hardToReach: true });
    expect(person.group).toBe('hard_to_reach');
    expect(body.people[body.people.length - 1].id).toBe(ids.nopin);
    // No hit, no money: the person's record is as it was.
    const after = await prisma.jobSeekerHit.count({ where: { jobSeekerId: ids.nopin } });
    expect(after).toBe(hitsBefore);
    expect(await prisma.payment.count({ where: { jobSeekerId: ids.nopin } })).toBe(0);
    // Three tries in ONE day are not hard to reach.
    for (let i = 0; i < 3; i += 1) await mark('agentA', { vacancyId: ids.V2, jobSeekerId: ids.p4, result: 'no_answer' }).expect(201);
    const v2 = personOf(await listOf('agentA', 'V2'), 'p4')!;
    expect(v2.tries).toMatchObject({ count: 3, days: 1, hardToReach: false });
    expect(v2.group).not.toBe('hard_to_reach');
  });

  it('Call back plans a callback task on the agent\'s own list', async () => {
    const at = new Date(Date.now() + 3 * 3600_000).toISOString();
    await mark('agentA', { vacancyId: ids.V1, jobSeekerId: ids.p5, result: 'call_back', callBackAt: at }).expect(201);
    const task = await prisma.callTask.findFirst({ where: { staffId: people.agentA.id, subjectId: ids.p5, kind: 'callback', status: 'open' } });
    expect(task?.dueAt.toISOString()).toBe(at);
    await mark('agentA', { vacancyId: ids.V1, jobSeekerId: ids.p5, result: 'call_back' }).expect(400);
  });

  it('Not for this job removes him from THIS vacancy only: the list, Today\'s matches and the shortlist; the other vacancy keeps him', async () => {
    expect(personOf(await listOf('agentA'), 'centre')).toBeDefined();
    expect((await todayJobs('agentA')).rows.find((j: { id: string }) => j.id === ids.V1).people.some((p: { id: string }) => p.id === ids.centre)).toBe(true);
    await mark('agentA', { vacancyId: ids.V1, jobSeekerId: ids.centre, result: 'not_for_job', reason: 'too_far' }).expect(201);
    const body = await listOf('agentA');
    expect(personOf(body, 'centre')).toBeUndefined();
    expect(body.removed).toEqual([expect.objectContaining({ id: ids.centre, mark: expect.objectContaining({ kind: 'not_for_job', reason: 'too_far', canUndo: true, by: 'Mark' }) })]);
    expect((await todayJobs('agentA')).rows.find((j: { id: string }) => j.id === ids.V1).people.some((p: { id: string }) => p.id === ids.centre)).toBe(false);
    expect(personOf(await listOf('agentA', 'V2'), 'centre')).toBeDefined();
    // The matching engine's shortlist leaves him out of V1 too.
    const shortlist = await app.get(MatchingService).match(ids.V1, { page: 1, allowPaidNotFieldChecked: true });
    expect(shortlist.matches.some((m) => m.jobSeekerId === ids.centre)).toBe(false);
    // A second reason cannot silently replace the first.
    await mark('agentB', { vacancyId: ids.V1, jobSeekerId: ids.centre, result: 'not_for_job', reason: 'shift' }).expect(409);
  });

  it('Undo: the same agent the same day; another agent no; a Team Lead any time; the list gets him back', async () => {
    const live = await prisma.vacancyMatchMark.findFirstOrThrow({ where: { vacancyId: ids.V1, jobSeekerId: ids.centre, kind: 'not_for_job', liftedAt: null } });
    await api().post(`/vacancy-marks/${live.id}/undo`).set('Authorization', bearer('agentB')).send({}).expect(403);
    // vacancy mark undo: a Team Lead of another team is 404, another agent is 403
    await api().post(`/vacancy-marks/${live.id}/undo`).set('Authorization', bearer('tl2')).send({}).expect(404);
    // Yesterday's mark: even its own agent cannot undo it; a Team Lead can.
    await prisma.vacancyMatchMark.update({ where: { id: live.id }, data: { createdAt: new Date(Date.now() - 2 * 86_400_000) } });
    await api().post(`/vacancy-marks/${live.id}/undo`).set('Authorization', bearer('agentA')).send({}).expect(403);
    const removed = (await listOf('agentA')).removed[0];
    expect(removed.mark.canUndo).toBe(false);
    expect((await listOf('tl')).removed[0].mark.canUndo).toBe(true);
    await api().post(`/vacancy-marks/${live.id}/undo`).set('Authorization', bearer('tl')).send({ reason: 'He can travel' }).expect(201);
    expect(personOf(await listOf('agentA'), 'centre')).toBeDefined();
    expect((await listOf('agentA')).removed).toEqual([]);
    await api().post(`/vacancy-marks/${live.id}/undo`).set('Authorization', bearer('tl')).send({}).expect(409);
    // The same agent, the same day, may undo his own.
    const mine = await mark('agentA', { vacancyId: ids.V1, jobSeekerId: ids.centre, result: 'not_for_job', reason: 'pay_too_low' }).expect(201);
    await api().post(`/vacancy-marks/${mine.body.mark.id}/undo`).set('Authorization', bearer('agentA')).send({}).expect(201);
    // Once lifted, he can be taken off again (the live key was freed).
    await mark('field', { vacancyId: ids.V1, jobSeekerId: ids.centre, result: 'not_for_job', reason: 'kind_of_work' }).expect(201);
    const m = await prisma.vacancyMatchMark.findFirstOrThrow({ where: { vacancyId: ids.V1, jobSeekerId: ids.centre, liftedAt: null } });
    await api().post(`/vacancy-marks/${m.id}/undo`).set('Authorization', bearer('ceo')).send({}).expect(201);
  });

  it('Not looking now hides him from EVERY vacancy list until the date', async () => {
    const until = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    await mark('agentA', { vacancyId: ids.V1, jobSeekerId: ids.p4, result: 'not_looking', reason: 'later', untilDate: until }).expect(201);
    for (const key of ['V1', 'V2']) expect(personOf(await listOf('agentA', key), 'p4')).toBeUndefined();
    expect((await listOf('agentA')).removed.map((r: { id: string }) => r.id)).toContain(ids.p4);
    await mark('agentA', { vacancyId: ids.V1, jobSeekerId: ids.p4, result: 'not_looking', reason: 'later', untilDate: '2020-01-01' }).expect(400);
    // The date has passed: he is back.
    await prisma.vacancyMatchMark.updateMany({ where: { jobSeekerId: ids.p4, kind: 'not_looking' }, data: { untilDate: new Date(Date.now() - 2 * 86_400_000) } });
    expect(personOf(await listOf('agentA', 'V2'), 'p4')).toBeDefined();
  });

  it('Never call me and Wrong number need a call he answered; with one they use the existing contact block', async () => {
    await mark('agentA', { vacancyId: ids.V2, jobSeekerId: ids.p5, result: 'never_call' }).expect(409);
    const call = await prisma.callRecord.create({
      data: {
        code: `CL-VM${stamp}`, provider: 'mock', providerCallId: `vm-${stamp}`, direction: 'outbound', staffId: people.agentA.id, subjectType: 'job_seeker',
        subjectId: ids.p5, purpose: 'general', providerStatus: 'completed', answered: true, startedAt: new Date(), answeredAt: new Date(), endedAt: new Date(), durationSec: 30,
      },
    });
    callIds.push(call.id);
    const res = await mark('agentA', { vacancyId: ids.V2, jobSeekerId: ids.p5, result: 'never_call' });
    expect([200, 201]).toContain(res.status);
    expect(res.body).toMatchObject({ result: 'never_call', removed: true });
    expect(await prisma.contactBlock.count({ where: { subjectId: ids.p5, kind: 'do_not_call', liftedAt: null } })).toBe(1);
    // He is in no vacancy list now (the existing do-not-call rule).
    expect(personOf(await listOf('agentA', 'V2'), 'p5')).toBeUndefined();
  });

  it('every mark and every undo is in the audit log with codes only, never a phone number', async () => {
    const rows = await prisma.auditLog.findMany({ where: { action: { in: ['vacancy_mark.recorded', 'vacancy_mark.lifted'] }, actorId: { in: staffIds } } });
    expect(rows.length).toBeGreaterThan(8);
    expect(rows.some((r) => r.action === 'vacancy_mark.lifted')).toBe(true);
    for (const r of rows) {
      expect(r.entityType).toBe('job_seeker');
      expect(r.entityCode).toMatch(/^JS-VM/);
      expect(JSON.stringify({ before: r.before, after: r.after, reason: r.reason })).not.toMatch(/(?<![A-Za-z0-9])\+?\d{10}(?!\d)/);
    }
    expect(rows.find((r) => JSON.stringify(r.after).includes('too_far'))).toBeDefined();
  });

  it('who may use it: agents, Team Leads, Managers and the CEO; never Finance or HR; and only inside their own scope', async () => {
    for (const who of ['finance', 'hr']) await mark(who, { vacancyId: ids.V1, jobSeekerId: ids.real, result: 'interested' }).expect(403);
    for (const who of ['field', 'tl', 'mgr', 'ceo']) await mark(who, { vacancyId: ids.V1, jobSeekerId: ids.real, result: 'interested' }).expect(201);
    // A Team Lead of another team cannot touch this vacancy.
    await mark('tl2', { vacancyId: ids.V1, jobSeekerId: ids.real, result: 'interested' }).expect(404);
    await mark('agentA', { vacancyId: 'VC-NOPE', jobSeekerId: ids.real, result: 'interested' }).expect(404);
  });

  it('the row of a CEO list and a Team Lead list carry the same work-card data', async () => {
    for (const who of ['tl', 'mgr', 'ceo']) {
      const body = await listOf(who);
      expect(body.vacancy).toMatchObject({ wanted: 2, left: 2 });
      expect(personOf(body, 'real')!.distance.kind).toBe('exact');
    }
  });
});
