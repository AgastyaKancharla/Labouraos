import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { FULL_NUMBER_SEARCHES_PER_HOUR } from '../../common/phone/full-number-search';
import { PrismaService } from '../../common/prisma/prisma.service';

/** HR wave 4 against a real database: openings, candidates and interview rounds. */
describe('HR hiring pipeline (HR wave 4)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const openingIds: string[] = [];
  const candidateIds: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { id: string; code: string }> = {};
  let counter = 0;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });

  async function makeStaff(role: string, key: string) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `HRH-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `HRH ${key} ${stamp}`,
        email: `hrh-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Hrh-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: 'active',
        joinedOn: new Date('2026-12-01T00:00:00Z'),
      },
    });
    staffIds.push(staff.id);
    people[key] = { id: staff.id, code: staff.code };
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
    return staff;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const [role, key] of [['ceo', 'ceo'], ['hr', 'hr'], ['finance', 'finance'], ['manager', 'manager'], ['team_lead', 'team_lead'], ['call_agent', 'agent'], ['field_agent', 'field']] as const) {
      await makeStaff(role, key);
    }
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: [...candidateIds, ...openingIds] } }] } });
    await prisma.hrInterviewRound.deleteMany({ where: { candidateId: { in: candidateIds } } });
    await prisma.hrCandidate.deleteMany({ where: { id: { in: candidateIds } } });
    await prisma.hrOpening.deleteMany({ where: { id: { in: openingIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('is for HR and the CEO only', async () => {
    for (const key of ['finance', 'manager', 'team_lead', 'agent', 'field']) {
      await request(server()).get('/hr/hiring/openings').set(as(key)).expect(403);
      await request(server()).post('/hr/hiring/openings').set(as(key)).send({ role: 'call_agent', headcount: 1 }).expect(403);
      await request(server()).get('/hr/hiring/candidates').set(as(key)).expect(403);
      await request(server()).post('/hr/hiring/candidates').set(as(key)).send({ name: 'Nobody', role: 'call_agent', source: 'walk_in' }).expect(403);
      await request(server()).put('/hr/hiring/rounds/00000000-0000-4000-8000-000000000000/result').set(as(key)).send({ result: 'go' }).expect(403);
    }
    await request(server()).get('/hr/hiring/openings').expect(401);
  });

  let openingId = '';
  it('HR requests an opening; HR cannot approve it; the CEO approves and sets the pay range that only the CEO sees', async () => {
    const made = await request(server()).post('/hr/hiring/openings').set(as('hr')).send({ role: 'call_agent', headcount: 3, neededBy: '2027-01-15', teamLeadId: people.team_lead.id, note: 'Evening shift' }).expect(201);
    openingId = made.body.id;
    openingIds.push(openingId);
    expect(made.body).toMatchObject({ status: 'requested', headcount: 3, salaryRangeSet: false });
    await request(server()).post('/hr/hiring/openings').set(as('hr')).send({ role: 'ceo', headcount: 1 }).expect(400);
    await request(server()).post('/hr/hiring/openings').set(as('hr')).send({ role: 'call_agent', headcount: 0 }).expect(400);
    await request(server()).post('/hr/hiring/openings').set(as('hr')).send({ role: 'call_agent', headcount: 1, salaryMinPaise: 1 }).expect(400);
    await request(server()).post(`/hr/hiring/openings/${openingId}/approve`).set(as('hr')).send({ salaryMinPaise: 1500000, salaryMaxPaise: 2000000 }).expect(403);
    await request(server()).post(`/hr/hiring/openings/${openingId}/approve`).set(as('ceo')).send({ salaryMinPaise: 2000000, salaryMaxPaise: 1500000 }).expect(400);
    const approved = await request(server()).post(`/hr/hiring/openings/${openingId}/approve`).set(as('ceo')).send({ salaryMinPaise: 1500000, salaryMaxPaise: 2000000 }).expect(201);
    expect(approved.body).toMatchObject({ status: 'approved', salaryRangeSet: true, salaryMinPaise: 1500000, salaryMaxPaise: 2000000 });
    await request(server()).post(`/hr/hiring/openings/${openingId}/approve`).set(as('ceo')).send({ salaryMinPaise: 1, salaryMaxPaise: 2 }).expect(409);
    const forHr = await request(server()).get('/hr/hiring/openings').set(as('hr')).expect(200);
    const row = forHr.body.rows.find((r: { id: string }) => r.id === openingId);
    expect(row.salaryRangeSet).toBe(true);
    expect(JSON.stringify(row)).not.toMatch(/Paise|1500000|2000000/);
    const forCeo = await request(server()).get('/hr/hiring/openings').set(as('ceo')).expect(200);
    expect(forCeo.body.rows.find((r: { id: string }) => r.id === openingId).salaryMinPaise).toBe(1500000);
  });

  let candidateId = '';
  it('adds a candidate to an approved opening; the phone is kept encrypted and shown as the last 4 only', async () => {
    await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: 'A', role: 'call_agent', source: 'walk_in' }).expect(400);
    await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: 'Meena Rao', role: 'call_agent', source: 'walk_in', phone: '12345' }).expect(400);
    await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: 'Meena Rao', role: 'call_agent', source: 'walk_in', religion: 'x' }).expect(400);
    await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: 'Meena Rao', role: 'call_agent', source: 'walk_in', referredByStaffId: people.agent.id }).expect(400);
    const res = await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: `Meena Rao ${stamp}`, role: 'call_agent', source: 'referral', referredByStaffId: people.agent.id, phone: '+91 98450 12345', openingId, consent: true }).expect(201);
    candidateId = res.body.id;
    candidateIds.push(candidateId);
    expect(res.body).toMatchObject({ stage: 'applied', phoneLast4: '2345', consentGiven: true, openingId });
    expect(JSON.stringify(res.body)).not.toContain('9845012345');
    const stored = await prisma.hrCandidate.findUniqueOrThrow({ where: { id: candidateId } });
    expect(stored.phoneEnc).toBeTruthy();
    expect(stored.phoneEnc).not.toContain('9845012345');
    const audits = await prisma.auditLog.findMany({ where: { entityCode: candidateId } });
    expect(JSON.stringify(audits)).not.toMatch(/Meena|9845012345/);
    const closed = await request(server()).post('/hr/hiring/openings').set(as('hr')).send({ role: 'call_agent', headcount: 1 }).expect(201);
    openingIds.push(closed.body.id);
    await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: 'Needs Approval', role: 'call_agent', source: 'walk_in', openingId: closed.body.id }).expect(400);
  });

  it('follows the stage rules: no skipping, selection needs consent and a "go" round', async () => {
    const move = (body: Record<string, unknown>) => request(server()).put(`/hr/hiring/candidates/${candidateId}/stage`).set(as('hr')).send(body);
    await move({ stage: 'offer_sent' }).expect(409);
    await move({ stage: 'selected' }).expect(409); // from applied
    await move({ stage: 'screening' }).expect(200);
    await move({ stage: 'rejected' }).expect(400); // needs a reason
    await move({ stage: 'screening', reasonCategory: 'no_show' }).expect(409);
    // schedule a round: moves the candidate to interview
    const round = await request(server()).post(`/hr/hiring/candidates/${candidateId}/rounds`).set(as('hr')).send({ kind: 'voice', interviewerStaffId: people.team_lead.id, scheduledAt: new Date(Date.now() - 3600_000).toISOString() }).expect(201);
    await request(server()).post(`/hr/hiring/candidates/${candidateId}/rounds`).set(as('hr')).send({ kind: 'voice', interviewerStaffId: '00000000-0000-4000-8000-000000000000', scheduledAt: new Date().toISOString() }).expect(400);
    expect((await request(server()).get(`/hr/hiring/candidates/${candidateId}`).set(as('hr')).expect(200)).body.stage).toBe('interview');
    await move({ stage: 'selected' }).expect(400); // no go yet
    const result = (body: Record<string, unknown>) => request(server()).put(`/hr/hiring/rounds/${round.body.id}/result`).set(as('hr')).send(body);
    await result({ result: 'go', scores: { communication: 6 } }).expect(400);
    await result({ result: 'go', scores: { luck: 3 } }).expect(400);
    await result({ result: 'go', scores: {} }).expect(400);
    await result({ result: 'no_go', scores: { communication: 2 } }).expect(400); // needs a reason
    const ok = await result({ result: 'go', scores: { communication: 4, attitude: 5 }, note: 'Clear voice' }).expect(200);
    expect(ok.body).toMatchObject({ result: 'go', scores: { communication: 4, attitude: 5 } });
    await move({ stage: 'selected' }).expect(200);
    await move({ stage: 'offer_sent' }).expect(200);
    await move({ stage: 'offer_accepted' }).expect(200);
    await move({ stage: 'joined' }).expect(400); // needs the staff record
    await move({ stage: 'joined', joinedStaffId: people.field.id }).expect(400); // wrong role
    const joined = await move({ stage: 'joined', joinedStaffId: people.agent.id }).expect(200);
    expect(joined.body).toMatchObject({ stage: 'joined', joinedStaffId: people.agent.id });
    await move({ stage: 'rejected', reasonCategory: 'no_show' }).expect(409); // joined is final
    const opening = (await request(server()).get('/hr/hiring/openings').set(as('hr')).expect(200)).body.rows.find((r: { id: string }) => r.id === openingId);
    expect(opening.joined).toBe(1);
  });

  it('a rejection needs a fixed reason and sets the removal date 6 months ahead; no selection without consent', async () => {
    const res = await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: `Ravi Kumar ${stamp}`, role: 'field_agent', source: 'job_site' }).expect(201);
    candidateIds.push(res.body.id);
    expect(res.body.consentGiven).toBe(false);
    const move = (body: Record<string, unknown>) => request(server()).put(`/hr/hiring/candidates/${res.body.id}/stage`).set(as('hr')).send(body);
    await move({ stage: 'interview' }).expect(200);
    const rej = await move({ stage: 'rejected', reasonCategory: 'salary_expectation' }).expect(200);
    expect(rej.body.reasonCategory).toBe('salary_expectation');
    expect(rej.body.deleteAfter).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await move({ stage: 'rejected', reasonCategory: 'nope' }).expect(409);
    const noConsent = await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: `Sita Devi ${stamp}`, role: 'field_agent', source: 'agency' }).expect(201);
    candidateIds.push(noConsent.body.id);
    await request(server()).put(`/hr/hiring/candidates/${noConsent.body.id}/stage`).set(as('hr')).send({ stage: 'interview' }).expect(200);
    await request(server()).put(`/hr/hiring/candidates/${noConsent.body.id}/stage`).set(as('hr')).send({ stage: 'selected' }).expect(400);
  });

  it('lists and filters candidates and closes an opening', async () => {
    const list = await request(server()).get('/hr/hiring/candidates').query({ q: stamp }).set(as('hr')).expect(200);
    expect(list.body.total).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(list.body)).not.toMatch(/phoneEnc|9845012345/);
    const joined = await request(server()).get('/hr/hiring/candidates').query({ stage: 'joined', q: stamp }).set(as('hr')).expect(200);
    expect(joined.body.rows.map((r: { id: string }) => r.id)).toEqual([candidateId]);
    await request(server()).get('/hr/hiring/candidates').query({ stage: 'dancing' }).set(as('hr')).expect(400);
    const closed = await request(server()).post(`/hr/hiring/openings/${openingId}/close`).set(as('hr')).send({ filled: true }).expect(201);
    expect(closed.body.status).toBe('filled');
    await request(server()).post(`/hr/hiring/openings/${openingId}/close`).set(as('hr')).send({}).expect(409);
  });

  describe('role-specific interview kits (11 Dec 2026)', () => {
    const KIT_ROUTES = ['GET /hr/hiring/kits', 'PUT /hr/hiring/candidates/00000000-0000-4000-8000-000000000000/track'];
    const makeCandidate = async (role: string, extra: Record<string, unknown> = {}) => {
      const res = await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: `Kit Person ${stamp} ${candidateIds.length}`, role, source: 'walk_in', consent: true, ...extra }).expect(201);
      candidateIds.push(res.body.id);
      return res.body.id as string;
    };
    const past = () => new Date(Date.now() - 3600_000).toISOString();
    const answers = (round: number, kit: 'cs' | 'fa', value = 4): Record<string, number> => {
      const keys: Record<string, string[]> = {
        'cs1': ['cs1_clarity', 'cs1_languages', 'cs1_shift_fit', 'cs1_motivation', 'cs1_reliability'],
        'fa1': ['fa1_two_wheeler_licence', 'fa1_area_knowledge', 'fa1_languages', 'fa1_shift_fit', 'fa1_reliability'],
        'fa2': ['fa2_route_planning', 'fa2_map_use', 'fa2_safety', 'fa2_time_keeping'],
        'fa3': ['fa3_opening', 'fa3_explain_agreement', 'fa3_objection', 'fa3_photo_proof_discipline', 'fa3_no_cash'],
        'fa4': ['fa4_honesty', 'fa4_learning', 'fa4_overall'],
      };
      return Object.fromEntries(keys[`${kit}${round}`].map((k) => [k, value]));
    };

    it('lists the kits for HR and the CEO only', async () => {
      for (const key of ['hr', 'ceo']) {
        const res = await request(server()).get('/hr/hiring/kits').set(as(key)).expect(200);
        expect(res.body.kits.map((k: { key: string }) => k.key).sort()).toEqual(['call_agent_matchmaker', 'call_agent_supply', 'field_agent']);
        expect(res.body.kits[0].rounds[0].questions[0]).toHaveProperty('good');
        expect(res.body.kits[0].rounds[0].questions[0]).toHaveProperty('poor');
      }
      for (const key of ['manager', 'team_lead', 'agent', 'field', 'finance']) {
        await request(server()).get('/hr/hiring/kits').set(as(key)).expect(403);
        await request(server()).put('/hr/hiring/candidates/00000000-0000-4000-8000-000000000000/track').set(as(key)).send({ track: 'business' }).expect(403);
      }
      expect(KIT_ROUTES).toHaveLength(2);
    });

    it('the call track is for call agents only and cannot change once a kit round exists', async () => {
      await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: 'Wrong Track', role: 'field_agent', source: 'walk_in', track: 'business' }).expect(400);
      await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: 'Bad Track', role: 'call_agent', source: 'walk_in', track: 'sales' }).expect(400);
      const id = await makeCandidate('call_agent', { track: 'job_seeker' });
      expect((await request(server()).get(`/hr/hiring/candidates/${id}`).set(as('hr')).expect(200)).body.kit.key).toBe('call_agent_supply');
      await request(server()).put(`/hr/hiring/candidates/${id}/track`).set(as('hr')).send({ track: 'business' }).expect(200);
      expect((await request(server()).get(`/hr/hiring/candidates/${id}`).set(as('ceo')).expect(200)).body.kit.key).toBe('call_agent_matchmaker');
      await request(server()).put(`/hr/hiring/candidates/${id}/track`).set(as('hr')).send({ track: 'nope' }).expect(400);
      await request(server()).put(`/hr/hiring/candidates/${id}/track`).set(as('hr')).send({ track: 'business', extra: 1 }).expect(400);
      await request(server()).post(`/hr/hiring/candidates/${id}/rounds`).set(as('hr')).send({ roundNo: 1, interviewerStaffId: people.hr.id, scheduledAt: past() }).expect(201);
      await request(server()).put(`/hr/hiring/candidates/${id}/track`).set(as('hr')).send({ track: 'job_seeker' }).expect(409);
      const fieldId = await makeCandidate('field_agent');
      await request(server()).put(`/hr/hiring/candidates/${fieldId}/track`).set(as('hr')).send({ track: 'business' }).expect(400);
      const audits = await prisma.auditLog.findMany({ where: { entityCode: id } });
      expect(JSON.stringify(audits)).not.toMatch(/Kit Person/);
    });

    it('a call agent with no track has no kit: round numbers are refused and generic rounds still work', async () => {
      const id = await makeCandidate('call_agent');
      expect((await request(server()).get(`/hr/hiring/candidates/${id}`).set(as('hr')).expect(200)).body.kit).toBeNull();
      await request(server()).post(`/hr/hiring/candidates/${id}/rounds`).set(as('hr')).send({ roundNo: 1, interviewerStaffId: people.hr.id, scheduledAt: past() }).expect(400);
      const generic = await request(server()).post(`/hr/hiring/candidates/${id}/rounds`).set(as('hr')).send({ kind: 'voice', interviewerStaffId: people.hr.id, scheduledAt: past() }).expect(201);
      expect(generic.body).toMatchObject({ kind: 'voice', kitKey: null, roundNo: null });
      await request(server()).put(`/hr/hiring/rounds/${generic.body.id}/result`).set(as('hr')).send({ result: 'hold', scores: { communication: 3 } }).expect(200);
    });

    it('a field agent goes through four kit rounds; "Selected" waits until all four are go', async () => {
      const id = await makeCandidate('field_agent');
      const schedule = (body: Record<string, unknown>) => request(server()).post(`/hr/hiring/candidates/${id}/rounds`).set(as('hr')).send({ interviewerStaffId: people.hr.id, scheduledAt: past(), ...body });
      await schedule({ roundNo: 5 }).expect(400);
      await schedule({ roundNo: 0 }).expect(400);
      await schedule({ roundNo: 1, kind: 'manager' }).expect(400);
      const r1 = await schedule({ roundNo: 1 }).expect(201);
      expect(r1.body).toMatchObject({ kind: 'screen', kitKey: 'field_agent', roundNo: 1 });
      await schedule({ roundNo: 1 }).expect(409);
      const result = (roundId: string, body: Record<string, unknown>) => request(server()).put(`/hr/hiring/rounds/${roundId}/result`).set(as('hr')).send(body);
      const note = 'Rides daily and knows the area well';
      await result(r1.body.id, { result: 'go', scores: answers(1, 'fa'), note: 'short' }).expect(400);
      await result(r1.body.id, { result: 'go', scores: answers(1, 'fa') }).expect(400);
      await result(r1.body.id, { result: 'hold', scores: answers(1, 'fa'), note }).expect(400);
      await result(r1.body.id, { result: 'go', scores: { fa1_area_knowledge: 4 }, note }).expect(400);
      await result(r1.body.id, { result: 'go', scores: { ...answers(1, 'fa'), communication: 3 }, note }).expect(400);
      await result(r1.body.id, { result: 'go', scores: answers(1, 'fa', 6), note }).expect(400);
      await result(r1.body.id, { result: 'no_go', scores: answers(1, 'fa'), note }).expect(400);
      const ok = await result(r1.body.id, { result: 'go', scores: answers(1, 'fa', 5), note }).expect(200);
      expect(ok.body).toMatchObject({ result: 'go', kitKey: 'field_agent', roundNo: 1 });
      const afterOne = (await request(server()).get(`/hr/hiring/candidates/${id}`).set(as('hr')).expect(200)).body.kit;
      expect(afterOne.rounds[0]).toMatchObject({ status: 'go', averagePercent: 100 });
      expect(afterOne.rounds[1].status).toBe('not_scheduled');
      expect(afterOne.allGo).toBe(false);
      const move = (stage: string) => request(server()).put(`/hr/hiring/candidates/${id}/stage`).set(as('hr')).send({ stage });
      const refused = await move('selected').expect(409);
      expect(refused.body.code).toBe('ROUNDS_NOT_DONE');
      for (const n of [2, 3, 4]) {
        const r = await schedule({ roundNo: n }).expect(201);
        expect(r.body.kind).toBe(n === 4 ? 'manager' : 'field_roleplay');
        await result(r.body.id, { result: 'go', scores: answers(n, 'fa', n === 2 ? 3 : 4), note }).expect(200);
        if (n < 4) await move('selected').expect(409);
      }
      const done = (await request(server()).get(`/hr/hiring/candidates/${id}`).set(as('hr')).expect(200)).body.kit;
      expect(done.allGo).toBe(true);
      expect(done.averagePercent).toBe(Math.round((100 + 60 + 80 + 80) / 4));
      await move('selected').expect(200);
    });

    it('the CEO can be the interviewer of the "Manager or CEO" round; the picker lists exactly who the check accepts', async () => {
      const id = await makeCandidate('field_agent');
      const round4 = await request(server()).post(`/hr/hiring/candidates/${id}/rounds`).set(as('hr')).send({ roundNo: 4, interviewerStaffId: people.ceo.id, scheduledAt: past() }).expect(201);
      expect(round4.body).toMatchObject({ kind: 'manager', interviewerStaffId: people.ceo.id });
      const manager = await request(server()).post(`/hr/hiring/candidates/${id}/rounds`).set(as('hr')).send({ kind: 'manager', interviewerStaffId: people.manager.id, scheduledAt: past() }).expect(201);
      expect(manager.body.interviewerStaffId).toBe(people.manager.id);
      // Finance does not interview, and a person who has left is refused with a plain reason.
      const finance = await request(server()).post(`/hr/hiring/candidates/${id}/rounds`).set(as('hr')).send({ kind: 'voice', interviewerStaffId: people.finance.id, scheduledAt: past() }).expect(400);
      expect(finance.body.message).toMatch(/cannot be an interviewer/);
      const left = await makeStaff('team_lead', 'left_lead');
      await prisma.staff.update({ where: { id: left.id }, data: { status: 'deactivated' } });
      const gone = await request(server()).post(`/hr/hiring/candidates/${id}/rounds`).set(as('hr')).send({ kind: 'voice', interviewerStaffId: left.id, scheduledAt: past() }).expect(400);
      expect(gone.body.message).toMatch(/has left/);
      for (const key of ['hr', 'ceo']) {
        const list = await request(server()).get('/hr/hiring/interviewers').set(as(key)).expect(200);
        const ids = (list.body.rows as { id: string; role: string }[]).map((r) => r.id);
        expect(ids).toEqual(expect.arrayContaining([people.ceo.id, people.manager.id, people.team_lead.id, people.hr.id, people.agent.id, people.field.id]));
        expect(ids).not.toContain(people.finance.id);
        expect(ids).not.toContain(left.id);
        expect(Object.keys((list.body.rows as Record<string, unknown>[])[0]).sort()).toEqual(['code', 'id', 'name', 'role']);
      }
      for (const key of ['manager', 'team_lead', 'agent', 'field', 'finance']) {
        await request(server()).get('/hr/hiring/interviewers').set(as(key)).expect(403);
      }
    });

    it('a no go round is final for its number, and the audit rows never hold names or notes', async () => {
      const id = await makeCandidate('call_agent', { track: 'job_seeker' });
      const r1 = await request(server()).post(`/hr/hiring/candidates/${id}/rounds`).set(as('hr')).send({ roundNo: 1, interviewerStaffId: people.hr.id, scheduledAt: past() }).expect(201);
      const bad = { cs1_clarity: 2, cs1_languages: 2, cs1_shift_fit: 1, cs1_motivation: 2, cs1_reliability: 2 };
      const note = 'Could not commit to the shift pattern';
      await request(server()).put(`/hr/hiring/rounds/${r1.body.id}/result`).set(as('hr')).send({ result: 'no_go', scores: bad, note }).expect(400);
      const ok = await request(server()).put(`/hr/hiring/rounds/${r1.body.id}/result`).set(as('hr')).send({ result: 'no_go', scores: bad, reasonCategory: 'distance_or_shift', note }).expect(200);
      expect(ok.body.result).toBe('no_go');
      await request(server()).post(`/hr/hiring/candidates/${id}/rounds`).set(as('hr')).send({ roundNo: 1, interviewerStaffId: people.hr.id, scheduledAt: past() }).expect(409);
      await request(server()).put(`/hr/hiring/candidates/${id}/stage`).set(as('hr')).send({ stage: 'selected' }).expect(400);
      const audits = await prisma.auditLog.findMany({ where: { OR: [{ entityCode: id }, { entityCode: r1.body.id }] } });
      expect(JSON.stringify(audits)).not.toMatch(/Kit Person|shift pattern/);
    });
  });

  describe('consent recorded later and the same-phone warning (13 Dec 2026)', () => {
    const phone = `91${stamp.slice(-8)}`;
    let approved = '';
    let otherOpening = '';
    const add = (body: Record<string, unknown>) => request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ role: 'field_agent', source: 'walk_in', ...body });

    beforeAll(async () => {
      for (const target of ['approved', 'other'] as const) {
        const made = await request(server()).post('/hr/hiring/openings').set(as('hr')).send({ role: 'field_agent', headcount: 2 }).expect(201);
        openingIds.push(made.body.id);
        await request(server()).post(`/hr/hiring/openings/${made.body.id}/approve`).set(as('ceo')).send({ salaryMinPaise: 1500000, salaryMaxPaise: 2000000 }).expect(201);
        if (target === 'approved') approved = made.body.id;
        else otherOpening = made.body.id;
      }
    });

    it('HR records consent on a candidate added without it, and then can select; repeating it changes nothing', async () => {
      const res = await add({ name: `Later Consent ${stamp}` }).expect(201);
      candidateIds.push(res.body.id);
      expect(res.body.consentGiven).toBe(false);
      const stage = (to: string) => request(server()).put(`/hr/hiring/candidates/${res.body.id}/stage`).set(as('hr')).send({ stage: to });
      await stage('interview').expect(200);
      const refused = await stage('selected').expect(400);
      expect(refused.body.message).toMatch(/Record consent/);
      await request(server()).put(`/hr/hiring/candidates/${res.body.id}/consent`).set(as('hr')).send({}).expect(400);
      await request(server()).put(`/hr/hiring/candidates/${res.body.id}/consent`).set(as('hr')).send({ consent: true, extra: 1 }).expect(400);
      const first = await request(server()).put(`/hr/hiring/candidates/${res.body.id}/consent`).set(as('hr')).send({ consent: true }).expect(200);
      expect(first.body.consentGiven).toBe(true);
      const stored = await prisma.hrCandidate.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(stored.consentAt).not.toBeNull();
      expect(stored.consentVersion).toBe('1.0');
      const again = await request(server()).put(`/hr/hiring/candidates/${res.body.id}/consent`).set(as('ceo')).send({ consent: true }).expect(200);
      expect(again.body.consentGiven).toBe(true);
      expect((await prisma.hrCandidate.findUniqueOrThrow({ where: { id: res.body.id } })).consentAt?.getTime()).toBe(stored.consentAt?.getTime());
      const audits = await prisma.auditLog.findMany({ where: { entityCode: res.body.id, action: 'hr.candidate_consent_recorded' } });
      expect(audits).toHaveLength(1);
      expect(JSON.stringify(audits)).not.toMatch(/Later Consent/);
      expect(audits[0].changedFields).toEqual(['consentAt', 'consentVersion']);
    });

    it('consent cannot be recorded by anyone but HR and the CEO, nor on a closed candidate', async () => {
      const res = await add({ name: `Closed Consent ${stamp}` }).expect(201);
      candidateIds.push(res.body.id);
      for (const key of ['finance', 'manager', 'team_lead', 'agent', 'field']) {
        await request(server()).put(`/hr/hiring/candidates/${res.body.id}/consent`).set(as(key)).send({ consent: true }).expect(403);
        await request(server()).post('/hr/hiring/candidates/phone-check').set(as(key)).send({ phone }).expect(403);
      }
      await request(server()).put(`/hr/hiring/candidates/${res.body.id}/consent`).send({ consent: true }).expect(401);
      expect((await prisma.hrCandidate.findUniqueOrThrow({ where: { id: res.body.id } })).consentAt).toBeNull();
      await request(server()).put('/hr/hiring/candidates/00000000-0000-4000-8000-000000000000/consent').set(as('hr')).send({ consent: true }).expect(404);
      await request(server()).put(`/hr/hiring/candidates/${res.body.id}/stage`).set(as('hr')).send({ stage: 'withdrawn', reasonCategory: 'took_another_job' }).expect(200);
      await request(server()).put(`/hr/hiring/candidates/${res.body.id}/consent`).set(as('hr')).send({ consent: true }).expect(409);
    });

    it('warns about the same mobile number on the same opening only, with name and stage and never the number', async () => {
      const first = await add({ name: `Phone One ${stamp}`, phone: `+91 ${phone.slice(0, 5)} ${phone.slice(5)}`, openingId: approved }).expect(201);
      candidateIds.push(first.body.id);
      const check = (body: Record<string, unknown>) => request(server()).post('/hr/hiring/candidates/phone-check').set(as('hr')).send(body);
      const hit = await check({ phone, openingId: approved }).expect(201);
      expect(hit.body.matches).toEqual([{ id: first.body.id, name: `Phone One ${stamp}`, stage: 'applied' }]);
      expect(JSON.stringify(hit.body)).not.toContain(phone);
      expect((await check({ phone, openingId: otherOpening }).expect(201)).body.matches).toEqual([]);
      expect((await check({ phone }).expect(201)).body.matches).toEqual([]);
      // Same last 4 digits, different number: not a match.
      const sameEnding = `${phone.slice(0, 5)}${phone[5] === '1' ? '2' : '1'}${phone.slice(6)}`;
      expect((await check({ phone: sameEnding, openingId: approved }).expect(201)).body.matches).toEqual([]);
      await check({ phone: '12345' }).expect(400);
      await check({ phone, religion: 'x' }).expect(400);
      // BUG-HR-01: the same number on the SAME opening is now refused, not silently saved a second time.
      const second = await add({ name: `Phone Two ${stamp}`, phone, openingId: approved }).expect(409);
      expect(second.body.existingCandidateId).toBe(first.body.id);
      expect(second.body.existingCandidateName).toBe(`Phone One ${stamp}`);
      expect(second.body.existingCandidateStage).toBe('applied');
      expect(second.body.message).toContain('already a candidate');
      // A different opening is still a different application (one person may apply for another role) — unchanged.
      const elsewhere = await add({ name: `Phone Three ${stamp}`, phone, openingId: otherOpening }).expect(201);
      candidateIds.push(elsewhere.body.id);
      expect(elsewhere.body).not.toHaveProperty('samePhone');
      const audits = await prisma.auditLog.findMany({ where: { entityCode: { in: [first.body.id, elsewhere.body.id] } } });
      expect(JSON.stringify(audits)).not.toMatch(new RegExp(`Phone One|Phone Three|${phone}`));
      // Only the one row was ever created for this number on this opening.
      const rows = await prisma.hrCandidate.findMany({ where: { openingId: approved, phoneLast4: phone.slice(-4) } });
      expect(rows).toHaveLength(1);
      expect(rows[0].id).toBe(first.body.id);
    });

    it('BUG-HR-01: adding the same name and mobile number twice (no opening picked either time) never creates a second row', async () => {
      const dupPhone = `9${stamp.slice(-9)}`;
      const first = await add({ name: `Dup Person ${stamp}`, phone: dupPhone }).expect(201);
      candidateIds.push(first.body.id);
      const again = await add({ name: `Dup Person ${stamp}`, phone: dupPhone }).expect(409);
      expect(again.body.existingCandidateId).toBe(first.body.id);
      expect(again.body.message).toBe(`This mobile number is already a candidate: Dup Person ${stamp}, stage applied`);
      const rows = await prisma.hrCandidate.findMany({ where: { phoneLast4: dupPhone.slice(-4), openingId: null, name: `Dup Person ${stamp}` } });
      expect(rows).toHaveLength(1);
    });

    it('is a full-number lookup: each hit leaves a last-4 audit row, and the 31st lookup in an hour is refused with 429', async () => {
      // A fresh HR account, so the hour's count starts at zero.
      const lookupHr = await makeStaff('hr', 'lookup_hr');
      const check = (body: Record<string, unknown>) => request(server()).post('/hr/hiring/candidates/phone-check').set(as('lookup_hr')).send(body);
      // Its own prefix (Phone One is 91, the miss is 98), so it can never be a number already on this opening.
      const probePhone = `93${stamp.slice(-8)}`;
      const mine = await add({ name: `Phone Probe ${stamp}`, phone: probePhone, openingId: approved }).expect(201);
      candidateIds.push(mine.body.id);
      // A miss is answered and not counted; a hit is counted and audited with the last 4 digits only.
      expect((await check({ phone: `98${stamp.slice(-8)}`, openingId: approved }).expect(201)).body.matches).toEqual([]);
      expect(await prisma.auditLog.count({ where: { actorId: lookupHr.id, action: 'search.full_number' } })).toBe(0);
      expect((await check({ phone: probePhone, openingId: approved }).expect(201)).body.matches).toHaveLength(1);
      const rows = await prisma.auditLog.findMany({ where: { actorId: lookupHr.id, action: 'search.full_number' } });
      expect(rows).toHaveLength(1);
      expect(rows[0].entityCode).toBe('hr_candidate_phone_check');
      expect(JSON.stringify(rows[0])).toContain(probePhone.slice(-4));
      expect(JSON.stringify(rows[0])).not.toContain(probePhone);
      for (let i = 1; i < FULL_NUMBER_SEARCHES_PER_HOUR; i += 1) await check({ phone: probePhone, openingId: approved }).expect(201);
      expect(await prisma.auditLog.count({ where: { actorId: lookupHr.id, action: 'search.full_number' } })).toBe(FULL_NUMBER_SEARCHES_PER_HOUR);
      const refused = await check({ phone: probePhone, openingId: approved }).expect(429);
      expect(JSON.stringify(refused.body)).not.toContain(probePhone);
      // At the limit a miss is refused too, so the refusal does not tell hit from miss.
      await check({ phone: `98${stamp.slice(-8)}`, openingId: approved }).expect(429);
    });
  });
});
