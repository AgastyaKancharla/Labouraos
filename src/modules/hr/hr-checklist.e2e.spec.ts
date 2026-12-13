import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

/** HR wave 3 against a real database: onboarding and exit checklists, the timers and the boards. */
describe('HR onboarding and exit checklists (HR wave 3)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { id: string; code: string }> = {};
  let counter = 0;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });

  async function makeStaff(role: string, key: string, extra: { status?: string; joinedOn?: Date } = {}) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `HRC-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `HRC ${key} ${stamp}`,
        email: `hrc-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Hrc-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: extra.status ?? 'active',
        joinedOn: extra.joinedOn ?? new Date(),
      },
    });
    staffIds.push(staff.id);
    people[key] = { id: staff.id, code: staff.code };
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
    return staff;
  }

  const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 3600_000);

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const [role, key] of [['ceo', 'ceo'], ['hr', 'hr'], ['finance', 'finance'], ['manager', 'manager'], ['team_lead', 'team_lead']] as const) {
      await makeStaff(role, key);
    }
    await makeStaff('field_agent', 'field', { joinedOn: daysAgo(60) });
    // A call agent who joined 15 days ago and has not signed in yet: the ESI registration is late.
    await makeStaff('call_agent', 'joiner', { status: 'pending_invite', joinedOn: daysAgo(15) });
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: Object.values(people).map((p) => p.code) } }] } });
    await prisma.staffSettlement.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffExit.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffChecklistItem.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffPolicyAcceptance.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffDevice.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const url = (key: string, list: string, tail = '') => `/hr/people/${people[key].id}/checklist/${list}${tail}`;
  const stepOf = (body: { steps: { key: string }[] }, key: string) => body.steps.find((s) => s.key === key) as Record<string, unknown>;

  it('is for HR and the CEO only; every other role is refused and no token is a 401', async () => {
    for (const key of ['finance', 'manager', 'team_lead', 'field']) {
      await request(server()).get(url('joiner', 'onboarding')).set(as(key)).expect(403);
      await request(server()).put(url('joiner', 'onboarding', '/offer_accepted')).set(as(key)).send({ status: 'done' }).expect(403);
      await request(server()).get('/hr/checklists').set(as(key)).expect(403);
    }
    await request(server()).get(url('joiner', 'onboarding')).expect(401);
    await request(server()).get('/hr/checklists').expect(401);
  });

  it('shows what the system sees by itself, and the late ESI timer', async () => {
    const res = await request(server()).get(url('joiner', 'onboarding')).set(as('hr')).expect(200);
    expect(stepOf(res.body, 'login_created').state).toBe('done');
    expect(stepOf(res.body, 'first_sign_in').state).toBe('open');
    expect(stepOf(res.body, 'phone_routing_set').state).toBe('open');
    expect(stepOf(res.body, 'esi_enrolment')).toMatchObject({ state: 'open', late: true });
    expect(res.body.lateCount).toBe(1);
    expect(res.body.complete).toBe(false);
    expect(JSON.stringify(res.body)).not.toMatch(/monthlyPaise|paise|₹|passwordHash|callRoutingPhone/i);
    await request(server()).get(url('joiner', 'weekly')).set(as('hr')).expect(400);
    await request(server()).get(url('ceo', 'onboarding')).set(as('hr')).expect(404);
  });

  it('the location policy step is for field agents and ticks when the policy is signed; PF needs the KYC yes too', async () => {
    const before = await request(server()).get(url('field', 'onboarding')).set(as('hr')).expect(200);
    expect(stepOf(before.body, 'location_consent').state).toBe('open');
    const call = await request(server()).get(url('joiner', 'onboarding')).set(as('hr')).expect(200);
    expect(call.body.steps.some((s: { key: string }) => s.key === 'location_consent')).toBe(false);
    await prisma.staffPolicyAcceptance.create({ data: { staffId: people.field.id, policyKey: 'field_location_shift_only', policyVersion: 1, acceptedAt: new Date(), recordedByStaffId: people.hr.id, method: 'signed_paper' } });
    // Signed, but no version of the policy is approved yet: it does not count.
    const existing = await prisma.hrPolicy.findUnique({ where: { key_version: { key: 'field_location_shift_only', version: 1 } } });
    const v1 = existing
      ? await prisma.hrPolicy.update({ where: { id: existing.id }, data: { status: 'draft' } })
      : await prisma.hrPolicy.create({ data: { key: 'field_location_shift_only', version: 1, title: 'Location only during your shift (field staff)', summary: 'Test copy', appliesTo: ['field_agent'], optionalFor: [], status: 'draft' } });
    const unapproved = await request(server()).get(url('field', 'onboarding')).set(as('hr')).expect(200);
    expect(stepOf(unapproved.body, 'location_consent').state).toBe('open');
    // Approved at v1: counts. Then v2 is approved: the v1 acceptance is an older version and no longer counts.
    await prisma.hrPolicy.update({ where: { id: v1.id }, data: { status: 'approved' } });
    const after = await request(server()).get(url('field', 'onboarding')).set(as('hr')).expect(200);
    expect(stepOf(after.body, 'location_consent').state).toBe('done');
    const template = v1;
    const v2 = await prisma.hrPolicy.create({ data: { key: template.key, version: 2, title: template.title, summary: template.summary, appliesTo: template.appliesTo, optionalFor: template.optionalFor, status: 'approved' } });
    const older = await request(server()).get(url('field', 'onboarding')).set(as('hr')).expect(200);
    expect(stepOf(older.body, 'location_consent').state).toBe('open');
    await prisma.hrPolicy.delete({ where: { id: v2.id } });
    if (existing) await prisma.hrPolicy.update({ where: { id: v1.id }, data: { status: existing.status } });
    else await prisma.hrPolicy.delete({ where: { id: v1.id } });
    await prisma.staffProfile.upsert({ where: { staffId: people.field.id }, create: { staffId: people.field.id, uan: '100123456789' }, update: { uan: '100123456789', uanKycDone: false } });
    const uanOnly = await request(server()).get(url('field', 'onboarding')).set(as('hr')).expect(200);
    expect(stepOf(uanOnly.body, 'pf_enrolment').state).toBe('open');
    await prisma.staffProfile.update({ where: { staffId: people.field.id }, data: { uanKycDone: true } });
    const both = await request(server()).get(url('field', 'onboarding')).set(as('hr')).expect(200);
    expect(stepOf(both.body, 'pf_enrolment').state).toBe('done');
    await prisma.staffProfile.deleteMany({ where: { staffId: people.field.id } });
  });

  it('ticks the device and the bank account when they exist', async () => {
    await prisma.staffDevice.create({ data: { staffId: people.joiner.id, deviceId: `hrc-dev-${stamp}`, label: 'Phone', platform: 'android', status: 'approved', approvedAt: new Date() } });
    const res = await request(server()).get(url('joiner', 'onboarding')).set(as('ceo')).expect(200);
    expect(stepOf(res.body, 'device_approved').state).toBe('done');
    expect(stepOf(res.body, 'bank_account_set').state).toBe('open');
  });

  it('HR marks a manual step, takes it back, and the audit row holds no note text', async () => {
    const done = await request(server()).put(url('joiner', 'onboarding', '/offer_accepted')).set(as('hr')).send({ status: 'done', note: 'Accepted by phone call' }).expect(200);
    expect(stepOf(done.body, 'offer_accepted')).toMatchObject({ state: 'done', note: 'Accepted by phone call' });
    const rows = await prisma.auditLog.findMany({ where: { action: 'hr.checklist_marked', entityCode: people.joiner.code } });
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0])).not.toContain('Accepted by phone call');
    const undone = await request(server()).put(url('joiner', 'onboarding', '/offer_accepted')).set(as('hr')).send({ status: 'open' }).expect(200);
    expect(stepOf(undone.body, 'offer_accepted').state).toBe('open');
  });

  it('refuses what the rules do not allow', async () => {
    const put = (key: string, body: Record<string, unknown>) => request(server()).put(url('joiner', 'onboarding', `/${key}`)).set(as('hr')).send(body);
    await put('login_created', { status: 'done' }).expect(400); // the system ticks it
    await put('first_sign_in', { status: 'not_needed', note: 'Skip it' }).expect(400); // cannot be not needed
    await put('esi_enrolment', { status: 'not_needed' }).expect(400); // needs a reason
    await put('offer_accepted', { status: 'maybe' }).expect(400);
    await put('offer_accepted', { status: 'done', extra: 1 }).expect(400);
    await put('offer_accepted', { status: 'done', note: 'Aadhaar 1234 5678 9012' }).expect(400);
    await put('offer_accepted', { status: 'done', onDate: '2026-12-31' }).expect(400); // no date on this step
    await put('no_such_step', { status: 'done' }).expect(400);
    await put('phone_routing_set', { status: 'done' }).expect(400);
    await request(server()).put(url('field', 'onboarding', '/phone_routing_set')).set(as('hr')).send({ status: 'not_needed', note: 'Not a call agent' }).expect(400); // not asked of this role
  });

  it('a step that does not apply is marked not needed with a reason, which stops its timer', async () => {
    const res = await request(server()).put(url('joiner', 'onboarding', '/esi_enrolment')).set(as('hr')).send({ status: 'not_needed', note: 'Salary above the limit' }).expect(200);
    expect(stepOf(res.body, 'esi_enrolment')).toMatchObject({ state: 'not_needed', late: false });
    expect(res.body.lateCount).toBe(0);
  });

  it('the board lists people with open steps and counts the late ones; a finished person is left off', async () => {
    const res = await request(server()).get('/hr/checklists').query({ list: 'onboarding' }).set(as('hr')).expect(200);
    const row = res.body.rows.find((r: { id: string }) => r.id === people.joiner.id);
    expect(row).toMatchObject({ code: people.joiner.code, role: 'call_agent', status: 'pending_invite' });
    expect(row.open).toBeGreaterThan(3);
    expect(row.next.label).toBeTruthy();
    expect(res.body.rows.every((r: { role: string }) => r.role !== 'ceo')).toBe(true);
    expect(JSON.stringify(res.body)).not.toMatch(/salary|paise|phone|email/i);
    await request(server()).get('/hr/checklists').query({ list: 'x' }).set(as('hr')).expect(400);
    await request(server()).get('/hr/checklists').set(as('hr')).expect(200); // the default is onboarding
  });

  it('HR-Home counts the late ESI registrations and the exits in progress', async () => {
    await prisma.staff.update({ where: { id: people.joiner.id }, data: { joinedOn: daysAgo(15) } });
    await request(server()).put(url('joiner', 'onboarding', '/esi_enrolment')).set(as('hr')).send({ status: 'open' }).expect(200);
    const res = await request(server()).get('/hr/overview').set(as('hr')).expect(200);
    expect(res.body.due.esiTimers).toBeGreaterThanOrEqual(1);
    expect(typeof res.body.due.exitsInProgress).toBe('number');
  });

  describe('the exit list', () => {
    it('is not started until the last working day is recorded; then final pay and letters get their timers', async () => {
      const before = await request(server()).get(url('field', 'exit')).set(as('hr')).expect(200);
      expect(before.body.started).toBe(false);
      const put = (body: Record<string, unknown>) => request(server()).put(url('field', 'exit', '/resignation_recorded')).set(as('hr')).send(body);
      await put({ status: 'done' }).expect(400); // the date is needed
      await put({ status: 'done', onDate: '2019-01-01' }).expect(400); // before joining
      await put({ status: 'done', onDate: '2031-01-01' }).expect(400); // too far ahead
      const lwd = daysAgo(10).toISOString().slice(0, 10);
      const res = await put({ status: 'done', onDate: lwd, note: 'Resigned in writing' }).expect(200);
      expect(res.body).toMatchObject({ started: true, lastWorkingOn: lwd });
      expect(stepOf(res.body, 'final_pay_done')).toMatchObject({ state: 'open', late: true });
      expect(stepOf(res.body, 'exit_letters_issued').dueOn).toBeTruthy();
      expect(stepOf(res.body, 'work_handed_over').state).toBe('open');
    });

    it('is on the exit board, and closing the account ticks the handover by itself', async () => {
      const board = await request(server()).get('/hr/checklists').query({ list: 'exit' }).set(as('hr')).expect(200);
      const row = board.body.rows.find((r: { id: string }) => r.id === people.field.id);
      expect(row.lastWorkingOn).toBeTruthy();
      expect(row.lateKeys).toContain('final_pay_done');
      await prisma.staff.update({ where: { id: people.field.id }, data: { status: 'deactivated', deactivatedAt: new Date() } });
      const res = await request(server()).get(url('field', 'exit')).set(as('hr')).expect(200);
      expect(stepOf(res.body, 'work_handed_over').state).toBe('done');
    });

    it('HR and the CEO cannot tick, undo or waive the final pay; it follows the exit settlement only', async () => {
      const path = url('field', 'exit', '/final_pay_done');
      for (const key of ['hr', 'ceo']) {
        for (const body of [{ status: 'done' }, { status: 'open' }, { status: 'not_needed', note: 'Not owed' }]) {
          const res = await request(server()).put(path).set(as(key)).send(body).expect(403);
          expect(res.body.message).toMatch(/Finance marks the final pay/);
        }
      }
      const view = await request(server()).get(url('field', 'exit')).set(as('hr')).expect(200);
      expect(stepOf(view.body, 'final_pay_done')).toMatchObject({ state: 'open', kind: 'auto', financeMarks: true });
      // Nothing was stored by the refused calls, and an old manual tick left in the data does not count either.
      expect(await prisma.staffChecklistItem.count({ where: { staffId: people.field.id, list: 'exit', key: 'final_pay_done' } })).toBe(0);
      await prisma.staffChecklistItem.create({ data: { staffId: people.field.id, list: 'exit', key: 'final_pay_done', status: 'done', doneByStaffId: people.hr.id, doneAt: new Date() } });
      const stale = await request(server()).get(url('field', 'exit')).set(as('hr')).expect(200);
      expect(stepOf(stale.body, 'final_pay_done').state).toBe('open');
    });

    it('finishing every step takes the person off the exit board once Finance has paid the final pay', async () => {
      for (const key of ['assets_returned', 'access_removed', 'exit_letters_issued', 'documents_on_timer']) {
        await request(server()).put(url('field', 'exit', `/${key}`)).set(as('hr')).send({ status: 'done' }).expect(200);
      }
      const notYet = await request(server()).get(url('field', 'exit')).set(as('hr')).expect(200);
      expect(notYet.body.complete).toBe(false);
      // Finance pays the settlement (the same rows the Finance route writes): the step follows it.
      const exit = await prisma.staffExit.create({ data: { staffId: people.field.id, reasonCategory: 'resignation', noticeDays: 30, lastWorkingDay: daysAgo(10), status: 'settled', createdByStaffId: people.hr.id } });
      await prisma.staffSettlement.create({
        data: { exitId: exit.id, staffId: people.field.id, lines: [], earningsPaise: 0, deductionsPaise: 0, netPaise: 0, dueOn: daysAgo(8), status: 'paid', preparedByStaffId: people.finance.id, paidByStaffId: people.finance.id, paidOn: daysAgo(8) },
      });
      const res = await request(server()).get(url('field', 'exit')).set(as('hr')).expect(200);
      expect(res.body.complete).toBe(true);
      const board = await request(server()).get('/hr/checklists').query({ list: 'exit' }).set(as('hr')).expect(200);
      expect(board.body.rows.some((r: { id: string }) => r.id === people.field.id)).toBe(false);
    });

    it('after a reactivation and a second exit, an earlier paid settlement does not make the new exit look paid', async () => {
      // One open exit per person (a partial unique index): the first exit is closed, as it is before a reactivation.
      await prisma.staffExit.updateMany({ where: { staffId: people.field.id }, data: { status: 'closed', closedOn: daysAgo(5) } });
      await prisma.staffExit.create({ data: { staffId: people.field.id, reasonCategory: 'resignation', noticeDays: 30, lastWorkingDay: daysAgo(1), createdByStaffId: people.hr.id } });
      const res = await request(server()).get(url('field', 'exit')).set(as('hr')).expect(200);
      expect(stepOf(res.body, 'final_pay_done').state).toBe('open');
      expect(res.body.complete).toBe(false);
    });
  });
});
