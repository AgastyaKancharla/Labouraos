import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { AnonymisationService } from '../../common/anonymisation/anonymisation.service';
import { PaymentService } from '../payment/payment.service';
import { FinanceRefundsService } from '../finance/finance-refunds.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerTokenService } from '../../common/customer-auth/customer-token.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { tradeKey } from '../vacancy/matching.service';
import { AppMeetingService } from './app-meeting.service';

// These cases follow the rule with the business check on. The rule with it off (the default since
// 27 Dec 2026) is covered in business/no-business-check*.spec.ts.
process.env.BUSINESS_CHECK_REQUIRED = 'on';

jest.setTimeout(120000);

const API = '/customer-api/v1';
const LISTS = 'app_jobs_and_people';
const MEETINGS = 'app_interviews';
const PAYMENTS = 'app_upi_payment';
const CHECK = 'app_business_check';
const SWITCHES = [LISTS, MEETINGS, PAYMENTS, CHECK, 'app_job_seekers_free'];
const HOUR = 3_600_000;

/**
 * Paid interviews in the Laboura app against the real application and database: free matching, the business pays for a
 * position first, then the job seeker pays once and passes the ID check, a normal interview is fixed, both answer.
 */
describe('Laboura app: paid interviews (API and database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tokens: CustomerTokenService;
  let switches: RuntimeSwitchService;
  const stamp = String(Date.now()).slice(-8);
  const tradeName = `Meeting ${stamp}`;
  const shopName = `Meeting Shop ${stamp}`;
  let agentId = '';
  let ceoId = '';
  let tradeId = '';
  let seekerId = '';
  let secondId = '';
  let businessId = '';
  let vacancyId = '';
  const people: Record<'seeker' | 'owner' | 'stranger', { account: string; profile: string; bearer: string }> = {
    seeker: { account: '', profile: '', bearer: '' }, owner: { account: '', profile: '', bearer: '' }, stranger: { account: '', profile: '', bearer: '' },
  };
  const phone = (n: number) => `+9174${stamp.slice(-7)}${n}`;
  const http = () => request(app.getHttpServer());
  const setSwitch = (key: string, value: 'on' | 'off') => switches.set({ id: ceoId, role: 'ceo' }, key, value, 'testing paid interviews');

  async function signedIn(who: keyof typeof people, n: number, profile: { kind: string; role: string; jobSeekerId?: string; businessId?: string } | null) {
    const account = await prisma.customerAccount.create({ data: { phone: phone(n), phoneVerifiedAt: new Date(), createdVia: 'phone' } });
    const session = await prisma.customerSession.create({
      data: { accountId: account.id, refreshTokenHash: tokens.hashRefreshToken(`meeting-${stamp}-${n}`), signedInWith: 'phone', expiresAt: new Date(Date.now() + 86_400_000) },
    });
    people[who].account = account.id;
    people[who].bearer = `Bearer ${tokens.signAccess(account.id, session.id).accessToken}`;
    if (profile) {
      const row = await prisma.customerProfile.create({
        data: { accountId: account.id, kind: profile.kind, role: profile.role, jobSeekerId: profile.jobSeekerId, businessId: profile.businessId, linkedVia: 'phone_match' },
      });
      people[who].profile = row.id;
    }
  }

  const get = (who: keyof typeof people, path: string) => http().get(`${API}${path}`).set('Authorization', people[who].bearer);
  const post = (who: keyof typeof people, path: string) => http().post(`${API}${path}`).set('Authorization', people[who].bearer);
  const jobsPath = () => `/me/profiles/${people.seeker.profile}/suitable-jobs`;
  const peoplePath = () => `/me/profiles/${people.owner.profile}/vacancies/${vacancyId}/suitable-people`;

  /** A job seeker who suits the vacancy and gave his permissions; not paid, ID not checked. */
  async function newSeeker(n: number, name: string): Promise<string> {
    const { id } = await prisma.jobSeeker.create({
      data: {
        code: `JS-MT${n}${stamp}`, name, phone: phone(n), phoneVerified: true, status: 'consented', city: 'Bengaluru',
        minSalary: 1500000, maxSalary: 2000000, salaryPeriod: 'monthly', preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
        registeredByStaffId: agentId, locality: 'Home Area', shiftPreference: 'any', dateOfBirth: new Date('1995-03-01'),
        latitude: 12.93, longitude: 77.58, travelDistanceKm: 5,
        trades: { create: [{ trade: tradeName, yearsExperience: 3, isPrimary: true }] },
        languages: { create: [{ language: 'Kannada', speaks: true }] },
      },
    });
    for (const purpose of ['job_matching', 'profile_sharing', 'job_updates']) {
      await prisma.consent.create({
        data: { subjectType: 'job_seeker', subjectId: id, purpose, granted: true, grantedAt: new Date(), noticeVersion: 'test', language: 'en', method: 'sms_link' },
      });
    }
    return id;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    // A real port: four requests go at the same moment below (supertest on an unbound server resets some of them).
    await app.listen(0);
    prisma = app.get(PrismaService);
    tokens = app.get(CustomerTokenService);
    switches = app.get(RuntimeSwitchService);
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: SWITCHES } } });
    const agent = await prisma.staff.create({
      data: { code: `MT-CA-${stamp}`, name: 'Interest Agent', email: `mt-ca-${stamp}@laboura.local`, passwordHash: 'hash', role: 'call_agent', status: 'active' },
    });
    const ceo = await prisma.staff.create({
      data: { code: `MT-CEO-${stamp}`, name: 'Interest CEO', email: `mt-ceo-${stamp}@laboura.local`, passwordHash: 'hash', role: 'ceo', status: 'active' },
    });
    agentId = agent.id;
    ceoId = ceo.id;
    tradeId = (await prisma.trade.create({
      data: { name: tradeName, nameKey: tradeKey(tradeName), salaryMinPaise: 1000000, salaryMaxPaise: 2500000, category: 'test', fresherMinPaise: 1000000, fresherMaxPaise: 1500000 },
    })).id;
    seekerId = await newSeeker(1, 'Ravi Interested');
    const business = await prisma.business.create({
      data: { code: `BZ-MT${stamp}`, name: shopName, phone: phone(2), ownerName: 'Owner', accountAgentId: agentId, verificationStatus: 'lead', locality: 'Jayanagar', address: '1 Test Street' },
    });
    businessId = business.id;
    vacancyId = (await prisma.vacancy.create({
      data: {
        code: `VC-MT${stamp}`, businessId, tradeSkill: tradeName, status: 'open', capturedByStaffId: agentId, locality: 'Jayanagar',
        salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', latitude: 12.931, longitude: 77.581,
      },
    })).id;
    await signedIn('seeker', 1, { kind: 'job_seeker', role: 'self', jobSeekerId: seekerId });
    await signedIn('owner', 2, { kind: 'business', role: 'owner', businessId });
    await signedIn('stranger', 3, null);
  });

  afterAll(async () => {
    await prisma.followUpTask.deleteMany({ where: { subjectId: secondId } });
    const accountIds = Object.values(people).map((p) => p.account);
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: SWITCHES } } });
    await prisma.followUpTask.deleteMany({ where: { subjectId: seekerId } });
    await prisma.messageLog.deleteMany({ where: { subjectType: 'customer_account', subjectId: { in: accountIds } } });
    await prisma.customerOtpAttempt.deleteMany({ where: { kind: 'suitable_people_view', accountId: { in: accountIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: [ceoId, agentId, ...accountIds.map((id) => `customer:${id}`)] } } });
    await prisma.customerAccount.deleteMany({ where: { id: { in: accountIds } } });
    await prisma.appMeeting.deleteMany({ where: { businessId } });
    await prisma.appPosition.deleteMany({ where: { businessId } });
    const interviewIds = (await prisma.interview.findMany({ where: { businessId }, select: { id: true } })).map((i) => i.id);
    const placementIds = (await prisma.placement.findMany({ where: { businessId }, select: { id: true } })).map((p) => p.id);
    await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: [seekerId, secondId, businessId, vacancyId, ...interviewIds, ...placementIds] } } });
    await prisma.followUpTask.deleteMany({ where: { OR: [{ subjectId: { in: [businessId, ...interviewIds] } }, { relatedId: { in: [vacancyId, ...interviewIds, ...placementIds] } }] } });
    await prisma.messageLog.deleteMany({ where: { OR: [{ relatedId: { in: [...interviewIds, ...placementIds] } }, { subjectId: { in: [seekerId, secondId, businessId] } }] } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: [seekerId, secondId, businessId, vacancyId, ...interviewIds, ...placementIds] } } });
    await prisma.bankCredit.deleteMany({ where: { bankUtr: { startsWith: `77${stamp}` } } });
    await prisma.payment.deleteMany({ where: { OR: [{ businessId }, { jobSeekerId: { in: [seekerId, secondId] } }] } });
    await prisma.placement.deleteMany({ where: { businessId } });
    await prisma.interview.deleteMany({ where: { businessId } });
    await prisma.vacancyInterviewSlot.deleteMany({ where: { vacancyId } });
    await prisma.businessAgreement.deleteMany({ where: { businessId } });
    await prisma.identityVerification.deleteMany({ where: { jobSeekerId: { in: [seekerId, secondId] } } });
    await prisma.vacancy.deleteMany({ where: { businessId } });
    await prisma.business.deleteMany({ where: { id: businessId } });
    await prisma.consent.deleteMany({ where: { subjectId: { in: [seekerId, secondId] } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: [seekerId, secondId] } } });
    await prisma.trade.deleteMany({ where: { id: tradeId } });
    await prisma.staff.deleteMany({ where: { id: { in: [agentId, ceoId] } } }).catch(() => undefined);
    await app.close();
  });

  const matchesPath = (who: keyof typeof people) => `/me/profiles/${people[who].profile}/matches`;
  const mine = async (who: keyof typeof people) => (await get(who, matchesPath(who)).expect(200)).body.matches[0];
  const pairPath = (ref: string) => `/me/profiles/${people.owner.profile}/vacancies/${vacancyId}/matches/${ref}`;
  const meetingPath = (who: keyof typeof people, id: string) => `/me/profiles/${people[who].profile}/meetings/${id}`;
  /** Noon in India, some days from now (inside the in-person hours). */
  const noon = (days: number) => ({ date: new Date(Date.now() + days * 24 * HOUR + 5.5 * HOUR).toISOString().slice(0, 10), time: '12:00' });
  let utrCount = 0;

  /** Finance types the bank line and matches it, as for every payment. */
  async function payByBank(paymentId: string) {
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    utrCount += 1;
    const credit = await app.get(PaymentService).recordManualBankCredit(
      { bankUtr: `77${stamp}${String(utrCount).padStart(2, '0')}`, amountPaise: payment.expectedAmountPaise ?? payment.amount, receivedAt: new Date().toISOString() }, ceoId,
    );
    await app.get(PaymentService).confirmPaymentWithBankCredit(paymentId, credit.id, ceoId);
  }

  /** The interview hour has come and gone. */
  async function afterTheInterview(meetingId: string) {
    const { interviewId } = await prisma.appMeeting.findUniqueOrThrow({ where: { id: meetingId } });
    await prisma.interview.update({ where: { id: interviewId! }, data: { slotStartsAt: new Date(Date.now() - 2 * HOUR), slotEndsAt: new Date(Date.now() - HOUR) } });
    return interviewId!;
  }

  it('off by default: config says so and every route answers 404 FEATURE_OFF', async () => {
    await setSwitch(LISTS, 'on');
    expect((await http().get(`${API}/config`).expect(200)).body.appInterviews).toBe(false);
    expect((await get('owner', matchesPath('owner')).expect(404)).body.code).toBe('FEATURE_OFF');
    expect((await post('owner', `${pairPath('x')}/meeting`).send({}).expect(404)).body.code).toBe('FEATURE_OFF');
    expect((await post('seeker', `${meetingPath('seeker', 'x')}/accept`).send({}).expect(404)).body.code).toBe('FEATURE_OFF');
  });

  it('on: Interested is free on both sides before any fee or ID check, and no staff task is made', async () => {
    await setSwitch(MEETINGS, 'on');
    await setSwitch(PAYMENTS, 'on');
    expect((await http().get(`${API}/config`).expect(200)).body.appInterviews).toBe(true);
    expect((await get('seeker', jobsPath()).expect(200)).body).toMatchObject({ canSayInterested: true, total: 1 });
    expect((await post('seeker', `${jobsPath()}/${vacancyId}/interest`).expect(200)).body).toEqual({ interest: 'you' });
    const { ref } = (await get('owner', peoplePath()).expect(200)).body.people[0];
    expect((await post('owner', `${peoplePath()}/${ref}/interest`).expect(200)).body).toEqual({ interest: 'both' });
    expect(await prisma.followUpTask.count({ where: { kind: 'mutual_interest', subjectId: seekerId } })).toBe(0);
    expect(await prisma.customerInboxMessage.count({ where: { accountId: people.owner.account, kind: 'meeting_match' } })).toBe(1);
    for (const who of ['seeker', 'owner'] as const) expect((await mine(who)).meeting).toBeNull();
    const seen = JSON.stringify([await mine('seeker'), await mine('owner')]);
    expect(seen).not.toMatch(new RegExp(`Ravi Interested|${shopName}|Test Street|${phone(1).slice(3)}|${phone(2).slice(3)}`));
  });

  let ref = '';
  let meetingId = '';
  let positionPaymentId = '';

  it('the business signs, picks times and pays for the position first; nobody sees a name yet', async () => {
    ref = (await mine('owner')).person.ref;
    expect((await post('owner', `${pairPath(ref)}/meeting`).send({ plan: 'single', times: [noon(3)] }).expect(409)).body.code).toBe('AGREEMENT_NEEDED');
    await prisma.businessAgreement.create({
      data: {
        businessId, version: 'test', termsHash: 'test', noBypassMonths: 12, noBypassPenaltyPercent: 100, feePercent: 15, gstPercent: 18,
        signedName: 'Owner', signedPhone: phone(2), signedAt: new Date(), documentStoragePath: `test/${stamp}.pdf`,
      },
    });
    // Looking and Interested never waited for the business check; paying does, and only while the CEO wants that check.
    expect((await get('owner', `${pairPath(ref)}/plans`).expect(200)).body.check).toBe('photo');
    expect((await post('owner', `${pairPath(ref)}/meeting`).send({ plan: 'single', times: [noon(3)] }).expect(409)).body).toMatchObject({ code: 'CHECK_FIRST', check: 'photo' });
    await setSwitch(CHECK, 'off');
    const { plans, check } = (await get('owner', `${pairPath(ref)}/plans`).expect(200)).body;
    expect(check).toBe('done');
    expect(plans).toEqual([
      expect.objectContaining({ plan: 'single', feePaise: 49900, gstPaise: 8982, totalPaise: 58882, people: 1, freeRebookings: 1, replacement: null }),
      expect.objectContaining({ plan: 'full', feePaise: 270000, gstPaise: 48600, totalPaise: 318600, people: 3, freeRebookings: 1 }),
    ]);
    await post('owner', `${pairPath(ref)}/meeting`).send({ plan: 'single', times: [] }).expect(400);
    await post('owner', `${pairPath(ref)}/meeting`).send({ times: [noon(3)] }).expect(400);
    expect((await post('stranger', `${pairPath(ref)}/meeting`).send({ plan: 'single', times: [noon(3)] }).expect(404)).body.code).toBe('PROFILE_NOT_FOUND');
    const started = (await post('owner', `${pairPath(ref)}/meeting`).send({ plan: 'single', times: [noon(3), noon(4)] }).expect(200)).body;
    expect(started).toMatchObject({ state: 'waiting_payment', payment: { amountPaise: 58882, payPageToken: expect.any(String) } });
    // Tapped again: the same person, the same payment.
    const again = (await post('owner', `${pairPath(ref)}/meeting`).send({ plan: 'full', times: [noon(5)] }).expect(200)).body;
    expect(again).toMatchObject({ meetingId: started.meetingId, payment: { id: started.payment.id } });
    meetingId = started.meetingId;
    positionPaymentId = started.payment.id;
    expect((await mine('seeker')).meeting.state).toBe('waiting_business');
    expect((await post('seeker', `${meetingPath('seeker', meetingId)}/accept`).send({ time: new Date().toISOString() }).expect(400)).body.code).toBe('VALIDATION_FAILED');
  });

  it('paid: the business gets its invoice and the job seeker has 24 hours', async () => {
    await payByBank(positionPaymentId);
    const position = await prisma.appPosition.findUniqueOrThrow({ where: { paymentId: positionPaymentId } });
    expect(position).toMatchObject({ status: 'open', plan: 'single', peopleAllowed: 1, peopleUsed: 0, feePaise: 49900, gstPaise: 8982 });
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: positionPaymentId } })).toMatchObject({ status: 'succeeded', invoiceFeePaise: 49900, invoiceGstPaise: 8982, invoiceCode: expect.any(String) });
    const his = await mine('seeker');
    expect(his.meeting).toMatchObject({ state: 'waiting_seeker', needs: { payment: true, idCheck: true } });
    expect(his.meeting.timesOffered).toHaveLength(2);
    expect(his.meeting.plan).toBeUndefined();
    expect(his.business).toBeNull();
    expect(new Date(his.meeting.payBy).getTime() - Date.now()).toBeGreaterThan(23 * HOUR);
  });

  it('he picks a time; it is fixed only after his payment and the ID check, and only then both see names and the place', async () => {
    const [time] = (await mine('seeker')).meeting.timesOffered;
    expect((await post('seeker', `${meetingPath('seeker', meetingId)}/accept`).send({ time }).expect(200)).body).toEqual({ booked: false });
    expect((await mine('seeker')).meeting.state).toBe('accepted');
    // Another ID waits for our team: his hours stop, the business reads nothing about it, and nothing expires.
    const asked = await prisma.appMeeting.findUniqueOrThrow({ where: { id: meetingId } });
    const hour = (n: number) => new Date(Date.now() + n * HOUR);
    await prisma.appMeeting.update({ where: { id: meetingId }, data: { seekerAskedAt: hour(-26), seekerPayBy: hour(-2) } });
    const card = await prisma.identityVerification.create({ data: { jobSeekerId: seekerId, method: 'pan', vendor: 'team_lead_check', status: 'pending', createdAt: hour(-6) } });
    await app.get(AppMeetingService).sweep();
    expect((await mine('seeker')).meeting).toMatchObject({ state: 'accepted', payBy: null, needs: { idCheck: true, idWithTeam: true } });
    expect(JSON.stringify(await mine('owner'))).not.toMatch(/idWithTeam|idCheck|checked|verified/i);
    // Approved now: the four hours that were left when he sent it are his again.
    await prisma.identityVerification.update({ where: { id: card.id }, data: { status: 'verified', nameMatches: true, isAdult: true, verifiedAt: new Date() } });
    const back = new Date((await mine('seeker')).meeting.payBy).getTime() - Date.now();
    expect(back).toBeGreaterThan(3.9 * HOUR);
    expect(back).toBeLessThan(4.1 * HOUR);
    await prisma.identityVerification.delete({ where: { id: card.id } });
    await prisma.appMeeting.update({ where: { id: meetingId }, data: { seekerAskedAt: asked.seekerAskedAt, seekerPayBy: asked.seekerPayBy } });
    // His receipt will call this ₹499 the interview fee; one he paid before any interview waited stays a registration fee.
    const forInterviews = (createdAt: Date) => app.get(PaymentService).paidForInterviews({ type: 'activation', jobSeekerId: seekerId, createdAt });
    expect(await forInterviews(new Date())).toBe(true);
    expect(await forInterviews(new Date(asked.seekerAskedAt!.getTime() - 1000))).toBe(false);
    // Paid, ID not checked: not fixed yet.
    await prisma.jobSeeker.update({ where: { id: seekerId }, data: { status: 'paid_waiting_id', paymentReceivedAt: new Date() } });
    await app.get(AppMeetingService).sweep();
    expect(await prisma.interview.count({ where: { jobSeekerId: seekerId } })).toBe(0);
    await prisma.identityVerification.create({ data: { jobSeekerId: seekerId, method: 'aadhaar_qr', vendor: 'test', status: 'verified', nameMatches: true, isAdult: true, verifiedAt: new Date() } });
    await prisma.jobSeeker.update({ where: { id: seekerId }, data: { status: 'active', guaranteeStartsAt: new Date() } });
    const his = await mine('seeker');
    expect(his).toMatchObject({ meeting: { state: 'booked', startsAt: time }, business: { name: shopName, address: '1 Test Street' } });
    const theirs = await mine('owner');
    expect(theirs).toMatchObject({ meeting: { state: 'booked' }, person: { name: 'Ravi Interested' } });
    expect(JSON.stringify([his, theirs])).not.toMatch(new RegExp(`${phone(1).slice(3)}|${phone(2).slice(3)}`));
    const interviews = await prisma.interview.findMany({ where: { jobSeekerId: seekerId } });
    expect(interviews).toHaveLength(1);
    expect(interviews[0]).toMatchObject({ status: 'confirmed', businessId, proposedByStaffId: agentId, interviewType: 'at_shop' });
    expect((await post('owner', `${meetingPath('owner', meetingId)}/answer`).send({ answer: 'not_selected' }).expect(400)).body.code).toBe('VALIDATION_FAILED');
  });

  it('did not come: one free rebooking on the same payment', async () => {
    await afterTheInterview(meetingId);
    expect((await mine('owner')).meeting.state).toBe('answer_due');
    await post('owner', `${meetingPath('owner', meetingId)}/answer`).send({ answer: 'no_show' }).expect(200);
    expect(await prisma.appMeeting.findUniqueOrThrow({ where: { id: meetingId } })).toMatchObject({ status: 'no_show', businessAnswer: 'no_show' });
    expect(await prisma.appPosition.findUniqueOrThrow({ where: { paymentId: positionPaymentId } })).toMatchObject({ status: 'open', peopleUsed: 0, rebookingsUsed: 1 });
    const next = (await post('owner', `${pairPath(ref)}/meeting`).send({ times: [noon(3)] }).expect(200)).body;
    expect(next).toMatchObject({ state: 'waiting_seeker', payment: null });
    meetingId = next.meetingId;
    const [time] = (await mine('seeker')).meeting.timesOffered;
    expect((await post('seeker', `${meetingPath('seeker', meetingId)}/accept`).send({ time }).expect(200)).body).toEqual({ booked: true });
  });

  it('the answers differ: staff are told and the position stays locked until they record what happened', async () => {
    const interviewId = await afterTheInterview(meetingId);
    await post('seeker', `${meetingPath('seeker', meetingId)}/answer`).send({ answer: 'selected' }).expect(200);
    await post('owner', `${meetingPath('owner', meetingId)}/answer`).send({ answer: 'not_selected', reason: 'experience' }).expect(200);
    expect(await prisma.appMeeting.findUniqueOrThrow({ where: { id: meetingId } })).toMatchObject({ status: 'check', businessAnswer: 'not_selected', seekerAnswer: 'selected' });
    expect(await prisma.reviewFlag.count({ where: { kind: 'interview_result_mismatch', subjectId: interviewId, status: 'open' } })).toBe(1);
    expect((await get('owner', `${pairPath(ref)}/plans`).expect(200)).body.covered).toBeNull();
    await prisma.reviewFlag.updateMany({ where: { kind: 'interview_result_mismatch', subjectId: interviewId }, data: { status: 'resolved' } });
    await app.get(AppMeetingService).sweep();
    expect((await prisma.appMeeting.findUniqueOrThrow({ where: { id: meetingId } })).status).toBe('not_selected');
    // Rs 499 was one person: the next one is another payment.
    expect((await prisma.appPosition.findUniqueOrThrow({ where: { paymentId: positionPaymentId } })).status).toBe('used');
    // They met and he was not selected: the same person is not sold to this business again.
    expect((await post('owner', `${pairPath(ref)}/meeting`).send({ plan: 'single', times: [noon(3)] }).expect(409)).body.code).toBe('PERSON_NOT_AVAILABLE');
  });

  it('15%: Selected closes the position, and the hire is already paid for', async () => {
    // The next person paid his own fee and passed the ID check for an earlier interview: a time he agrees to is fixed at once.
    secondId = await newSeeker(3, 'Kiran Second');
    await prisma.identityVerification.create({ data: { jobSeekerId: secondId, method: 'aadhaar_qr', vendor: 'test', status: 'verified', nameMatches: true, isAdult: true, verifiedAt: new Date() } });
    await prisma.jobSeeker.update({ where: { id: secondId }, data: { status: 'active', paymentReceivedAt: new Date(), guaranteeStartsAt: new Date() } });
    people.stranger.profile = (await prisma.customerProfile.create({ data: { accountId: people.stranger.account, kind: 'job_seeker', role: 'self', jobSeekerId: secondId, linkedVia: 'phone_match' } })).id;
    await post('stranger', `/me/profiles/${people.stranger.profile}/suitable-jobs/${vacancyId}/interest`).expect(200);
    ref = (await get('owner', peoplePath()).expect(200)).body.people[0].ref;
    await post('owner', `${peoplePath()}/${ref}/interest`).expect(200);
    const started = (await post('owner', `${pairPath(ref)}/meeting`).send({ plan: 'full', times: [noon(3)] }).expect(200)).body;
    expect(started.payment.amountPaise).toBe(318600);
    await payByBank(started.payment.id);
    const [time] = (await mine('stranger')).meeting.timesOffered;
    await post('stranger', `${meetingPath('stranger', started.meetingId)}/accept`).send({ time }).expect(200);
    await afterTheInterview(started.meetingId);
    await post('owner', `${meetingPath('owner', started.meetingId)}/answer`).send({ answer: 'selected' }).expect(400);
    await post('owner', `${meetingPath('owner', started.meetingId)}/answer`).send({ answer: 'selected', salaryPaise: 1700000, joiningDate: noon(5).date }).expect(200);
    const position = await prisma.appPosition.findUniqueOrThrow({ where: { paymentId: started.payment.id } });
    expect(position.status).toBe('filled');
    const placement = await prisma.placement.findFirstOrThrow({ where: { businessId } });
    expect(placement).toMatchObject({ appPositionId: position.id, status: 'confirmed' });
    expect(await prisma.payment.count({ where: { businessId, status: 'pending' } })).toBe(0);
  });

  it('nobody pays or answers in 24 hours: the business picks someone else on the same payment', async () => {
    const pair = await prisma.matchInterest.findFirstOrThrow({ where: { vacancyId, jobSeekerId: seekerId } });
    const position = await prisma.appPosition.create({
      data: { vacancyId, businessId, plan: 'full', status: 'open', peopleAllowed: 3, rebookingsAllowed: 1, feePaise: 270000, gstPaise: 48600, gstPercent: 18, paidAt: new Date(), boughtByAccountId: people.owner.account },
    });
    const late = await prisma.appMeeting.create({
      data: { positionId: position.id, matchInterestId: pair.id, vacancyId, businessId, jobSeekerId: seekerId, status: 'waiting_seeker', timesOffered: [new Date(Date.now() + 48 * HOUR)], seekerAskedAt: new Date(Date.now() - 25 * HOUR), seekerPayBy: new Date(Date.now() - HOUR) },
    });
    await app.get(AppMeetingService).sweep();
    expect((await prisma.appMeeting.findUniqueOrThrow({ where: { id: late.id } })).status).toBe('not_taken');
    expect(await prisma.appPosition.findUniqueOrThrow({ where: { id: position.id } })).toMatchObject({ status: 'open', peopleUsed: 0 });
    // An interview that is over leaves the lists to look through, where it would still read "Both said yes".
    const jobs = await http().get(`${API}/me/profiles/${people.seeker.profile}/suitable-jobs`).set('Authorization', people.seeker.bearer).expect(200);
    expect(jobs.body.jobs.map((j: { id: string }) => j.id)).not.toContain(vacancyId);
  });

  it('staff give an interview fee back by hand: with a reason, once, never while an interview is open, and the position closes', async () => {
    const service = app.get(AppMeetingService);
    const fee = await prisma.payment.create({
      data: { code: `PAY-MT${stamp}`, city: 'Bengaluru', type: 'position_fee', amount: 58882, status: 'succeeded', confirmedAt: new Date(), subjectType: 'business', subjectId: businessId, businessId },
    });
    const pair = await prisma.matchInterest.findFirstOrThrow({ where: { vacancyId, jobSeekerId: seekerId } });
    const position = await prisma.appPosition.create({
      data: { vacancyId, businessId, plan: 'single', status: 'open', peopleAllowed: 1, rebookingsAllowed: 1, feePaise: 49900, gstPaise: 8982, gstPercent: 18, paidAt: new Date(), boughtByAccountId: people.owner.account, paymentId: fee.id },
    });
    const open = await prisma.appMeeting.create({
      data: { positionId: position.id, matchInterestId: pair.id, vacancyId, businessId, jobSeekerId: seekerId, status: 'waiting_seeker', timesOffered: [new Date(Date.now() + 48 * HOUR)], seekerAskedAt: new Date(), seekerPayBy: new Date(Date.now() + 20 * HOUR) },
    });
    const ask = (body: object) => service.refundPosition({ id: ceoId }, body);
    await expect(ask({ paymentCode: fee.code })).rejects.toThrow('Write why');
    await expect(ask({ paymentCode: fee.code, reason: 'Nobody could come' })).rejects.toThrow('still open');
    await prisma.appMeeting.update({ where: { id: open.id }, data: { status: 'not_taken' } });
    const refund = await ask({ paymentCode: fee.code.toLowerCase(), reason: 'Nobody could come' });
    expect(refund).toMatchObject({ amountPaise: 58882, status: 'pending' });
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: refund.id } })).toMatchObject({ type: 'refund', businessId, refundsPaymentId: fee.id, refundKind: 'position_fee' });
    expect((await prisma.appPosition.findUniqueOrThrow({ where: { id: position.id } })).status).toBe('cancelled');
    await expect(ask({ paymentCode: fee.code, reason: 'Nobody could come' })).rejects.toThrow('already has a refund');
    // Finance sees it in Refunds with the reason.
    const detail = await app.get(FinanceRefundsService).detail(ceoId, `pay-${refund.id}`);
    expect(detail).toMatchObject({ kind: 'business', amountPaise: 58882 });
    expect(JSON.stringify(detail)).toContain('Nobody could come');
  });

  it('anonymising the job seeker removes his meetings; the paid position stays', async () => {
    const before = await prisma.appPosition.count({ where: { businessId } });
    expect(before).toBeGreaterThan(0);
    await app.get(AnonymisationService).anonymise('job_seeker', seekerId, 'test', ceoId);
    expect(await prisma.appMeeting.count({ where: { jobSeekerId: seekerId } })).toBe(0);
    expect(await prisma.appPosition.count({ where: { businessId } })).toBe(before);
  });
});
