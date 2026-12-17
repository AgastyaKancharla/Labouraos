import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MatchmakerChaseService } from '../follow-up/matchmaker-chase.service';
import { WeeklyReportService, lastFullWeek } from '../weekly-report/weekly-report.service';
import { resultChaseFrom } from '../vacancy/interview-result-chase';

jest.setTimeout(240000);

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

/** Every key in an answer, to prove no money field reaches a call agent. */
function keysOf(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) { out.push(k); keysOf(v, out); }
  return out;
}
const MONEY_KEY = /(paise|rupee|amount|gst|salary|price|revenue|refund)$|^fee$|^fees$|Fee$|Fees$/i;

/**
 * Matchmaker console, PR 5 (owner decision 12 Dec 2026): the three lists, the chase tasks the sweep makes and closes,
 * "Mark chasing", the call lane enforced on the server, no money, and the counts for the reports.
 */
describe('Matchmaker lists and chase tasks', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const ts = Date.now();
  const tail = String(ts).slice(-6);
  const staffIds: string[] = [];
  const people: Record<string, { id: string; token: string; code: string }> = {};
  const seekers: string[] = [];
  const businesses: string[] = [];
  const rec: Record<string, string> = {};
  let n = 0;

  async function mk(key: string, role: string, extra: Record<string, unknown> = {}) {
    const staff = await prisma.staff.create({
      data: { code: `MM-${key}-${ts}`, name: `Mm ${key}`, email: `mm_${key}_${ts}@laboura.local`, role, passwordHash: 'hash', status: 'active', ...extra },
    });
    staffIds.push(staff.id);
    const session = await prisma.staffSession.create({
      data: { staffId: staff.id, expiresAt: new Date(Date.now() + 15 * 60 * 1000), absoluteExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000), lastActivityAt: new Date() },
    });
    const payload: JwtPayload = { sub: staff.id, role, email: staff.email, code: staff.code, teamLeadId: staff.teamLeadId, sid: session.id };
    people[key] = { id: staff.id, code: staff.code, token: jwt.sign(payload, { expiresIn: '15m' }) };
    return staff;
  }
  const get = (who: string, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${people[who].token}`);
  const post = (who: string, path: string, body: Record<string, unknown> = {}) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${people[who].token}`).send(body);
  const phone = () => `+917${tail}${String(++n).padStart(3, '0')}`.slice(0, 13);

  async function business(key: string, accountAgentId: string | null) {
    const row = await prisma.business.create({ data: { code: `BZ-MM-${tail}-${key}`, name: `Mm Shop ${key}`, phone: phone(), ownerName: 'Owner', accountAgentId, verificationStatus: 'verified' } });
    businesses.push(row.id);
    return row.id;
  }
  async function seeker(key: string, owner: string | null) {
    const row = await prisma.jobSeeker.create({
      data: { code: `JS-MM-${tail}-${key}`, name: `Mm Seeker ${key}`, phone: phone(), status: 'lead', city: 'Bengaluru', phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', registeredByStaffId: owner },
    });
    seekers.push(row.id);
    return row.id;
  }
  /** An interview whose slot ended `endedHoursAgo` hours ago, still without a result. */
  async function interview(key: string, businessId: string, jobSeekerId: string, proposedBy: string, endedHoursAgo: number, extra: Record<string, unknown> = {}) {
    const vacancy = await prisma.vacancy.create({ data: { code: `VC-MM-${tail}-${key}`, businessId, tradeSkill: 'Cook', status: 'open' } });
    const endsAt = new Date(Date.now() - endedHoursAgo * HOUR);
    const slot = await prisma.vacancyInterviewSlot.create({ data: { vacancyId: vacancy.id, startsAt: new Date(endsAt.getTime() - HOUR), endsAt } });
    return prisma.interview.create({
      data: {
        code: `INT-MM-${tail}-${key}`, vacancyId: vacancy.id, businessId, jobSeekerId, vacancyInterviewSlotId: slot.id, slotStartsAt: slot.startsAt, slotEndsAt: slot.endsAt,
        proposedByStaffId: proposedBy, proposedAt: new Date(endsAt.getTime() - DAY), suitabilitySnapshot: {}, status: 'confirmed',
        offerSentAt: new Date(endsAt.getTime() - DAY), replyDueAt: new Date(endsAt.getTime() - HOUR), resultDueAt: resultChaseFrom(endsAt), ...extra,
      },
    });
  }
  async function placement(key: string, businessId: string, jobSeekerId: string, createdBy: string, selectedHoursAgo: number) {
    const vacancy = await prisma.vacancy.create({ data: { code: `VC-MP-${tail}-${key}`, businessId, tradeSkill: 'Cook', status: 'open' } });
    const selectedAt = new Date(Date.now() - selectedHoursAgo * HOUR);
    return prisma.placement.create({
      data: {
        code: `PL-MM-${tail}-${key}`, vacancyId: vacancy.id, jobSeekerId, businessId, createdByStaffId: createdBy, selectedAt, paymentDueAt: new Date(selectedAt.getTime() + 24 * HOUR),
        placementFee: 270000, gstAmount: 0, agreedSalary: 1800000, status: 'awaiting_payment',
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
    const mgr = await mk('mgr', 'manager', { reportsToId: ceo.id });
    const tl = await mk('tl', 'team_lead', { reportsToId: mgr.id });
    await mk('mm1', 'call_agent', { teamLeadId: tl.id, reportsToId: tl.id, callLane: 'matchmaker' });
    await mk('mm2', 'call_agent', { teamLeadId: tl.id, reportsToId: tl.id, callLane: 'matchmaker' });
    await mk('sup', 'call_agent', { teamLeadId: tl.id, reportsToId: tl.id, callLane: 'supply' });
    await mk('free', 'call_agent', { teamLeadId: tl.id, reportsToId: tl.id });
    await mk('fa', 'field_agent', { teamLeadId: tl.id, reportsToId: tl.id });
    rec.biz = await business('A', people.fa.id);
    rec.js = await seeker('A', people.sup.id);
    rec.js2 = await seeker('B', people.sup.id);
  });

  afterAll(async () => {
    await prisma.followUpTask.deleteMany({ where: { subjectId: { in: businesses } } });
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

  describe('the sweep makes and closes the chase tasks', () => {
    it('makes one result chase from the next morning 10:30 IST, once, for the matchmaker with the fewest, and closes it when the result is recorded', async () => {
      const sweep = app.get(MatchmakerChaseService);
      const iv = await interview('R1', rec.biz, rec.js, people.sup.id, 3);
      // Slot ended 3 hours ago: the chase time (next morning 10:30 IST) is still ahead of "now" at the slot's own time.
      const chaseFrom = resultChaseFrom(iv.slotEndsAt);
      const before = new Date(chaseFrom.getTime() - 60 * 1000);
      await sweep.sweep(before);
      expect(await prisma.followUpTask.count({ where: { kind: 'interview_result_chase', relatedId: iv.id } })).toBe(0);
      const at = new Date(chaseFrom.getTime() + 60 * 1000);
      const first = await sweep.sweep(at);
      expect(first.resultTasksCreated).toBeGreaterThanOrEqual(1);
      const again = await sweep.sweep(at);
      expect(again.resultTasksCreated).toBe(0);
      const tasks = await prisma.followUpTask.findMany({ where: { kind: 'interview_result_chase', relatedId: iv.id } });
      expect(tasks).toHaveLength(1);
      expect(tasks[0]).toMatchObject({ subjectType: 'business', subjectId: rec.biz, relatedType: 'interview', status: 'pending' });
      // Routed to the matchmaker lane: never the supply agent who booked it, never the field agent.
      expect([people.mm1.id, people.mm2.id]).toContain(tasks[0].assignedStaffId);
      // The result is recorded: the task closes by itself (the sweep closes it, as the 5-minute job does).
      await prisma.interview.update({ where: { id: iv.id }, data: { status: 'completed', result: 'not_selected', resultRecordedAt: at } });
      const closed = await sweep.sweep(at);
      expect(closed.closed).toBeGreaterThanOrEqual(1);
      expect(await prisma.followUpTask.findFirst({ where: { id: tasks[0].id } })).toMatchObject({ status: 'done', answer: 'result_recorded' });
      expect(await sweep.sweep(at).then((r) => r.resultTasksCreated)).toBe(0);
    });

    it('makes one fee chase after the 24-hour window, closes it when paid, and never cancels an old unpaid selection', async () => {
      const sweep = app.get(MatchmakerChaseService);
      const fresh = await placement('F1', rec.biz, rec.js2, people.sup.id, 5);
      const old = await placement('F2', rec.biz, rec.js, people.sup.id, 60 * 24);
      await sweep.sweep(new Date());
      expect(await prisma.followUpTask.count({ where: { kind: 'fee_chase', relatedId: fresh.id } })).toBe(0);
      const tasks = await prisma.followUpTask.findMany({ where: { kind: 'fee_chase', relatedId: old.id } });
      expect(tasks).toHaveLength(1);
      expect(await sweep.sweep(new Date()).then((r) => r.feeTasksCreated)).toBe(0);
      expect([people.mm1.id, people.mm2.id]).toContain(tasks[0].assignedStaffId);
      // 60 days unpaid: still awaiting payment, still on the list. Nothing cancelled it.
      expect((await prisma.placement.findUniqueOrThrow({ where: { id: old.id } })).status).toBe('awaiting_payment');
      await prisma.placement.update({ where: { id: old.id }, data: { status: 'confirmed', paidAt: new Date() } });
      await sweep.sweep(new Date());
      expect(await prisma.followUpTask.findUniqueOrThrow({ where: { id: tasks[0].id } })).toMatchObject({ status: 'done', answer: 'fee_paid' });
      await prisma.placement.delete({ where: { id: fresh.id } });
    });

    it('a chase left open for weeks is not marked missed, and a chase held by a supply agent is handed to a matchmaker', async () => {
      const iv = await interview('R2', rec.biz, rec.js2, people.sup.id, 24 * 30);
      const sweep = app.get(MatchmakerChaseService);
      await sweep.sweep(new Date());
      const task = await prisma.followUpTask.findFirstOrThrow({ where: { kind: 'interview_result_chase', relatedId: iv.id } });
      await prisma.followUpTask.update({ where: { id: task.id }, data: { dueAt: new Date(Date.now() - 40 * DAY), assignedStaffId: people.sup.id } });
      const after = await sweep.sweep(new Date());
      expect(after.rerouted).toBeGreaterThanOrEqual(1);
      const row = await prisma.followUpTask.findUniqueOrThrow({ where: { id: task.id } });
      expect(row.status).toBe('pending');
      expect([people.mm1.id, people.mm2.id]).toContain(row.assignedStaffId);
    });
  });

  describe('review fixes (Codex on #400)', () => {
    it('the sweep walks the whole backlog: with a page size of 2, five waiting results and five unpaid fees all get their task', async () => {
      const sweep = app.get(MatchmakerChaseService) as unknown as { batch: number; sweep(now: Date): Promise<unknown> };
      const biz = await business('PG', people.fa.id);
      const ivs = [];
      const pls = [];
      for (let k = 0; k < 5; k += 1) {
        ivs.push(await interview(`PG${k}`, biz, rec.js, people.sup.id, 200 + k));
        pls.push(await placement(`PG${k}`, biz, rec.js2, people.sup.id, 24 * 40 + k));
      }
      const before = sweep.batch;
      sweep.batch = 2;
      try {
        await sweep.sweep(new Date());
      } finally {
        sweep.batch = before;
      }
      expect(await prisma.followUpTask.count({ where: { kind: 'interview_result_chase', relatedId: { in: ivs.map((i) => i.id) } } })).toBe(5);
      expect(await prisma.followUpTask.count({ where: { kind: 'fee_chase', relatedId: { in: pls.map((p) => p.id) } } })).toBe(5);
    });

    it('a matchmaker sees no job seeker row in the queue, the follow-ups list or a follow-up detail (interview today, callback, missed call, follow-up); supply and no lane keep them', async () => {
      const own = await business('JS', people.fa.id);
      const seekerTask = await prisma.followUpTask.create({ data: { code: `FU-MJ-${tail}`, kind: 'not_selected_day_7', subjectType: 'job_seeker', subjectId: rec.js, relatedType: 'business', relatedId: own, dueAt: new Date(Date.now() - HOUR), assignedStaffId: people.mm1.id } });
      const callback = await prisma.callbackTask.create({ data: { callId: `CB-MJ-${tail}`, phone: phone(), jobSeekerId: rec.js2, assignedToStaffId: people.mm1.id, status: 'assigned' } });
      const ivToday = await interview('TD', own, rec.js, people.mm1.id, -2, { status: 'confirmed' });
      void ivToday;
      expect(callback.id).toBeTruthy();
      const queueKeys = async (who: string) => ((await get(who, '/call-work/queue').expect(200)).body.items as Array<{ key: string; subjectType: string }>);
      const mm = await queueKeys('mm1');
      expect(mm.filter((i) => i.subjectType === 'job_seeker')).toEqual([]);
      expect(mm.some((i) => i.key === `follow_up:${seekerTask.id}`)).toBe(false);
      const list = await get('mm1', '/call-work/follow-ups').expect(200);
      expect((list.body.rows as Array<{ id: string; subjectType: string }>).filter((r) => r.subjectType === 'job_seeker')).toEqual([]);
      await get('mm1', `/call-work/follow-ups/${seekerTask.id}`).expect(403);
      // The same task held by a supply agent and by an agent with no lane is still theirs.
      await prisma.followUpTask.update({ where: { id: seekerTask.id }, data: { assignedStaffId: people.sup.id } });
      expect((await queueKeys('sup')).some((i) => i.key === `follow_up:${seekerTask.id}`)).toBe(true);
      await get('sup', `/call-work/follow-ups/${seekerTask.id}`).expect(200);
      await prisma.followUpTask.update({ where: { id: seekerTask.id }, data: { assignedStaffId: people.free.id } });
      expect((await queueKeys('free')).some((i) => i.key === `follow_up:${seekerTask.id}`)).toBe(true);
      await prisma.callbackTask.delete({ where: { id: callback.id } });
      await prisma.followUpTask.delete({ where: { id: seekerTask.id } });
    });
  });

  describe('review fixes (Codex on #401)', () => {
    it('a matchmaker with a leftover candidate-side follow-up (refund check, placement check-in) sees none of it; an agent with no lane still does', async () => {
      const own = await business('LO', people.fa.id);
      const left = await prisma.followUpTask.createManyAndReturn({
        data: [
          { code: `FU-LO1-${tail}`, kind: 'refund_check', subjectType: 'business', subjectId: own, dueAt: new Date(Date.now() - HOUR), assignedStaffId: people.mm2.id },
          { code: `FU-LO2-${tail}`, kind: 'placement_check_in_day_7', subjectType: 'business', subjectId: own, dueAt: new Date(Date.now() - HOUR), assignedStaffId: people.mm2.id },
        ],
      });
      const ids = left.map((t) => t.id);
      const items = (await get('mm2', '/call-work/queue').expect(200)).body.items as Array<{ key: string }>;
      expect(items.filter((i) => ids.some((id) => i.key === `follow_up:${id}`))).toEqual([]);
      const rows = (await get('mm2', '/call-work/follow-ups').expect(200)).body.rows as Array<{ id: string }>;
      expect(rows.filter((r) => ids.includes(r.id))).toEqual([]);
      await get('mm2', `/call-work/follow-ups/${ids[0]}`).expect(403);
      await prisma.followUpTask.updateMany({ where: { id: { in: ids } }, data: { assignedStaffId: people.free.id } });
      const free = (await get('free', '/call-work/follow-ups').expect(200)).body.rows as Array<{ id: string }>;
      expect(free.filter((r) => ids.includes(r.id))).toHaveLength(2);
      await prisma.followUpTask.deleteMany({ where: { id: { in: ids } } });
    });

    it('"past the window" follows the placement\'s own payment deadline, not a fixed 24 hours (12-hour and 72-hour settings)', async () => {
      const own = await business('PW', people.fa.id);
      const mkPlacement = async (key: string, selectedHoursAgo: number, windowHours: number) => {
        const p = await placement(key, own, rec.js2, people.sup.id, selectedHoursAgo);
        return prisma.placement.update({ where: { id: p.id }, data: { paymentDueAt: new Date(p.selectedAt!.getTime() + windowHours * HOUR) } });
      };
      const short = await mkPlacement('PW12', 15, 12); // 15 h old, 12 h window: past
      const long = await mkPlacement('PW72', 30, 72); // 30 h old, 72 h window: still inside
      const res = await get('mm1', '/call-work/matchmaker').expect(200);
      const rows = res.body.feeUnpaid as Array<{ placementCode: string; pastWindow: boolean }>;
      expect(rows.find((r) => r.placementCode === short.code)?.pastWindow).toBe(true);
      expect(rows.find((r) => r.placementCode === long.code)?.pastWindow).toBe(false);
      const { matchmakerWaitingCounts } = await import('../vacancy/matchmaker-waiting');
      const scope = { placement: { businessId: own } };
      expect((await matchmakerWaitingCounts(prisma, new Date(), scope)).feeUnpaid.pastWindowCount).toBe(1);
    });
  });

  describe('review fixes (Codex on #404)', () => {
    it('a matchmaker cannot find or open a job seeker (search, profile, matching jobs); supply and no lane are unaffected; businesses stay open', async () => {
      const code = `JS-MM-${tail}-A`;
      const searchSeekers = async (who: string) => ((await get(who, `/search?q=${encodeURIComponent('Mm Seeker A')}`).expect(200)).body.results as Array<{ type: string }>).filter((r) => r.type === 'job_seeker');
      expect(await searchSeekers('mm1')).toEqual([]);
      const byName = (await get('mm1', '/search?q=Mm%20Seeker&type=job_seeker').expect(200)).body;
      expect(byName.results).toEqual([]);
      expect(byName.counts.job_seeker).toBe(0);
      expect((await searchSeekers('sup')).length).toBe(1);
      expect((await searchSeekers('free')).length).toBe(1);
      expect((await searchSeekers('mm1'))).toEqual([]);
      await get('mm1', `/call-work/people/${code}`).expect(403);
      await get('mm1', `/call-work/people/${rec.js}`).expect(403);
      await get('mm1', `/call-work/people/${code}/jobs`).expect(403);
      await get('sup', `/call-work/people/${code}`).expect(200);
      await get('free', `/call-work/people/${code}`).expect(200);
      await get('mm1', `/call-work/people/BZ-MM-${tail}-A`).expect(200);
      const biz = (await get('mm1', `/search?q=${encodeURIComponent('Mm Shop A')}`).expect(200)).body.results as Array<{ type: string }>;
      expect(biz.some((r) => r.type === 'business')).toBe(true);
    });
  });

  describe('GET /call-work/matchmaker', () => {
    it('gives a matchmaker the three lists with masked phones, oldest first, the candidate\'s answer, and no money', async () => {
      const iv = await interview('R3', rec.biz, rec.js, people.sup.id, 50, { candidateCheckAnswer: 'offered_yes' });
      const pl = await placement('F3', rec.biz, rec.js2, people.sup.id, 30);
      const res = await get('mm1', '/call-work/matchmaker').expect(200);
      const waiting = res.body.waitingForResult as Array<{ interviewCode: string; ownerPhoneMasked: string; candidateAnswer: string; slotEndsAt: string }>;
      const row = waiting.find((w) => w.interviewCode === iv.code);
      expect(row).toMatchObject({ candidateAnswer: 'offered_yes' });
      expect(row?.ownerPhoneMasked).toMatch(/^\d{5} \d{5}$/); // whole number (owner, 17 Dec 2026)
      expect(waiting.map((w) => w.slotEndsAt)).toEqual([...waiting.map((w) => w.slotEndsAt)].sort());
      const unpaid = res.body.feeUnpaid as Array<{ placementCode: string; pastWindow: boolean; hoursSinceSelected: number; ageDays: number; linkLastSentAt: string | null }>;
      const fee = unpaid.find((u) => u.placementCode === pl.code);
      expect(fee).toMatchObject({ pastWindow: true, ageDays: 1 });
      expect(fee?.hoursSinceSelected).toBeGreaterThanOrEqual(30);
      expect(res.body.counts.feeUnpaid.pastWindowCount).toBeGreaterThanOrEqual(1);
      expect(res.body).toHaveProperty('interviewsToday');
      const text = JSON.stringify(res.body);
      expect(keysOf(res.body).filter((k) => MONEY_KEY.test(k))).toEqual([]);
      expect(text).not.toMatch(/₹|270000|1800000/);
      expect(text).not.toContain(phone().slice(0, 6) + 'zz');
    });

    it('is refused for the supply lane (403) and open to a matchmaker and to an agent with no lane', async () => {
      await get('sup', '/call-work/matchmaker').expect(403);
      await get('free', '/call-work/matchmaker').expect(200);
      await get('mm2', '/call-work/matchmaker').expect(200);
      await get('fa', '/call-work/matchmaker').expect(403);
      await get('tl', '/call-work/matchmaker').expect(403);
    });
  });

  describe('the call lane on the server', () => {
    it('my job seekers: the supply lane and no lane keep their list, the matchmaker lane gets none', async () => {
      const supply = await get('sup', '/call-work/my/job-seekers').expect(200);
      expect(JSON.stringify(supply.body)).toContain(`JS-MM-${tail}-A`);
      const free = await prisma.jobSeeker.updateMany({ where: { id: rec.js }, data: { registeredByStaffId: people.free.id } });
      expect(free.count).toBe(1);
      const noLane = await get('free', '/call-work/my/job-seekers').expect(200);
      expect(JSON.stringify(noLane.body)).toContain(`JS-MM-${tail}-A`);
      await prisma.jobSeeker.updateMany({ where: { id: rec.js }, data: { registeredByStaffId: people.mm1.id } });
      const matchmaker = await get('mm1', '/call-work/my/job-seekers').expect(200);
      expect(JSON.stringify(matchmaker.body)).not.toContain(`JS-MM-${tail}-A`);
      expect(matchmaker.body.counts?.all ?? 0).toBe(0);
      await prisma.jobSeeker.updateMany({ where: { id: rec.js }, data: { registeredByStaffId: people.sup.id } });
    });

    it('the queue: a supply agent never gets chase work, a matchmaker never gets job seeker work, no lane gets both', async () => {
      // A business of its own: the queue shows one row per person, so other chases of the shared shop must not hide this one.
      const ownBiz = await business('Q', people.fa.id);
      const iv = await interview('R4', ownBiz, rec.js2, people.sup.id, 72);
      await app.get(MatchmakerChaseService).sweep(new Date());
      const task = await prisma.followUpTask.findFirstOrThrow({ where: { kind: 'interview_result_chase', relatedId: iv.id } });
      // The same chase assigned to each kind of agent in turn.
      const chaseSeen = async (who: string) => {
        await prisma.followUpTask.update({ where: { id: task.id }, data: { assignedStaffId: people[who].id, dueAt: new Date(Date.now() - HOUR) } });
        const queue = await get(who, '/call-work/queue').expect(200);
        const list = await get(who, '/call-work/follow-ups').expect(200);
        return {
          queue: (queue.body.items as Array<{ key: string }>).some((i) => i.key === `follow_up:${task.id}`),
          list: (list.body.rows as Array<{ kind: string }>).some((r) => r.kind === 'interview_result_chase'),
        };
      };
      expect(await chaseSeen('sup')).toEqual({ queue: false, list: false });
      expect(await chaseSeen('mm1')).toEqual({ queue: true, list: true });
      expect(await chaseSeen('free')).toEqual({ queue: true, list: true });
      // A job seeker side item (an offer waiting for his answer) is for the supply lane and no lane, not the matchmaker.
      const offerIv = await interview('O1', rec.biz, rec.js, people.sup.id, -5, { status: 'offered', replyDueAt: new Date(Date.now() + 5 * HOUR), offerSentAt: new Date() });
      await prisma.interview.update({ where: { id: offerIv.id }, data: { proposedByStaffId: people.sup.id } });
      const offers = async (who: string) => {
        await prisma.interview.update({ where: { id: offerIv.id }, data: { proposedByStaffId: people[who].id } });
        const queue = await get(who, '/call-work/queue').expect(200);
        return (queue.body.items as Array<{ kind: string }>).some((i) => i.kind === 'offer_reply');
      };
      expect(await offers('sup')).toBe(true);
      expect(await offers('free')).toBe(true);
      expect(await offers('mm1')).toBe(false);
    });

    it('the follow-up detail of a chase is refused for a supply agent (403)', async () => {
      const task = await prisma.followUpTask.findFirstOrThrow({ where: { kind: 'interview_result_chase', subjectId: rec.biz, status: 'pending' } });
      await prisma.followUpTask.update({ where: { id: task.id }, data: { assignedStaffId: people.sup.id } });
      await get('sup', `/call-work/follow-ups/${task.id}`).expect(403);
      await prisma.followUpTask.update({ where: { id: task.id }, data: { assignedStaffId: people.mm1.id } });
      await get('mm1', `/call-work/follow-ups/${task.id}`).expect(200);
    });
  });

  describe('POST /call-work/matchmaker/chases/:taskId/mark', () => {
    it('keeps the note and the next call time on his own chase, audits ids and field names only, and refuses other agents', async () => {
      const iv = await interview('M1', rec.biz, rec.js2, people.sup.id, 80);
      await app.get(MatchmakerChaseService).sweep(new Date());
      const task = await prisma.followUpTask.findFirstOrThrow({ where: { kind: 'interview_result_chase', relatedId: iv.id } });
      await prisma.followUpTask.update({ where: { id: task.id }, data: { assignedStaffId: people.mm1.id } });
      const next = new Date(Date.now() + 5 * HOUR).toISOString();
      // matchmaker mark chasing: another agent's chase is refused (403)
      await post('mm2', `/call-work/matchmaker/chases/${task.id}/mark`, { note: 'Owner busy', nextCallAt: next }).expect(403);
      await post('sup', `/call-work/matchmaker/chases/${task.id}/mark`, { note: 'x', nextCallAt: next }).expect(403);
      await post('fa', `/call-work/matchmaker/chases/${task.id}/mark`, { note: 'x', nextCallAt: next }).expect(403);
      await post('mm1', `/call-work/matchmaker/chases/${task.id}/mark`, { note: 'SECRET-CHASE-NOTE', nextCallAt: new Date(Date.now() - HOUR).toISOString() }).expect(400);
      await post('mm1', `/call-work/matchmaker/chases/${task.id}/mark`, { nextCallAt: new Date(Date.now() + 40 * DAY).toISOString(), note: 'x' }).expect(400);
      await post('mm1', `/call-work/matchmaker/chases/${task.id}/mark`, {}).expect(400);
      const ok = await post('mm1', `/call-work/matchmaker/chases/${task.id}/mark`, { note: 'SECRET-CHASE-NOTE', nextCallAt: next }).expect(201);
      expect(ok.body).toMatchObject({ taskId: task.id, note: 'SECRET-CHASE-NOTE' });
      const row = await prisma.followUpTask.findUniqueOrThrow({ where: { id: task.id } });
      expect(row.notes).toBe('SECRET-CHASE-NOTE');
      expect(row.dueAt.toISOString()).toBe(next);
      const audit = await prisma.auditLog.findFirst({ where: { actorId: people.mm1.id, action: 'follow_up.chase_marked', entityCode: task.code } });
      expect(audit).toBeTruthy();
      expect(JSON.stringify(audit)).not.toContain('SECRET-CHASE-NOTE');
      expect(audit?.changedFields).toEqual(expect.arrayContaining(['notes', 'dueAt']));
      // The matchmaker list shows his note and next call time on the row.
      const lists = await get('mm1', '/call-work/matchmaker').expect(200);
      const shown = (lists.body.waitingForResult as Array<{ interviewCode: string; task: { note: string; nextCallAt: string } | null }>).find((w) => w.interviewCode === iv.code);
      expect(shown?.task).toMatchObject({ note: 'SECRET-CHASE-NOTE', nextCallAt: next });
    });

    it('a chase nobody holds is taken by the first matchmaker who marks it; a closed or other task is 404/400', async () => {
      const iv = await interview('M2', rec.biz, rec.js, people.sup.id, 90);
      await app.get(MatchmakerChaseService).sweep(new Date());
      const task = await prisma.followUpTask.findFirstOrThrow({ where: { kind: 'interview_result_chase', relatedId: iv.id } });
      await prisma.followUpTask.update({ where: { id: task.id }, data: { assignedStaffId: null } });
      const next = new Date(Date.now() + 2 * HOUR).toISOString();
      await post('mm2', `/call-work/matchmaker/chases/${task.id}/mark`, { nextCallAt: next }).expect(201);
      expect((await prisma.followUpTask.findUniqueOrThrow({ where: { id: task.id } })).assignedStaffId).toBe(people.mm2.id);
      const other = await prisma.followUpTask.create({ data: { code: `FU-MM-${tail}`, kind: 'not_selected_day_7', subjectType: 'business', subjectId: rec.biz, dueAt: new Date(), assignedStaffId: people.mm2.id } });
      await post('mm2', `/call-work/matchmaker/chases/${other.id}/mark`, { note: 'x' }).expect(404);
      await prisma.followUpTask.update({ where: { id: task.id }, data: { status: 'done' } });
      await post('mm2', `/call-work/matchmaker/chases/${task.id}/mark`, { note: 'x' }).expect(400);
    });
  });

  describe('a field agent sees the chase but does not own it', () => {
    it('lists the chase of an interview he booked as read-only, and cannot complete it', async () => {
      const iv = await interview('FA1', rec.biz, rec.js2, people.fa.id, 100);
      await app.get(MatchmakerChaseService).sweep(new Date());
      const task = await prisma.followUpTask.findFirstOrThrow({ where: { kind: 'interview_result_chase', relatedId: iv.id } });
      expect(task.assignedStaffId).not.toBe(people.fa.id);
      const res = await get('fa', '/follow-up-tasks').expect(200);
      const seen = (res.body as Array<{ id: string; readOnly?: boolean }>).find((t) => t.id === task.id);
      expect(seen?.readOnly).toBe(true);
      await post('fa', `/follow-up-tasks/${task.id}/complete`, { answer: 'no_answer', callRecordId: '00000000-0000-4000-8000-000000000000' }).expect(403);
    });
  });

  describe('reports', () => {
    it("the Manager's weekly content carries counts and ages of waiting results and unpaid selections in his own records, without money", async () => {
      const reports = app.get(WeeklyReportService);
      const now = new Date();
      const content = await reports.managerContent(people.mgr.id, lastFullWeek(now), now) as { matchmaker: { resultsWaiting: { count: number; oldestDays: number }; feeUnpaid: { count: number; oldestDays: number } } };
      expect(content.matchmaker.resultsWaiting.count).toBeGreaterThanOrEqual(1);
      expect(content.matchmaker.resultsWaiting.oldestDays).toBeGreaterThanOrEqual(1);
      expect(content.matchmaker.feeUnpaid.count).toBeGreaterThanOrEqual(1);
      expect(keysOf(content.matchmaker).filter((k) => MONEY_KEY.test(k))).toEqual([]);
    });
  });
});
