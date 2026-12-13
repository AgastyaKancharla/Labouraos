import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { HrDisciplineService } from './hr-discipline.service';
import { APPEAL_WINDOW_DAYS, GRIEVANCE_RESPONSE_DAYS, HEARING_NOTICE_DAYS, POSH_INQUIRY_DAYS, SHOW_CAUSE_REPLY_DAYS, addDays } from './hr-case-limits';
import { PoshService } from './posh.service';

/**
 * HR cases (plan PR 25-26) against a real database: who may open discipline, grievances and the POSH log, the
 * stepwise discipline flow with an injected clock, grievance routing, and POSH access plus its audit rows.
 *
 * Reporting line used here:  ceo1, ceo2 (no boss) ; hr1 -> ceo1 ; mgr -> ceo1 ; hr2 -> mgr ; tl -> mgr ; agentA, agentB -> tl ; fin -> ceo1
 */
describe('HR cases: discipline, grievances and POSH', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let discipline: HrDisciplineService;
  let posh: PoshService;
  const stamp = `${Date.now()}`;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const caseIds = { discipline: [] as string[], grievance: [] as string[], posh: [] as string[] };
  let counter = 0;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });
  const actor = (key: string, role: string) => ({ id: ids[key], role });

  async function makeStaff(key: string, role: string, reportsTo: string | null) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `HRC-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `HRC ${key} ${stamp}`,
        email: `hrc-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Hrc-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: 'active',
        joinedOn: new Date('2026-12-01T00:00:00Z'),
        reportsToId: reportsTo ? ids[reportsTo] : null,
        teamLeadId: reportsTo && (role === 'call_agent' || role === 'field_agent') ? ids[reportsTo] : null,
      },
    });
    ids[key] = staff.id;
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
    return staff;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    discipline = app.get(HrDisciplineService);
    posh = app.get(PoshService);
    await makeStaff('ceo1', 'ceo', null);
    await makeStaff('ceo2', 'ceo', null);
    await makeStaff('hr1', 'hr', 'ceo1');
    await makeStaff('mgr', 'manager', 'ceo1');
    await makeStaff('hr2', 'hr', 'mgr');
    await makeStaff('tl', 'team_lead', 'mgr');
    await makeStaff('agentA', 'call_agent', 'tl');
    await makeStaff('agentB', 'call_agent', 'tl');
    await makeStaff('fin', 'finance', 'ceo1');
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    const staffIds = Object.values(ids);
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: [...caseIds.discipline, ...caseIds.grievance, ...caseIds.posh] } }] } });
    await prisma.staffDisciplinaryCase.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffGrievance.deleteMany({ where: { raisedByStaffId: { in: staffIds } } });
    await prisma.poshCase.deleteMany({ where: { complainantStaffId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  describe('who may open what', () => {
    it('discipline and grievances are for HR and the CEO only', async () => {
      for (const path of ['/hr/discipline', '/hr/grievances']) {
        await request(server()).get(path).set(as('hr1')).expect(200);
        await request(server()).get(path).set(as('ceo1')).expect(200);
        for (const key of ['fin', 'mgr', 'tl', 'agentA']) await request(server()).get(path).set(as(key)).expect(403);
        await request(server()).get(path).expect(401);
      }
      for (const key of ['fin', 'mgr', 'tl', 'agentA']) {
        await request(server()).post('/hr/discipline').set(as(key)).send({}).expect(403);
        await request(server()).post('/hr/grievances').set(as(key)).send({}).expect(403);
      }
    });
  });

  describe('a new joiner who has not signed in yet', () => {
    it('can be named in a discipline case and can raise or be the subject of a complaint; someone who left cannot', async () => {
      const joiner = await makeStaff('joiner', 'call_agent', 'tl');
      await prisma.staff.update({ where: { id: joiner.id }, data: { status: 'pending_invite' } });
      const left = await makeStaff('leaver', 'call_agent', 'tl');
      await prisma.staff.update({ where: { id: left.id }, data: { status: 'deactivated', deactivatedAt: new Date() } });
      const people = await request(server()).get('/hr/people').set(as('hr1')).expect(200);
      expect(people.body.rows.find((r: { id: string }) => r.id === ids.joiner)).toMatchObject({ status: 'pending_invite' });
      const opened = await request(server()).post('/hr/discipline').set(as('hr1')).send({ staffId: ids.joiner, category: 'absence', summary: 'Did not report on the first day' }).expect(201);
      caseIds.discipline.push(opened.body.id);
      await request(server()).post('/hr/discipline').set(as('hr1')).send({ staffId: ids.leaver, category: 'absence', summary: 'Left already' }).expect(404);
      const raised = await request(server()).post('/hr/grievances').set(as('hr1')).send({ raisedByStaffId: ids.joiner, aboutStaffId: ids.agentB, category: 'workload', summary: 'Targets are unclear in week one' }).expect(201);
      caseIds.grievance.push(raised.body.id);
      await request(server()).post('/hr/grievances').set(as('hr1')).send({ raisedByStaffId: ids.leaver, category: 'workload', summary: 'Left already' }).expect(404);
    });
  });

  describe('discipline', () => {
    let caseId: string;
    const valid = () => ({ staffId: ids.agentA, category: 'absence', summary: 'Absent on the 24th without telling the team lead' });

    it('opens a case with the show cause and the reply due date from the limits file', async () => {
      const res = await request(server()).post('/hr/discipline').set(as('hr1')).send(valid()).expect(201);
      caseId = res.body.id;
      caseIds.discipline.push(caseId);
      expect(res.body).toMatchObject({ status: 'show_cause', category: 'absence', staff: { id: ids.agentA }, raisedBy: { id: ids.hr1 } });
      const issued = new Date(res.body.showCauseIssuedAt).getTime();
      expect(new Date(res.body.replyDueAt).getTime() - issued).toBe(SHOW_CAUSE_REPLY_DAYS * 24 * 3600_000);
      expect(res.body.openSteps).toEqual(['reply']);
    });

    it('refuses bad input: unknown category, personal data, unknown keys, the CEO, a stranger id', async () => {
      await request(server()).post('/hr/discipline').set(as('hr1')).send({ ...valid(), category: 'rudeness' }).expect(400);
      await request(server()).post('/hr/discipline').set(as('hr1')).send({ ...valid(), summary: 'Called 9876543210 twice' }).expect(400);
      await request(server()).post('/hr/discipline').set(as('hr1')).send({ ...valid(), summary: '1234 5678 9012' }).expect(400);
      await request(server()).post('/hr/discipline').set(as('hr1')).send({ ...valid(), status: 'decided' }).expect(400);
      await request(server()).post('/hr/discipline').set(as('hr1')).send({ ...valid(), staffId: ids.ceo1 }).expect(404);
      await request(server()).post('/hr/discipline').set(as('hr1')).send({ ...valid(), staffId: '00000000-0000-4000-8000-000000000000' }).expect(404);
      await request(server()).post('/hr/discipline').set(as('hr1')).send({ ...valid(), staffId: 'nope' }).expect(400);
    });

    it('does not let a decision, an appeal or a close jump the steps', async () => {
      await request(server()).post(`/hr/discipline/${caseId}/decision`).set(as('hr1')).send({ decision: 'warning' }).expect(409);
      await request(server()).post(`/hr/discipline/${caseId}/appeal`).set(as('hr1')).expect(409);
      await request(server()).post(`/hr/discipline/${caseId}/close`).set(as('hr1')).expect(409);
      // No hearing before the reply, or before the reply date passes.
      await request(server()).post(`/hr/discipline/${caseId}/hearing`).set(as('hr1')).send({ hearingAt: addDays(new Date(), 10).toISOString() }).expect(409);
    });

    it('takes the reply, then a hearing with the required notice and an officer who is not involved', async () => {
      await request(server()).post(`/hr/discipline/${caseId}/reply`).set(as('hr1')).send({ summary: 'Was on a family matter that day' }).expect(201);
      await request(server()).post(`/hr/discipline/${caseId}/reply`).set(as('hr1')).send({}).expect(409);
      const soon = new Date(Date.now() + (HEARING_NOTICE_DAYS * 24 - 1) * 3600_000).toISOString();
      await request(server()).post(`/hr/discipline/${caseId}/hearing`).set(as('hr1')).send({ hearingAt: soon }).expect(400);
      const okTime = addDays(new Date(), HEARING_NOTICE_DAYS + 1).toISOString();
      await request(server()).post(`/hr/discipline/${caseId}/hearing`).set(as('hr1')).send({ hearingAt: okTime, hearingByStaffId: ids.agentA }).expect(400);
      await request(server()).post(`/hr/discipline/${caseId}/hearing`).set(as('hr1')).send({ hearingAt: okTime, hearingByStaffId: ids.hr1 }).expect(400); // hr1 raised it
      const res = await request(server()).post(`/hr/discipline/${caseId}/hearing`).set(as('hr1')).send({ hearingAt: okTime, hearingByStaffId: ids.mgr }).expect(201);
      expect(res.body.status).toBe('hearing_set');
      expect(res.body.hearingBy.id).toBe(ids.mgr);
      // The hearing is still in the future, so no decision yet.
      await request(server()).post(`/hr/discipline/${caseId}/decision`).set(as('hr1')).send({ decision: 'warning' }).expect(409);
    });

    it('decides after the hearing; only the CEO records a termination', async () => {
      const afterHearing = addDays(new Date(), HEARING_NOTICE_DAYS + 2);
      await expect(discipline.decide(actor('hr1', 'hr'), caseId, { decision: 'termination' }, afterHearing)).rejects.toMatchObject({ status: 403 });
      await expect(discipline.decide(actor('hr1', 'hr'), caseId, { decision: 'dismissed' }, afterHearing)).rejects.toMatchObject({ status: 400 });
      const decided = await discipline.decide(actor('hr1', 'hr'), caseId, { decision: 'final_warning', note: 'Final written warning on file' }, afterHearing);
      expect(decided).toMatchObject({ status: 'decided', decision: 'final_warning', decidedBy: { id: ids.hr1 } });
      expect(decided.openSteps).toContain('appeal');
      // The same case cannot be decided twice.
      await expect(discipline.decide(actor('ceo1', 'ceo'), caseId, { decision: 'warning' }, afterHearing)).rejects.toMatchObject({ status: 409 });
    });

    it('records an appeal inside the window only, and only the CEO decides it', async () => {
      const t = await prisma.staffDisciplinaryCase.findUniqueOrThrow({ where: { id: caseId } });
      const decidedAt = t.decidedAt as Date;
      await expect(discipline.appeal(actor('hr1', 'hr'), caseId, new Date(addDays(decidedAt, APPEAL_WINDOW_DAYS).getTime() + 1))).rejects.toMatchObject({ status: 409 });
      await expect(discipline.close(actor('hr1', 'hr'), caseId, addDays(decidedAt, APPEAL_WINDOW_DAYS - 1))).rejects.toMatchObject({ status: 409 });
      const appealed = await discipline.appeal(actor('hr1', 'hr'), caseId, addDays(decidedAt, APPEAL_WINDOW_DAYS));
      expect(appealed.status).toBe('appealed');
      await request(server()).post(`/hr/discipline/${caseId}/appeal-decision`).set(as('hr1')).send({ appealDecision: 'upheld' }).expect(403);
      await request(server()).post(`/hr/discipline/${caseId}/appeal-decision`).set(as('ceo1')).send({ appealDecision: 'maybe' }).expect(400);
      const closed = await request(server()).post(`/hr/discipline/${caseId}/appeal-decision`).set(as('ceo1')).send({ appealDecision: 'reduced' }).expect(201);
      expect(closed.body).toMatchObject({ status: 'closed', appealDecision: 'reduced', openSteps: [] });
      expect(closed.body.closedAt).toBeTruthy();
    });

    it('lets the CEO record a termination, and closes a decided case once the window is over', async () => {
      const opened = await discipline.open(actor('ceo1', 'ceo'), { ...valid(), staffId: ids.agentB, category: 'false_records' }, new Date());
      caseIds.discipline.push(opened.id);
      const t0 = new Date();
      const replyDue = addDays(t0, SHOW_CAUSE_REPLY_DAYS);
      // No reply: after the due date a hearing may be set.
      const hearingAt = addDays(replyDue, HEARING_NOTICE_DAYS + 1);
      await discipline.setHearing(actor('ceo1', 'ceo'), opened.id, { hearingAt: hearingAt.toISOString(), hearingByStaffId: ids.hr1 }, addDays(replyDue, 1));
      const decided = await discipline.decide(actor('ceo1', 'ceo'), opened.id, { decision: 'termination' }, hearingAt);
      expect(decided.decision).toBe('termination');
      const decidedAt = new Date(decided.decidedAt as string);
      const closed = await discipline.close(actor('hr1', 'hr'), opened.id, new Date(addDays(decidedAt, APPEAL_WINDOW_DAYS).getTime() + 1));
      expect(closed.status).toBe('closed');
    });

    it('closes "no action" at once and offers no appeal', async () => {
      const opened = await discipline.open(actor('hr1', 'hr'), valid(), new Date());
      caseIds.discipline.push(opened.id);
      const row = await prisma.staffDisciplinaryCase.findUniqueOrThrow({ where: { id: opened.id } });
      const hearingAt = addDays(row.replyDueAt, HEARING_NOTICE_DAYS + 1);
      await discipline.setHearing(actor('hr1', 'hr'), opened.id, { hearingAt: hearingAt.toISOString(), hearingByStaffId: ids.mgr }, row.replyDueAt);
      const done = await discipline.decide(actor('hr1', 'hr'), opened.id, { decision: 'no_action' }, hearingAt);
      expect(done).toMatchObject({ status: 'closed', decision: 'no_action', openSteps: [] });
      await expect(discipline.appeal(actor('hr1', 'hr'), opened.id, hearingAt)).rejects.toMatchObject({ status: 409 });
    });

    it('keeps a case about the HR person for the CEO, and a case about oneself for nobody', async () => {
      // HR cannot open a case about the other HR person or about himself.
      await request(server()).post('/hr/discipline').set(as('hr1')).send({ ...valid(), staffId: ids.hr2 }).expect(403);
      await request(server()).post('/hr/discipline').set(as('hr1')).send({ ...valid(), staffId: ids.hr1 }).expect(403);
      const res = await request(server()).post('/hr/discipline').set(as('ceo1')).send({ ...valid(), staffId: ids.hr2, category: 'conduct' }).expect(201);
      caseIds.discipline.push(res.body.id);
      await request(server()).get(`/hr/discipline/${res.body.id}`).set(as('hr1')).expect(404);
      await request(server()).post(`/hr/discipline/${res.body.id}/reply`).set(as('hr1')).send({}).expect(404);
      await request(server()).get(`/hr/discipline/${res.body.id}`).set(as('ceo2')).expect(200);
      const hrList = await request(server()).get('/hr/discipline').set(as('hr1')).expect(200);
      expect(hrList.body.rows.map((r: { id: string }) => r.id)).not.toContain(res.body.id);
      const ceoList = await request(server()).get('/hr/discipline').set(as('ceo1')).expect(200);
      expect(ceoList.body.rows.map((r: { id: string }) => r.id)).toContain(res.body.id);
    });

    it('audits every step by field name, never by text', async () => {
      const rows = await prisma.auditLog.findMany({ where: { entityCode: caseId } });
      const actions = rows.map((r) => r.action);
      expect(actions).toEqual(expect.arrayContaining(['hr.discipline_opened', 'hr.discipline_replied', 'hr.discipline_hearing_set', 'hr.discipline_decided', 'hr.discipline_appealed', 'hr.discipline_appeal_decided']));
      const text = JSON.stringify(rows);
      expect(text).not.toContain('family matter');
      expect(text).not.toContain('Absent on the 24th');
      expect(text).not.toContain('Final written warning');
      const decidedRow = rows.find((r) => r.action === 'hr.discipline_decided');
      expect(decidedRow?.changedFields).toEqual(expect.arrayContaining(['decision', 'decisionNote']));
    });

    it('lists with filters and refuses an unknown status', async () => {
      const res = await request(server()).get('/hr/discipline').query({ staffId: ids.agentA }).set(as('hr1')).expect(200);
      expect(res.body.total).toBeGreaterThanOrEqual(2);
      await request(server()).get('/hr/discipline').query({ status: 'sacked' }).set(as('hr1')).expect(400);
    });
  });

  describe('grievances', () => {
    const raise = (as_: string, body: Record<string, unknown>) => request(server()).post('/hr/grievances').set(as(as_)).send(body);

    it('routes a complaint about an agent to HR with a due date from the limits file', async () => {
      const res = await raise('hr1', { raisedByStaffId: ids.agentB, aboutStaffId: ids.agentA, category: 'colleague_conduct', summary: 'Keeps taking my follow-ups' }).expect(201);
      caseIds.grievance.push(res.body.id);
      expect(res.body.owner.role).toBe('hr');
      expect(res.body.owner.id).not.toBe(ids.agentB);
      expect(new Date(res.body.dueAt).getTime() - new Date(res.body.createdAt).getTime()).toBeGreaterThan((GRIEVANCE_RESPONSE_DAYS - 1) * 24 * 3600_000);
      expect(res.body.overdue).toBe(false);
    });

    it('never routes a complaint to the person complained about or anyone in their line', async () => {
      // A complaint about the manager: hr2 reports to him, so it cannot go to hr2.
      const res = await raise('ceo1', { raisedByStaffId: ids.agentA, aboutStaffId: ids.mgr, category: 'manager_conduct', summary: 'Unfair shift changes' }).expect(201);
      caseIds.grievance.push(res.body.id);
      expect(res.body.owner.id).not.toBe(ids.hr2);
      expect(res.body.owner.id).not.toBe(ids.mgr);
      // The manager is not on the list of the people who may open it, and neither is hr2.
      await request(server()).get(`/hr/grievances/${res.body.id}`).set(as('hr2')).expect(404);
      const hr2List = await request(server()).get('/hr/grievances').set(as('hr2')).expect(200);
      expect(hr2List.body.rows.map((r: { id: string }) => r.id)).not.toContain(res.body.id);
      await request(server()).get(`/hr/grievances/${res.body.id}`).set(as('mgr')).expect(403);
    });

    it('sends a complaint about the HR person to the CEO alone, and one about a CEO to the other CEO', async () => {
      const aboutHr = await raise('ceo1', { raisedByStaffId: ids.agentA, aboutStaffId: ids.hr1, category: 'other', summary: 'Slow to answer my letter request' }).expect(201);
      caseIds.grievance.push(aboutHr.body.id);
      expect(aboutHr.body.owner.role).toBe('ceo');
      await request(server()).get(`/hr/grievances/${aboutHr.body.id}`).set(as('hr1')).expect(404);
      await request(server()).get(`/hr/grievances/${aboutHr.body.id}`).set(as('hr2')).expect(404);
      await request(server()).get(`/hr/grievances/${aboutHr.body.id}`).set(as('ceo2')).expect(200);

      // hr1 reports to ceo1, so he sits in ceo1's line: he can record it but not read it back.
      const recorded = await raise('hr1', { raisedByStaffId: ids.agentA, aboutStaffId: ids.ceo1, category: 'other', summary: 'Targets changed without notice' }).expect(201);
      expect(recorded.body).toEqual({ id: recorded.body.id, routed: true });
      const aboutCeo = await request(server()).get(`/hr/grievances/${recorded.body.id}`).set(as('ceo2')).expect(200);
      caseIds.grievance.push(aboutCeo.body.id);
      expect(aboutCeo.body.owner.role).toBe('ceo');
      expect(aboutCeo.body.owner.id).not.toBe(ids.ceo1);
      await request(server()).get(`/hr/grievances/${aboutCeo.body.id}`).set(as('hr1')).expect(404);
      await request(server()).get(`/hr/grievances/${aboutCeo.body.id}`).set(as('ceo1')).expect(404);
      await request(server()).get(`/hr/grievances/${aboutCeo.body.id}`).set(as('ceo2')).expect(200);
      const ceo1List = await request(server()).get('/hr/grievances').set(as('ceo1')).expect(200);
      expect(ceo1List.body.rows.map((r: { id: string }) => r.id)).not.toContain(aboutCeo.body.id);
    });

    it('lets HR record a complaint about the HR person without reading it back, and not about oneself', async () => {
      const res = await raise('hr2', { raisedByStaffId: ids.agentA, aboutStaffId: ids.hr1, category: 'other', summary: 'Documents lost twice' }).expect(201);
      caseIds.grievance.push(res.body.id);
      expect(res.body).toEqual({ id: res.body.id, routed: true });
      await raise('hr1', { raisedByStaffId: ids.agentA, aboutStaffId: ids.hr1, category: 'other', summary: 'Documents lost twice' }).expect(403);
    });

    it('refuses bad input and a complaint against oneself', async () => {
      const good = { raisedByStaffId: ids.agentA, category: 'workload', summary: 'Too many callbacks in my queue' };
      await raise('hr1', { ...good, category: 'harassment' }).expect(400);
      await raise('hr1', { ...good, summary: 'Reach me on 9876543210' }).expect(400);
      await raise('hr1', { ...good, ownerStaffId: ids.hr1 }).expect(400); // the owner is never taken from the request
      await raise('hr1', { ...good, aboutStaffId: ids.agentA }).expect(400);
      await raise('hr1', { ...good, raisedByStaffId: ids.ceo1 }).expect(404);
      await raise('hr1', { ...good, aboutStaffId: '00000000-0000-4000-8000-000000000000' }).expect(404);
    });

    it('lets only the owner (or the CEO) work it, through to a closed outcome', async () => {
      const res = await raise('hr1', { raisedByStaffId: ids.agentB, aboutStaffId: ids.agentA, category: 'colleague_conduct', summary: 'Second complaint to test the owner' }).expect(201);
      caseIds.grievance.push(res.body.id);
      const ownerKey = res.body.owner.id === ids.hr1 ? 'hr1' : res.body.owner.id === ids.hr2 ? 'hr2' : 'ceo1';
      const otherKey = ownerKey === 'hr1' ? 'hr2' : 'hr1';
      if (ownerKey !== 'ceo1') {
        await request(server()).post(`/hr/grievances/${res.body.id}/start`).set(as(otherKey)).expect(403);
        await request(server()).post(`/hr/grievances/${res.body.id}/close`).set(as(otherKey)).send({ outcome: 'resolved' }).expect(403);
      }
      const started = await request(server()).post(`/hr/grievances/${res.body.id}/start`).set(as(ownerKey)).expect(201);
      expect(started.body.status).toBe('in_progress');
      await request(server()).post(`/hr/grievances/${res.body.id}/start`).set(as(ownerKey)).expect(409);
      await request(server()).post(`/hr/grievances/${res.body.id}/close`).set(as(ownerKey)).send({ outcome: 'banned' }).expect(400);
      const closed = await request(server()).post(`/hr/grievances/${res.body.id}/close`).set(as(ownerKey)).send({ outcome: 'resolved', note: 'Follow-ups shared out again' }).expect(201);
      expect(closed.body).toMatchObject({ status: 'closed', outcome: 'resolved' });
      await request(server()).post(`/hr/grievances/${res.body.id}/close`).set(as('ceo1')).send({ outcome: 'resolved' }).expect(409);
      const rows = await prisma.auditLog.findMany({ where: { entityCode: res.body.id } });
      expect(JSON.stringify(rows)).not.toContain('Follow-ups shared');
      expect(JSON.stringify(rows)).not.toContain('Second complaint');
    });

    it('shows a complaint as overdue once its due date has passed', async () => {
      const raised = await prisma.staffGrievance.findFirstOrThrow({ where: { id: caseIds.grievance[0] } });
      const { HrGrievanceService } = await import('./hr-grievance.service');
      const service = app.get(HrGrievanceService);
      const late = await service.get(actor('ceo1', 'ceo'), raised.id, new Date(raised.dueAt.getTime() + 1));
      expect(late.overdue).toBe(true);
      const onTime = await service.get(actor('ceo1', 'ceo'), raised.id, raised.dueAt);
      expect(onTime.overdue).toBe(false);
    });
  });

  describe('POSH: who may open the log', () => {
    let poshId: string;

    it('is closed to everyone but the CEO until the CEO flags someone: an unflagged HR person gets 403 on every route', async () => {
      for (const key of ['hr1', 'hr2', 'mgr', 'fin', 'tl', 'agentA']) {
        await request(server()).get('/posh/cases').set(as(key)).expect(403);
        await request(server()).get('/posh/cases/00000000-0000-4000-8000-000000000000').set(as(key)).expect(403);
        await request(server()).post('/posh/cases').set(as(key)).send({}).expect(403);
        await request(server()).post('/posh/cases/00000000-0000-4000-8000-000000000000/inquiry').set(as(key)).expect(403);
        await request(server()).post('/posh/cases/00000000-0000-4000-8000-000000000000/conclude').set(as(key)).send({}).expect(403);
        await request(server()).get('/posh/committee').set(as(key)).expect(403);
        await request(server()).put(`/posh/committee/${ids.hr1}`).set(as(key)).send({ member: true }).expect(403);
      }
      await request(server()).get('/posh/cases').expect(401);
      await request(server()).get('/posh/cases').set(as('ceo1')).expect(200);
    });

    it('only the CEO sets the flag, and only on an active HR or Manager account', async () => {
      await request(server()).put(`/posh/committee/${ids.fin}`).set(as('ceo1')).send({ member: true }).expect(400);
      await request(server()).put(`/posh/committee/${ids.agentA}`).set(as('ceo1')).send({ member: true }).expect(400);
      await request(server()).put(`/posh/committee/${ids.hr1}`).set(as('ceo1')).send({ member: 'yes' }).expect(400);
      await request(server()).put(`/posh/committee/${ids.hr1}`).set(as('ceo1')).send({ member: true, role: 'ceo' }).expect(400);
      await request(server()).put(`/posh/committee/${ids.hr1}`).set(as('ceo1')).send({ member: true }).expect(200);
      await request(server()).put(`/posh/committee/${ids.mgr}`).set(as('ceo1')).send({ member: true }).expect(200);
      const members = await request(server()).get('/posh/committee').set(as('ceo1')).expect(200);
      expect(members.body.rows.map((r: { id: string }) => r.id)).toEqual(expect.arrayContaining([ids.hr1, ids.mgr]));
      const change = await prisma.auditLog.findFirst({ where: { actorId: ids.ceo1, action: 'posh.committee_changed' } });
      expect(change?.changedFields).toEqual(['poshCommittee']);
    });

    it('opens for a flagged member (and still not for the unflagged HR person)', async () => {
      await request(server()).get('/posh/cases').set(as('hr1')).expect(200);
      await request(server()).get('/posh/cases').set(as('mgr')).expect(200);
      await request(server()).get('/posh/cases').set(as('hr2')).expect(403);
    });

    it('does not trust the flag on a role the routes do not admit, nor on a deactivated account', async () => {
      await prisma.staff.update({ where: { id: ids.tl }, data: { poshCommittee: true } });
      await request(server()).get('/posh/cases').set(as('tl')).expect(403);
      await prisma.staff.update({ where: { id: ids.tl }, data: { poshCommittee: false } });
      await prisma.staff.update({ where: { id: ids.hr2 }, data: { poshCommittee: true, status: 'deactivated' } });
      await request(server()).get('/posh/cases').set(as('hr2')).expect(403);
      await prisma.staff.update({ where: { id: ids.hr2 }, data: { poshCommittee: false, status: 'active' } });
    });

    it('records a case with the inquiry due date from the limits file, and keeps no text of the complaint', async () => {
      await request(server()).post('/posh/cases').set(as('ceo1')).send({ complainantStaffId: ids.agentA, respondentStaffId: ids.agentA }).expect(400);
      await request(server()).post('/posh/cases').set(as('ceo1')).send({ complainantStaffId: ids.agentA, respondentStaffId: ids.agentB, details: 'text' }).expect(400);
      await request(server()).post('/posh/cases').set(as('ceo1')).send({ complainantStaffId: ids.agentA, respondentStaffId: ids.agentB, receivedAt: addDays(new Date(), 2).toISOString() }).expect(400);
      const res = await request(server()).post('/posh/cases').set(as('ceo1')).send({ complainantStaffId: ids.agentA, respondentStaffId: ids.agentB }).expect(201);
      poshId = res.body.id;
      caseIds.posh.push(poshId);
      expect(Object.keys(res.body).sort()).toEqual(['complainant', 'concludedAt', 'id', 'inquiryDueAt', 'outcome', 'overdue', 'receivedAt', 'respondent', 'status']);
      expect(new Date(res.body.inquiryDueAt).getTime() - new Date(res.body.receivedAt).getTime()).toBe(POSH_INQUIRY_DAYS * 24 * 3600_000);
      expect(res.body.status).toBe('received');
    });

    it('hides a case from a party to it and from anyone in the respondent\'s line (the CEO excepted)', async () => {
      // mgr is above agentB (agentB -> tl -> mgr): he is in the respondent's line.
      await request(server()).get(`/posh/cases/${poshId}`).set(as('mgr')).expect(404);
      const mgrList = await request(server()).get('/posh/cases').set(as('mgr')).expect(200);
      expect(mgrList.body.rows.map((r: { id: string }) => r.id)).not.toContain(poshId);
      await request(server()).post(`/posh/cases/${poshId}/inquiry`).set(as('mgr')).expect(404);
      // hr1 is outside that line and may open it.
      await request(server()).get(`/posh/cases/${poshId}`).set(as('hr1')).expect(200);
      // A flagged person who is the complainant never sees it.
      await prisma.staff.update({ where: { id: ids.agentA }, data: { role: 'hr', poshCommittee: true } });
      const partyToken = jwt.sign({ sub: ids.agentA, email: 'party@laboura.local', role: 'hr', code: 'HRC-PARTY', teamLeadId: null });
      await request(server()).get(`/posh/cases/${poshId}`).set({ Authorization: `Bearer ${partyToken}` }).expect(404);
      const partyList = await request(server()).get('/posh/cases').set({ Authorization: `Bearer ${partyToken}` }).expect(200);
      expect(partyList.body.rows.map((r: { id: string }) => r.id)).not.toContain(poshId);
      await prisma.staff.update({ where: { id: ids.agentA }, data: { role: 'call_agent', poshCommittee: false } });
    });

    it('moves received -> inquiry -> concluded and no other way', async () => {
      await request(server()).post(`/posh/cases/${poshId}/conclude`).set(as('hr1')).send({ outcome: 'withdrawn' }).expect(409);
      await request(server()).post(`/posh/cases/${poshId}/inquiry`).set(as('hr1')).expect(201);
      await request(server()).post(`/posh/cases/${poshId}/inquiry`).set(as('hr1')).expect(409);
      await request(server()).post(`/posh/cases/${poshId}/conclude`).set(as('hr1')).send({ outcome: 'guilty' }).expect(400);
      const done = await request(server()).post(`/posh/cases/${poshId}/conclude`).set(as('hr1')).send({ outcome: 'not_substantiated' }).expect(201);
      expect(done.body).toMatchObject({ status: 'concluded', outcome: 'not_substantiated' });
      await request(server()).post(`/posh/cases/${poshId}/conclude`).set(as('hr1')).send({ outcome: 'withdrawn' }).expect(409);
    });

    it('shows a case as overdue once the inquiry date has passed', async () => {
      const second = await posh.receive(actor('ceo1', 'ceo'), { complainantStaffId: ids.agentA, respondentStaffId: ids.agentB }, new Date());
      caseIds.posh.push(second.id);
      const due = new Date(second.inquiryDueAt as string);
      expect((await posh.get(actor('ceo1', 'ceo'), second.id, due)).overdue).toBe(false);
      expect((await posh.get(actor('ceo1', 'ceo'), second.id, new Date(due.getTime() + 1))).overdue).toBe(true);
    });

    it('audits EVERY view (list and case), by case id only', async () => {
      const before = await prisma.auditLog.count({ where: { actorId: ids.hr1, action: { in: ['posh.list_viewed', 'posh.viewed'] } } });
      await request(server()).get('/posh/cases').set(as('hr1')).expect(200);
      await request(server()).get(`/posh/cases/${poshId}`).set(as('hr1')).expect(200);
      await request(server()).get(`/posh/cases/${poshId}`).set(as('hr1')).expect(200);
      const after = await prisma.auditLog.count({ where: { actorId: ids.hr1, action: { in: ['posh.list_viewed', 'posh.viewed'] } } });
      expect(after - before).toBe(3);
      const rows = await prisma.auditLog.findMany({ where: { entityCode: poshId } });
      expect(rows.some((r) => r.action === 'posh.viewed' && r.actorId === ids.hr1)).toBe(true);
      expect(rows.some((r) => r.action === 'posh.received')).toBe(true);
      const text = JSON.stringify(rows);
      expect(text).not.toContain(`HRC agentA ${stamp}`);
      expect(text).not.toContain(`HRC agentB ${stamp}`);
    });

    it('gives nothing back when the audit row cannot be written', async () => {
      const audit = app.get(AuditService);
      const spy = jest.spyOn(audit, 'log').mockRejectedValueOnce(new Error('audit down'));
      const res = await request(server()).get(`/posh/cases/${poshId}`).set(as('hr1'));
      spy.mockRestore();
      expect(res.status).toBe(500);
      expect(JSON.stringify(res.body)).not.toContain(poshId);
    });

    it('answers an unknown case and a hidden case alike, and refuses a non-uuid', async () => {
      const unknown = await request(server()).get('/posh/cases/00000000-0000-4000-8000-000000000000').set(as('hr1')).expect(404);
      const hidden = await request(server()).get(`/posh/cases/${poshId}`).set(as('mgr')).expect(404);
      expect(hidden.body.message).toBe(unknown.body.message);
      await request(server()).get('/posh/cases/not-an-id').set(as('hr1')).expect(400);
    });

    it('is not touched by the generic HR routes: an HR person gets no POSH data from /hr/*', async () => {
      const grievances = await request(server()).get('/hr/grievances').set(as('hr1')).expect(200);
      expect(JSON.stringify(grievances.body)).not.toContain(poshId);
      await request(server()).get(`/hr/discipline/${poshId}`).set(as('hr1')).expect(404);
    });
  });
});
