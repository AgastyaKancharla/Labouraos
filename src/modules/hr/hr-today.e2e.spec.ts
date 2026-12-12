import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { HrToday, TodayRow, istDayText } from './hr-today.rules';
import { istDate } from './staff-checklist';

/** HR Today (package P0-A) against a real database: `GET /hr/today`, its rows, its numbers and its wall. */
describe('HR Today (GET /hr/today)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { id: string; code: string; name: string }> = {};
  let counter = 0;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });
  const today = istDate(new Date());
  const dayFromToday = (n: number) => new Date(today.getTime() + n * 86_400_000);
  const policyKey = `today_test_${stamp}`;
  const templateKey = `today_letter_${stamp}`;
  const cleanup = { joiners: [] as string[], opening: '', policy: '', template: '', complaint: '' };

  async function makeStaff(role: string, key: string, joinedOn: Date | null, status = 'active', isOwnerAccount = false) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `HRT-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `Today ${key} ${stamp}`,
        email: `today-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Today-Password-1', 4),
        role,
        city: 'Bengaluru',
        status,
        joinedOn,
        isOwnerAccount,
      },
    });
    staffIds.push(staff.id);
    people[key] = { id: staff.id, code: staff.code, name: staff.name };
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
    return staff;
  }

  const fetchToday = async (key = 'hr'): Promise<HrToday> => (await request(server()).get('/hr/today').set(as(key)).expect(200)).body as HrToday;
  const rowOf = (body: HrToday, rowKey: string): TodayRow | undefined => body.rows.find((r) => r.key === rowKey);
  const namesOf = (row: TodayRow | undefined) => (row?.people ?? []).map((p) => p.name);

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);

    for (const [role, key] of [['ceo', 'ceo'], ['hr', 'hr'], ['hr', 'hr2'], ['finance', 'finance'], ['manager', 'manager'], ['team_lead', 'team_lead'], ['quality_auditor', 'qa']] as const) {
      await makeStaff(role, key, dayFromToday(-100));
    }
    // Working and signed in today.
    await makeStaff('call_agent', 'agent', dayFromToday(-120));
    await makeStaff('field_agent', 'field', dayFromToday(-120));
    // An owner account: counted as a person, never in attendance or leave.
    await makeStaff('field_agent', 'owner', dayFromToday(-120), 'active', true);
    // Login made 15 days ago, never signed in: late everywhere.
    await makeStaff('call_agent', 'lateJoiner', dayFromToday(-15), 'pending_invite');
    // Dated far in the future (like the Manager, Team Lead and Finance logins of 1 Nov 2027).
    await makeStaff('manager', 'farFuture', dayFromToday(400), 'pending_invite');
    // Joins in 3 days.
    await makeStaff('call_agent', 'soonJoiner', dayFromToday(3), 'pending_invite');
    // On probation (ends in 3 days) and one whose probation already ended and was confirmed.
    await makeStaff('call_agent', 'onProbation', dayFromToday(-27));
    await makeStaff('call_agent', 'confirmed', dayFromToday(-120));
    // Licence ran out.
    await makeStaff('field_agent', 'licence', dayFromToday(-120));
    // Gone this month.
    const left = await makeStaff('call_agent', 'leaver', dayFromToday(-120), 'deactivated');
    await prisma.staff.update({ where: { id: left.id }, data: { deactivatedAt: new Date() } });

    await prisma.staffProfile.create({ data: { staffId: people.onProbation.id, probationEndsOn: dayFromToday(3), esiNumber: 'ESI-TEST' } });
    await prisma.staffProfile.create({ data: { staffId: people.confirmed.id, probationEndsOn: dayFromToday(-30), confirmedOn: dayFromToday(-29) } });
    await prisma.staffProfile.create({ data: { staffId: people.licence.id, dlExpiry: dayFromToday(-5) } });

    // A saved joiner (with a pay figure, which must never come out) and one whose confirmed pay waits for the CEO.
    const request1 = await prisma.hrJoinerRequest.create({ data: { name: `Saved Joiner ${stamp}`, role: 'call_agent', joinedOn: dayFromToday(2), status: 'requested', probationPaise: 1_800_000, confirmedPaise: 2_200_000, requestedByStaffId: people.hr.id } });
    const request2 = await prisma.hrJoinerRequest.create({ data: { name: people.confirmed.name, role: 'call_agent', joinedOn: dayFromToday(-60), status: 'login_created', staffId: people.confirmed.id, probationPaise: 1_800_000, confirmedPaise: 2_345_600, requestedByStaffId: people.hr.id } });
    cleanup.joiners.push(request1.id, request2.id);

    // Week 1: training ended 6 working days ago, so the test is due.
    await prisma.hrCertification.create({ data: { staffId: people.agent.id, track: 'call_agent', attempt: 1, trainingStartsOn: dayFromToday(-14), trainingDays: 3, createdByStaffId: people.hr.id } });

    // Attendance: the agent signed in, the owner account too (must not count).
    await prisma.attendanceDay.create({ data: { staffId: people.agent.id, date: today, loginAt: new Date(), dayType: 'open' } });
    await prisma.attendanceDay.create({ data: { staffId: people.owner.id, date: today, loginAt: new Date(), dayType: 'open' } });

    // Leave waiting more than 48 hours: the agent's counts, the owner account's does not.
    const old = new Date(Date.now() - 72 * 3600_000);
    await prisma.leaveRequest.create({ data: { staffId: people.agent.id, kind: 'casual', fromDate: dayFromToday(5), toDate: dayFromToday(5), days: 1, reason: 'Family function', routedToRole: 'team_lead', routeReason: 'team_lead', createdAt: old } });
    await prisma.leaveRequest.create({ data: { staffId: people.owner.id, kind: 'casual', fromDate: dayFromToday(5), toDate: dayFromToday(5), days: 1, reason: 'Family function', routedToRole: 'ceo', routeReason: 'no_line', createdAt: old } });

    // Cases: a show-cause reply that is overdue, a grievance past due, a complaint routed to HR.
    await prisma.staffDisciplinaryCase.create({ data: { staffId: people.field.id, category: 'conduct', summary: 'Secret summary text', raisedByStaffId: people.hr.id, showCauseIssuedAt: dayFromToday(-6), replyDueAt: dayFromToday(-1) } });
    await prisma.staffGrievance.create({ data: { raisedByStaffId: people.agent.id, category: 'other', summary: 'Secret grievance text', ownerStaffId: people.hr.id, dueAt: dayFromToday(-1), createdByStaffId: people.hr.id } });
    // The same kinds of case about another HR employee: the CEO's alone (HR must not see them, in a name, a date or a count).
    await prisma.staffDisciplinaryCase.create({ data: { staffId: people.hr2.id, category: 'conduct', summary: 'Secret summary text', raisedByStaffId: people.ceo.id, showCauseIssuedAt: dayFromToday(-6), replyDueAt: dayFromToday(-2) } });
    await prisma.staffGrievance.create({ data: { raisedByStaffId: people.agent.id, aboutStaffId: people.hr2.id, category: 'other', summary: 'Secret grievance text', ownerStaffId: people.ceo.id, dueAt: dayFromToday(-3), createdByStaffId: people.ceo.id } });
    const complaint = await prisma.complaint.create({ data: { code: `CP-T${stamp.slice(-8)}`, complainantKind: 'staff', category: 'other', channel: 'other', summary: 'Secret complaint text', routedTo: 'hr', loggedByStaffId: people.agent.id, ackDueAt: dayFromToday(1), dueAt: dayFromToday(5) } });
    cleanup.complaint = complaint.id;

    // Wording: a letter template and a policy with no approved version; an approved policy the call agents have not signed.
    const template = await prisma.hrLetterTemplate.create({ data: { key: templateKey, version: 1, title: 'Today test letter', kind: 'offer', refPrefix: 'TST', body: 'Test body', status: 'draft' } });
    cleanup.template = template.id;
    const policy = await prisma.hrPolicy.create({ data: { key: policyKey, version: 1, title: 'Today test policy', summary: 'Test', appliesTo: ['call_agent'], optionalFor: [], status: 'approved' } });
    cleanup.policy = policy.id;

    // Hiring: an approved opening for 3 seats, two candidates in the funnel.
    const opening = await prisma.hrOpening.create({ data: { role: 'call_agent', headcount: 3, status: 'approved', requestedByStaffId: people.hr.id } });
    cleanup.opening = opening.id;
    await prisma.hrCandidate.create({ data: { openingId: opening.id, name: `Cand A ${stamp}`, role: 'call_agent', source: 'walk_in', stage: 'interview', createdByStaffId: people.hr.id } });
    await prisma.hrCandidate.create({ data: { openingId: opening.id, name: `Cand B ${stamp}`, role: 'call_agent', source: 'walk_in', stage: 'applied', createdByStaffId: people.hr.id } });
  }, 180000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: Object.values(people).map((p) => p.code) } }] } });
    await prisma.hrCandidate.deleteMany({ where: { openingId: cleanup.opening } });
    await prisma.hrOpening.deleteMany({ where: { id: cleanup.opening } });
    await prisma.hrPolicy.deleteMany({ where: { id: cleanup.policy } });
    await prisma.hrLetterTemplate.deleteMany({ where: { id: cleanup.template } });
    await prisma.complaint.deleteMany({ where: { id: cleanup.complaint } });
    await prisma.staffGrievance.deleteMany({ where: { createdByStaffId: { in: staffIds } } });
    await prisma.staffDisciplinaryCase.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.leaveRequest.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.hrCertification.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.hrJoinerRequest.deleteMany({ where: { id: { in: cleanup.joiners } } });
    await prisma.staffProfile.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffChecklistItem.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  describe('the wall', () => {
    it('answers HR and the CEO, refuses every other role with 403 and no token with 401', async () => {
      await request(server()).get('/hr/today').set(as('hr')).expect(200);
      await request(server()).get('/hr/today').set(as('ceo')).expect(200);
      for (const key of ['manager', 'team_lead', 'finance', 'agent', 'field', 'qa']) {
        await request(server()).get('/hr/today').set(as(key)).expect(403);
      }
      await request(server()).get('/hr/today').expect(401);
    });

    it('carries no amount, phone, PAN, address, email or free text', async () => {
      const body = await fetchToday();
      const text = JSON.stringify(body);
      expect(text).not.toMatch(/paise/i);
      expect(text).not.toMatch(/phone|\bpan\b|panEnc|panLast4|address|email|passwordHash|salary|monthly/i);
      // No ten-digit run (a phone number), once the ids (random hex can hold one) and the test's own time stamp are taken out.
      const withoutIds = text.replace(/"id":"[0-9a-f-]{36}"/g, '').split(stamp).join('');
      expect(withoutIds.match(/\d{10}/)).toBeNull();
      expect(text).not.toMatch(/Secret (summary|grievance|complaint) text|Family function/);
      expect(text).not.toContain('1800000');
      expect(text).not.toContain('2345600');
    });

    it('writes one audit row for the route with no values, and leaves /hr/overview as it was', async () => {
      await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds }, action: { startsWith: 'hr.' } } });
      await request(server()).get('/hr/today?name=Someone').set(as('hr')).expect(200);
      const rows = await prisma.auditLog.findMany({ where: { actorId: { in: staffIds }, action: { startsWith: 'hr.' } } });
      expect(rows).toHaveLength(1);
      expect(rows[0].entityCode).toBe('GET /hr/today');
      expect(JSON.stringify(rows[0])).not.toMatch(/Someone/);
      const overview = await request(server()).get('/hr/overview').set(as('hr')).expect(200);
      expect(Object.keys(overview.body).sort()).toEqual(['byRole', 'due', 'headcount', 'joinedLast30Days']);
      expect(Object.keys(overview.body.due).sort()).toEqual(['certificationTestDue', 'confirmedPayWaiting', 'esiTimers', 'exitsInProgress', 'insuranceNotEnrolled', 'insuranceRenewalDays', 'missingDocuments', 'probationEnding', 'trainingOpen']);
    });
  });

  describe('the answer', () => {
    it('has the agreed shape and today in IST', async () => {
      const body = await fetchToday();
      expect(body.asOf).toBe(istDayText(new Date()));
      expect(Object.keys(body).sort()).toEqual(['asOf', 'attendance', 'byRole', 'hiring', 'month', 'people', 'rows']);
      expect(Object.keys(body.people).sort()).toEqual(['joiningSoon', 'leftThisMonth', 'notSignedInYet', 'onProbation', 'working']);
      expect(body.rows.every((r) => r.count > 0)).toBe(true);
      expect(body.rows.every((r) => r.people.length <= 5)).toBe(true);
      expect(body.month.month).toBe(body.asOf.slice(0, 7));
    });

    it('orders the rows late first, then due, then information', async () => {
      const body = await fetchToday();
      const rank = { late: 0, due: 1, info: 2 };
      const ranks = body.rows.map((r) => rank[r.tone]);
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    });

    it('counts a future-dated joiner as joining soon, not as working, and keeps them out of the action rows', async () => {
      const body = await fetchToday();
      const all = JSON.stringify(body.rows);
      expect(body.people.joiningSoon).toBeGreaterThanOrEqual(2);
      expect(all).not.toContain(people.farFuture.name);
      const byRole = body.byRole.find((r) => r.role === 'manager');
      // The far-future manager is neither working nor "not signed in yet": only the real Manager counts.
      expect(byRole?.notSignedInYet ?? 0).toBe(0);
      expect(byRole?.working).toBe(1);
      expect(namesOf(rowOf(body, 'not_signed_in'))).toEqual([people.lateJoiner.name]);
      expect(rowOf(body, 'not_signed_in')?.tone).toBe('late');
      expect(namesOf(rowOf(body, 'papers_missing'))).not.toContain(people.soonJoiner.name);
      expect(namesOf(rowOf(body, 'papers_missing'))).toEqual([people.lateJoiner.name, people.onProbation.name].sort());
    });

    it('lists the joiners of the next days: a saved joiner and a staff record dated soon', async () => {
      const body = await fetchToday();
      const row = rowOf(body, 'joining_soon');
      expect(row?.count).toBe(2);
      expect(namesOf(row)).toEqual([`Saved Joiner ${stamp}`, people.soonJoiner.name]);
      expect(row?.people[0]).toMatchObject({ code: '', daysLeft: 2 });
      expect(row?.people[1]).toMatchObject({ daysLeft: 3 });
      expect(row?.tone).toBe('info');
    });

    it('shows a late ESI registration with its days', async () => {
      const row = rowOf(await fetchToday(), 'esi_due');
      expect(row?.tone).toBe('late');
      expect(row?.people[0]).toMatchObject({ code: people.lateJoiner.code, daysLeft: -5 });
    });

    it('shows probation ending soon, but not one that was confirmed', async () => {
      const row = rowOf(await fetchToday(), 'probation_ending');
      expect(namesOf(row)).toEqual([people.onProbation.name]);
      expect(row?.people[0].daysLeft).toBe(3);
      expect(row?.tone).toBe('due');
    });

    it('shows a driving licence that ran out as late', async () => {
      const row = rowOf(await fetchToday(), 'paper_expiring');
      expect(namesOf(row)).toEqual([people.licence.name]);
      expect(row?.tone).toBe('late');
      expect(row?.people[0].daysLeft).toBe(-5);
    });

    it('shows week-1 test due, and confirmed pay waiting by name only', async () => {
      const body = await fetchToday();
      expect(namesOf(rowOf(body, 'week1_test_due'))).toEqual([people.agent.name]);
      const pay = rowOf(body, 'confirmed_pay_waiting');
      expect(namesOf(pay)).toEqual([people.confirmed.name]);
      expect(pay?.tone).toBe('info');
    });

    it('lists people who owe an approved policy, and says how many wording drafts are waiting', async () => {
      const body = await fetchToday();
      expect(namesOf(rowOf(body, 'policies_unsigned'))).toContain(people.agent.name);
      const drafts = rowOf(body, 'wording_drafts');
      // count = letter templates with no approved version, detail = policies with none (the page's contract).
      const letterKeys = await prisma.hrLetterTemplate.findMany({ select: { key: true, status: true } });
      const policyKeys = await prisma.hrPolicy.findMany({ select: { key: true, status: true } });
      const unapproved = (rows: { key: string; status: string }[]) => new Set(rows.map((r) => r.key)).size - new Set(rows.filter((r) => r.status === 'approved').map((r) => r.key)).size;
      expect(unapproved(letterKeys)).toBeGreaterThanOrEqual(1);
      expect(drafts?.count).toBe(unapproved(letterKeys));
      expect(drafts?.detail).toBe(unapproved(policyKeys));
      expect(drafts?.people).toEqual([]);
    });

    it('shows the overdue show-cause reply by name only, and the case rows as counts without names', async () => {
      const body = await fetchToday();
      const discipline = rowOf(body, 'discipline_overdue');
      expect(namesOf(discipline)).toEqual([people.field.name]);
      expect(discipline?.tone).toBe('late');
      const grievances = rowOf(body, 'grievances_open');
      expect(grievances).toMatchObject({ count: 1, detail: 1, tone: 'late', people: [] });
      expect(rowOf(body, 'complaints_open')).toMatchObject({ count: 1, people: [] });
    });

    it('keeps cases about an HR employee from HR, and shows them to the CEO', async () => {
      const hrView = await fetchToday('hr');
      expect(namesOf(rowOf(hrView, 'discipline_overdue'))).toEqual([people.field.name]);
      expect(JSON.stringify(hrView)).not.toContain(people.hr2.name);
      expect(rowOf(hrView, 'grievances_open')).toMatchObject({ count: 1, detail: 1 });
      const ceoView = await fetchToday('ceo');
      expect(namesOf(rowOf(ceoView, 'discipline_overdue'))).toEqual([people.hr2.name, people.field.name]);
      expect(rowOf(ceoView, 'discipline_overdue')?.count).toBe(2);
      expect(rowOf(ceoView, 'grievances_open')).toMatchObject({ count: 2, detail: 2, tone: 'late' });
    });

    it('never shows a person a case about himself', async () => {
      // hr2 is the subject of one discipline case and one grievance: both are hidden from hr2, the others stay.
      const own = await fetchToday('hr2');
      expect(namesOf(rowOf(own, 'discipline_overdue'))).toEqual([people.field.name]);
      expect(rowOf(own, 'grievances_open')?.count).toBe(1);
    });

    it('counts leave waiting more than 48 hours without names and leaves the owner account out', async () => {
      const row = rowOf(await fetchToday(), 'leave_waiting');
      expect(row).toMatchObject({ count: 1, detail: null, people: [], tone: 'info' });
    });

    it('counts attendance without the owner account, and without names', async () => {
      const body = await fetchToday();
      // Working, with attendance, not an owner account: agent, field, onProbation, confirmed, licence, manager, team_lead, finance (+ any seeded).
      expect(body.attendance?.signedIn).toBe(1);
      expect(body.attendance?.onLeave).toBe(0);
      expect(body.attendance?.off).toBe(0);
      expect(body.attendance?.notIn).toBeGreaterThanOrEqual(7);
      expect(JSON.stringify(body.attendance)).not.toContain(people.owner.name);
    });

    it('hides attendance before anyone has signed in', async () => {
      await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
      expect((await fetchToday()).attendance).toBeNull();
    });

    it('splits the people strip: left this month, on probation, joining soon, not signed in', async () => {
      const body = await fetchToday();
      expect(body.people.leftThisMonth).toBeGreaterThanOrEqual(1);
      expect(body.people.onProbation).toBe(1);
      expect(body.people.joiningSoon).toBeGreaterThanOrEqual(2);
      expect(body.people.notSignedInYet).toBe(1);
      expect(body.month.left).toBe(body.people.leftThisMonth);
      expect(body.byRole.find((r) => r.role === 'call_agent')?.notSignedInYet).toBe(1);
    });

    it('gives the hiring funnel with every stage and the open seats', async () => {
      const { hiring } = await fetchToday();
      expect(Object.keys(hiring.byStage)).toEqual(['applied', 'screening', 'interview', 'selected', 'offer_sent', 'offer_accepted', 'joined']);
      expect(hiring.byStage.interview).toBeGreaterThanOrEqual(1);
      expect(hiring.byStage.applied).toBeGreaterThanOrEqual(1);
      expect(hiring.openings).toBeGreaterThanOrEqual(1);
      expect(hiring.openSeats).toBeGreaterThanOrEqual(3);
    });

    it('counts someone as enrolled in the insurance only once a nominee is saved (the onboarding rule)', async () => {
      const policy = await prisma.groupInsurancePolicy.create({ data: { insurer: 'Test Insurer', policyNumberEnc: 'enc', policyNumberLast4: '0000', sumInsuredPaise: 10_000_000, startsOn: dayFromToday(-200), renewsOn: dayFromToday(200), createdByStaffId: people.ceo.id } });
      try {
        const agentCover = await prisma.staffInsuranceMember.create({ data: { policyId: policy.id, staffId: people.agent.id, nomineeNameEnc: 'enc', coveredFrom: dayFromToday(-200), createdByStaffId: people.hr.id } });
        const fieldCover = await prisma.staffInsuranceMember.create({ data: { policyId: policy.id, staffId: people.field.id, coveredFrom: dayFromToday(-200), createdByStaffId: people.hr.id } });
        const before = rowOf(await fetchToday(), 'insurance_not_enrolled');
        // A cover with no nominee is not enrolled: the field agent is still on the list, the agent is not.
        await prisma.staffInsuranceMember.update({ where: { id: fieldCover.id }, data: { nomineeNameEnc: 'enc' } });
        const after = rowOf(await fetchToday(), 'insurance_not_enrolled');
        expect(before?.count).toBe((after?.count ?? 0) + 1);
        expect(JSON.stringify(before)).not.toContain(people.agent.name);
        expect(agentCover.id).toBeTruthy();
        // No amount comes out: the sum insured stays with the CEO.
        expect(JSON.stringify(before)).not.toMatch(/sumInsured|10000000/);
      } finally {
        await prisma.staffInsuranceMember.deleteMany({ where: { policyId: policy.id } });
        await prisma.groupInsurancePolicy.delete({ where: { id: policy.id } });
      }
    });

    it('names at most five people on a row but counts them all', async () => {
      for (let i = 0; i < 6; i += 1) await makeStaff('call_agent', `extra${i}`, dayFromToday(-3), 'pending_invite');
      const row = rowOf(await fetchToday(), 'not_signed_in');
      expect(row?.count).toBe(7);
      expect(row?.people).toHaveLength(5);
      expect(row?.people[0].code).toBe(people.lateJoiner.code);
    });
  });
});
