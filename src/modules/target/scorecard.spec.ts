import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';
import { auditAverage, median, percent, rankBy, ScorecardService, totalsOf, AgentScorecard, CallMetricCell } from './scorecard.service';
import { CALL_METRICS } from './scorecard-targets';

/**
 * Call agent scorecard (owner, 20-21 Dec 2026), on a real database: each of the 10 metrics' counting rule on seeded data
 * (credit splits, office-time clock, whichever-is-lower), the probation weeks, who may see what and who may edit targets.
 * "Now" is Thursday 24 Dec 2026, 12:30 IST; the agents joined Monday 21 Dec (A3: Wednesday 23 Dec).
 */
describe('Call agent scorecard (10 metrics)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let service: ScorecardService;
  const NOW = new Date('2026-12-24T07:00:00.000Z');
  const at = (ymd: string, hhmm: string) => new Date(Date.parse(`${ymd}T${hhmm}:00.000+05:30`));
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const staffIds: string[] = [];
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const seekers: string[] = [];
  const businesses: string[] = [];
  const calls: string[] = [];
  const convs: string[] = [];
  let n = 0;
  const base = String(Math.floor(100000 + Math.random() * 899999));
  const phone = () => `+9170${base}${String(1000 + (n += 1))}`;
  const actor = (key: string, role: string): JwtPayload => ({ sub: ids[key], code: key, email: `${key}@x`, role } as JwtPayload);

  async function staff(key: string, role: string, boss: string | null, extra: Record<string, unknown> = {}) {
    const row = await prisma.staff.create({
      data: { code: `SC-${key}-${tag}`, name: `SC ${key}`, email: `sc_${key.toLowerCase()}_${tag.toLowerCase()}@laboura.local`, passwordHash: 'x', role, status: 'active', reportsToId: boss, teamLeadId: role === 'call_agent' ? boss : null, ...extra },
    });
    staffIds.push(row.id);
    ids[key] = row.id;
    tokens[key] = jwt.sign({ sub: row.id, role: row.role, code: row.code, email: row.email });
  }
  const get = (path: string, key: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokens[key]}`);
  const put = (path: string, key: string, body: object) => request(app.getHttpServer()).put(path).set('Authorization', `Bearer ${tokens[key]}`).send(body);

  async function seeker(key: string, owner: string | null, extra: Record<string, unknown> = {}) {
    const row = await prisma.jobSeeker.create({
      data: { code: `JS-SC-${tag}-${key}`, name: `Seeker ${key}`, phone: phone(), status: 'lead', phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', registeredByStaffId: owner, createdAt: at('2026-12-22', '10:00'), ...extra },
    });
    seekers.push(row.id);
    return row;
  }
  async function complete(js: string, when: { consent?: Date; selfie?: Date; id?: Date }, skip: string[] = []) {
    for (const purpose of JOB_SEEKER_REQUIRED_CONSENT_PURPOSES) {
      if (skip.includes(purpose)) continue;
      await prisma.consent.create({ data: { subjectType: 'job_seeker', subjectId: js, purpose, granted: true, noticeVersion: '1.3', language: 'en', method: 'sms_link', grantedAt: when.consent ?? at('2026-12-22', '09:50') } });
    }
    await prisma.jobSeeker.update({ where: { id: js }, data: { photoTakenAt: when.selfie ?? at('2026-12-22', '10:00') } });
    await prisma.identityVerification.create({ data: { jobSeekerId: js, method: 'aadhaar_qr', vendor: 'in_house', status: 'verified', nameMatches: true, isAdult: true, verifiedAt: when.id ?? at('2026-12-22', '11:00') } });
  }
  async function business(key: string, extra: Record<string, unknown> = {}) {
    const row = await prisma.business.create({ data: { code: `BZ-SC-${tag}-${key}`, name: `Shop ${key}`, phone: phone(), ownerName: 'Owner', verificationStatus: 'verified', createdAt: at('2026-12-22', '10:00'), ...extra } });
    businesses.push(row.id);
    return row;
  }
  async function pay(data: Record<string, unknown>) {
    n += 1;
    return prisma.payment.create({ data: { code: `PY-SC-${tag}-${n}`, amount: 49900, status: 'succeeded', subjectType: 'job_seeker', subjectId: 'x', ...data } as never });
  }
  async function call(key: string, agentOutcome: string | null) {
    const row = await prisma.callRecord.create({
      data: { code: `CR-SC-${tag}-${calls.length}`, provider: 'mock_telephony', providerCallId: `sc_${tag}_${calls.length}`, direction: 'outbound', providerStatus: 'completed', answered: true, createdAt: at('2026-12-23', '11:00'), answeredAt: at('2026-12-23', '11:00'), staffId: ids[key], agentOutcome },
    });
    calls.push(row.id);
    return row;
  }
  async function chat(key: string, assigned: Date, replyAt: Date | null, outcome: string | null = null) {
    const row = await prisma.whatsAppConversation.create({ data: { phone: phone(), status: 'open', assignedStaffId: ids[key], assignedAt: assigned, openedAt: assigned, outcome } });
    convs.push(row.id);
    if (replyAt) await prisma.whatsAppMessage.create({ data: { conversationId: row.id, direction: 'out', sentByStaffId: ids[key], createdAt: replyAt, body: 'Hello', kind: 'text', status: 'sent' } as never });
    return row;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    service = app.get(ScorecardService);
    const joined = { joinedOn: new Date('2026-12-21T00:00:00.000Z') };
    await staff('CEO', 'ceo', null);
    await staff('MGR', 'manager', ids.CEO);
    await staff('TL', 'team_lead', ids.MGR);
    await staff('TL2', 'team_lead', ids.MGR);
    await staff('A1', 'call_agent', ids.TL, joined);
    await staff('A2', 'call_agent', ids.TL, joined);
    await staff('A3', 'call_agent', ids.TL, { joinedOn: new Date('2026-12-23T00:00:00.000Z') });
    await staff('B1', 'call_agent', ids.TL2, joined);
    await staff('FIN', 'finance', ids.CEO);
    await staff('HR', 'hr', ids.CEO);
    await staff('QA', 'quality_auditor', ids.MGR);
    await staff('FA', 'field_agent', ids.TL);

    // Metric 1: onboarded = every required consent + selfie + ID check, on the day the last happened.
    const js1 = await seeker('1', ids.A1);
    await complete(js1.id, { consent: at('2026-12-22', '09:50'), selfie: at('2026-12-22', '10:00'), id: at('2026-12-22', '11:00') });
    const js2 = await seeker('2', ids.A1); // one required consent missing: not onboarded
    await complete(js2.id, {}, [JOB_SEEKER_REQUIRED_CONSENT_PURPOSES[0]]);
    const js3 = await seeker('3', ids.A2, { assignedStaffId: ids.A1, assignedAt: at('2026-12-22', '09:00') }); // assigned to A1: his credit
    await complete(js3.id, { id: at('2026-12-23', '12:00') });
    const js6 = await seeker('6', ids.B1); // another team
    await complete(js6.id, {});
    // Metric 2: ₹499 bank-confirmed, credited to the owner; step by when it was paid.
    await pay({ type: 'activation', jobSeekerId: js1.id, subjectId: js1.id, confirmedAt: at('2026-12-23', '10:00') }); // no interview yet: step 1 (5)
    // Shared fixtures for the interview / placement rules.
    const shop = await business('S', { accountAgentId: ids.A2, leadCreatedByStaffId: ids.A2 });
    const vacA2 = await prisma.vacancy.create({ data: { code: `VC-SC-${tag}-A2`, businessId: shop.id, tradeSkill: 'Cook', status: 'open', capturedByStaffId: ids.A2 } });
    const vacA1 = await prisma.vacancy.create({ data: { code: `VC-SC-${tag}-A1`, businessId: shop.id, tradeSkill: 'Cook', status: 'open', capturedByStaffId: ids.A1 } });
    const slot = (vac: string, day: string) => prisma.vacancyInterviewSlot.create({ data: { vacancyId: vac, startsAt: at(day, '11:00'), endsAt: at(day, '12:00') } });
    let k = 0;
    const interview = async (vac: string, js: string, proposer: string, day: string, extra: Record<string, unknown>) => {
      const s = await slot(vac, day);
      k += 1;
      return prisma.interview.create({
        data: { code: `INT-SC-${tag}-${k}`, vacancyId: vac, businessId: shop.id, jobSeekerId: js, vacancyInterviewSlotId: s.id, slotStartsAt: s.startsAt, slotEndsAt: s.endsAt, proposedByStaffId: proposer, proposedAt: at('2026-12-21', '10:00'), suitabilitySnapshot: {}, status: 'completed', offerSentAt: at('2026-12-21', '10:00'), replyDueAt: at('2026-12-22', '10:00'), resultDueAt: at('2026-12-23', '10:00'), ...extra } as never,
      });
    };
    // A job seeker whose interview was booked before he paid: step 2 (4); one who paid after joining: step 3 (2).
    const js4 = await seeker('4', ids.A1);
    await interview(vacA2.id, js4.id, ids.A1, '2026-12-22', { status: 'completed', result: 'selected', resultRecordedAt: at('2026-12-22', '12:30') });
    await pay({ type: 'activation', jobSeekerId: js4.id, subjectId: js4.id, confirmedAt: at('2026-12-23', '10:05') });
    const js5 = await seeker('5', ids.A1);
    await prisma.placement.create({ data: { code: `PL-SC-${tag}-5`, vacancyId: vacA2.id, jobSeekerId: js5.id, businessId: shop.id, agreedSalary: 1800000, placementFee: 270000, gstAmount: 0, status: 'active', joinedDate: at('2026-12-20', '10:00') } });
    await pay({ type: 'activation', jobSeekerId: js5.id, subjectId: js5.id, confirmedAt: at('2026-12-23', '10:10') });
    await pay({ type: 'activation', jobSeekerId: js6.id, subjectId: js6.id, confirmedAt: at('2026-12-23', '10:15') }); // B1's, never A1's
    await pay({ type: 'activation', jobSeekerId: js1.id, subjectId: js1.id, status: 'pending' }); // not bank-confirmed

    // Metric 5: interviews held = slot over + result recorded; not a no-show; the agent who booked it.
    const js7 = await seeker('7', ids.A2);
    await interview(vacA2.id, js7.id, ids.A1, '2026-12-23', { status: 'completed', result: 'not_selected', resultRecordedAt: at('2026-12-23', '12:30') });
    const js8 = await seeker('8', ids.A2);
    await interview(vacA2.id, js8.id, ids.A1, '2026-12-23', { status: 'no_show', result: 'no_show', resultRecordedAt: at('2026-12-23', '12:30') });
    const js9 = await seeker('9', ids.A2);
    await interview(vacA2.id, js9.id, ids.A1, '2026-12-23', { status: 'cancelled', cancelledAt: at('2026-12-23', '09:00') });
    // Metric 6: joinings day 7 (joined 15 Dec: the 7th day is 22 Dec). Split 50/50 between the job seeker's owner (A1) and the vacancy's (A2).
    const js10 = await seeker('10', ids.A1);
    await prisma.placement.create({ data: { code: `PL-SC-${tag}-10`, vacancyId: vacA2.id, jobSeekerId: js10.id, businessId: shop.id, agreedSalary: 1800000, placementFee: 270000, gstAmount: 0, status: 'active', joinedDate: at('2026-12-15', '10:00') } });
    // Same agent on both sides: a full joining. Joined 16 Dec, the 7th day is 23 Dec.
    const js11 = await seeker('11', ids.A1);
    await prisma.placement.create({ data: { code: `PL-SC-${tag}-11`, vacancyId: vacA1.id, jobSeekerId: js11.id, businessId: shop.id, agreedSalary: 1800000, placementFee: 270000, gstAmount: 0, status: 'active', joinedDate: at('2026-12-16', '10:00') } });
    // A worker who left: not counted.
    const js12 = await seeker('12', ids.A1);
    await prisma.placement.create({ data: { code: `PL-SC-${tag}-12`, vacancyId: vacA1.id, jobSeekerId: js12.id, businessId: shop.id, agreedSalary: 1800000, placementFee: 270000, gstAmount: 0, status: 'dropped_out', joinedDate: at('2026-12-16', '10:00'), dropoutReportedAt: at('2026-12-18', '10:00') } });

    // Metrics 3 and 4: businesses.
    const bz1 = await business('1', { leadCreatedByStaffId: ids.A1 });
    await prisma.vacancy.create({ data: { code: `VC-SC-${tag}-B1`, businessId: bz1.id, tradeSkill: 'Cook', status: 'open', confirmedAt: at('2026-12-23', '10:00'), capturedByStaffId: ids.A1 } });
    await business('2', { leadCreatedByStaffId: ids.A1 }); // a lead that was not onboarded
    await pay({ type: 'first_hire_fee', businessId: bz1.id, subjectType: 'business', subjectId: bz1.id, amount: 49900, confirmedAt: at('2026-12-23', '11:00') });
    const field = await business('F', { leadCreatedByStaffId: ids.A1, leadChannel: 'field_visit' });
    await pay({ type: 'first_hire_fee', businessId: field.id, subjectType: 'business', subjectId: field.id, confirmedAt: at('2026-12-23', '11:00') }); // collected in person: the field agent's
    const planned = await prisma.placement.create({ data: { code: `PL-SC-${tag}-P`, vacancyId: vacA1.id, jobSeekerId: js11.id, businessId: bz1.id, agreedSalary: 1800000, placementFee: 270000, gstAmount: 0, status: 'confirmed', firstHirePlan: 'guarantee' } });
    await pay({ type: 'placement_fee', businessId: bz1.id, placementId: planned.id, subjectType: 'placement', subjectId: planned.id, amount: 200000, confirmedAt: at('2026-12-23', '12:00') }); // the 15% balance (10)

    // Metric 7: chats. 3 minutes (fast); 20 minutes (slow); arrived 07:30 before the 09:30 shift, answered 09:33 (3 office minutes: fast).
    await chat('A1', at('2026-12-23', '10:00'), at('2026-12-23', '10:03'), 'interested');
    await chat('A1', at('2026-12-23', '10:30'), at('2026-12-23', '10:50'));
    await chat('A1', at('2026-12-23', '07:30'), at('2026-12-23', '09:33'));
    // Metric 8: missed calls: called back in 20 minutes (fast), in 90 (slow).
    await prisma.callbackTask.create({ data: { callId: `cb_${tag}_1`, phone: phone(), status: 'completed', assignedToStaffId: ids.A1, assignedAt: at('2026-12-23', '10:00'), firstAttemptAt: at('2026-12-23', '10:20') } });
    await prisma.callbackTask.create({ data: { callId: `cb_${tag}_2`, phone: phone(), status: 'completed', assignedToStaffId: ids.A1, assignedAt: at('2026-12-23', '10:00'), firstAttemptAt: at('2026-12-23', '11:30') } });
    // Metric 9: records complete (2 answered calls + 3 chats = 5 rounds; 1 call and 1 chat have an outcome).
    const c1 = await call('A1', 'interested');
    const c2 = await call('A1', null);
    // Metric 10: quality (shared audits; a critical fail is 0).
    await prisma.callQualityScore.create({ data: { callRecordId: c1.id, staffId: ids.A1, scoredByStaffId: ids.TL, checks: {}, score: 90, sharedAt: at('2026-12-23', '15:00'), createdAt: at('2026-12-23', '15:00') } });
    await prisma.callQualityScore.create({ data: { callRecordId: c2.id, staffId: ids.A1, scoredByStaffId: ids.TL, checks: {}, score: 70, criticalFails: ['C1'], sharedAt: at('2026-12-23', '15:00'), createdAt: at('2026-12-23', '15:00') } });
  }, 120000);

  afterAll(async () => {
    await prisma.callQualityScore.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.callbackTask.deleteMany({ where: { assignedToStaffId: { in: staffIds } } });
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: convs } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convs } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: calls } } });
    await prisma.payment.deleteMany({ where: { OR: [{ jobSeekerId: { in: seekers } }, { businessId: { in: businesses } }] } });
    await prisma.interview.deleteMany({ where: { jobSeekerId: { in: seekers } } });
    await prisma.placement.deleteMany({ where: { jobSeekerId: { in: seekers } } });
    await prisma.vacancyInterviewSlot.deleteMany({ where: { vacancy: { businessId: { in: businesses } } } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businesses } } });
    await prisma.business.deleteMany({ where: { id: { in: businesses } } });
    await prisma.consent.deleteMany({ where: { subjectType: 'job_seeker', subjectId: { in: seekers } } });
    await prisma.identityVerification.deleteMany({ where: { jobSeekerId: { in: seekers } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekers } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const cell = (card: AgentScorecard, key: string) => card.metrics.find((m) => m.key === key) as CallMetricCell;
  async function agentCard(key: string, query: { week?: string; month?: string } = { week: '2026-12-23' }) {
    const answer = await service.forViewer(actor(key, 'call_agent'), query, NOW);
    return { answer, card: answer.agents[0] };
  }

  describe('the 10 counting rules', () => {
    it('1. onboarded: all consents + selfie + ID check, on the day the last happened; credit to the assigned/registering agent', async () => {
      const { card } = await agentCard('A1');
      // js1 (22 Dec) and js3 (assigned to A1, ID check 23 Dec). js2 lacks a consent; js6 is B1's.
      expect(cell(card, 'jobSeekersOnboarded').value).toBe(2);
      expect(card.period).toBe('probation_w1');
    });

    it('2. job seeker payments: bank-confirmed only, to the owner; step 5 before an interview, 4 after, 2 after joining', async () => {
      const { card } = await agentCard('A1');
      expect(cell(card, 'jobSeekerPayments').value).toBe(3); // js1, js4, js5 (not the pending one, not B1's js6)
      const b1 = await agentCard('B1');
      expect(cell(b1.card, 'jobSeekerPayments').value).toBe(1);
    });

    it('3. business onboarding: businesses with a confirmed vacancy / business leads; a field visit shop is not his', async () => {
      const { card } = await agentCard('A1');
      const c = cell(card, 'businessOnboarding');
      // leads: bz1, bz2 and the field-visit shop (created by him) = 3 phones; onboarded: bz1 only (the field shop has no confirmed vacancy anyway)
      expect(c.basis).toBe(3);
      expect(c.value).toBe(33);
    });

    it('4. business payments: first hire, 15% balance; not when a field agent collected it', async () => {
      const { card } = await agentCard('A1');
      expect(cell(card, 'businessPayments').value).toBe(2); // ₹499 + balance; the field shop's is the field agent's
    });

    it('5. interviews held: slot over with a result recorded; no-shows and cancellations do not count', async () => {
      const { card } = await agentCard('A1');
      expect(cell(card, 'interviewsHeld').value).toBe(2); // selected (22 Dec) and not_selected (23 Dec)
    });

    it('6. joinings day 7: 50/50 between the job seeker owner and the vacancy owner; a full 1 for the same agent; not a worker who left', async () => {
      const a1 = await agentCard('A1');
      expect(cell(a1.card, 'joinings').value).toBe(1.5); // 0.5 (js10) + 1 (js11)
      const a2 = await agentCard('A2');
      expect(cell(a2.card, 'joinings').value).toBe(0.5);
    });

    it('7. chats in 5 minutes, counted in office time (a chat before the shift counts from the shift start)', async () => {
      const { card } = await agentCard('A1');
      const c = cell(card, 'chatsIn5');
      expect(c.basis).toBe(3);
      expect(c.value).toBe(67); // 3 min, 20 min, 3 office min
    });

    it('8. missed calls called back within 30 office minutes', async () => {
      const { card } = await agentCard('A1');
      expect(cell(card, 'missedCallsIn30').value).toBe(50);
    });

    it('9. records complete: answered calls + chat rounds with an outcome', async () => {
      const { card } = await agentCard('A1');
      const c = cell(card, 'recordsComplete');
      expect(c.basis).toBe(5);
      expect(c.value).toBe(40);
    });

    it('10. quality: average of shared audits, a critical fail is 0', async () => {
      const { card } = await agentCard('A1');
      expect(cell(card, 'quality').value).toBe(45);
    });

    it('points: counts x weights, onboarding capped at 25% of the week target, never rupees', async () => {
      const { card } = await agentCard('A1');
      // onboarding 2; payments 5+4+2; business onboarded 3; business payments 5+10; interviews 2x3; joinings 1.5x10
      expect(card.pointsDetail?.value).toBe(2 + 11 + 3 + 15 + 6 + 15);
      expect(card.pointsDetail?.target).toBe(80);
      expect(cell(card, 'points').standing).toBe('behind');
    });
  });

  describe('targets and weeks', () => {
    it('week 1 targets come from the table: js onboarded 20-25 a day x working days elapsed, capped by 40% of the leads', async () => {
      const { card } = await agentCard('A1');
      const js = cell(card, 'jobSeekersOnboarded');
      expect(js.target?.workingDays).toBe(4); // Mon 21 to Thu 24
      expect(js.target?.storedMin).toBe(20);
      expect(js.target?.leadCap).not.toBeNull();
      expect(js.target!.min).toBeLessThanOrEqual(js.target!.leadCap!); // whichever is lower
      expect(cell(card, 'chatsIn5').target).toMatchObject({ min: 70, max: 70 });
      expect(cell(card, 'quality').target).toMatchObject({ min: 70 });
    });

    it('a mid-week joiner (23 Dec) is in week 1 for the week of 23 Dec and his per-day target counts 2 days', async () => {
      const { card } = await agentCard('A3');
      expect(card.period).toBe('probation_w1');
      expect(card.fromYmd).toBe('2026-12-23');
      expect(cell(card, 'jobSeekersOnboarded').target?.workingDays).toBe(2);
    });

    it('week 2 of the same agent uses the week 2 targets; after probation the month has no target: measure only', async () => {
      const w2 = await service.forViewer(actor('A1', 'call_agent'), { week: '2026-12-29' }, NOW);
      expect(w2.agents[0].period).toBe('probation_w2');
      expect(cell(w2.agents[0], 'chatsIn5').target).toMatchObject({ min: 75 });
      const after = await service.forViewer(actor('A1', 'call_agent'), { week: '2027-01-20' }, new Date('2027-01-20T05:00:00.000Z'));
      expect(after.agents[0].period).toBe('month');
      expect(cell(after.agents[0], 'chatsIn5').target).toBeNull();
      expect(cell(after.agents[0], 'chatsIn5').standing).toBe('measure_only');
      expect(after.measureOnly).toBe(true);
    });

    it("the own card has all four weeks, today's progress and the pass status", async () => {
      const { card } = await agentCard('A1');
      expect(card.weeks?.map((w) => [w.startYmd, w.endYmd])).toEqual([['2026-12-21', '2026-12-26'], ['2026-12-28', '2027-01-02'], ['2027-01-04', '2027-01-09'], ['2027-01-11', '2027-01-16']]);
      expect(card.weeks?.[0].finished).toBe(false);
      expect(card.weeks?.[0].points).toBe(card.pointsDetail?.value);
      expect(card.probation).toMatchObject({ day: 4, of: 24, joinedOn: '2026-12-21', endsOn: '2027-01-16' });
      expect(card.pass?.status).toBe('in_progress');
      expect(card.today?.perDayTarget).toEqual({ min: 20, max: 25 });
    });

    it('the pass figures and week targets are seeded as in the owner table', async () => {
      const rows = await prisma.$queryRaw<Array<{ period: string; metric: string; min: number | null; max: number | null; leadPercent: number | null }>>`SELECT "period","metric","min","max","leadPercent" FROM "ScorecardTarget" WHERE "role" = 'call_agent'`;
      const get = (p: string, m: string) => rows.find((r) => r.period === p && r.metric === m);
      expect(get('probation_w1', 'jobSeekersOnboarded')).toMatchObject({ min: 20, max: 25, leadPercent: 40 });
      expect(get('probation_w4', 'jobSeekersOnboarded')).toMatchObject({ min: 40, max: 40, leadPercent: 70 });
      expect(get('probation_w3', 'businessPayments')).toMatchObject({ min: 5, leadPercent: 50 });
      expect(get('probation_w4', 'interviewsHeld')).toMatchObject({ min: 10, max: 12 });
      expect(get('probation_w1', 'joinings')).toMatchObject({ min: 0, max: 0 });
      expect([1, 2, 3, 4].map((i) => get(`probation_w${i}`, 'points')?.min)).toEqual([80, 140, 180, 230]);
      expect([1, 2, 3, 4].map((i) => get(`probation_w${i}`, 'quality')?.min)).toEqual([70, 75, 80, 80]);
      expect(get('probation_pass', 'quality')?.min).toBe(75);
      expect(get('probation_pass', 'points')?.min).toBe(75);
      expect(rows.filter((r) => r.period === 'month')).toHaveLength(0);
      expect(CALL_METRICS).toHaveLength(10);
    });
  });

  describe('who sees what', () => {
    it('an agent sees only his own card and the team ranking by points: names and points, nothing else of a teammate', async () => {
      const { answer } = await agentCard('A1');
      expect(answer.scope).toBe('self');
      expect(answer.agents).toHaveLength(1);
      expect(answer.ranking?.map((r) => r.name)).toEqual(expect.arrayContaining(['SC A1', 'SC A2', 'SC A3']));
      expect(answer.ranking?.find((r) => r.me)?.name).toBe('SC A1');
      expect(Object.keys(answer.ranking![0]).sort()).toEqual(['me', 'name', 'position', 'value']);
      expect(answer.ranking?.map((r) => r.name)).not.toContain('SC B1');
      expect(answer.ranking?.[0].position).toBe(1);
    });

    it('over HTTP: an agent gets 200 with no rupee in it; another agent by staffId is 403', async () => {
      const res = await get('/scorecards?week=2026-12-23', 'A1');
      expect(res.status).toBe(200);
      const text = JSON.stringify(res.body);
      expect(text).not.toMatch(/₹|Paise|paise|amount/);
      expect((await get(`/scorecards?staffId=${ids.A2}`, 'A1')).status).toBe(403);
      expect((await get('/scorecard-targets', 'A1')).status).toBe(403);
    });

    it('finance, HR and the quality auditor are refused (403)', async () => {
      for (const who of ['FIN', 'HR', 'QA']) expect((await get('/scorecards', who)).status).toBe(403);
    });

    it('a Team Lead sees his own team only; another team and an unknown agent are refused', async () => {
      const own = await service.forViewer(actor('TL', 'team_lead'), { week: '2026-12-23' }, NOW);
      const names = own.agents.map((a) => a.name);
      expect(names).toEqual(expect.arrayContaining(['SC A1', 'SC A2', 'SC A3']));
      expect(names).not.toContain('SC B1');
      await expect(service.forViewer(actor('TL', 'team_lead'), { staffId: ids.B1 }, NOW)).rejects.toThrow('Agent not found');
      // Scorecard query:staffId: another team and another agent are refused
      const res = await get(`/scorecards?staffId=${ids.B1}`, 'TL');
      expect(res.status).toBe(404);
    });

    it('a Manager sees his tree and the CEO everyone, with totals; the table carries targets and RAG, the card opens by staffId', async () => {
      const mgr = await service.forViewer(actor('MGR', 'manager'), { week: '2026-12-23' }, NOW);
      expect(mgr.agents.map((a) => a.name)).toEqual(expect.arrayContaining(['SC A1', 'SC B1', 'SC FA']));
      expect(mgr.totals?.find((t) => t.kind === 'call_agent')?.agents).toBeGreaterThanOrEqual(4);
      const a1 = mgr.agents.find((a) => a.name === 'SC A1')!;
      expect(cell(a1, 'chatsIn5').rag).toBe('amber'); // 67 against 70
      expect(a1.weeks).toBeUndefined();
      const one = await service.forViewer(actor('CEO', 'ceo'), { staffId: ids.A1, week: '2026-12-23' }, NOW);
      expect(one.agents).toHaveLength(1);
      expect(one.agents[0].weeks).toHaveLength(4);
    });

    it('the field agent card still works, by month', async () => {
      const res = await service.forViewer(actor('FA', 'field_agent'), {}, NOW);
      expect(res.agents[0].kind).toBe('field');
      expect(res.agents[0].metrics.map((m) => m.key)).toContain('placementsClosed');
    });
  });

  describe('editing the targets (CEO only, audited)', () => {
    it('Team Lead, Manager, agents and Finance cannot edit (403); the CEO edits with a reason and it is audited', async () => {
      const body = { role: 'call_agent', period: 'probation_w1', metric: 'chatsIn5', min: 72, max: 72, reason: 'Owner test' };
      for (const who of ['TL', 'MGR', 'A1', 'FIN', 'HR']) expect((await put('/scorecard-targets', who, body)).status).toBe(403);
      // Owner, 21 Dec 2026: the Team Lead and the Manager may view the targets (read-only); agents, Finance and HR may not.
      for (const who of ['TL', 'MGR']) expect((await get('/scorecard-targets', who)).status).toBe(200);
      for (const who of ['A1', 'FIN', 'HR']) expect((await get('/scorecard-targets', who)).status).toBe(403);
      expect((await put('/scorecard-targets', 'CEO', { ...body, reason: '' })).status).toBe(400);
      expect((await put('/scorecard-targets', 'CEO', { ...body, min: 80, max: 70 })).status).toBe(400);
      expect((await put('/scorecard-targets', 'CEO', { ...body, metric: 'chatsIn5', leadPercent: 40 })).status).toBe(400);
      const ok = await put('/scorecard-targets', 'CEO', body);
      expect(ok.status).toBe(200);
      const { card } = await agentCard('A1');
      expect(cell(card, 'chatsIn5').target).toMatchObject({ min: 72, max: 72 });
      const audit = await prisma.auditLog.findFirst({ where: { actorId: ids.CEO, action: 'scorecard.target_changed' } });
      expect(audit).not.toBeNull();
      expect(audit?.reason).toBe('Owner test');
      const view = await get('/scorecard-targets', 'CEO');
      expect(view.status).toBe(200);
      expect(view.body.rows.length).toBeGreaterThan(50);
      // restore the seeded figure
      expect((await put('/scorecard-targets', 'CEO', { ...body, min: 70, max: 70, reason: 'Put back' })).status).toBe(200);
    });

    it('a month target the CEO sets makes the month leave "measure only"', async () => {
      const set = await put('/scorecard-targets', 'CEO', { role: 'call_agent', period: 'month', metric: 'recordsComplete', min: 90, max: 90, reason: 'Month 2 targets' });
      expect(set.status).toBe(200);
      const after = await service.forViewer(actor('A1', 'call_agent'), { week: '2027-01-20' }, new Date('2027-01-20T05:00:00.000Z'));
      expect(cell(after.agents[0], 'recordsComplete').target).toMatchObject({ min: 90 });
      await prisma.$executeRaw`DELETE FROM "ScorecardTarget" WHERE "role" = 'call_agent' AND "period" = 'month'`;
    });
  });
});

describe('scorecard helpers', () => {
  it('median, percent, audit average and ranking', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([])).toBeNull();
    expect(percent(1, 3)).toBe(33);
    expect(percent(1, 0)).toBeNull();
    expect(auditAverage([{ score: 90, criticalFails: [] }, { score: 70, criticalFails: ['C1'] }])).toBe(45);
    expect([...rankBy([{ code: 'B', value: 3 }, { code: 'A', value: 3 }, { code: 'C', value: null }], 'higher').entries()]).toEqual([['A', 1], ['B', 2], ['C', 3]]);
  });

  it('team totals add counts and average the rest', () => {
    const card = (value: number): AgentScorecard => ({
      staffId: 'x', code: 'c', name: 'n', kind: 'call_agent', teamLeadId: null, rank: { position: 1, of: 1, metric: 'points' },
      metrics: [{ key: 'a', label: 'A', unit: 'count', better: 'higher', value }, { key: 'b', label: 'B', unit: 'percent', better: 'higher', value }],
    });
    const t = totalsOf([card(2), card(4)]);
    expect(t[0].metrics.map((m) => m.value)).toEqual([6, 3]);
  });
});
