import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ComplaintBellsService } from './complaint-bells.service';
import { ComplaintsService } from './complaints.service';

/** The complaints module against a real database: routing, who sees what, the whole life of a complaint, the CEO's report. */
describe('complaints', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const staff: Record<string, { id: string; code: string }> = {};
  const tokens: Record<string, string> = {};
  const complaintIds: string[] = [];
  let counter = 0;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });

  async function makeStaff(role: string, key: string, reportsToId: string | null, teamLeadId: string | null = null) {
    counter += 1;
    const row = await prisma.staff.create({
      data: {
        code: `CPT-${key.toUpperCase()}-${stamp}-${counter}`,
        name: `CPT ${key}`,
        email: `cpt-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Cpt-Password-1', 4),
        role, city: 'Bengaluru', status: 'active', reportsToId, teamLeadId,
      },
    });
    staffIds.push(row.id);
    staff[key] = { id: row.id, code: row.code };
    tokens[key] = jwt.sign({ sub: row.id, email: row.email, role, code: row.code, teamLeadId: null });
    return row;
  }

  async function logAs(key: string, over: Record<string, unknown> = {}) {
    const res = await request(server())
      .post('/complaints')
      .set(as(key))
      .send({ complainantKind: 'job_seeker', category: 'agent_behaviour', channel: 'call', summary: 'The agent spoke rudely on the call', ...over })
      .expect(201);
    complaintIds.push(res.body.id);
    return res.body as { id: string; code: string; routedTo: string; status: string; ackDueAt: string; dueAt: string; createdAt: string; ownerName: string | null };
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    const ceo = await makeStaff('ceo', 'ceo', null);
    const manager = await makeStaff('manager', 'manager', ceo.id);
    const manager2 = await makeStaff('manager', 'manager2', ceo.id);
    const lead = await makeStaff('team_lead', 'lead', manager.id);
    await makeStaff('team_lead', 'lead2', manager2.id);
    await makeStaff('call_agent', 'agent', lead.id, lead.id);
    await makeStaff('call_agent', 'agent2', lead.id, lead.id);
    await makeStaff('finance', 'finance', ceo.id);
    await makeStaff('hr', 'hr', ceo.id);
    await makeStaff('quality_auditor', 'auditor', manager.id);
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.notification.deleteMany({ where: { subjectType: 'complaint', subjectId: { in: complaintIds } } });
    await prisma.complaintEvent.deleteMany({ where: { complaintId: { in: complaintIds } } });
    await prisma.complaint.deleteMany({ where: { id: { in: complaintIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('an agent logs a complaint: a CP code, with the agent\'s Team Lead, 24 hours to acknowledge and 7 days to resolve', async () => {
    const c = await logAs('agent');
    expect(c.code).toMatch(/^CP-\d{5,}$/);
    expect(c.routedTo).toBe('team_lead');
    expect(c.status).toBe('new');
    expect(c.ownerName).toContain('CPT lead');
    const hoursTo = (iso: string) => Math.round((new Date(iso).getTime() - new Date(c.createdAt).getTime()) / 3_600_000);
    expect(hoursTo(c.ackDueAt)).toBe(24);
    expect(hoursTo(c.dueAt)).toBe(168);
    const audit = await prisma.auditLog.findFirst({ where: { action: 'complaint.logged', entityCode: c.code } });
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit)).not.toMatch(/rudely/);
  });

  it('refuses bad input and roles that do not log complaints', async () => {
    await request(server()).post('/complaints').set(as('agent')).send({ complainantKind: 'job_seeker', category: 'nonsense', channel: 'call', summary: 'Something happened here' }).expect(400);
    await request(server()).post('/complaints').set(as('agent')).send({ complainantKind: 'job_seeker', category: 'refund', channel: 'call', summary: 'short' }).expect(400);
    await request(server()).post('/complaints').set(as('agent')).send({ complainantKind: 'business', complainantCode: 'BZ-NOPE-1', category: 'invoice', channel: 'call', summary: 'The invoice is wrong' }).expect(400);
    await request(server()).post('/complaints').set(as('auditor')).send({ complainantKind: 'job_seeker', category: 'refund', channel: 'call', summary: 'Something happened here' }).expect(403);
    await request(server()).get('/complaints').set(as('auditor')).expect(403);
    await request(server()).get('/complaints').expect(401);
  });

  it('routes by who and what, and each complaint is seen only by the people it is with', async () => {
    const withLead = await logAs('agent');
    const invoice = await logAs('agent', { complainantKind: 'business', category: 'invoice', summary: 'The invoice has the wrong amount' });
    const payout = await logAs('agent', { complainantKind: 'partner', category: 'payout', summary: 'The referral payout is late' });
    const fraud = await logAs('agent', { category: 'fraud', summary: 'Someone took money in our name' });
    const grievance = await logAs('lead', { complainantKind: 'staff', complainantCode: staff.lead.code, category: 'staff_grievance', summary: 'I want to raise a workplace grievance' });
    expect([invoice.routedTo, payout.routedTo, fraud.routedTo, grievance.routedTo]).toEqual(['finance', 'finance', 'ceo', 'hr']);

    const seen = async (key: string) => ((await request(server()).get('/complaints').set(as(key)).expect(200)).body.rows as Array<{ id: string }>).map((r) => r.id);
    const ids = { withLead: withLead.id, invoice: invoice.id, payout: payout.id, fraud: fraud.id, grievance: grievance.id };
    const lead = await seen('lead');
    expect(lead).toContain(ids.withLead);
    for (const other of [ids.invoice, ids.payout, ids.fraud, ids.grievance]) expect(lead).not.toContain(other);
    expect(await seen('manager')).toContain(ids.withLead);
    expect(await seen('manager2')).not.toContain(ids.withLead);
    expect(await seen('lead2')).not.toContain(ids.withLead);
    const finance = await seen('finance');
    expect(finance).toEqual(expect.arrayContaining([ids.invoice, ids.payout]));
    expect(finance).not.toContain(ids.withLead);
    expect(await seen('hr')).toContain(ids.grievance);
    expect(await seen('hr')).not.toContain(ids.fraud);
    expect(await seen('ceo')).toEqual(expect.arrayContaining(Object.values(ids)));
    // An agent sees what he logged, not a colleague's.
    expect(await seen('agent')).toContain(ids.withLead);
    expect(await seen('agent2')).not.toContain(ids.withLead);
    await request(server()).get(`/complaints/${ids.withLead}`).set(as('agent2')).expect(404);
    await request(server()).get(`/complaints/${ids.withLead}`).set(as('manager2')).expect(404);
    await request(server()).get(`/complaints/${ids.withLead}`).set(as('lead')).expect(200);
  });

  it('another team cannot see or touch a complaint: every route by id is 404', async () => {
    const c = await logAs('agent', { summary: 'He was shouted at on the phone' });
    const other = as('lead2');
    // complaints detail: another team's complaint is 404
    await request(server()).get(`/complaints/${c.id}`).set(other).expect(404);
    // complaints acknowledge: another team's complaint is 404
    await request(server()).post(`/complaints/${c.id}/acknowledge`).set(other).expect(404);
    // complaints note: another team's complaint is 404
    await request(server()).post(`/complaints/${c.id}/note`).set(other).send({ note: 'I will look at this' }).expect(404);
    // complaints status: another team's complaint is 404
    await request(server()).post(`/complaints/${c.id}/status`).set(other).send({ status: 'in_progress' }).expect(404);
    // complaints resolve: another team's complaint is 404
    await request(server()).post(`/complaints/${c.id}/resolve`).set(other).send({ outcome: 'Fixed it for them.' }).expect(404);
    // complaints close: another team's complaint is 404
    await request(server()).post(`/complaints/${c.id}/close`).set(other).expect(404);
    // complaints reopen: another team's complaint is 404
    await request(server()).post(`/complaints/${c.id}/reopen`).set(other).send({ note: 'It is not solved' }).expect(404);
    // complaints reroute: another team's complaint is 404
    await request(server()).post(`/complaints/${c.id}/reroute`).set(other).send({ to: 'ceo', note: 'Take it please' }).expect(404);
    // The agent who logged it reads it but cannot work it (403).
    await request(server()).post(`/complaints/${c.id}/resolve`).set(as('agent')).send({ outcome: 'I fixed it myself.' }).expect(403);
    expect((await prisma.complaint.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('new');
  });

  it('the Team Lead acknowledges, notes, waits for the customer, resolves and closes; the agent can only watch', async () => {
    const c = await logAs('agent', { category: 'candidate_quality', complainantKind: 'business', summary: 'The candidate did not turn up twice' });
    await request(server()).post(`/complaints/${c.id}/acknowledge`).set(as('agent')).expect(403);
    await request(server()).post(`/complaints/${c.id}/acknowledge`).set(as('lead2')).expect(404);
    const ack = await request(server()).post(`/complaints/${c.id}/acknowledge`).set(as('lead')).expect(201);
    expect(ack.body.status).toBe('in_progress');
    expect(ack.body.acknowledgedAt).not.toBeNull();
    await request(server()).post(`/complaints/${c.id}/acknowledge`).set(as('lead')).expect(409);
    await request(server()).post(`/complaints/${c.id}/note`).set(as('lead')).send({ note: 'x' }).expect(400);
    await request(server()).post(`/complaints/${c.id}/note`).set(as('lead')).send({ note: 'Called the owner, he will send names' }).expect(201);
    const waiting = await request(server()).post(`/complaints/${c.id}/status`).set(as('lead')).send({ status: 'waiting_for_customer', note: 'Waiting for the owner' }).expect(201);
    expect(waiting.body.status).toBe('waiting_for_customer');
    await request(server()).post(`/complaints/${c.id}/status`).set(as('lead')).send({ status: 'closed' }).expect(400);
    await request(server()).post(`/complaints/${c.id}/resolve`).set(as('lead')).send({ outcome: 'short' }).expect(400);
    await request(server()).post(`/complaints/${c.id}/close`).set(as('lead')).expect(409);
    const resolved = await request(server()).post(`/complaints/${c.id}/resolve`).set(as('manager')).send({ outcome: 'Sent two new candidates; owner agreed.' }).expect(201);
    expect(resolved.body.status).toBe('resolved');
    expect(resolved.body.outcome).toContain('two new candidates');
    const closed = await request(server()).post(`/complaints/${c.id}/close`).set(as('lead')).expect(201);
    expect(closed.body.status).toBe('closed');
    expect(closed.body.closedBy).toContain('CPT lead');
    // The agent reads the steps but not the words of the notes he is not part of... he logged it, so he sees them.
    const seenByAgent = await request(server()).get(`/complaints/${c.id}`).set(as('agent')).expect(200);
    expect(seenByAgent.body.events.map((e: { kind: string }) => e.kind)).toEqual(['logged', 'acknowledged', 'note', 'status', 'resolved', 'closed']);
    const actions = (await prisma.auditLog.findMany({ where: { entityCode: c.code } })).map((a) => a.action).sort();
    expect(actions).toEqual(['complaint.acknowledged', 'complaint.closed', 'complaint.logged', 'complaint.noted', 'complaint.resolved', 'complaint.status_changed']);
    expect(JSON.stringify(await prisma.auditLog.findMany({ where: { entityCode: c.code } }))).not.toMatch(/turn up|new candidates|owner/);
  });

  it('"not solved" reopens it for 7 days; reopened twice it goes to the CEO', async () => {
    const c = await logAs('agent', { summary: 'He still has not got his refund' , category: 'refund' });
    await request(server()).post(`/complaints/${c.id}/reopen`).set(as('agent')).send({ note: 'It is not solved yet' }).expect(409);
    await request(server()).post(`/complaints/${c.id}/resolve`).set(as('lead')).send({ outcome: 'Refund was released today.' }).expect(201);
    await request(server()).post(`/complaints/${c.id}/reopen`).set(as('agent2')).send({ note: 'It is not solved yet' }).expect(404);
    const first = await request(server()).post(`/complaints/${c.id}/reopen`).set(as('agent')).send({ note: 'He says the money has not arrived' }).expect(201);
    expect(first.body).toMatchObject({ status: 'reopened', reopenCount: 1, routedTo: 'team_lead' });
    await request(server()).post(`/complaints/${c.id}/resolve`).set(as('lead')).send({ outcome: 'Sent the transfer reference again.' }).expect(201);
    const second = await request(server()).post(`/complaints/${c.id}/reopen`).set(as('agent')).send({ note: 'Still nothing in his account' }).expect(201);
    expect(second.body).toMatchObject({ reopenCount: 2, routedTo: 'ceo', escalationLevel: 2 });
    await request(server()).get(`/complaints/${c.id}`).set(as('lead')).expect(404);
    await request(server()).post(`/complaints/${c.id}/resolve`).set(as('ceo')).send({ outcome: 'CEO paid it by hand today.' }).expect(201);
    // After 7 days it can no longer be reopened.
    const service = app.get(ComplaintsService);
    await expect(service.reopen(c.id, { id: staff.agent.id, role: 'call_agent' }, { note: 'Too late to say so' }, new Date(Date.now() + 8 * 86_400_000))).rejects.toThrow(/7 days/);
  });

  it('runs late: overdue at the deadline, the Manager hears at 48 hours and the CEO at 5 days, bells clear on resolve', async () => {
    const c = await logAs('agent', { category: 'offer', summary: 'He was promised a job that does not exist' });
    const service = app.get(ComplaintsService);
    const lead = { id: staff.lead.id, role: 'team_lead' };
    const at = (h: number) => new Date(new Date(c.createdAt).getTime() + h * 3_600_000);
    expect((await service.detail(c.id, lead, at(10))).escalationLevel).toBe(0);
    expect(await service.detail(c.id, lead, at(25))).toMatchObject({ ackOverdue: true, overdue: false });
    expect(await service.detail(c.id, lead, at(49))).toMatchObject({ escalationLevel: 1 });
    expect(await service.detail(c.id, lead, at(169))).toMatchObject({ escalationLevel: 2, overdue: true });
    const bells = app.get(ComplaintBellsService);
    await bells.sync(c.id, at(121));
    const open = await prisma.notification.findMany({ where: { subjectType: 'complaint', subjectId: c.id, clearedAt: null } });
    const recipients = open.map((n) => n.recipientStaffId).sort();
    expect(recipients).toEqual(expect.arrayContaining([staff.lead.id, staff.manager.id, staff.ceo.id]));
    expect(recipients).not.toContain(staff.manager2.id);
    expect(recipients).not.toContain(staff.agent.id);
    expect(open[0].kind).toBe('complaint');
    expect(open[0].title).toContain(c.code);
    expect(open.map((n) => n.title + n.body).join(' ')).not.toMatch(/promised/);
    await request(server()).post(`/complaints/${c.id}/resolve`).set(as('lead')).send({ outcome: 'Told him the job is not real; sorry.' }).expect(201);
    expect(await prisma.notification.count({ where: { subjectType: 'complaint', subjectId: c.id, clearedAt: null } })).toBe(0);
  });

  it('reroutes with a reason, and the CEO alone reads the monthly report', async () => {
    const c = await logAs('agent', { category: 'other', summary: 'This turned out to be about an invoice' });
    await request(server()).post(`/complaints/${c.id}/reroute`).set(as('lead')).send({ to: 'finance', note: '' }).expect(400);
    const moved = await request(server()).post(`/complaints/${c.id}/reroute`).set(as('lead')).send({ to: 'finance', note: 'It is an invoice question' }).expect(201);
    expect(moved.body.routedTo).toBe('finance');
    await request(server()).get(`/complaints/${c.id}`).set(as('lead')).expect(404);
    await request(server()).post(`/complaints/${c.id}/resolve`).set(as('finance')).send({ outcome: 'Corrected the invoice amount.' }).expect(201);

    const month = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 7);
    const report = await request(server()).get(`/complaints/report?month=${month}`).set(as('ceo')).expect(200);
    expect(report.body.came).toBeGreaterThanOrEqual(5);
    expect(report.body.byCategory.length).toBeGreaterThan(0);
    expect(report.body.resolved).toBeGreaterThanOrEqual(1);
    expect(typeof report.body.averageDaysToResolve).toBe('number');
    await request(server()).get(`/complaints/report?month=${month}`).set(as('manager')).expect(403);
    await request(server()).get('/complaints/report?month=2026-13').set(as('ceo')).expect(400);
    const summary = await request(server()).get('/complaints/summary').set(as('lead')).expect(200);
    expect(summary.body).toEqual(expect.objectContaining({ open: expect.any(Number), overdue: expect.any(Number), toAcknowledge: expect.any(Number), escalated: expect.any(Number) }));
  });
});
