import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { QualitySummaryService } from './quality-summary.service';

jest.setTimeout(180000);

const shared = { at: new Date('2027-06-15T06:00:00.000Z') };
class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}

type Person = { id: string; role: string; code: string };

describe('Monday and monthly quality summary bells', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let summaries: QualitySummaryService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const calls: string[] = [];
  let n = 0;
  let manager: Person;
  let lead: Person;
  let agent: Person;
  let quiet: Person;
  let gone: Person;

  const token = (p: Person) => jwt.sign({ sub: p.id, email: `${p.id}@laboura.local`, role: p.role, code: p.code });
  const monday = new Date('2027-06-14T04:00:00.000Z'); // 9:30 IST on Monday 14 Jun
  const tuesday = new Date('2027-06-15T04:00:00.000Z');
  const firstOfMonth = new Date('2027-07-01T04:00:00.000Z');

  async function make(role: string, prefix: string, reportsToId?: string, status = 'active'): Promise<Person> {
    const row = await prisma.staff.create({
      data: { code: `${prefix}-${stamp}-${staffIds.length}`, name: `${prefix} Person`, email: `${prefix.toLowerCase()}.${staffIds.length}.${stamp}@laboura.local`, passwordHash: 'hash', role, status, teamLeadId: role === 'call_agent' ? (reportsToId ?? null) : null, reportsToId: reportsToId ?? null },
    });
    staffIds.push(row.id);
    return row;
  }

  async function audit(of: Person, by: Person, score: number, at: string, answers: Record<string, string> | null, criticalFails: string[] = []) {
    n += 1;
    const c = await prisma.callRecord.create({
      data: { code: `CR-QS-${stamp}-${n}`, provider: 'mock', providerCallId: `qs-${stamp}-${n}`, staffId: of.id, direction: 'outbound', providerStatus: 'completed', answered: true, durationSec: 120, createdAt: new Date(at), startedAt: new Date(at) },
    });
    calls.push(c.id);
    await prisma.callQualityScore.create({
      data: { callRecordId: c.id, staffId: of.id, scoredByStaffId: by.id, checks: [], score, criticalFails, auditType: by.role === 'manager' ? 'manager' : 'team_lead', formVersion: answers ? 2 : null, answers: answers ?? undefined, createdAt: new Date(at), sharedAt: new Date(at) },
    });
  }

  const bells = (p: Person, kind: string) => prisma.notification.findMany({ where: { recipientStaffId: p.id, kind } });

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useClass(FixedClock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    summaries = app.get(QualitySummaryService);
    manager = await make('manager', 'MGQS');
    lead = await make('team_lead', 'TLQS', manager.id);
    agent = await make('call_agent', 'CAQS', lead.id);
    quiet = await make('call_agent', 'CAQQ', lead.id);
    gone = await make('call_agent', 'CAQG', lead.id, 'deactivated');
    // last week (7 to 13 Jun): two audits for the agent, one with a missed question; one for the Team Lead from the Manager
    await audit(agent, lead, 90, '2027-06-08T05:00:00.000Z', { A1: 'yes', A2: 'no' });
    await audit(agent, lead, 70, '2027-06-10T05:00:00.000Z', { A1: 'partly', A2: 'no' });
    await audit(lead, manager, 80, '2027-06-09T05:00:00.000Z', null);
    await audit(gone, lead, 50, '2027-06-09T05:00:00.000Z', null);
    // the week before and this week must not count toward last week
    await audit(agent, lead, 10, '2027-06-02T05:00:00.000Z', null);
    await audit(agent, lead, 20, '2027-06-14T09:00:00.000Z', null, ['X1']);
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } });
    await prisma.callQualityScore.deleteMany({ where: { callRecordId: { in: calls } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: calls } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('on a Monday each person with reviews last week gets one bell with the count, average and most missed point', async () => {
    const res = await summaries.run(monday);
    expect(res.weekly).toBeGreaterThanOrEqual(2);
    const mine = await bells(agent, 'quality_weekly_summary');
    expect(mine).toHaveLength(1);
    expect(mine[0].title).toMatch(/^Last week: 2 reviews, average 80 \(pass 80\)\. Most missed: A2 \(.+\)\. 0 fails\.$/);
    expect(mine[0].link).toBe('/call-agent/quality');
    const lead1 = await bells(lead, 'quality_weekly_summary');
    expect(lead1).toHaveLength(1);
    expect(lead1[0].title).toContain('Last week: 1 review, average 80');
    expect(lead1[0].link).toBe('/team-lead/my-quality');
  });

  it('nobody without a review last week, a deactivated person, or the Manager gets one; running again does not double it', async () => {
    expect(await bells(quiet, 'quality_weekly_summary')).toHaveLength(0);
    expect(await bells(gone, 'quality_weekly_summary')).toHaveLength(0);
    expect(await bells(manager, 'quality_weekly_summary')).toHaveLength(0);
    await summaries.run(monday);
    expect(await bells(agent, 'quality_weekly_summary')).toHaveLength(1);
  });

  it('on a Tuesday that is not the 1st nothing is sent; on the 1st the month is told, with the critical fail counted', async () => {
    const before = await prisma.notification.count({ where: { recipientStaffId: { in: staffIds } } });
    expect(await summaries.run(tuesday)).toEqual({ weekly: 0, monthly: 0 });
    expect(await prisma.notification.count({ where: { recipientStaffId: { in: staffIds } } })).toBe(before);
    const res = await summaries.run(firstOfMonth);
    expect(res.monthly).toBeGreaterThanOrEqual(2);
    const month = await bells(agent, 'quality_monthly_summary');
    expect(month).toHaveLength(1);
    expect(month[0].title).toMatch(/^Last month: 4 reviews, average 48 \(pass 80\)\..* 1 fail\.$/);
  });

  it('opening My quality clears the summary bells and shows last week and last month at the top', async () => {
    shared.at = new Date('2027-06-15T06:00:00.000Z');
    const res = await request(app.getHttpServer()).get('/me/quality').set('Authorization', `Bearer ${token(agent)}`);
    expect(res.status).toBe(200);
    expect(res.body.summary.lastWeek).toMatchObject({ from: '2027-06-07', to: '2027-06-13', count: 2, average: 80, criticalFails: 0 });
    expect(res.body.summary.lastWeek.text).toMatch(/^Last week: 2 reviews, average 80/);
    expect(res.body.summary.lastMonth.label).toBe('2027-05');
    const open = await prisma.notification.count({ where: { recipientStaffId: agent.id, kind: { in: ['quality_weekly_summary', 'quality_monthly_summary'] }, clearedAt: null } });
    expect(open).toBe(0);
  });
});
