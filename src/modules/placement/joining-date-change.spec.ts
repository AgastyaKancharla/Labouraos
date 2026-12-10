import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MessagingService } from '../message/messaging.service';
import { FollowUpService } from '../follow-up/follow-up.service';
import { istDateKey } from '../signup-tracker/signup-timing';

/**
 * The office changes a confirmed placement's joining date (owner decision, 10 Dec 2026): the new day and why,
 * both people are told, the open "agree a new date" task closes, the change is audited, and every role stays
 * inside its own scope. The call agent's follow-up answer carries the date too.
 */
describe('Change a placement’s joining date (10 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString().slice(-7);
  const digits = suffix.slice(-5);
  const sent: Array<{ template: string; subjectType: string; variables: Record<string, string> }> = [];
  const tokens = { ceo: '', agent: '', other: '', lead: '', finance: '' };
  const ids = { staff: [] as string[], business: '', vacancy: '', seekers: [] as string[], placements: [] as string[], tasks: [] as string[], calls: [] as string[] };
  const day = (n: number) => istDateKey(Date.now() + n * 24 * 60 * 60 * 1000);

  const post = (token: string, id: string, body: object) =>
    request(app.getHttpServer()).post(`/placements/${id}/joining-date`).set('Authorization', `Bearer ${token}`).send(body);

  async function placement(overrides: Record<string, unknown> = {}) {
    const n = ids.placements.length + 1;
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-JD-${suffix}-${n}`, name: `Ravi Kumar ${n}`, phone: `+9195${digits}00${n}`, city: 'Bengaluru', minSalary: 1, maxSalary: 2, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00' },
    });
    ids.seekers.push(seeker.id);
    const id = randomUUID();
    const pl = await prisma.placement.create({
      data: {
        id, code: `PL-JD-${suffix}-${n}`, businessId: ids.business, vacancyId: ids.vacancy, jobSeekerId: seeker.id,
        agreedSalary: 1600000, placementFee: 800000, gstAmount: 0, feePercentAtCreation: 50, gstPercentAtCreation: 0,
        status: 'confirmed', paidAt: new Date(), joiningDate: new Date(`${day(-2)}T00:00:00.000Z`),
        rootPlacementId: id, createdByStaffId: ids.staff[1], city: 'Bengaluru', ...overrides,
      },
    });
    ids.placements.push(pl.id);
    return pl;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MessagingService)
      .useValue({
        sendPreferWhatsApp: async (m: { template: string; subjectType: string; variables: Record<string, string> }) => { sent.push(m); return { status: 'sent' }; },
      })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    const jwt = app.get(JwtService);
    for (const [key, role] of [['ceo', 'ceo'], ['agent', 'call_agent'], ['other', 'call_agent'], ['lead', 'team_lead'], ['finance', 'finance']] as const) {
      const s = await prisma.staff.create({ data: { code: `JD${key}-${suffix}`, name: `JD ${key}`, email: `jd${key}_${suffix}@laboura.local`, passwordHash: 'h', role, city: 'Bengaluru' } });
      ids.staff.push(s.id);
      tokens[key] = await jwt.signAsync({ sub: s.id, role, email: s.email, code: s.code });
    }
    // The creating agent reports to the Team Lead.
    await prisma.staff.update({ where: { id: ids.staff[1] }, data: { teamLeadId: ids.staff[3] } });
    const business = await prisma.business.create({ data: { code: `BZ-JD-${suffix}`, name: `JD Shop ${suffix}`, phone: `+9194${digits}110`, city: 'Bengaluru', accountAgentId: ids.staff[1] } });
    ids.business = business.id;
    ids.vacancy = (await prisma.vacancy.create({ data: { code: `VC-JD-${suffix}`, businessId: business.id, tradeSkill: 'Cook', city: 'Bengaluru', shiftStartTime: '09:00' } })).id;
  });

  afterAll(async () => {
    try {
      await prisma.followUpTask.deleteMany({ where: { id: { in: ids.tasks } } }).catch(() => undefined);
      await prisma.callRecord.deleteMany({ where: { id: { in: ids.calls } } }).catch(() => undefined);
      await prisma.statusHistory.deleteMany({ where: { subjectId: { in: ids.placements } } }).catch(() => undefined);
      await prisma.placement.deleteMany({ where: { id: { in: ids.placements } } }).catch(() => undefined);
      await prisma.vacancy.deleteMany({ where: { id: ids.vacancy } }).catch(() => undefined);
      await prisma.business.deleteMany({ where: { id: ids.business } }).catch(() => undefined);
      await prisma.jobSeeker.deleteMany({ where: { id: { in: ids.seekers } } }).catch(() => undefined);
      await prisma.auditLog.deleteMany({ where: { actorId: { in: ids.staff } } }).catch(() => undefined);
      await prisma.staff.deleteMany({ where: { id: { in: ids.staff } } }).catch(() => undefined);
    } finally {
      await app?.close();
    }
  });

  beforeEach(() => { sent.length = 0; });

  it('moves the date, counts the move, tells the job seeker and the business, writes the audit log and the history', async () => {
    const pl = await placement();
    const res = await post(tokens.agent, pl.id, { joiningDate: day(3), reason: 'Agreed with Ravi on the call' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ joiningDate: day(3), previousJoiningDate: day(-2), joiningMovedCount: 1 });
    const saved = await prisma.placement.findUniqueOrThrow({ where: { id: pl.id } });
    expect(istDateKey(saved.joiningDate!.getTime())).toBe(day(3));
    expect(sent.map((m) => [m.template, m.subjectType])).toEqual([['joining_confirmed', 'job_seeker'], ['joining_date_moved', 'business']]);
    expect(sent[0]!.variables.joiningDate).toContain('9:00 AM');
    expect(sent[1]!.variables.candidateFirstName).toBe('Ravi');
    const audit = await prisma.auditLog.findFirst({ where: { action: 'placement.joining_moved', entityCode: pl.code } });
    expect(audit?.reason).toBe('Agreed with Ravi on the call');
    expect(await prisma.statusHistory.count({ where: { subjectId: pl.id, reason: { startsWith: 'joining_date_changed' } } })).toBe(1);
  });

  it('closes the open "agree a new date" task', async () => {
    const pl = await placement();
    const task = await prisma.followUpTask.create({
      data: { code: `FT-JD-${suffix}-1`, kind: 'joining_date_agree', subjectType: 'job_seeker', subjectId: pl.jobSeekerId, relatedType: 'placement', relatedId: pl.id, dueAt: new Date(), assignedStaffId: ids.staff[1], status: 'pending' },
    });
    ids.tasks.push(task.id);
    expect((await post(tokens.lead, pl.id, { joiningDate: day(1), reason: 'Owner asked for tomorrow' })).status).toBe(201);
    const closed = await prisma.followUpTask.findUniqueOrThrow({ where: { id: task.id } });
    expect([closed.status, closed.answer]).toEqual(['done', 'new_date_agreed']);
  });

  it('refuses a past day, a day over 60 days away, the same day, a missing reason, and a bad format', async () => {
    const pl = await placement();
    expect((await post(tokens.ceo, pl.id, { joiningDate: day(-1), reason: 'because' })).status).toBe(400);
    expect((await post(tokens.ceo, pl.id, { joiningDate: day(61), reason: 'because' })).status).toBe(400);
    expect((await post(tokens.ceo, pl.id, { joiningDate: day(-2), reason: 'because' })).status).toBe(400); // already that day
    expect((await post(tokens.ceo, pl.id, { joiningDate: day(2), reason: ' ' })).status).toBe(400);
    expect((await post(tokens.ceo, pl.id, { joiningDate: '12/12/2026', reason: 'because' })).status).toBe(400);
    expect((await post(tokens.ceo, pl.id, { joiningDate: day(60), reason: 'edge of the window' })).status).toBe(201);
    expect(sent).toHaveLength(2); // only the last, valid one told anybody
  });

  it('refuses a placement that already joined, one not yet paid, and a cancelled one', async () => {
    const joined = await placement({ status: 'active', joinedDate: new Date(`${day(-1)}T00:00:00.000Z`) });
    const unpaid = await placement({ status: 'awaiting_payment', paidAt: null });
    const done = await placement({ status: 'cancelled' });
    for (const pl of [joined, unpaid, done]) expect((await post(tokens.ceo, pl.id, { joiningDate: day(2), reason: 'because' })).status).toBe(400);
    expect(sent).toHaveLength(0);
  });

  it('keeps every role in its scope: another agent 404, Finance 403, nobody signed in 401', async () => {
    const pl = await placement();
    expect((await post(tokens.other, pl.id, { joiningDate: day(2), reason: 'because' })).status).toBe(404);
    expect((await post(tokens.finance, pl.id, { joiningDate: day(2), reason: 'because' })).status).toBe(403);
    expect((await request(app.getHttpServer()).post(`/placements/${pl.id}/joining-date`).send({})).status).toBe(401);
    expect(istDateKey((await prisma.placement.findUniqueOrThrow({ where: { id: pl.id } })).joiningDate!.getTime())).toBe(day(-2));
    expect(sent).toHaveLength(0);
  });

  it('the follow-up answer "new date agreed" carries the date and moves the placement; without a date it is refused until the date is in the future', async () => {
    const pl = await placement();
    const task = await prisma.followUpTask.create({
      data: { code: `FT-JD-${suffix}-2`, kind: 'joining_date_agree', subjectType: 'job_seeker', subjectId: pl.jobSeekerId, relatedType: 'placement', relatedId: pl.id, dueAt: new Date(), assignedStaffId: ids.staff[1], status: 'pending' },
    });
    ids.tasks.push(task.id);
    const call = await prisma.callRecord.create({
      data: {
        code: `CR-JD-${suffix}`, provider: 'mock', providerCallId: `jd-${suffix}`, staffId: ids.staff[1], direction: 'outbound', providerStatus: 'completed',
        answered: true, durationSec: 90, subjectType: 'job_seeker', subjectId: pl.jobSeekerId, purpose: 'follow_up', startedAt: new Date(),
      },
    });
    ids.calls.push(call.id);
    const service = app.get(FollowUpService);
    // An older app sends no date and the placement's day has passed: the task stays open.
    await expect(service.completeTask(task.id, { callRecordId: call.id, answer: 'new_date_agreed' }, ids.staff[1])).rejects.toThrow(/Pick the new joining date/);
    expect((await prisma.followUpTask.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('pending');
    await service.completeTask(task.id, { callRecordId: call.id, answer: 'new_date_agreed', newJoiningDate: day(4), notes: 'Ravi can start Friday' }, ids.staff[1]);
    const saved = await prisma.placement.findUniqueOrThrow({ where: { id: pl.id } });
    expect(istDateKey(saved.joiningDate!.getTime())).toBe(day(4));
    expect((await prisma.followUpTask.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('done');
    expect(sent.map((m) => m.template)).toEqual(['joining_confirmed', 'joining_date_moved']);
  });
});
