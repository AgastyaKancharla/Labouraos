import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { localCalendarToUtc } from '../../common/time/period-boundary';
import { AttendanceClock } from '../attendance/attendance-clock';
import { FollowUpHandoverService } from '../follow-up/follow-up-handover.service';

jest.setTimeout(180000);

const shared = { at: new Date('2027-05-03T04:30:00.000Z') };

class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}

type Person = { id: string; role: string; code: string };
type View = {
  ref: string;
  kind: string;
  id: string;
  status: string;
  where: string;
  whyWithYou: string | null;
  canDecide: boolean;
  canForward: boolean;
  canOverturn: boolean;
  routeReason: string;
  decided: { by: { id: string } | null; role: string | null } | null;
  details: Record<string, unknown>;
};

describe('Requests and escalation (Team Lead and Manager portals)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const jobSeekerIds: string[] = [];
  const flagIds: string[] = [];

  let ceo: Person;
  let managerA: Person;
  let managerB: Person;
  let leadA: Person;
  let leadB: Person;
  let agentA1: Person;
  let agentA2: Person;
  let agentB1: Person;

  function token(person: Person) {
    return jwt.sign({ sub: person.id, email: `${person.id}@laboura.local`, role: person.role, code: person.code });
  }
  const post = (p: Person, path: string, body: Record<string, unknown> = {}) =>
    request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${token(p)}`).send(body);
  const get = (p: Person, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token(p)}`);
  const at = (y: number, m: number, d: number, h: number, min = 0) => {
    shared.at = localCalendarToUtc(y, m, d, h, min);
  };

  async function make(role: string, prefix: string, reportsToId?: string): Promise<Person> {
    const agent = role === 'call_agent' || role === 'field_agent';
    const row = await prisma.staff.create({
      data: {
        code: `${prefix}-${stamp}-${staffIds.length}`,
        name: `${prefix} requests`,
        email: `${prefix.toLowerCase()}.${staffIds.length}.${stamp}@laboura.local`,
        passwordHash: 'hash',
        role,
        status: 'active',
        teamLeadId: agent ? (reportsToId ?? null) : null,
        reportsToId: reportsToId ?? null,
      },
    });
    staffIds.push(row.id);
    return row;
  }

  async function waiting(p: Person): Promise<View[]> {
    const res = await get(p, '/requests/waiting');
    expect(res.status).toBe(200);
    return res.body as View[];
  }

  async function seekerWithHit(registeredBy: Person, n: number) {
    const seeker = await prisma.jobSeeker.create({
      data: {
        code: `JS-RQ-${stamp}-${n}`,
        name: `Manjula ${n}`,
        phone: `+9198${stamp.slice(-7)}${n}`.slice(0, 13),
        minSalary: 1500000,
        maxSalary: 2000000,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '21:00',
        status: 'active',
        hitCount: 1,
        registeredByStaffId: registeredBy.id,
      },
    });
    jobSeekerIds.push(seeker.id);
    const hit = await prisma.jobSeekerHit.create({
      data: { jobSeekerId: seeker.id, reason: 'no_pickup', recordedBy: 'system', recordedAt: shared.at },
    });
    return { seeker, hit };
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AttendanceClock)
      .useClass(FixedClock)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await make('ceo', 'CEORQ');
    managerA = await make('manager', 'MGARQ', ceo.id);
    managerB = await make('manager', 'MGBRQ', ceo.id);
    leadA = await make('team_lead', 'TLARQ', managerA.id);
    leadB = await make('team_lead', 'TLBRQ', managerB.id);
    agentA1 = await make('call_agent', 'CAARQ', leadA.id);
    agentA2 = await make('field_agent', 'FAARQ', leadA.id);
    agentB1 = await make('call_agent', 'CABRQ', leadB.id);
  });

  afterAll(async () => {
    const leaves = await prisma.leaveRequest.findMany({ where: { staffId: { in: staffIds } }, select: { id: true } });
    await prisma.followUpHandover.deleteMany({ where: { leaveRequestId: { in: leaves.map((l) => l.id) } } });
    await prisma.followUpTask.deleteMany({ where: { code: { startsWith: `FU-RQ-${stamp}` } } });
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } });
    await prisma.staffRequest.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffCoachingNote.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.reviewFlag.deleteMany({ where: { id: { in: flagIds } } });
    await prisma.reviewFlag.deleteMany({ where: { raisedForStaffId: { in: staffIds } } });
    await prisma.jobSeekerHit.deleteMany({ where: { jobSeekerId: { in: jobSeekerIds } } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: jobSeekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: jobSeekerIds } } });
    await prisma.target.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.leaveRequest.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.attendanceCorrection.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.attendanceSegment.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('refuses agents and Finance on the decision lists', async () => {
    expect((await get(agentA1, '/requests/waiting')).status).toBe(403);
    expect((await get(agentA1, '/requests/decided')).status).toBe(403);
    expect((await get(agentA1, '/requests/flags')).status).toBe(403);
  });

  it("puts an agent's leave with their own Team Lead only, and with the Manager too after 24 hours", async () => {
    at(2027, 5, 3, 10);
    const res = await post(agentA1, '/attendance/leave', { kind: 'emergency', fromDate: '2027-05-12', toDate: '2027-05-12', reason: 'Fever' });
    expect(res.status).toBe(201);
    const ref = `leave.${res.body.id}`;

    const lead = await waiting(leadA);
    const mine = lead.find((row) => row.ref === ref);
    expect(mine).toMatchObject({ kind: 'leave', where: 'with_team_lead', whyWithYou: 'team_lead', canDecide: true, canForward: true });

    expect((await waiting(leadB)).some((row) => row.ref === ref)).toBe(false);
    expect((await get(leadB, `/requests/${ref}`)).status).toBe(404);
    expect((await waiting(managerA)).some((row) => row.ref === ref)).toBe(false);
    const open = (await get(managerA, '/requests/open')).body as View[];
    expect(open.find((row) => row.ref === ref)).toMatchObject({ where: 'with_team_lead', canDecide: false });

    at(2027, 5, 4, 11);
    const manager = await waiting(managerA);
    expect(manager.find((row) => row.ref === ref)).toMatchObject({ whyWithYou: 'team_lead_24h', canDecide: true });
    expect((await waiting(managerB)).some((row) => row.ref === ref)).toBe(false);

    // Decided by the Team Lead: closes for both; the Manager may overturn it, one level up.
    const decided = await post(leadA, `/requests/${ref}/decide`, { decision: 'approved' });
    expect(decided.status).toBe(200);
    expect(decided.body).toMatchObject({ status: 'approved', where: 'decided' });
    expect((await waiting(managerA)).some((row) => row.ref === ref)).toBe(false);
    expect((await post(managerA, `/requests/${ref}/decide`, { decision: 'rejected', reason: 'late' })).status).toBe(409);

    const week = (await get(managerA, '/requests/decided')).body as View[];
    expect(week.find((row) => row.ref === ref)).toMatchObject({ canOverturn: true });
    expect((await post(managerB, `/requests/${ref}/overturn`, { reason: 'Not mine' })).status).toBe(404);
    expect((await post(managerA, `/requests/${ref}/overturn`, {})).status).toBe(400);
    const over = await post(managerA, `/requests/${ref}/overturn`, { reason: 'Three people off that day' });
    expect(over.status).toBe(200);
    expect(over.body.status).toBe('rejected');
    expect(over.body.overturned.reason).toBe('Three people off that day');

    // 5 Dec (TL / Manager test): an overturned decision can be overturned once more, with a new reason; each turn is audited.
    const afterWeek = (await get(managerA, '/requests/decided')).body as View[];
    expect(afterWeek.find((row) => row.ref === ref)).toMatchObject({ canOverturn: true });
    expect((await post(managerA, `/requests/${ref}/overturn`, {})).status).toBe(400);
    const back = await post(managerA, `/requests/${ref}/overturn`, { reason: 'Cover found after all' });
    expect(back.status).toBe(200);
    expect(back.body.status).toBe('approved');
    expect(back.body.overturned.reason).toBe('Cover found after all');
    expect((await post(managerB, `/requests/${ref}/overturn`, { reason: 'Not mine' })).status).toBe(404);
  });

  it('needs a reason to reject, and lets the Team Lead send a request to the Manager with a note', async () => {
    at(2027, 5, 5, 10);
    const res = await post(agentA2, '/attendance/leave', { kind: 'casual', fromDate: '2027-05-19', toDate: '2027-05-19', reason: 'Wedding' });
    const ref = `leave.${res.body.id}`;
    expect((await post(leadA, `/requests/${ref}/decide`, { decision: 'rejected' })).status).toBe(400);
    expect((await post(leadA, `/requests/${ref}/forward`, {})).status).toBe(400);
    const sent = await post(leadA, `/requests/${ref}/forward`, { note: 'Busy week, please decide' });
    expect(sent.status).toBe(200);
    expect(sent.body.where).toBe('with_manager');
    expect((await waiting(managerA)).find((row) => row.ref === ref)?.whyWithYou).toBe('forwarded');
    expect((await post(leadA, `/requests/${ref}/decide`, { decision: 'approved' })).status).toBe(403);
  });

  it("lets an agent ask to remove a hit; their Team Lead decides; another team's Team Lead cannot", async () => {
    const { hit } = await seekerWithHit(agentA1, 1);
    const asked = await post(agentA1, '/requests', { kind: 'hit_removal', hitId: hit.id, reason: 'She was at an interview we booked' });
    expect(asked.status).toBe(201);
    expect(asked.body).toMatchObject({ kind: 'hit_removal', routeReason: 'team_lead', where: 'with_team_lead' });
    expect(asked.body.details.hitNumber).toBe(1);
    const ref = asked.body.ref as string;
    expect((await post(agentB1, '/requests', { kind: 'hit_removal', hitId: hit.id, reason: 'x' })).status).toBe(403);
    expect((await post(leadB, `/requests/${ref}/decide`, { decision: 'approved' })).status).toBe(404);
    expect((await post(agentA1, `/requests/${ref}/decide`, { decision: 'approved' })).status).toBe(403);
    const ok = await post(leadA, `/requests/${ref}/decide`, { decision: 'approved', reason: 'Checked the interview' });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('approved');
    const fresh = await prisma.jobSeekerHit.findUniqueOrThrow({ where: { id: hit.id } });
    expect(fresh.reversedAt).not.toBeNull();
    expect(fresh.reversedByStaffId).toBe(leadA.id);
  });

  it('sends a 3rd hit removal on one job seeker to the Manager', async () => {
    const { seeker, hit } = await seekerWithHit(agentA1, 2);
    await prisma.jobSeekerHit.createMany({
      data: [
        { jobSeekerId: seeker.id, reason: 'no_pickup', recordedBy: 'system', reversedAt: shared.at, reversalReason: 'one' },
        { jobSeekerId: seeker.id, reason: 'no_pickup', recordedBy: 'system', reversedAt: shared.at, reversalReason: 'two' },
      ],
    });
    const asked = await post(leadA, '/requests', { kind: 'hit_removal', hitId: hit.id, reason: 'He was in hospital' });
    expect(asked.status).toBe(201);
    expect(asked.body).toMatchObject({ routeReason: 'third_hit', where: 'with_manager' });
    expect((await waiting(leadA)).some((row) => row.ref === asked.body.ref)).toBe(false);
    expect((await waiting(managerA)).find((row) => row.ref === asked.body.ref)?.whyWithYou).toBe('third_hit');
  });

  it('changes a day at once for the Team Lead, but sends the 3rd change in a month to the Manager, who can overturn it', async () => {
    at(2027, 5, 10, 12);
    const days = [];
    for (const date of ['2027-05-03', '2027-05-04', '2027-05-05']) {
      days.push(
        await prisma.attendanceDay.create({
          data: {
            staffId: agentA1.id,
            date: new Date(`${date}T00:00:00.000Z`),
            dayType: 'half',
            loginAt: new Date(`${date}T04:00:00.000Z`),
            logoutAt: new Date(`${date}T08:30:00.000Z`),
            productionSeconds: 4 * 3600 + 600,
          },
        }),
      );
    }
    const first = await post(leadA, '/requests', { kind: 'day_change', dayId: days[0].id, dayType: 'full', reason: 'Calling system down 35 min' });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ status: 'approved', where: 'decided' });
    expect((await prisma.attendanceDay.findUniqueOrThrow({ where: { id: days[0].id } })).dayType).toBe('full');
    const second = await post(leadA, '/requests', { kind: 'day_change', dayId: days[1].id, dayType: 'full', reason: 'Outage' });
    expect(second.body.status).toBe('approved');
    const third = await post(leadA, '/requests', { kind: 'day_change', dayId: days[2].id, dayType: 'full', reason: 'Outage again' });
    expect(third.body).toMatchObject({ status: 'pending', routeReason: 'third_day_change', where: 'with_manager' });
    expect((await prisma.attendanceDay.findUniqueOrThrow({ where: { id: days[2].id } })).dayType).toBe('half');
    expect((await post(leadB, '/requests', { kind: 'day_change', dayId: days[2].id, dayType: 'full', reason: 'x' })).status).toBe(403);

    const decidedByLead = ((await get(managerA, '/requests/decided')).body as View[]).find((row) => row.ref === first.body.ref);
    expect(decidedByLead).toMatchObject({ canOverturn: true });
    const undo = await post(managerA, `/requests/${first.body.ref}/overturn`, { reason: 'Worked only 4h 10m' });
    expect(undo.status).toBe(200);
    expect(undo.body.status).toBe('rejected');
    expect((await prisma.attendanceDay.findUniqueOrThrow({ where: { id: days[0].id } })).dayType).toBe('half');
    // The CEO only overturns a Manager's decision, never a Team Lead's directly.
    const second2 = ((await get(ceo, '/requests/decided')).body as View[]).find((row) => row.ref === second.body.ref);
    expect(second2?.canOverturn).toBe(false);
  });

  it("lets a Team Lead ask the Manager to change a target; the Manager's approval sets it", async () => {
    at(2027, 5, 10, 12);
    expect((await post(leadA, '/requests', { kind: 'target_change', staffId: agentB1.id, metric: 'candidatesActivated', to: 50, reason: 'x' })).status).toBe(403);
    expect((await post(agentA1, '/requests', { kind: 'target_change', staffId: agentA1.id, metric: 'candidatesActivated', to: 50, reason: 'x' })).status).toBe(403);
    const asked = await post(leadA, '/requests', { kind: 'target_change', staffId: agentA1.id, metric: 'candidatesActivated', to: 50, reason: 'Doing well' });
    expect(asked.status).toBe(201);
    expect(asked.body).toMatchObject({ routeReason: 'target_change', where: 'with_manager' });
    expect((await post(leadA, `/requests/${asked.body.ref}/decide`, { decision: 'approved' })).status).toBe(403);
    expect((await post(managerB, `/requests/${asked.body.ref}/decide`, { decision: 'approved' })).status).toBe(404);
    const ok = await post(managerA, `/requests/${asked.body.ref}/decide`, { decision: 'approved', reason: 'Fine' });
    expect(ok.status).toBe(200);
    const target = await prisma.target.findUniqueOrThrow({ where: { staffId_year_month: { staffId: agentA1.id, year: 2027, month: 5 } } });
    expect(target.candidatesActivated).toBe(50);
  });

  it('rings the bell of whoever the request is with', async () => {
    at(2027, 5, 10, 12);
    const { hit } = await seekerWithHit(agentA2, 3);
    const asked = await post(agentA2, '/requests', { kind: 'hit_removal', hitId: hit.id, reason: 'Wrong number' });
    const bell = await prisma.notification.findFirst({ where: { recipientStaffId: leadA.id, kind: 'staff_request', subjectId: asked.body.id, clearedAt: null } });
    expect(bell?.link).toBe(`/team-lead/requests/${asked.body.ref}`);
    await post(leadA, `/requests/${asked.body.ref}/decide`, { decision: 'rejected', reason: 'The hit stands' });
    const cleared = await prisma.notification.findFirst({ where: { recipientStaffId: leadA.id, kind: 'staff_request', subjectId: asked.body.id } });
    expect(cleared?.clearedAt).not.toBeNull();
    expect(cleared?.clearedByStaffId).toBe(leadA.id);
  });

  describe('review flags: scope and escalation', () => {
    let short: { id: string };
    let money: { id: string };
    let bypass: { id: string };

    beforeAll(async () => {
      short = await prisma.reviewFlag.create({ data: { code: `RF-RQ-${stamp}-1`, kind: 'visit_short', subjectType: 'business_visit', subjectId: 'v1', raisedForStaffId: agentA2.id } });
      money = await prisma.reviewFlag.create({ data: { code: `RF-RQ-${stamp}-2`, kind: 'payment_mismatch', subjectType: 'payment', subjectId: 'p1', raisedForStaffId: agentA2.id, ownerRole: 'ceo' } });
      bypass = await prisma.reviewFlag.create({ data: { code: `RF-RQ-${stamp}-3`, kind: 'bypass_suspected', subjectType: 'business', subjectId: 'b1', raisedForStaffId: agentA2.id, ownerRole: 'ceo' } });
      flagIds.push(short.id, money.id, bypass.id);
    });

    it("shows a Team Lead only their team's flags and a Manager only their tree, never money flags", async () => {
      const lead = (await get(leadA, '/requests/flags?status=open')).body as Array<{ id: string; canResolve: boolean; canEscalate: boolean; ownerRole: string }>;
      expect(lead.find((f) => f.id === short.id)).toMatchObject({ ownerRole: 'team_lead', canResolve: true, canEscalate: true });
      expect(lead.find((f) => f.id === bypass.id)).toMatchObject({ ownerRole: 'ceo', canResolve: false, canEscalate: false });
      expect(lead.some((f) => f.id === money.id)).toBe(false);
      expect(((await get(leadB, '/requests/flags')).body as Array<{ id: string }>).some((f) => f.id === short.id)).toBe(false);
      expect(((await get(managerB, '/requests/flags')).body as Array<{ id: string }>).some((f) => f.id === short.id)).toBe(false);
      expect(((await get(managerA, '/requests/flags')).body as Array<{ id: string }>).some((f) => f.id === money.id)).toBe(false);
      // Money and bypass flags never go to a Manager (a Team Lead still sees a bypass flag, which the CEO decides).
      expect(((await get(managerA, '/requests/flags')).body as Array<{ id: string }>).some((f) => f.id === bypass.id)).toBe(false);
      expect(((await get(ceo, '/requests/flags')).body as Array<{ id: string }>).some((f) => f.id === money.id)).toBe(true);
    });

    it('moves a flag up one level at a time: Team Lead → Manager → CEO', async () => {
      expect((await post(leadA, `/requests/flags/${short.id}/escalate`, {})).status).toBe(400);
      const toManager = await post(leadA, `/requests/flags/${short.id}/escalate`, { note: 'Second short visit this week' });
      expect(toManager.status).toBe(200);
      expect(toManager.body).toMatchObject({ ownerRole: 'manager', canResolve: false, canEscalate: false });
      expect((await post(leadA, `/requests/flags/${short.id}/resolve`, { resolution: 'ok' })).status).toBe(403);
      const bell = await prisma.notification.findFirst({ where: { recipientStaffId: managerA.id, subjectId: short.id, clearedAt: null } });
      expect(bell).not.toBeNull();
      const toCeo = await post(managerA, `/requests/flags/${short.id}/escalate`, { note: 'Pattern' });
      expect(toCeo.body.ownerRole).toBe('ceo');
      expect((await post(managerA, `/requests/flags/${short.id}/resolve`, { resolution: 'ok' })).status).toBe(403);
      expect([403, 404]).toContain((await post(managerA, `/requests/flags/${bypass.id}/resolve`, { resolution: 'ok' })).status);
      const done = await post(ceo, `/requests/flags/${short.id}/resolve`, { resolution: 'Spoke to him' });
      expect(done.status).toBe(200);
      expect(done.body.status).toBe('resolved');
    });
  });

  describe('Manager request details: send back to the Team Lead, and approving part of a leave (MG-Req-Sneha, MG-Req-Vikram)', () => {
    type Detail = View & {
      canSendBack: boolean;
      canApprovePart: boolean;
      summary: string;
      sentBack: { by: { id: string } | null; note: string | null } | null;
      history: Array<{ at: string; text: string }>;
    };

    it('more than 3 planned days goes to the Manager, who can send it back; the Team Lead still cannot approve past 3; the Manager approves 3 of 5', async () => {
      at(2027, 6, 1, 10);
      const agent = await make('call_agent', 'SBRQ', leadA.id);
      const asked = await post(agent, '/attendance/leave', { kind: 'casual', fromDate: '2027-06-21', toDate: '2027-06-25', reason: "Sister's wedding" });
      expect(asked.status).toBe(201);
      expect(asked.body).toMatchObject({ routedToRole: 'manager', routeReason: 'over_limit', days: 5 });
      const ref = `leave.${asked.body.id}`;

      const mine = (await waiting(managerA)).find((row) => row.ref === ref) as Detail;
      expect(mine).toMatchObject({ whyWithYou: 'over_limit', canDecide: true, canSendBack: true, canApprovePart: true });
      expect(((await get(leadA, `/requests/${ref}`)).body as Detail).canSendBack).toBe(false);

      // Only the person's Manager sends it back, always with a note.
      expect((await post(leadA, `/requests/${ref}/send-back`, { note: 'x' })).status).toBe(403);
      expect((await post(agent, `/requests/${ref}/send-back`, { note: 'x' })).status).toBe(403);
      expect((await post(managerB, `/requests/${ref}/send-back`, { note: 'x' })).status).toBe(404);
      expect((await post(managerA, `/requests/${ref}/send-back`, {})).status).toBe(400);

      at(2027, 6, 1, 12);
      const back = await post(managerA, `/requests/${ref}/send-back`, { note: 'Check who covers North that week' });
      expect(back.status).toBe(200);
      expect(back.body).toMatchObject({ status: 'pending', where: 'with_team_lead', routeReason: 'sent_back', canSendBack: false });
      expect((back.body as Detail).sentBack).toMatchObject({ by: { id: managerA.id }, note: 'Check who covers North that week' });

      expect((await waiting(leadA)).find((row) => row.ref === ref)).toMatchObject({ whyWithYou: 'sent_back', canDecide: true, canForward: true });
      expect((await waiting(managerA)).some((row) => row.ref === ref)).toBe(false);
      const audit = await prisma.auditLog.findFirst({ where: { action: 'attendance.leave_sent_back', actorId: managerA.id, entityCode: agent.code } });
      expect(audit?.reason).toBe('Check who covers North that week');
      // The Team Lead's bell rings; the Manager's clears.
      const leadBell = await prisma.notification.findFirst({ where: { recipientStaffId: leadA.id, subjectId: asked.body.id, clearedAt: null } });
      expect(leadBell?.body).toBe('Sent back by the Manager');
      expect(await prisma.notification.count({ where: { recipientStaffId: managerA.id, subjectId: asked.body.id, clearedAt: null } })).toBe(0);
      const history = ((await get(managerA, `/requests/${ref}`)).body as Detail).history.map((h) => h.text);
      expect(history.some((text) => text.startsWith('Sent back to the Team Lead by') && text.includes('Check who covers North that week'))).toBe(true);

      // Still the guide's rule: a Team Lead never approves past 3 planned days in a month.
      const tooMany = await post(leadA, `/requests/${ref}/decide`, { decision: 'approved', reason: 'Fine' });
      expect(tooMany.status).toBe(403);
      expect(tooMany.body.message).toMatch(/only the Manager approves/);
      const again = await post(leadA, `/requests/${ref}/forward`, { note: 'Over 3 days — yours' });
      expect(again.status).toBe(200);
      expect(again.body.where).toBe('with_manager');

      // Part approval: inside the dates, with a reason for the days not approved.
      const part = { decision: 'approved', fromDate: '2027-06-21', toDate: '2027-06-23' };
      expect((await post(managerA, `/requests/${ref}/decide`, part)).status).toBe(400);
      expect((await post(managerA, `/requests/${ref}/decide`, { ...part, fromDate: '2027-06-20', reason: 'x' })).status).toBe(400);
      expect((await post(managerA, `/requests/${ref}/decide`, { ...part, decision: 'rejected', reason: 'x' })).status).toBe(400);
      const ok = await post(managerA, `/requests/${ref}/decide`, { ...part, reason: 'Three days; Arun covers his calls' });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ status: 'approved', details: { approvedFromDate: '2027-06-21', approvedToDate: '2027-06-23', approvedDays: 3, days: 5 } });
      expect(ok.body.summary).toContain('3 approved');

      const days = await prisma.attendanceDay.findMany({ where: { staffId: agent.id, leaveRequestId: asked.body.id }, orderBy: { date: 'asc' } });
      expect(days.map((d) => d.date.toISOString().slice(0, 10))).toEqual(['2027-06-21', '2027-06-22', '2027-06-23']);
      expect(days.every((d) => d.dayType === 'leave' && d.leaveKind === 'casual')).toBe(true);
      const row = await prisma.leaveRequest.findUniqueOrThrow({ where: { id: asked.body.id } });
      expect(row.paidDays + row.unpaidDays).toBe(3);
      const decidedHistory = ((await get(managerA, `/requests/${ref}`)).body as Detail).history.map((h) => h.text);
      expect(decidedHistory.some((text) => text.startsWith('3 of 5 days approved, the rest rejected'))).toBe(true);
      const mineList = (await get(agent, '/attendance/requests/mine')).body as Array<{ id: string; approvedDays: number | null }>;
      expect(mineList.find((r) => r.id === asked.body.id)?.approvedDays).toBe(3);
      const decidedAudit = await prisma.auditLog.findFirst({ where: { action: 'attendance.leave_approved', actorId: managerA.id, entityCode: agent.code } });
      expect(decidedAudit?.after).toMatchObject({ approvedDays: 3, rejectedDays: 2 });
    });

    it("sends back a correction that reached the Manager after 24 hours; the Team Lead's 24 hours start again", async () => {
      const agent = await make('field_agent', 'SBCRQ', leadA.id);
      at(2027, 6, 8, 10);
      const asked = await post(agent, '/attendance/corrections', { date: '2027-06-07', from: '09:30', to: '10:15', status: 'available', reason: 'System down' });
      expect(asked.status).toBe(201);
      const ref = `correction.${asked.body.id}`;
      at(2027, 6, 9, 11);
      expect((await waiting(managerA)).find((row) => row.ref === ref)).toMatchObject({ whyWithYou: 'team_lead_24h', canSendBack: true });
      const back = await post(managerA, `/requests/${ref}/send-back`, { note: 'Ravi saw it, he can decide' });
      expect(back.status).toBe(200);
      expect(back.body.where).toBe('with_team_lead');
      at(2027, 6, 10, 10, 59);
      expect((await waiting(managerA)).some((row) => row.ref === ref)).toBe(false);
      at(2027, 6, 10, 11, 0);
      expect((await waiting(managerA)).find((row) => row.ref === ref)?.whyWithYou).toBe('team_lead_24h');
      const decided = await post(leadA, `/requests/${ref}/decide`, { decision: 'approved', reason: 'Confirmed' });
      expect(decided.status).toBe(200);
      expect((await post(managerA, `/requests/${ref}/send-back`, { note: 'late' })).status).toBe(409);
    });

    it("cannot send back a Team Lead's own leave (no Team Lead above it), or kinds other than leave and corrections", async () => {
      at(2027, 6, 2, 10);
      const own = await post(leadA, '/attendance/leave', { kind: 'casual', fromDate: '2027-06-28', toDate: '2027-06-28', reason: 'Family' });
      const ref = `leave.${own.body.id}`;
      expect(((await waiting(managerA)).find((row) => row.ref === ref) as Detail).canSendBack).toBe(false);
      expect((await post(managerA, `/requests/${ref}/send-back`, { note: 'x' })).status).toBe(400);
      expect((await post(managerA, `/requests/device.not-a-device/send-back`, { note: 'x' })).status).toBe(400);
    });
  });

  describe('T-Req-Sneha: her follow-ups on the leave days go to a teammate, and come back after', () => {
    let taskCounter = 0;
    async function task(owner: Person, dueAt: string) {
      taskCounter += 1;
      return prisma.followUpTask.create({
        data: {
          code: `FU-RQ-${stamp}-${taskCounter}`,
          kind: 'not_selected_day_7',
          subjectType: 'job_seeker',
          subjectId: `seeker-${taskCounter}`,
          dueAt: new Date(dueAt),
          assignedStaffId: owner.id,
        },
      });
    }

    it('shows the follow-ups planned for her, moves them to the picked teammate (audited), and moves pending ones back after the leave', async () => {
      const deepa = await make('call_agent', 'CAA3RQ', leadA.id);
      const rahul = await make('call_agent', 'CAA4RQ', leadA.id);
      at(2027, 6, 1, 10);
      const res = await post(agentA1, '/attendance/leave', { kind: 'emergency', fromDate: '2027-06-09', toDate: '2027-06-09', reason: 'Fever' });
      expect(res.status).toBe(201);
      const ref = `leave.${res.body.id}`;
      const morning = await task(agentA1, '2027-06-09T05:30:00.000Z');
      const evening = await task(agentA1, '2027-06-09T12:30:00.000Z');
      const nextDay = await task(agentA1, '2027-06-10T05:30:00.000Z');

      const detail = await get(leadA, `/requests/${ref}`);
      expect(detail.status).toBe(200);
      expect(detail.body.followUps.planned).toBe(2);
      const mates = detail.body.followUps.teammates.map((m: { id: string }) => m.id);
      expect(mates).toEqual(expect.arrayContaining([deepa.id, rahul.id]));
      // Same role and same team only: not the field agent, not another team.
      expect(mates).not.toContain(agentA2.id);
      expect(mates).not.toContain(agentB1.id);

      // Someone outside the team is refused and nothing is decided.
      const wrong = await post(leadA, `/requests/${ref}/decide`, { decision: 'approved', followUps: { mode: 'teammate', staffId: agentB1.id } });
      expect(wrong.status).toBe(400);
      expect((await get(leadA, `/requests/${ref}`)).body.status).toBe('pending');
      expect((await post(leadA, `/requests/${ref}/decide`, { decision: 'approved', followUps: { mode: 'teammate' } })).status).toBe(400);

      const ok = await post(leadA, `/requests/${ref}/decide`, { decision: 'approved', followUps: { mode: 'teammate', staffId: deepa.id } });
      expect(ok.status).toBe(200);
      const owners = async () =>
        Object.fromEntries(
          (await prisma.followUpTask.findMany({ where: { id: { in: [morning.id, evening.id, nextDay.id] } } })).map((t) => [t.id, t.assignedStaffId]),
        );
      expect(await owners()).toEqual({ [morning.id]: deepa.id, [evening.id]: deepa.id, [nextDay.id]: agentA1.id });
      const audit = await prisma.auditLog.findFirst({ where: { actorId: leadA.id, action: 'follow_up.handed_over' }, orderBy: { createdAt: 'desc' } });
      expect(audit).not.toBeNull();
      expect((await get(leadA, `/requests/${ref}`)).body.followUps.handedOver).toMatchObject({ count: 2, returned: 0 });

      const handovers = app.get(FollowUpHandoverService);
      // During the leave nothing comes back.
      expect(await handovers.returnAfterLeave(new Date('2027-06-09T12:00:00.000Z'))).toMatchObject({ returned: 0 });
      // Deepa makes one call; after the leave the other one goes back to her.
      await prisma.followUpTask.update({ where: { id: morning.id }, data: { status: 'done', completedAt: new Date('2027-06-09T06:00:00.000Z') } });
      expect(await handovers.returnAfterLeave(new Date('2027-06-09T18:30:00.000Z'))).toMatchObject({ returned: 1 });
      expect(await owners()).toEqual({ [morning.id]: deepa.id, [evening.id]: agentA1.id, [nextDay.id]: agentA1.id });
      expect(await prisma.followUpHandover.findFirst({ where: { followUpTaskId: morning.id } })).toMatchObject({ returnOutcome: 'done_by_teammate' });
      expect(await prisma.auditLog.findFirst({ where: { action: 'follow_up.handed_back', entityCode: agentA1.code } })).not.toBeNull();
      // Safe to repeat.
      expect(await handovers.returnAfterLeave(new Date('2027-06-10T18:30:00.000Z'))).toMatchObject({ returned: 0 });
    });

    it('shares them between the teammates, or keeps them for her return', async () => {
      at(2027, 6, 7, 10);
      const shared1 = await post(agentA1, '/attendance/leave', { kind: 'casual', fromDate: '2027-06-16', toDate: '2027-06-16', reason: 'Family' });
      expect(shared1.status).toBe(201);
      const a = await task(agentA1, '2027-06-16T05:30:00.000Z');
      const b = await task(agentA1, '2027-06-16T06:30:00.000Z');
      const ok = await post(leadA, `/requests/leave.${shared1.body.id}/decide`, { decision: 'approved', followUps: { mode: 'share' } });
      expect(ok.status).toBe(200);
      const rows = await prisma.followUpTask.findMany({ where: { id: { in: [a.id, b.id] } } });
      const takers = new Set(rows.map((r) => r.assignedStaffId));
      expect(takers.size).toBe(2);
      expect(takers.has(agentA1.id)).toBe(false);

      const kept = await post(agentA1, '/attendance/leave', { kind: 'casual', fromDate: '2027-06-23', toDate: '2027-06-23', reason: 'Exam' });
      const c = await task(agentA1, '2027-06-23T05:30:00.000Z');
      expect((await post(leadA, `/requests/leave.${kept.body.id}/decide`, { decision: 'approved', followUps: { mode: 'keep' } })).status).toBe(200);
      expect((await prisma.followUpTask.findUniqueOrThrow({ where: { id: c.id } })).assignedStaffId).toBe(agentA1.id);
    });

    it('H1: waits while she is off again, and keeps them with the teammate when she is no longer active', async () => {
      const handovers = app.get(FollowUpHandoverService);
      const owner = await make('call_agent', 'CAH1RQ', leadA.id);
      const gone = await make('call_agent', 'CAH2RQ', leadA.id);
      const mate = await make('call_agent', 'CAH3RQ', leadA.id);
      const leave = (staffId: string, day: string) =>
        prisma.leaveRequest.create({
          data: { staffId, kind: 'casual', fromDate: new Date(`${day}T00:00:00.000Z`), toDate: new Date(`${day}T00:00:00.000Z`), days: 1, reason: 'Test', status: 'approved', routedToRole: 'team_lead', routedToStaffId: leadA.id, routeReason: 'team_lead', decidedAt: new Date('2027-07-01T05:00:00.000Z'), decidedByStaffId: leadA.id, decidedByRole: 'team_lead' },
        });
      const first = await leave(owner.id, '2027-07-05');
      const t1 = await task(owner, '2027-07-05T06:00:00.000Z');
      expect(await handovers.handOver(leadA.id, first.id, { mode: 'teammate', staffId: mate.id }, new Date('2027-07-01T05:00:00.000Z'))).toMatchObject({ moved: 1 });
      // A second leave the next day: on the 6th the task stays with the teammate.
      await leave(owner.id, '2027-07-06');
      await handovers.returnAfterLeave(new Date('2027-07-05T19:00:00.000Z'));
      expect((await prisma.followUpTask.findUniqueOrThrow({ where: { id: t1.id } })).assignedStaffId).toBe(mate.id);
      expect((await prisma.followUpHandover.findFirstOrThrow({ where: { followUpTaskId: t1.id } })).returnedAt).toBeNull();
      // On the 7th she is back: it returns to her.
      await handovers.returnAfterLeave(new Date('2027-07-06T19:00:00.000Z'));
      expect((await prisma.followUpTask.findUniqueOrThrow({ where: { id: t1.id } })).assignedStaffId).toBe(owner.id);

      const third = await leave(gone.id, '2027-07-12');
      const t2 = await task(gone, '2027-07-12T06:00:00.000Z');
      await handovers.handOver(leadA.id, third.id, { mode: 'teammate', staffId: mate.id }, new Date('2027-07-08T05:00:00.000Z'));
      await prisma.staff.update({ where: { id: gone.id }, data: { status: 'deactivated' } });
      await handovers.returnAfterLeave(new Date('2027-07-12T19:00:00.000Z'));
      expect((await prisma.followUpTask.findUniqueOrThrow({ where: { id: t2.id } })).assignedStaffId).toBe(mate.id);
      expect(await prisma.followUpHandover.findFirst({ where: { followUpTaskId: t2.id } })).toMatchObject({ returnOutcome: 'kept_owner_inactive' });
    });
  });
});
