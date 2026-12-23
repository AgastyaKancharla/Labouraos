import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { QUALITY_QUESTIONS } from './quality';

jest.setTimeout(180000);

// Wednesday 9 Jun 2027, noon IST. The week is Monday 7 Jun 00:00 IST (= Sun 6 Jun 18:30 UTC) to Sunday 13 Jun.
const shared = { at: new Date('2027-06-09T06:30:00.000Z') };
class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}
const MONDAY_START = new Date('2027-06-06T18:30:00.000Z');

type Person = { id: string; role: string; code: string };
const allYes = () => Object.fromEntries(QUALITY_QUESTIONS.map((q) => [q.key, 'yes']));

describe('CEO weekly quality picks', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const calls: string[] = [];
  const seekerIds: string[] = [];
  let n = 0;
  let ceo: Person;
  let manager: Person;
  let lead: Person;
  let agent: Person;
  let quiet: Person;

  const token = (p: Person) => jwt.sign({ sub: p.id, email: `${p.id}@laboura.local`, role: p.role, code: p.code });
  const get = (p: Person, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token(p)}`);
  const post = (p: Person, path: string, body: Record<string, unknown> = {}) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${token(p)}`).send(body);

  async function make(role: string, prefix: string, reportsToId?: string): Promise<Person> {
    const row = await prisma.staff.create({
      data: { code: `${prefix}-${stamp}`, name: `${prefix} Person`, email: `${prefix.toLowerCase()}.${stamp}@laboura.local`, passwordHash: 'hash', role, status: 'active', reportsToId: reportsToId ?? null, teamLeadId: role === 'call_agent' ? (reportsToId ?? null) : null, teamName: role === 'team_lead' ? `Team ${prefix}` : null },
    });
    staffIds.push(row.id);
    return row;
  }
  async function seeker(): Promise<string> {
    n += 1;
    const row = await prisma.jobSeeker.create({
      data: { code: `JS-CP-${stamp}-${n}`, name: 'Ravi Kumar', phone: `+9196${stamp.slice(-4)}${String(n).padStart(4, '0')}`, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'active', registeredByStaffId: agent.id, createdAt: shared.at },
    });
    seekerIds.push(row.id);
    return row.id;
  }
  async function call(staff: Person, o: { durationSec?: number; outcome?: string; at?: Date; recorded?: boolean; answered?: boolean; subjectId?: string; direction?: string } = {}) {
    n += 1;
    const at = o.at ?? shared.at;
    const row = await prisma.callRecord.create({
      data: {
        code: `CR-CP-${stamp}-${n}`, provider: 'mock', providerCallId: `cp-${stamp}-${n}`, staffId: staff.id, direction: o.direction ?? 'outbound', providerStatus: 'completed',
        answered: o.answered ?? true, durationSec: o.durationSec ?? 120, subjectType: 'job_seeker', subjectId: o.subjectId ?? (await seeker()),
        agentOutcome: o.outcome ?? null,
        recordingStoragePath: o.recorded === false ? null : `recordings/cp-${stamp}-${n}.mp3`, createdAt: at, startedAt: at,
      },
    });
    calls.push(row.id);
    return row;
  }
  const picksOf = async (path = '/ceo/quality/picks', p: Person = ceo) => (await get(p, path)).body.agents.find((a: { staff: { id: string } }) => a.staff.id === agent.id);

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useClass(FixedClock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await make('ceo', 'CEOCP');
    manager = await make('manager', 'MGRCP', ceo.id);
    lead = await make('team_lead', 'TLCP', manager.id);
    agent = await make('call_agent', 'CACP', lead.id);
    quiet = await make('call_agent', 'CAQCP', lead.id);
  });

  afterAll(async () => {
    await prisma.messageLog.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.callQualityScore.deleteMany({ where: { callRecordId: { in: calls } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: calls } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('is for the CEO only', async () => {
    for (const person of [manager, lead, agent]) {
      expect([person.role, (await get(person, '/ceo/quality/picks')).status]).toEqual([person.role, 403]);
      expect([person.role, (await get(person, `/ceo/quality/picks/${agent.id}`)).status]).toEqual([person.role, 403]);
    }
    expect((await get(ceo, '/ceo/quality/picks')).status).toBe(200);
  });

  it('picks 2 long, 1 short, 1 not interested and 1 payment-link call, the same on every reload', async () => {
    for (let i = 0; i < 4; i += 1) await call(agent, { durationSec: 90 + i });
    await call(agent, { durationSec: 12 });
    await call(agent, { durationSec: 8 });
    await call(agent, { durationSec: 40, outcome: 'not_interested' });
    const paid = await call(agent, { durationSec: 45 });
    await prisma.messageLog.create({ data: { channel: 'whatsapp', template: 'payment_only_link', subjectType: 'job_seeker', subjectId: paid.subjectId as string, status: 'sent', sentAt: shared.at, createdAt: new Date(shared.at.getTime() + 60_000) } });
    // not counted: no recording, not answered, last week (Sunday 23:59 IST), next week (Monday 00:00 IST)
    await call(agent, { recorded: false });
    await call(agent, { answered: false, durationSec: 0 });
    await call(agent, { durationSec: 200, at: new Date(MONDAY_START.getTime() - 60_000) });
    await call(agent, { durationSec: 200, at: new Date(MONDAY_START.getTime() + 7 * 24 * 3600_000) });

    const first = await get(ceo, '/ceo/quality/picks');
    expect(first.status).toBe(200);
    expect(first.body.week).toEqual({ from: '2027-06-07', to: '2027-06-13' });
    expect(first.body.target).toBe(5);
    const mine = first.body.agents.find((a: { staff: { id: string } }) => a.staff.id === agent.id);
    expect(mine).toMatchObject({ target: 5, done: 0, available: 5 });
    expect(mine.picks.map((p: { kind: string }) => p.kind).sort()).toEqual(['long', 'long', 'not_interested', 'payment_link', 'short']);
    expect(mine.picks.find((p: { kind: string }) => p.kind === 'payment_link').callId).toBe(paid.id);
    expect(mine.picks.every((p: { phoneLast4: string; durationSec: number }) => p.phoneLast4.length === 4)).toBe(true);
    expect(JSON.stringify(first.body)).not.toMatch(/amount|rupee|revenue|paise/i);
    // the agent with no calls is listed with nothing to pick
    expect(first.body.agents.find((a: { staff: { id: string } }) => a.staff.id === quiet.id)).toMatchObject({ available: 0, done: 0 });
    // reload: same picks, same order
    const again = await get(ceo, '/ceo/quality/picks');
    expect(again.body.agents.find((a: { staff: { id: string } }) => a.staff.id === agent.id).picks.map((p: { callId: string }) => p.callId)).toEqual(mine.picks.map((p: { callId: string }) => p.callId));
    // one agent
    const one = await get(ceo, `/ceo/quality/picks/${agent.id}`);
    expect(one.status).toBe(200);
    expect(one.body.agents).toHaveLength(1);
    expect(one.body.agents[0].picks.map((p: { callId: string }) => p.callId)).toEqual(mine.picks.map((p: { callId: string }) => p.callId));
    expect((await get(ceo, `/ceo/quality/picks/${lead.id}`)).status).toBe(404);
    expect((await get(ceo, '/ceo/quality/picks?week=nonsense')).status).toBe(400);
  });

  it('week edges: Sunday 23:59 IST is last week, Monday 00:00 IST starts the new one', async () => {
    const lastWeek = await get(ceo, '/ceo/quality/picks/' + agent.id + '?week=2027-06-02');
    expect(lastWeek.body.week).toEqual({ from: '2027-05-31', to: '2027-06-06' });
    expect(lastWeek.body.agents[0].picks).toHaveLength(1);
    const nextWeek = await get(ceo, `/ceo/quality/picks/${agent.id}?week=2027-06-14`);
    expect(nextWeek.body.agents[0].picks).toHaveLength(1);
    const thisWeekIds = (await picksOf()).picks.map((p: { callId: string }) => p.callId);
    expect(thisWeekIds).not.toContain(lastWeek.body.agents[0].picks[0].callId);
    expect(thisWeekIds).not.toContain(nextWeek.body.agents[0].picks[0].callId);
  });

  it('fills the payment-link place with another answered call when none led to a link', async () => {
    for (let i = 0; i < 3; i += 1) await call(quiet, { durationSec: 100 + i });
    await call(quiet, { durationSec: 5 });
    await call(quiet, { durationSec: 70, outcome: 'not_interested' });
    await call(quiet, { durationSec: 50 });
    const res = await get(ceo, `/ceo/quality/picks/${quiet.id}`);
    const kinds = res.body.agents[0].picks.map((x: { kind: string }) => x.kind).sort();
    expect(kinds).toEqual(['long', 'long', 'not_interested', 'random', 'short']);
  });

  it('counts scored picks with the existing audit route and keeps them picked; the CEO cannot audit his own call', async () => {
    const before = await picksOf();
    const target = before.picks[0];
    const saved = await post(ceo, `/ceo/quality/calls/${target.callId}/audit`, { answers: allYes() });
    expect(saved.status).toBe(200);
    const after = await picksOf();
    expect(after.done).toBe(1);
    expect(after.picks.map((x: { callId: string }) => x.callId).sort()).toEqual(before.picks.map((x: { callId: string }) => x.callId).sort());
    expect(after.picks.find((x: { callId: string }) => x.callId === target.callId).scored).toBe(true);
    const own = await call(ceo);
    expect((await post(ceo, `/ceo/quality/calls/${own.id}/audit`, { answers: allYes() })).status).toBe(403);
  });

  it('outgoing and incoming answered calls with a recording are picked alike; an incoming one without a recording is not', async () => {
    const inc = await make('call_agent', 'CAINCP', lead.id);
    const a = await call(inc, { direction: 'inbound', durationSec: 150 });
    const b = await call(inc, { direction: 'inbound', durationSec: 140 });
    const c = await call(inc, { direction: 'outbound', durationSec: 10 });
    const unrecorded = await call(inc, { direction: 'inbound', durationSec: 300, recorded: false });
    const res = await get(ceo, `/ceo/quality/picks/${inc.id}`);
    const ids = res.body.agents[0].picks.map((p: { callId: string }) => p.callId);
    expect(ids).toEqual(expect.arrayContaining([a.id, b.id, c.id]));
    expect(ids).not.toContain(unrecorded.id);
    expect(res.body.agents[0].available).toBe(3);
  });
});
