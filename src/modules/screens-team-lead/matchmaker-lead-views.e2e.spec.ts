import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { isMoneyKey } from '../../common/rbac/money-visibility';
import { PrismaService } from '../../common/prisma/prisma.service';
import { resultChaseFrom } from '../vacancy/interview-result-chase';

jest.setTimeout(240000);

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

/** Every money-looking key in an answer. */
function moneyKeys(data: unknown, path = '$', found: string[] = []): string[] {
  if (Array.isArray(data)) data.forEach((v, i) => moneyKeys(v, `${path}[${i}]`, found));
  else if (data && typeof data === 'object') {
    for (const [k, v] of Object.entries(data)) {
      if (isMoneyKey(k)) found.push(`${path}.${k}`);
      moneyKeys(v, `${path}.${k}`, found);
    }
  }
  return found;
}

/**
 * Matchmaker console PR 7 (owner decision 12 Dec 2026): the Team Lead, Manager and CEO see who recorded each interview result and
 * how, the no-shows an agent recorded from his own call (Team Lead review), and results older than 24 h and fees unpaid past 24 h as
 * counts and ages. Team and tree scope; no money for the Team Lead and the Manager.
 */
describe('Matchmaker lead views', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const ts = Date.now();
  const tail = String(ts).slice(-6);
  const staffIds: string[] = [];
  const people: Record<string, { id: string; token: string }> = {};
  const seekers: string[] = [];
  const businesses: string[] = [];
  const rec: Record<string, string> = {};
  let n = 0;

  async function mk(key: string, role: string, extra: Record<string, unknown> = {}) {
    const staff = await prisma.staff.create({
      data: { code: `LV-${key}-${ts}`, name: `Lv ${key}`, email: `lv_${key}_${ts}@laboura.local`, role, passwordHash: 'hash', status: 'active', ...extra },
    });
    staffIds.push(staff.id);
    const session = await prisma.staffSession.create({
      data: { staffId: staff.id, expiresAt: new Date(Date.now() + 15 * 60 * 1000), absoluteExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000), lastActivityAt: new Date() },
    });
    const payload: JwtPayload = { sub: staff.id, role, email: staff.email, code: staff.code, teamLeadId: staff.teamLeadId, sid: session.id };
    people[key] = { id: staff.id, token: jwt.sign(payload, { expiresIn: '15m' }) };
    return staff;
  }
  const get = (who: string, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${people[who].token}`);
  const phone = () => `+917${tail}${String(++n).padStart(3, '0')}`.slice(0, 13);

  async function business(key: string, owner: string) {
    const row = await prisma.business.create({ data: { code: `BZ-LV-${tail}-${key}`, name: `Lv Shop ${key}`, phone: phone(), ownerName: 'Owner', accountAgentId: owner, verificationStatus: 'verified' } });
    businesses.push(row.id);
    return row.id;
  }
  async function seeker(key: string) {
    const row = await prisma.jobSeeker.create({ data: { code: `JS-LV-${tail}-${key}`, name: `Lv Seeker ${key}`, phone: phone(), status: 'lead', city: 'Bengaluru', phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00' } });
    seekers.push(row.id);
    return row.id;
  }
  async function interview(key: string, businessId: string, jobSeekerId: string, proposedBy: string, endedHoursAgo: number, extra: Record<string, unknown> = {}) {
    const vacancy = await prisma.vacancy.create({ data: { code: `VC-LV-${tail}-${key}`, businessId, tradeSkill: 'Cook', status: 'open' } });
    const endsAt = new Date(Date.now() - endedHoursAgo * HOUR);
    const slot = await prisma.vacancyInterviewSlot.create({ data: { vacancyId: vacancy.id, startsAt: new Date(endsAt.getTime() - HOUR), endsAt } });
    return prisma.interview.create({
      data: {
        code: `INT-LV-${tail}-${key}`, vacancyId: vacancy.id, businessId, jobSeekerId, vacancyInterviewSlotId: slot.id, slotStartsAt: slot.startsAt, slotEndsAt: slot.endsAt,
        proposedByStaffId: proposedBy, proposedAt: new Date(endsAt.getTime() - DAY), suitabilitySnapshot: {}, status: 'confirmed',
        offerSentAt: new Date(endsAt.getTime() - DAY), replyDueAt: new Date(endsAt.getTime() - HOUR), resultDueAt: resultChaseFrom(endsAt), ...extra,
      },
    });
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    const ceo = await mk('ceo', 'ceo');
    const mgrA = await mk('mgrA', 'manager', { reportsToId: ceo.id });
    const mgrB = await mk('mgrB', 'manager', { reportsToId: ceo.id });
    const tlA = await mk('tlA', 'team_lead', { reportsToId: mgrA.id });
    const tlB = await mk('tlB', 'team_lead', { reportsToId: mgrB.id });
    await mk('mmA', 'call_agent', { teamLeadId: tlA.id, reportsToId: tlA.id, callLane: 'matchmaker' });
    await mk('supA', 'call_agent', { teamLeadId: tlA.id, reportsToId: tlA.id, callLane: 'supply' });
    await mk('faA', 'field_agent', { teamLeadId: tlA.id, reportsToId: tlA.id });
    await mk('mmB', 'call_agent', { teamLeadId: tlB.id, reportsToId: tlB.id, callLane: 'matchmaker' });
    await mk('supB', 'call_agent', { teamLeadId: tlB.id, reportsToId: tlB.id, callLane: 'supply' });
    await mk('faB', 'field_agent', { teamLeadId: tlB.id, reportsToId: tlB.id });

    const bizA = await business('A', people.faA.id);
    const bizB = await business('B', people.faB.id);
    const [s1, s2, s3, s4, s5] = await Promise.all(['1', '2', '3', '4', '5'].map(seeker));
    const noShow = { status: 'no_show', result: 'candidate_no_show', resultRecordedAt: new Date(Date.now() - 2 * HOUR), resultSource: 'agent_call', resultNote: 'Owner said he never came' };
    // Team A: an agent-recorded no-show, an owner-link result with a selection waiting for its fee, one result still missing 3 days later.
    rec.noShowA = (await interview('NA', bizA, s1, people.supA.id, 30, { ...noShow, resultRecordedByStaffId: people.mmA.id })).id;
    const sel = await interview('SA', bizA, s2, people.supA.id, 30, { status: 'completed', result: 'selected', resultRecordedAt: new Date(Date.now() - 3 * HOUR) });
    rec.selA = sel.id;
    rec.waitA = (await interview('WA', bizA, s3, people.supA.id, 72)).id;
    // Team B: the same things; they must never show for team A.
    rec.noShowB = (await interview('NB', bizB, s4, people.supB.id, 30, { ...noShow, resultRecordedByStaffId: people.mmB.id })).id;
    rec.waitB = (await interview('WB', bizB, s5, people.supB.id, 100)).id;
    const vac = await prisma.vacancy.findFirstOrThrow({ where: { code: `VC-LV-${tail}-SA` } });
    await prisma.placement.create({
      data: { code: `PL-LV-${tail}-A`, vacancyId: vac.id, jobSeekerId: s2, businessId: bizA, createdByStaffId: people.supA.id, interviewId: sel.id, selectedAt: new Date(Date.now() - 3 * DAY), paymentDueAt: new Date(Date.now() - 2 * DAY), placementFee: 270000, gstAmount: 0, status: 'awaiting_payment' },
    });
    const vacB = await prisma.vacancy.findFirstOrThrow({ where: { code: `VC-LV-${tail}-WB` } });
    await prisma.placement.create({
      data: { code: `PL-LV-${tail}-B`, vacancyId: vacB.id, jobSeekerId: s5, businessId: bizB, createdByStaffId: people.supB.id, selectedAt: new Date(Date.now() - 9 * DAY), paymentDueAt: new Date(Date.now() - 8 * DAY), placementFee: 270000, gstAmount: 0, status: 'awaiting_payment' },
    });
  });

  afterAll(async () => {
    await prisma.placement.deleteMany({ where: { businessId: { in: businesses } } });
    await prisma.interview.deleteMany({ where: { businessId: { in: businesses } } });
    await prisma.vacancyInterviewSlot.deleteMany({ where: { vacancy: { businessId: { in: businesses } } } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businesses } } });
    await prisma.business.deleteMany({ where: { id: { in: businesses } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekers } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { teamLeadId: null, reportsToId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('Team Lead: sees who recorded each result and how, the agent no-show to review, and waiting results and unpaid fees as counts and ages; own team only; no money', async () => {
    const res = await get('tlA', '/team-lead/work').expect(200);
    const m = res.body.matchmaker;
    const recent = m.recentResults as Array<{ interviewCode: string; source: string; recordedBy: { name: string } | null; candidateFirstName: string }>;
    expect(recent.map((r) => r.interviewCode).sort()).toEqual([`INT-LV-${tail}-NA`, `INT-LV-${tail}-SA`]);
    const agentOne = recent.find((r) => r.interviewCode === `INT-LV-${tail}-NA`);
    expect(agentOne).toMatchObject({ source: 'agent_call', candidateFirstName: 'Lv', recordedBy: { name: 'Lv mmA' } });
    expect(recent.find((r) => r.interviewCode === `INT-LV-${tail}-SA`)).toMatchObject({ source: 'owner_link', recordedBy: null });
    expect(m.noShowReview).toHaveLength(1);
    expect(m.noShowReview[0]).toMatchObject({ interviewCode: `INT-LV-${tail}-NA`, note: 'Owner said he never came', source: 'agent_call' });
    expect(m.counts.resultsWaiting).toMatchObject({ count: 1, olderThan24hCount: 1, oldestDays: 3 });
    expect(m.counts.feeUnpaid).toMatchObject({ count: 1, pastWindowCount: 1, oldestDays: 3 });
    expect(JSON.stringify(res.body)).not.toContain(`INT-LV-${tail}-NB`);
    expect(moneyKeys(m)).toEqual([]);
  });

  it('Team Lead of the other team sees only his own', async () => {
    const res = await get('tlB', '/team-lead/work').expect(200);
    expect(res.body.matchmaker.noShowReview.map((r: { interviewCode: string }) => r.interviewCode)).toEqual([`INT-LV-${tail}-NB`]);
    expect(res.body.matchmaker.counts.resultsWaiting.count).toBe(1);
    expect(res.body.matchmaker.counts.feeUnpaid.oldestDays).toBe(9);
    expect(JSON.stringify(res.body.matchmaker)).not.toContain(`-LV-${tail}-NA`);
  });

  it('Manager pipeline: the stuck list has the unpaid fees (count and oldest age) and results with who recorded them, tree only, no money', async () => {
    const res = await get('mgrA', '/manager/pipeline').expect(200);
    const fees = (res.body.stuck as Array<{ kind: string; count: number; why: string | null }>).find((s) => s.kind === 'fees_unpaid');
    expect(fees).toMatchObject({ count: 1, why: 'Oldest 3 days' });
    expect(res.body.matchmaker.counts.resultsWaiting).toMatchObject({ count: 1, olderThan24hCount: 1 });
    const recent = res.body.matchmaker.recentResults as Array<{ interviewCode: string; source: string }>;
    expect(recent.map((r) => r.interviewCode).sort()).toEqual([`INT-LV-${tail}-NA`, `INT-LV-${tail}-SA`]);
    expect(JSON.stringify(res.body.matchmaker)).not.toContain(`-LV-${tail}-NB`);
    expect(moneyKeys(res.body.matchmaker)).toEqual([]);
    const other = await get('mgrB', '/manager/pipeline').expect(200);
    expect((other.body.stuck as Array<{ kind: string; count: number; why: string }>).find((s) => s.kind === 'fees_unpaid')).toMatchObject({ count: 1, why: 'Oldest 9 days' });
  });

  it('Manager interviews page and CEO C-Interviews: resultSource and who recorded it on each row, counts and ages in the summary; Manager scope is his tree', async () => {
    // The pages open on this month: with the dates, or the rows of 3 days ago are missing on the 1st (1 Jan 2027).
    const day = (at: number) => new Date(at + 5.5 * HOUR).toISOString().slice(0, 10);
    const dates = `?fromDate=${day(Date.now() - 20 * DAY)}&toDate=${day(Date.now())}`;
    const mgr = await get('mgrA', `/manager/interviews${dates}`).expect(200);
    const rows = mgr.body.rows as Array<{ code: string; resultSource: string | null; resultRecordedBy: string | null; resultNote: string | null }>;
    const mine = rows.filter((r) => r.code.includes(`-LV-${tail}-`));
    expect(mine.map((r) => r.code).sort()).toEqual([`INT-LV-${tail}-NA`, `INT-LV-${tail}-SA`, `INT-LV-${tail}-WA`]);
    expect(mine.find((r) => r.code.endsWith('-NA'))).toMatchObject({ resultSource: 'agent_call', resultRecordedBy: 'Lv mmA', resultNote: 'Owner said he never came' });
    expect(mine.find((r) => r.code.endsWith('-SA'))).toMatchObject({ resultSource: 'owner_link', resultRecordedBy: null, resultNote: null });
    expect(mine.find((r) => r.code.endsWith('-WA'))).toMatchObject({ resultSource: null });
    expect(mgr.body.summary).toMatchObject({ resultsOlderThan24h: 1, oldestResultWaitingDays: 3, feesUnpaid: 1, feesUnpaidPast24h: 1, oldestFeeUnpaidDays: 3 });
    expect(moneyKeys(mgr.body.summary)).toEqual([]);

    const ceo = await get('ceo', `/ceo/interviews${dates}`).expect(200);
    const all = (ceo.body.rows as Array<{ code: string; resultSource: string | null }>).filter((r) => r.code.includes(`-LV-${tail}-`));
    expect(all.map((r) => r.code).sort()).toEqual([`INT-LV-${tail}-NA`, `INT-LV-${tail}-NB`, `INT-LV-${tail}-SA`, `INT-LV-${tail}-WA`, `INT-LV-${tail}-WB`]);
    expect(ceo.body.summary.resultsOlderThan24h).toBeGreaterThanOrEqual(2);
    expect(ceo.body.summary.feesUnpaid).toBeGreaterThanOrEqual(2);
  });

  it('a call agent and a field agent have no lead view (403)', async () => {
    await get('mmA', '/team-lead/work').expect(403);
    await get('faA', '/manager/pipeline').expect(403);
    await get('tlA', '/manager/pipeline').expect(403);
    await get('mgrA', '/ceo/interviews').expect(403);
  });
});
