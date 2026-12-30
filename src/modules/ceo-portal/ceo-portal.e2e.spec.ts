import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * The CEO portal's read endpoints against a real database: the CEO gets every
 * screen's numbers, nobody else gets any of them (Managers see no money and
 * use their own portal), and the close-to-a-refund list and "Remind the agent"
 * work on real rows.
 */
describe('CEO portal endpoints', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const paymentIds: string[] = [];
  let counter = 0;
  type StaffRow = Awaited<ReturnType<PrismaService['staff']['create']>>;
  let ceo: StaffRow;
  let agent: StaffRow;
  const tokens: Record<string, string> = {};

  async function makeStaff(role: string): Promise<StaffRow> {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `W3C-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `W3C ${role} ${counter}`,
        email: `w3c-${role}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('W3C-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: 'active',
        reportsToId: role === 'ceo' ? null : (ceo?.id ?? null),
      },
    });
    staffIds.push(staff.id);
    tokens[role] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
    return staff;
  }

  const server = () => app.getHttpServer();

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await makeStaff('ceo');
    await makeStaff('manager');
    await makeStaff('finance');
    await makeStaff('team_lead');
    agent = await makeStaff('call_agent');
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.dataBreach.deleteMany({ where: { createdByStaffId: { in: staffIds } } });
    await prisma.followUpTask.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  async function makePaidSeeker(daysAgo: number) {
    counter += 1;
    const paidAt = new Date(Date.now() - daysAgo * 24 * 3600 * 1000);
    const seeker = await prisma.jobSeeker.create({
      data: {
        code: `JS-W3C-${stamp}-${counter}`,
        name: `W3C Seeker ${counter}`,
        phone: `+9197${stamp.slice(-6)}${String(counter).padStart(2, '0')}`,
        phoneVerified: true,
        minSalary: 1500000,
        maxSalary: 2000000,
        preferredCallWindowStart: '10:00',
        preferredCallWindowEnd: '18:00',
        status: 'active',
        paymentReceivedAt: paidAt, guaranteeStartsAt: paidAt,
        registeredByStaffId: agent.id,
      },
    });
    seekerIds.push(seeker.id);
    const payment = await prisma.payment.create({
      data: {
        code: `PAY-W3C-${stamp}-${counter}`,
        type: 'activation',
        status: 'succeeded',
        amount: 49900,
        subjectType: 'job_seeker',
        subjectId: seeker.id,
        jobSeekerId: seeker.id,
        confirmedAt: paidAt,
        paidAt,
      },
    });
    paymentIds.push(payment.id);
    return seeker;
  }

  const GET_ROUTES = [
    '/ceo/command-center/money',
    '/ceo/command-center/pipeline',
    '/ceo/command-center/verticals',
    '/ceo/command-center/insights',
    '/ceo/reports',
    '/ceo/job-seekers',
    '/ceo/near-refund',
    '/ceo/businesses',
    '/ceo/businesses/waiting',
    '/ceo/introductions',
    '/ceo/vacancies',
    '/ceo/interviews',
    '/ceo/placements',
    '/ceo/claims',
    '/ceo/referrals',
    '/ceo/payments/in',
    '/ceo/payments/out',
    '/ceo/payments/gst',
    '/ceo/refunds',
  ];

  it('serves every CEO screen to the CEO', async () => {
    await makePaidSeeker(1);
    for (const path of GET_ROUTES) {
      const res = await request(server()).get(path).set('Authorization', `Bearer ${tokens.ceo}`);
      expect({ path, status: res.status }).toEqual({ path, status: 200 });
    }
  }, 120000);

  it('Revenue by week and Joined by week: six real weeks, Monday to Sunday, the last one running (27 Dec 2026)', async () => {
    const res = await request(server()).get('/ceo/command-center/insights').set('Authorization', `Bearer ${tokens.ceo}`);
    expect(res.status).toBe(200);
    for (const key of ['revenueByWeek', 'joinedByWeek'] as const) {
      const weeks = res.body[key] as Array<{ week: string; weekEnd: string; running: boolean }>;
      expect(weeks).toHaveLength(6);
      for (const w of weeks) {
        expect(new Date(`${w.week}T00:00:00Z`).getUTCDay()).toBe(1); // a Monday
        expect(new Date(`${w.weekEnd}T00:00:00Z`).getUTCDay()).toBe(0); // a Sunday
        expect(new Date(`${w.weekEnd}T00:00:00Z`).getTime() - new Date(`${w.week}T00:00:00Z`).getTime()).toBe(6 * 24 * 3600 * 1000);
      }
      weeks.slice(1).forEach((w, i) => expect(new Date(`${w.week}T00:00:00Z`).getTime() - new Date(`${weeks[i].week}T00:00:00Z`).getTime()).toBe(7 * 24 * 3600 * 1000));
      expect(weeks.map((w) => w.running)).toEqual([false, false, false, false, false, true]);
    }
    // the old fields are still there for older screens: `week` and the number
    expect(res.body.revenueByWeek[0]).toHaveProperty('netPaise');
    expect(res.body.joinedByWeek[0]).toHaveProperty('count');
  }, 60000);

  it('refuses Managers, Finance, Team Leads and agents', async () => {
    for (const role of ['manager', 'finance', 'team_lead', 'call_agent']) {
      for (const path of ['/ceo/command-center/money', '/ceo/job-seekers', '/ceo/refunds', '/ceo/payments/in']) {
        const res = await request(server()).get(path).set('Authorization', `Bearer ${tokens[role]}`);
        expect({ role, path, status: res.status }).toEqual({ role, path, status: 403 });
      }
      const remind = await request(server()).post('/ceo/near-refund/remind').set('Authorization', `Bearer ${tokens[role]}`).send({ kind: 'job_seeker', id: 'x' });
      expect(remind.status).toBe(403);
    }
    const anonymous = await request(server()).get('/ceo/job-seekers');
    expect(anonymous.status).toBe(401);
  });

  it('data-breach register: CEO only, 72-hour deadline, steps, who was told, close; every change audited', async () => {
    const auth = { Authorization: `Bearer ${tokens.ceo}` };
    for (const role of ['manager', 'finance', 'team_lead', 'call_agent']) {
      expect((await request(server()).get('/ceo/privacy/breaches').set('Authorization', `Bearer ${tokens[role]}`)).status).toBe(403);
      expect((await request(server()).post('/ceo/privacy/breaches').set('Authorization', `Bearer ${tokens[role]}`).send({ summary: 'x', dataAffected: 'y' })).status).toBe(403);
    }
    expect((await request(server()).post('/ceo/privacy/breaches').set(auth).send({ dataAffected: 'phones' })).status).toBe(400);
    const found = new Date(Date.now() - 80 * 3600 * 1000);
    const created = await request(server()).post('/ceo/privacy/breaches').set(auth).send({ summary: 'Lost laptop with an export', dataAffected: 'Job seeker names and masked phones', peopleAffected: 40, discoveredAt: found.toISOString() });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ status: 'open', overdue: true, peopleAffected: 40 });
    expect(new Date(created.body.reportDueAt).getTime() - found.getTime()).toBe(72 * 3600 * 1000);
    const id = created.body.id;
    const list = await request(server()).get('/ceo/privacy/breaches').set(auth);
    expect(list.body.summary).toMatchObject({ reportHours: 72 });
    expect(list.body.summary.overdue).toBeGreaterThanOrEqual(1);

    expect((await request(server()).post(`/ceo/privacy/breaches/${id}/close`).set(auth).send({ note: 'done' })).status).toBe(400);
    const step = await request(server()).post(`/ceo/privacy/breaches/${id}/steps`).set(auth).send({ text: 'Laptop locked remotely, passwords changed' });
    expect(step.body.steps).toHaveLength(2);
    expect((await request(server()).post(`/ceo/privacy/breaches/${id}/told`).set(auth).send({ who: 'the press' })).status).toBe(400);
    const told = await request(server()).post(`/ceo/privacy/breaches/${id}/told`).set(auth).send({ who: 'data_protection_board', note: 'Form filed online' });
    expect(told.body).toMatchObject({ overdue: false });
    expect(told.body.told[0]).toMatchObject({ who: 'data_protection_board', label: 'Data Protection Board' });
    const closed = await request(server()).post(`/ceo/privacy/breaches/${id}/close`).set(auth).send({ note: 'All 40 people told by SMS' });
    expect(closed.body.status).toBe('closed');
    const audits = await prisma.auditLog.findMany({ where: { actorId: ceo.id, entityType: 'data_breach', entityCode: created.body.code } });
    expect(audits.map((a) => a.action).sort()).toEqual(['privacy.breach_closed', 'privacy.breach_logged', 'privacy.breach_step', 'privacy.breach_told']);
    // The free text stays out of the audit log.
    expect(JSON.stringify(audits)).not.toContain('Lost laptop');
  });

  it('sidebar counts: interviews today and missed calls waiting, for the CEO only', async () => {
    const before = await request(server()).get('/ceo/nav-counts').set('Authorization', `Bearer ${tokens.ceo}`);
    expect(before.status).toBe(200);
    expect(before.body).toEqual({ interviewsToday: expect.any(Number), callbacksWaiting: expect.any(Number) });
    const pending = await prisma.callbackTask.create({ data: { callId: `W3C-CB-${stamp}-1`, phone: '+919800000001', status: 'pending' } });
    const done = await prisma.callbackTask.create({ data: { callId: `W3C-CB-${stamp}-2`, phone: '+919800000002', status: 'completed' } });
    try {
      const after = await request(server()).get('/ceo/nav-counts').set('Authorization', `Bearer ${tokens.ceo}`);
      expect(after.body.callbacksWaiting).toBe(before.body.callbacksWaiting + 1);
      for (const role of ['manager', 'finance', 'team_lead', 'call_agent']) {
        const res = await request(server()).get('/ceo/nav-counts').set('Authorization', `Bearer ${tokens[role]}`);
        expect({ role, status: res.status }).toEqual({ role, status: 403 });
      }
    } finally {
      await prisma.callbackTask.deleteMany({ where: { id: { in: [pending.id, done.id] } } });
    }
  });

  it('lists a job seeker 20 days into his 30-day guarantee as close to a refund, and reminds his agent once', async () => {
    const seeker = await makePaidSeeker(20);
    const list = await request(server()).get('/ceo/near-refund').set('Authorization', `Bearer ${tokens.ceo}`).expect(200);
    const row = list.body.rows.find((r: { id: string }) => r.id === seeker.id);
    expect(row).toMatchObject({ kind: 'job_seeker', daysLeft: 10, bucket: '6-10', atStakePaise: 49900 });
    expect(row.agent.id).toBe(agent.id);

    const first = await request(server()).post('/ceo/near-refund/remind').set('Authorization', `Bearer ${tokens.ceo}`).send({ kind: 'job_seeker', id: seeker.id });
    expect(first.status).toBe(201);
    expect(first.body.created).toBe(true);
    expect(first.body.task).toMatchObject({ kind: 'refund_priority_call', assignedStaffId: agent.id, subjectId: seeker.id });
    const again = await request(server()).post('/ceo/near-refund/remind').set('Authorization', `Bearer ${tokens.ceo}`).send({ kind: 'job_seeker', id: seeker.id });
    expect(again.body.created).toBe(false);
    expect(await prisma.followUpTask.count({ where: { subjectId: seeker.id, kind: 'refund_priority_call' } })).toBe(1);
  });

  it('opens the job seeker page with full phone for the CEO, and 404 for an unknown id', async () => {
    const seeker = await makePaidSeeker(3);
    const res = await request(server()).get(`/ceo/job-seekers/${seeker.id}`).set('Authorization', `Bearer ${tokens.ceo}`).expect(200);
    expect(res.body).toMatchObject({ code: seeker.code, phone: seeker.phone, guarantee: { daysLeft: 27 } });
    expect(res.body.activation.amountPaise).toBe(49900);
    await request(server()).get('/ceo/job-seekers/does-not-exist').set('Authorization', `Bearer ${tokens.ceo}`).expect(404);
  });

  it('counts a ₹499 confirmed in the period in the money row and the job seeker list search', async () => {
    const seeker = await makePaidSeeker(0);
    const from = new Date(Date.now() - 60 * 1000).toISOString();
    const to = new Date(Date.now() + 60 * 1000).toISOString();
    const money = await request(server()).get('/ceo/command-center/money').query({ fromDate: from, toDate: to }).set('Authorization', `Bearer ${tokens.ceo}`).expect(200);
    expect(money.body.activationPaise).toBeGreaterThanOrEqual(49900);
    expect(Number.isInteger(money.body.netPaise)).toBe(true);
    const list = await request(server()).get('/ceo/job-seekers').query({ search: seeker.code }).set('Authorization', `Bearer ${tokens.ceo}`).expect(200);
    expect(list.body.total).toBe(1);
    expect(list.body.rows[0]).toMatchObject({ id: seeker.id, guaranteeDaysLeft: 30, kyc: 'none' });
  });

  it('the CEO\'s list matches a phone by digits, but a code-shaped search never reaches the phone (B9, 5 Dec)', async () => {
    const seeker = await makePaidSeeker(0);
    const ids = async (search: string) => {
      const res = await request(server()).get('/ceo/job-seekers').query({ search, pageSize: 100 }).set('Authorization', `Bearer ${tokens.ceo}`).expect(200);
      return (res.body.rows as { id: string }[]).map((r) => r.id);
    };
    const national = seeker.phone.slice(3);
    expect(await ids(national)).toContain(seeker.id);
    expect(await ids(`0${national}`)).toContain(seeker.id);
    expect(await ids(national.slice(-4))).toContain(seeker.id);
    // The CEO sees full numbers, so his own list keeps its "contains" search (AGENTS.md §7, AC-2).
    expect(await ids(national.slice(1, 7))).toContain(seeker.id);
    // A code is never read as phone digits.
    expect(await ids(`JS-${national.slice(2, 7)}`)).not.toContain(seeker.id);
  });

  it('shows on the list the hits that count, the same number as the profile (B5, 5 Dec)', async () => {
    const seeker = await makePaidSeeker(0);
    const at = new Date();
    await prisma.jobSeekerHit.createMany({
      data: [
        { jobSeekerId: seeker.id, reason: 'offer_declined', recordedBy: 'system', recordedAt: at },
        { jobSeekerId: seeker.id, reason: 'no_pickup', recordedBy: 'system', recordedAt: at, reversedAt: at },
        { jobSeekerId: seeker.id, reason: 'no_pickup', recordedBy: 'system', recordedAt: at, supersededAt: at },
      ],
    });
    const list = await request(server()).get('/ceo/job-seekers').query({ search: seeker.code }).set('Authorization', `Bearer ${tokens.ceo}`).expect(200);
    expect(list.body.rows[0]).toMatchObject({ id: seeker.id, hits: 1 });
    const profile = await request(server()).get(`/ceo/job-seekers/${seeker.id}`).set('Authorization', `Bearer ${tokens.ceo}`).expect(200);
    expect(profile.body.hits).toEqual({ count: 1, max: list.body.rows[0].maxHits });
  });
});
