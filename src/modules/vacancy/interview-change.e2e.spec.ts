import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ConsentLinkService } from '../consent/consent-link.service';
import { CeoBusinessesService } from '../ceo-portal/ceo-businesses.service';
import { InterviewService } from './interview.service';
import { turnAutomaticHitsOn } from '../../test-support/automatic-hits-spec';

jest.setTimeout(180000);

const DAY = 24 * 3600 * 1000;

/** The India calendar day `days` from now, YYYY-MM-DD. */
function istDay(days: number): string {
  return new Date(Date.now() + days * DAY + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * "Change time" and "Cancel interview" against the database (owner request, 4 Dec 2026):
 * who may (field agent on his own businesses, any call agent, his Team Lead, a Manager in his
 * tree, the CEO), the locked transaction, the 2-change limit for agents, the decline routing,
 * the audit rows, and a "yes" after the slot ended (no hit, waits for a new time).
 */
describe('Interview change time and cancel (API and database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const ts = Date.now();
  const tail = String(ts).slice(-6);
  const staffIds: string[] = [];
  const people: Record<string, { id: string; token: string }> = {};
  const businesses: string[] = [];
  const seekers: string[] = [];
  let n = 0;
  let businessId = '';
  let vacancyId = '';
  let seekerId = '';

  async function mk(key: string, role: string, extra: Record<string, unknown> = {}) {
    const staff = await prisma.staff.create({
      data: { code: `IVC-${key}-${ts}`, name: `IvChange ${key}`, email: `ivchange_${key}_${ts}@laboura.local`, role, passwordHash: 'hash', status: 'active', ...extra },
    });
    staffIds.push(staff.id);
    const session = await prisma.staffSession.create({
      data: { staffId: staff.id, expiresAt: new Date(Date.now() + 15 * 60 * 1000), absoluteExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000), lastActivityAt: new Date() },
    });
    const payload: JwtPayload = { sub: staff.id, role, email: staff.email, code: staff.code, teamLeadId: staff.teamLeadId, sid: session.id };
    people[key] = { id: staff.id, token: jwt.sign(payload, { expiresIn: '15m' }) };
    return staff;
  }
  const phone = () => `+916${tail}${String(++n).padStart(3, '0')}`.slice(0, 13);
  const post = (who: string, path: string, body: Record<string, unknown> = {}) =>
    request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${people[who].token}`).send(body);
  const get = (who: string, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${people[who].token}`);

  async function interviewAt(key: string, status: string, startsInMs: number, extra: Record<string, unknown> = {}) {
    const startsAt = new Date(Date.now() + startsInMs);
    const endsAt = new Date(startsAt.getTime() + 3600000);
    const slot = await prisma.vacancyInterviewSlot.create({ data: { vacancyId, startsAt, endsAt, capacity: 1 } });
    return prisma.interview.create({
      data: {
        code: `INT-IVC-${tail}-${key}`, vacancyId, businessId, jobSeekerId: seekerId, vacancyInterviewSlotId: slot.id,
        slotStartsAt: startsAt, slotEndsAt: endsAt, proposedByStaffId: people.faA.id, proposedAt: new Date(), suitabilitySnapshot: {},
        status, offerSentAt: new Date(), replyDueAt: new Date(Date.now() + 2 * DAY), resultDueAt: new Date(endsAt.getTime() + 6 * 3600000),
        agentAttendanceRequired: true, interviewType: 'at_shop', ...extra,
      },
    });
  }
  const move = (over: Record<string, unknown> = {}) => ({ date: istDay(2), time: '11:00', type: 'at_shop', askedBy: 'job_seeker', reason: 'He has an exam that morning', ...over });

  let restoreAutomaticHits: () => void = () => undefined;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    // Owner, 26 Dec 2026: the automatic hit rule is paused unless the switch is on; this spec tests the rule itself.
    restoreAutomaticHits = turnAutomaticHitsOn();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);

    const ceo = await mk('ceo', 'ceo');
    const mgrA = await mk('mgrA', 'manager', { reportsToId: ceo.id });
    const mgrB = await mk('mgrB', 'manager', { reportsToId: ceo.id });
    const tlA = await mk('tlA', 'team_lead', { reportsToId: mgrA.id });
    const tlB = await mk('tlB', 'team_lead', { reportsToId: mgrB.id });
    await mk('caA', 'call_agent', { teamLeadId: tlA.id, reportsToId: tlA.id });
    await mk('faA', 'field_agent', { teamLeadId: tlA.id, reportsToId: tlA.id });
    await mk('faB', 'field_agent', { teamLeadId: tlB.id, reportsToId: tlB.id });
    await mk('fin', 'finance', { reportsToId: ceo.id });

    const business = await prisma.business.create({
      data: { code: `BZ-IVC-${tail}`, name: `IvChange Shop ${tail}`, phone: phone(), ownerName: 'Owner', accountAgentId: people.faA.id, verificationStatus: 'verified', locality: 'Indiranagar' },
    });
    businessId = business.id;
    businesses.push(business.id);
    const vacancy = await prisma.vacancy.create({
      data: { code: `VC-IVC-${tail}`, businessId, tradeSkill: 'Cook', status: 'open', capturedByStaffId: people.faA.id, salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly' },
    });
    vacancyId = vacancy.id;
    const seeker = await prisma.jobSeeker.create({
      data: {
        code: `JS-IVC-${tail}`, name: `IvChange Seeker`, phone: phone(), status: 'active', city: 'Bengaluru', phoneVerified: true,
        minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', registeredByStaffId: people.caA.id,
        paymentReceivedAt: new Date(Date.now() - 2 * DAY), guaranteeStartsAt: new Date(Date.now() - 2 * DAY),
      },
    });
    seekerId = seeker.id;
    seekers.push(seeker.id);
  });

  afterAll(async () => {
    restoreAutomaticHits();
    const interviews = await prisma.interview.findMany({ where: { businessId: { in: businesses } }, select: { id: true } });
    const interviewIds = interviews.map((i) => i.id);
    await prisma.followUpTask.deleteMany({ where: { relatedType: 'interview', relatedId: { in: interviewIds } } });
    await prisma.visitAssignment.deleteMany({ where: { businessId: { in: businesses } } });
    await prisma.publicLink.deleteMany({ where: { subjectType: 'interview', subjectId: { in: interviewIds } } }).catch(() => undefined);
    await prisma.messageLog.deleteMany({ where: { relatedType: 'interview', relatedId: { in: interviewIds } } }).catch(() => undefined);
    await prisma.statusHistory.deleteMany({ where: { subjectType: 'interview', subjectId: { in: interviewIds } } });
    await prisma.jobSeekerHit.deleteMany({ where: { jobSeekerId: { in: seekers } } });
    await prisma.replacementCandidate.deleteMany({ where: { interviewId: { in: interviewIds } } });
    await prisma.interview.updateMany({ where: { id: { in: interviewIds } }, data: { rescheduledFromId: null } });
    await prisma.interview.deleteMany({ where: { id: { in: interviewIds } } });
    await prisma.vacancyInterviewSlot.deleteMany({ where: { vacancy: { businessId: { in: businesses } } } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businesses } } });
    await prisma.business.deleteMany({ where: { id: { in: businesses } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekers } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: [...staffIds, 'system'] }, entityCode: { contains: `IVC-${tail}` } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { teamLeadId: null, reportsToId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('refuses people outside the interview: another field agent, another team, another Manager tree, Finance', async () => {
    const iv = await interviewAt('SCOPE', 'confirmed', 3 * DAY);
    // change options: another field agent's business is refused (403)
    expect((await get('faB', `/interviews/${iv.id}/change-options`)).status).toBe(403);
    expect((await get('faA', `/interviews/${iv.id}/change-options`)).body).toEqual(expect.objectContaining({ canChange: true, rescheduleCount: 0 }));
    // Change time: a field agent on another agent's business is refused (403)
    expect((await post('faB', `/interviews/${iv.id}/reschedule`, move())).status).toBe(403);
    // Cancel: a Team Lead of another team is refused (403)
    expect((await post('tlB', `/interviews/${iv.id}/cancel`, { reason: 'booked_by_mistake' })).status).toBe(403);
    expect((await post('mgrB', `/interviews/${iv.id}/cancel`, { reason: 'booked_by_mistake' })).status).toBe(404);
    expect((await post('fin', `/interviews/${iv.id}/cancel`, { reason: 'booked_by_mistake' })).status).toBe(403);
    // Nothing changed.
    expect((await prisma.interview.findUniqueOrThrow({ where: { id: iv.id } })).status).toBe('confirmed');
  });

  it('Change time: the old interview becomes rescheduled, a new offer replaces it, audited, no hit', async () => {
    const iv = await interviewAt('MOVE', 'confirmed', 3 * DAY, { businessDetailsSentAt: new Date(), candidateRespondedAt: new Date() });
    const res = await post('caA', `/interviews/${iv.id}/reschedule`, move());
    expect(res.status).toBe(201);
    expect(res.body).toEqual(expect.objectContaining({ hit: false, rescheduledFrom: expect.objectContaining({ id: iv.id, status: 'rescheduled' }) }));
    const old = await prisma.interview.findUniqueOrThrow({ where: { id: iv.id }, include: { rescheduledTo: true } });
    expect(old).toEqual(expect.objectContaining({ status: 'rescheduled', rescheduleAskedBy: 'job_seeker', rescheduleReason: 'He has an exam that morning', rescheduledByStaffId: people.caA.id }));
    expect(old.rescheduledTo).toEqual(expect.objectContaining({ status: 'offered', rescheduleCount: 1, agentAttendanceRequired: true, proposedByStaffId: people.faA.id, interviewType: 'at_shop' }));
    expect(old.rescheduledTo!.slotStartsAt.toISOString()).toBe(new Date(`${istDay(2)}T05:30:00.000Z`).toISOString());
    expect(await prisma.jobSeekerHit.count({ where: { jobSeekerId: seekerId, interviewId: iv.id } })).toBe(0);
    const auditRow = await prisma.auditLog.findFirst({ where: { action: 'interview.rescheduled', entityCode: iv.code } });
    expect(auditRow?.actorId).toBe(people.caA.id);
    expect(auditRow?.after).toEqual(expect.objectContaining({ newInterviewCode: old.rescheduledTo!.code, askedBy: 'job_seeker', hit: false }));
    // He had accepted the old time: the new one is a fresh offer he accepts again (approved template only).
    expect(await prisma.messageLog.count({ where: { relatedType: 'interview', relatedId: old.rescheduledTo!.id, template: 'interview_offer' } })).toBeGreaterThan(0);
    // The owner had been told who comes: no approved template for a moved time, so the agent calls him.
    expect(res.body.callOwner).toBe(true);
    // The interview lists show "Rescheduled to" and leave the old time out of today's count.
    const list = await app.get(CeoBusinessesService).interviews({ from: new Date(Date.now() - DAY), to: new Date(Date.now() + 5 * DAY) }, new Date());
    const row = list.rows.find((r) => r.id === iv.id);
    expect(row).toEqual(expect.objectContaining({ status: 'rescheduled', overdue: false, rescheduledTo: expect.objectContaining({ id: old.rescheduledTo!.id }) }));
    expect(list.rows.find((r) => r.id === old.rescheduledTo!.id)?.rescheduledFrom).toEqual(expect.objectContaining({ id: iv.id }));
    // The old one cannot be changed again; the new one can.
    expect((await post('caA', `/interviews/${iv.id}/reschedule`, move({ time: '12:00' }))).status).toBe(409);
  });

  it('agents change one chain at most twice; the third change needs the Team Lead (or above)', async () => {
    const iv = await interviewAt('LIMIT', 'offered', 3 * DAY, { rescheduleCount: 2 });
    const refused = await post('caA', `/interviews/${iv.id}/reschedule`, move({ time: '13:00' }));
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('RESCHEDULE_LIMIT');
    const byLead = await post('tlA', `/interviews/${iv.id}/reschedule`, move({ time: '13:00' }));
    expect(byLead.status).toBe(201);
    expect(byLead.body.interview.rescheduleCount).toBe(3);
  });

  it('Cancel: cancelled with the reason, no hit; "doesn\'t want it" goes to the declined path (a hit)', async () => {
    const iv = await interviewAt('CANCEL', 'confirmed', 3 * DAY);
    const res = await post('faA', `/interviews/${iv.id}/cancel`, { reason: 'business_filled_elsewhere', note: 'Hired someone' });
    expect(res.status).toBe(201);
    expect(await prisma.interview.findUniqueOrThrow({ where: { id: iv.id } })).toEqual(expect.objectContaining({ status: 'cancelled', cancelReason: 'business_filled_elsewhere', cancelledByStaffId: people.faA.id }));
    expect(await prisma.jobSeekerHit.count({ where: { jobSeekerId: seekerId, interviewId: iv.id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: 'interview.cancelled', entityCode: iv.code } })).toBe(1);
    expect(await prisma.messageLog.count({ where: { relatedType: 'interview', relatedId: iv.id, template: 'interview_cancelled' } })).toBeGreaterThan(0);
    expect(res.body).toEqual(expect.objectContaining({ status: 'cancelled', hit: false, callJobSeeker: false }));
    // "Booked by mistake": the approved text names the business as the reason, so nothing is sent and the agent calls him.
    const mistake = await interviewAt('MISTAKE', 'offered', 3 * DAY);
    const byMistake = await post('caA', `/interviews/${mistake.id}/cancel`, { reason: 'booked_by_mistake' });
    expect(byMistake.body).toEqual(expect.objectContaining({ status: 'cancelled', hit: false, callJobSeeker: true }));
    expect(await prisma.messageLog.count({ where: { relatedType: 'interview', relatedId: mistake.id } })).toBe(0);

    const declined = await interviewAt('DECLINE', 'offered', 3 * DAY);
    const answer = await post('caA', `/interviews/${declined.id}/cancel`, { reason: 'job_seeker_does_not_want', note: 'Too far' });
    expect(answer.status).toBe(201);
    expect(answer.body).toEqual(expect.objectContaining({ status: 'declined', hit: true }));
    expect((await prisma.interview.findUniqueOrThrow({ where: { id: declined.id } })).status).toBe('declined');
    expect(await prisma.jobSeekerHit.count({ where: { jobSeekerId: seekerId, interviewId: declined.id, reason: 'offer_declined' } })).toBe(1);
  });

  it('automatic hits paused (26 Dec 2026): "doesn\'t want it" still records his no on the interview, but no hit and no hit count', async () => {
    restoreAutomaticHits();
    try {
      const before = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId }, select: { hitCount: true, status: true } });
      const declined = await interviewAt('PAUSED', 'offered', 3 * DAY);
      const answer = await post('caA', `/interviews/${declined.id}/cancel`, { reason: 'job_seeker_does_not_want', note: 'Too far' });
      expect(answer.status).toBe(201);
      expect(answer.body).toEqual(expect.objectContaining({ status: 'declined', hit: false }));
      expect((await prisma.interview.findUniqueOrThrow({ where: { id: declined.id } })).status).toBe('declined');
      expect(await prisma.jobSeekerHit.count({ where: { jobSeekerId: seekerId, interviewId: declined.id } })).toBe(0);
      const after = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId }, select: { hitCount: true, status: true } });
      expect(after).toEqual(before);
    } finally {
      restoreAutomaticHits = turnAutomaticHitsOn();
    }
  });

  it('a Yes after the slot ended is his reply: no confirmation, no hit later, a task for his agent, and a new time can be given', async () => {
    const iv = await interviewAt('LATE', 'offered', -2 * 3600000);
    const token = await app.get(ConsentLinkService).createInterviewActionToken(iv.id, 'candidate_reply', (await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } })).phone, iv.replyDueAt);
    const res = await request(app.getHttpServer()).post(`/interviews/reply/${token}`).send({ answer: 'yes' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual(expect.objectContaining({ status: 'offered', timePassed: true }));
    const saved = await prisma.interview.findUniqueOrThrow({ where: { id: iv.id } });
    expect(saved.status).toBe('offered');
    expect(saved.needsNewTimeAt).not.toBeNull();
    expect(saved.businessDetailsSentAt).toBeNull();
    expect(await prisma.followUpTask.count({ where: { kind: 'interview_time_change', relatedId: iv.id, assignedStaffId: people.caA.id, status: 'pending' } })).toBe(1);
    // PR 270 review: opening the used link again still shows "time has passed" (never a new reply).
    const reopened = await request(app.getHttpServer()).get(`/interviews/reply/${token}`);
    expect(reopened.status).toBe(200);
    expect(reopened.body).toEqual(expect.objectContaining({ needsNewTime: true, awaitingReply: false }));
    expect((await request(app.getHttpServer()).post(`/interviews/reply/${token}`).send({ answer: 'yes' })).status).toBe(400);
    // The reply sweep after the deadline leaves it alone: no no-reply hit.
    await app.get(InterviewService).processDueReplies(new Date(Date.now() + 3 * DAY));
    expect((await prisma.interview.findUniqueOrThrow({ where: { id: iv.id } })).status).toBe('offered');
    expect(await prisma.jobSeekerHit.count({ where: { jobSeekerId: seekerId, interviewId: iv.id } })).toBe(0);
    // His agent gives a new time; the task closes itself.
    expect((await post('caA', `/interviews/${iv.id}/reschedule`, move({ time: '14:00', askedBy: 'laboura' }))).status).toBe(201);
    expect(await prisma.followUpTask.count({ where: { kind: 'interview_time_change', relatedId: iv.id, status: 'done', answer: 'rescheduled' } })).toBe(1);
    // Moved: the old link is closed again (the new time goes out as a fresh offer).
    expect((await request(app.getHttpServer()).get(`/interviews/reply/${token}`)).status).toBe(400);
  });
});
