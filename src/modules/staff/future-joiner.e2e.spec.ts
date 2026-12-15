import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceDaysService } from '../attendance/attendance-days.service';
import { LeaveService } from '../attendance/leave.service';
import { PayrollService } from '../finance/payroll.service';
import { ManagerTreeService } from '../screens-manager/manager-tree.service';
import { TeamLeadScreensService } from '../screens-team-lead/team-lead-screens.service';
import { isFutureJoiner, istToday, notFutureJoiner } from './future-joiner';

/**
 * A person whose employee record is made ("Make employee record", 15 Dec 2026) but whose joining day is ahead has no
 * login and no work. This proves they do not show on attendance, leave, the salary sheet, the Team Lead's team, the
 * Manager's agents, the leaderboard or targets before the joining date, and do once it has come.
 */
describe('a future joiner is not counted before the joining day', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const ids: string[] = [];
  const people: Record<string, { id: string; code: string }> = {};
  const tokens: Record<string, string> = {};
  let counter = 0;
  const isoDay = (offsetDays: number) => new Date(istToday().getTime() + offsetDays * 86_400_000).toISOString().slice(0, 10);

  async function make(role: string, key: string, extra: Record<string, unknown> = {}) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `FJ-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `FJ ${key} ${stamp}`,
        email: `fj-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Fj-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: 'active',
        ...extra,
      },
    });
    ids.push(staff.id);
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
    await make('ceo', 'ceo');
    const manager = await make('manager', 'manager', { reportsToId: people.ceo.id });
    const lead = await make('team_lead', 'lead', { reportsToId: manager.id });
    const base = { teamLeadId: lead.id, reportsToId: lead.id, status: 'pending_invite' };
    await make('call_agent', 'future', { ...base, joinedOn: new Date(`${isoDay(60)}T00:00:00Z`) });
    await make('call_agent', 'today', { ...base, joinedOn: new Date(`${isoDay(0)}T00:00:00Z`) });
    await make('call_agent', 'joined', { ...base, joinedOn: new Date(`${isoDay(-3)}T00:00:00Z`) });
    await make('call_agent', 'undated', { ...base });
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.leaveAccrual.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.staff.updateMany({ where: { id: { in: ids } }, data: { teamLeadId: null, reportsToId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  it('the rule: only a not-yet-signed-in person with a joining day after today is a future joiner', () => {
    const now = new Date();
    expect(isFutureJoiner({ status: 'pending_invite', joinedOn: new Date(`${isoDay(1)}T00:00:00Z`) }, now)).toBe(true);
    expect(isFutureJoiner({ status: 'pending_invite', joinedOn: new Date(`${isoDay(0)}T00:00:00Z`) }, now)).toBe(false);
    expect(isFutureJoiner({ status: 'pending_invite', joinedOn: null }, now)).toBe(false);
    expect(isFutureJoiner({ status: 'active', joinedOn: new Date(`${isoDay(5)}T00:00:00Z`) }, now)).toBe(false);
  });

  it('the filter leaves out only the future joiner', async () => {
    const found = await prisma.staff.findMany({ where: { id: { in: ids }, ...notFutureJoiner() }, select: { id: true } });
    const got = new Set(found.map((f) => f.id));
    expect(got.has(people.future.id)).toBe(false);
    for (const key of ['today', 'joined', 'undated', 'lead', 'manager']) expect(got.has(people[key].id)).toBe(true);
  });

  it('no absent mark and no leave for a future joiner', async () => {
    const days = app.get(AttendanceDaysService);
    const leave = app.get(LeaveService);
    await days.markAbsentDays(new Date(`${isoDay(-1)}T00:00:00Z`), [people.future.id]);
    expect(await prisma.attendanceDay.count({ where: { staffId: people.future.id } })).toBe(0);
    expect(await leave.ensureAccrued(people.future.id)).toBe(0);
    expect(await prisma.leaveAccrual.count({ where: { staffId: people.future.id } })).toBe(0);
  });

  it('is not on this month\'s salary sheet while the joining date is in a later month', async () => {
    const payroll = app.get(PayrollService);
    const month = isoDay(0).slice(0, 7);
    const sheet = await payroll.sheet(month);
    const text = JSON.stringify(sheet);
    expect(text).not.toContain(people.future.id);
    expect(text).not.toContain(people.future.code);
  });

  it('is not in the Team Lead\'s team, the Manager\'s agents, the leaderboard or the targets before the joining day', async () => {
    const lead = app.get(TeamLeadScreensService);
    const team = await lead.members({ id: people.lead.id, role: 'team_lead' } as never);
    const teamIds = team.map((m) => m.id);
    expect(teamIds).not.toContain(people.future.id);
    expect(teamIds).toEqual(expect.arrayContaining([people.today.id, people.joined.id, people.undated.id]));

    const tree = await app.get(ManagerTreeService).load(people.manager.id);
    expect(tree.agents.map((a) => a.id)).not.toContain(people.future.id);
    expect(tree.trackedIds).not.toContain(people.future.id);
    expect(tree.agents.map((a) => a.id)).toEqual(expect.arrayContaining([people.joined.id]));

    const board = await request(app.getHttpServer()).get('/ceo/leaderboard').set({ Authorization: `Bearer ${tokens.ceo}` }).expect(200);
    const boardIds = board.body.leaderboard.map((r: { staff: { id: string } }) => r.staff.id);
    expect(boardIds).not.toContain(people.future.id);
    expect(boardIds).toContain(people.joined.id);

    const now = new Date();
    const targets = await request(app.getHttpServer()).get(`/ceo/targets?year=${now.getUTCFullYear()}&month=${now.getUTCMonth() + 1}`).set({ Authorization: `Bearer ${tokens.ceo}` }).expect(200);
    expect(JSON.stringify(targets.body)).not.toContain(people.future.id);
  });
});
