import { withSendingRules } from '../../test-support/messaging-double';
import { InterviewService, DETAILS_HELD_PAGE_TEXT } from './interview.service';
import { PayGateService } from '../pay-gates/pay-gate.service';
import { SEEKER_UNPAID_REASON } from '../../common/money/pay-gates';

describe('Pay gates in interviews (switch pay_before_interview)', () => {
  type Mock = jest.Mock;
  type TxMock = {
  pricingPolicy: { findMany: jest.Mock };
    $queryRaw: Mock;
    vacancyInterviewSlot: { findUnique: Mock };
    interview: { findFirst: Mock; findUnique: Mock; findMany: Mock; count: Mock; create: Mock; update: Mock; updateMany: Mock };
    candidateIntroduction: { create: Mock };
    replacementCandidate: { create: Mock; updateMany: Mock };
    statusHistory: { create: Mock };
  };
  type PrismaMock = {
  pricingPolicy: { findMany: jest.Mock };
    staff: { findUnique: Mock; findFirst: Mock; findMany: Mock };
    vacancy: { findFirst: Mock };
    jobSeeker: { findFirst: Mock };
    vacancyInterviewSlot: { findUnique: Mock; findMany: Mock };
    interview: { findFirst: Mock; findUnique: Mock; findMany: Mock; update: Mock; updateMany: Mock; count: Mock };
    callRecord: { findUnique: Mock; findFirst: Mock };
    messageLog: { findMany: Mock };
    reviewFlag: { findFirst: Mock };
    matchInterest: { findUnique: Mock };
    businessBranch: { findUnique: Mock };
    $transaction: Mock;
  };
  const now = new Date('2026-11-06T09:00:00.000Z');
  let service: InterviewService;
  let prisma: PrismaMock;
  let tx: TxMock;
  let messaging: { send: jest.Mock };
  let legal: { status: jest.Mock };
  let matching: { match: jest.Mock };
  let hits: { recordHit: jest.Mock };
  let calls: { recordOutcome: jest.Mock };
  let attendance: { createInterviewAttendanceAssignment: jest.Mock };
  let linkService: {
    createInterviewActionToken: Mock;
    validateInterviewActionToken: Mock;
    consumeInterviewActionToken: Mock;
    readUsedInterviewActionToken: Mock;
    verifyInterviewOwnerOtp: Mock;
  };
  let reviewFlags: { raise: jest.Mock };
  let placements: { createAwaitingPaymentFromInterview: jest.Mock };
  const previousPublicAppUrl = process.env.PUBLIC_APP_URL;

  const vacancy = {
    id: 'vacancy-id', code: 'VC-00001', businessId: 'business-id', city: 'Bengaluru', branchId: null as string | null,
    replacementForPlacementId: null, tradeSkill: 'cook', roleTitle: 'Cook', salaryMinPaise: 1600000,
    salaryMaxPaise: 1800000, salaryPeriod: 'monthly', shift: 'day', locality: 'Indiranagar',
    business: {
      id: 'business-id', verificationStatus: 'verified', accountAgentId: 'field-1',
      leadCreatedByStaffId: null, name: 'PRIVATE BUSINESS', address: 'PRIVATE ADDRESS',
      locality: 'Indiranagar',
    },
  };
  const seeker = {
    id: 'seeker-id', code: 'JS-00001', phone: '+919876543210', travelDistanceKm: 10,
    shiftPreference: 'day',
  };
  const slot = {
    id: 'slot-id', vacancyId: 'vacancy-id', startsAt: new Date('2026-11-10T04:30:00.000Z'),
    endsAt: new Date('2026-11-10T05:30:00.000Z'), capacity: 2,
  };
  const match = {
    jobSeekerId: 'seeker-id', score: 72, matchReasons: ['trade', 'salary'],
    card: {
      trade: 'cook', distanceKm: 2,
      expectedSalary: { minPaise: 1500000, maxPaise: 2000000 }, matchReasons: ['trade'],
    },
  };

  // ---- the pay gates, over a fake database: what he paid, and whether the switch is on ----
  let switchOn = false;
  let switchChangedAt: Date | null = null;
  let payments: Array<{ id: string; type: string; status: string; amount: number; createdAt: Date; refundsPaymentId?: string | null }> = [];
  let businessFirstFeePaid = false;
  let placementPaid = false;
  const payDb = {
    pricingPolicy: { findMany: jest.fn().mockResolvedValue([{ firstPaymentPaise: 9900 }]) },
    jobSeeker: { findMany: jest.fn().mockImplementation(({ where }) => Promise.resolve(where.id.in.map((id: string) => ({ id, status: 'active', paymentReceivedAt: null })))) },
    payment: { findMany: jest.fn().mockImplementation(() => Promise.resolve(payments.map((p) => ({ ...p, jobSeekerId: 'seeker-id' })))) },
    runtimeSwitch: { findUnique: jest.fn().mockImplementation(() => Promise.resolve(switchChangedAt ? { updatedAt: switchChangedAt } : null)) },
    interview: { findUnique: jest.fn().mockResolvedValue(null) },
    business: {
      findMany: jest.fn().mockImplementation(() => Promise.resolve([{ id: 'business-id', firstHirePaidAt: businessFirstFeePaid ? now : null }])),
      findUnique: jest.fn().mockImplementation(() => Promise.resolve({ firstHirePaidAt: businessFirstFeePaid ? now : null })),
    },
    placement: {
      findMany: jest.fn().mockImplementation(() => Promise.resolve(placementPaid ? [{ businessId: 'business-id', jobSeekerId: 'seeker-id' }] : [])),
      findFirst: jest.fn().mockImplementation(() => Promise.resolve(placementPaid ? { id: 'pl' } : null)),
    },
  };
  const payGates = new PayGateService(payDb as never, { isOn: jest.fn().mockImplementation(() => Promise.resolve(switchOn)) } as never);
  const first99 = { id: 'a1', type: 'activation', status: 'succeeded', amount: 9900, createdAt: new Date('2026-11-01T00:00:00.000Z') };
  const balance400 = { id: 'b1', type: 'activation_balance', status: 'succeeded', amount: 40000, createdAt: new Date('2026-11-05T00:00:00.000Z') };
  const full499 = { id: 'a2', type: 'activation', status: 'succeeded', amount: 49900, createdAt: new Date('2026-11-01T00:00:00.000Z') };

  beforeEach(() => {
    switchOn = false; switchChangedAt = null; payments = []; businessFirstFeePaid = false; placementPaid = false;
    process.env.PUBLIC_APP_URL = 'https://app.laboura.example';
    tx = {
      $queryRaw: jest.fn(),
      pricingPolicy: { findMany: jest.fn().mockResolvedValue([{ firstPaymentPaise: 9900 }]) },
      vacancyInterviewSlot: { findUnique: jest.fn().mockResolvedValue(slot) },
      interview: {
        findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn(), findMany: jest.fn(),
        count: jest.fn().mockResolvedValue(0), updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'interview-id', code: data.code, ...data })),
        update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'interview-id', ...data })),
      },
      candidateIntroduction: { create: jest.fn().mockResolvedValue({ id: 'intro-id' }) },
      replacementCandidate: { create: jest.fn().mockResolvedValue({ id: 'rc-1' }), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      statusHistory: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma = {
      staff: { findUnique: jest.fn().mockResolvedValue({ id: 'call-1', role: 'call_agent' }), findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      pricingPolicy: { findMany: jest.fn().mockResolvedValue([{ firstPaymentPaise: 9900 }]) },
      vacancy: { findFirst: jest.fn().mockResolvedValue(vacancy) },
      jobSeeker: { findFirst: jest.fn().mockResolvedValue(seeker) },
      vacancyInterviewSlot: { findUnique: jest.fn().mockResolvedValue(slot), findMany: jest.fn().mockResolvedValue([]) },
      interview: { findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn().mockResolvedValue({}), updateMany: jest.fn().mockResolvedValue({ count: 1 }), count: jest.fn().mockResolvedValue(0) },
      callRecord: { findUnique: jest.fn(), findFirst: jest.fn() },
      messageLog: { findMany: jest.fn().mockResolvedValue([{ channel: 'sms' }, { channel: 'whatsapp' }]) },
      reviewFlag: { findFirst: jest.fn().mockResolvedValue(null) },
      // No yes from the matchmaker desk: the booking sends the offer as before.
      matchInterest: { findUnique: jest.fn().mockResolvedValue(null) },
      businessBranch: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn().mockImplementation((callback: (client: TxMock) => unknown) => callback(tx)),
    };
    messaging = withSendingRules({ send: jest.fn().mockImplementation(({ channel }) => Promise.resolve({ id: `msg-${channel}`, status: 'sent' })) });
    matching = { match: jest.fn().mockResolvedValue({ total: 1, pageSize: 10, matches: [match] }) };
    hits = { recordHit: jest.fn().mockResolvedValue({}) };
    calls = { recordOutcome: jest.fn().mockResolvedValue({}) };
    attendance = { createInterviewAttendanceAssignment: jest.fn().mockResolvedValue({ id: 'assignment-id' }) };
    linkService = {
      createInterviewActionToken: jest.fn().mockReturnValue('single-use-token'),
      validateInterviewActionToken: jest.fn().mockReturnValue({ interviewId: 'interview-id' }),
      consumeInterviewActionToken: jest.fn().mockReturnValue({}),
      readUsedInterviewActionToken: jest.fn().mockResolvedValue({ interviewId: 'interview-id' }),
      verifyInterviewOwnerOtp: jest.fn().mockResolvedValue({ interviewId: 'interview-id', phone: '+911234567890' }),
    };
    reviewFlags = { raise: jest.fn().mockResolvedValue({ id: 'flag-id' }) };
    legal = { status: jest.fn().mockResolvedValue({ documentKey: 'job_seeker_terms', currentVersion: '1.1', acceptedVersion: '1.1', needsReconsent: false }) };
    placements = { createAwaitingPaymentFromInterview: jest.fn().mockResolvedValue({ id: 'placement-id', status: 'awaiting_payment' }) };
    service = new InterviewService(
      prisma as never,
      { generateCode: jest.fn().mockResolvedValue('INT-00001') } as never,
      { log: jest.fn().mockResolvedValue(undefined) } as never,
      { current: jest.fn().mockResolvedValue({
        offerReplyHours: 48, interviewResultCloseHours: 48,
        interviewResultEscalateHours: 24,
      }) } as never,
      { now: () => now } as never,
      linkService as never,
      messaging as never,
      matching as never,
      hits as never,
      calls as never,
      { createInterviewAttendanceAssignment: attendance.createInterviewAttendanceAssignment } as never,
      reviewFlags as never,
      placements as never,
      undefined,
      undefined,
      legal as never,
      payGates,
    );
  });

  afterAll(() => {
    if (previousPublicAppUrl === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousPublicAppUrl;
  });

  const book = () => service.book({ vacancyId: 'vacancy-id', jobSeekerId: 'seeker-id', slotId: 'slot-id' }, 'call-1');

  const liveInterview = (over: Record<string, unknown> = {}) => ({
    id: 'interview-id', code: 'INT-00001', status: 'offered', jobSeekerId: 'seeker-id', businessId: 'business-id',
    vacancyId: 'vacancy-id', offerSentAt: now, replyDueAt: new Date(now.getTime() + 48 * 60 * 60 * 1000),
    candidateRespondedAt: null, slotStartsAt: slot.startsAt, slotEndsAt: slot.endsAt, callRecordId: null, offerMessageLogIds: ['msg-sms', 'msg-whatsapp'],
    agentAttendanceRequired: false, proposedByStaffId: 'call-1', createdAt: new Date('2026-11-06T08:00:00.000Z'), rescheduledFromId: null,
    business: { id: 'business-id', name: 'PRIVATE BUSINESS', address: 'PRIVATE ADDRESS', locality: 'Indiranagar', ownerName: 'Owner', additionalContactName: 'Manager', contactName: null },
    jobSeeker: { id: 'seeker-id', name: 'Candidate Sample', photoStoragePath: null, minSalary: 1600000, salaryPeriod: 'monthly', guaranteeFloorPaise: 1600000 },
    vacancy: { locality: 'Indiranagar', salaryMinPaise: 1600000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', branchId: null },
    ...over,
  });
  const sent = (subjectType: string) => messaging.send.mock.calls.filter(([input]) => input.subjectType === subjectType);

  describe('rule 1: an unpaid job seeker is shown but cannot be booked', () => {
    it('switch OFF: booking works exactly as before, paid or not', async () => {
      await expect(book()).resolves.toBeDefined();
      expect(tx.interview.create).toHaveBeenCalledTimes(1);
    });

    it('switch ON: an unpaid job seeker is refused with a plain reason, nothing is created and nothing is sent', async () => {
      switchOn = true;
      const error = await book().catch((e) => e);
      expect(error.getStatus()).toBe(400);
      expect(error.getResponse()).toMatchObject({ code: 'SEEKER_NOT_PAID', message: SEEKER_UNPAID_REASON });
      expect(tx.interview.create).not.toHaveBeenCalled();
      expect(messaging.send).not.toHaveBeenCalled();
    });

    it('switch ON: a refunded job seeker is refused too', async () => {
      switchOn = true;
      payments = [first99, { id: 'r1', type: 'refund', status: 'succeeded', amount: 9900, createdAt: new Date('2026-11-03T00:00:00.000Z'), refundsPaymentId: 'a1' }];
      await expect(book()).rejects.toMatchObject({ response: { code: 'SEEKER_NOT_PAID' } });
    });

    it('switch ON: a job seeker who paid only the Rs 99 can be booked (a repeat of the same booking is harmless)', async () => {
      switchOn = true;
      payments = [first99];
      await expect(book()).resolves.toBeDefined();
      expect(tx.interview.create).toHaveBeenCalledTimes(1);
      tx.interview.findFirst.mockResolvedValue({ id: 'interview-id', code: 'INT-00001' });
      await expect(book()).resolves.toMatchObject({ id: 'interview-id' });
      expect(tx.interview.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('rule 2: the business details wait for the Rs 400 (or the full Rs 499)', () => {
    it('switch OFF: the details go as always, even to a job seeker who paid nothing', async () => {
      prisma.interview.findUnique.mockResolvedValue(liveInterview());
      const result = await service.respondFromLink('single-use-token', 'yes');
      expect(sent('job_seeker')[0]![0]).toMatchObject({ template: 'interview_booked', variables: { businessName: 'PRIVATE BUSINESS', address: 'PRIVATE ADDRESS' } });
      expect(prisma.interview.update).toHaveBeenCalledWith(expect.objectContaining({ data: { businessDetailsSentAt: now } }));
      expect(result).toMatchObject({ booked: { businessName: 'PRIVATE BUSINESS' } });
    });

    it('switch ON, Rs 99 only: his message is held, the owner still gets first name, photo and time, the page does not name the shop', async () => {
      switchOn = true; switchChangedAt = new Date('2026-11-01T00:00:00.000Z'); payments = [first99];
      prisma.interview.findUnique.mockResolvedValue(liveInterview());
      const result = await service.respondFromLink('single-use-token', 'yes');
      expect(sent('job_seeker')).toHaveLength(0);
      expect(sent('business')).toHaveLength(1);
      expect(sent('business')[0]![0].template).toBe('interview_candidate_for_owner');
      expect(prisma.interview.update).not.toHaveBeenCalled();
      expect(JSON.stringify(result)).not.toContain('PRIVATE');
      expect(result).toMatchObject({ status: 'confirmed', detailsHeld: true, booked: { businessName: DETAILS_HELD_PAGE_TEXT, address: '', contactPerson: '' } });
    });

    it('switch ON, full Rs 499 paid: the details go at once', async () => {
      switchOn = true; switchChangedAt = new Date('2026-11-01T00:00:00.000Z'); payments = [full499];
      prisma.interview.findUnique.mockResolvedValue(liveInterview());
      await service.respondFromLink('single-use-token', 'yes');
      expect(sent('job_seeker')[0]![0]).toMatchObject({ template: 'interview_booked', variables: { businessName: 'PRIVATE BUSINESS' } });
      expect(prisma.interview.update).toHaveBeenCalledWith(expect.objectContaining({ data: { businessDetailsSentAt: now } }));
    });

    it('the held message goes by itself once the Rs 400 is received, only once, and a repeat sweep is harmless', async () => {
      switchOn = true; switchChangedAt = new Date('2026-11-01T00:00:00.000Z'); payments = [first99];
      const held = liveInterview({ status: 'confirmed', candidateRespondedAt: now });
      prisma.interview.findMany.mockResolvedValue([held]);
      // Owner's message already reached; the job seeker's is not.
      prisma.messageLog.findMany.mockResolvedValue([{ template: 'interview_candidate_for_owner' }]);
      (prisma.messageLog as unknown as { count: jest.Mock }).count = jest.fn().mockResolvedValue(0);
      // Before he pays the Rs 400 the sweep sends nothing and counts nothing as failed.
      await expect(service.processUnsentConfirmationDetails(now)).resolves.toEqual({ sent: 0, failed: 0, gaveUp: 0 });
      expect(messaging.send).not.toHaveBeenCalled();
      // He pays the Rs 400.
      payments = [first99, balance400];
      await expect(service.processUnsentConfirmationDetails(now)).resolves.toEqual({ sent: 1, failed: 0, gaveUp: 0 });
      expect(sent('job_seeker')).toHaveLength(1);
      expect(sent('job_seeker')[0]![0]).toMatchObject({ template: 'interview_booked', variables: { businessName: 'PRIVATE BUSINESS' } });
      expect(prisma.interview.update).toHaveBeenCalledWith(expect.objectContaining({ data: { businessDetailsSentAt: now } }));
      // The interview now has its details (the sweep no longer lists it); running it again changes nothing.
      prisma.interview.findMany.mockResolvedValue([]);
      await service.processUnsentConfirmationDetails(now);
      expect(sent('job_seeker')).toHaveLength(1);
    });

    it('an interview booked before the switch was turned on is grandfathered: its details go as before', async () => {
      switchOn = true; switchChangedAt = new Date('2026-11-06T08:30:00.000Z'); payments = [first99];
      prisma.interview.findUnique.mockResolvedValue(liveInterview({ createdAt: new Date('2026-11-06T08:00:00.000Z') }));
      await service.respondFromLink('single-use-token', 'yes');
      expect(sent('job_seeker')[0]![0]).toMatchObject({ template: 'interview_booked', variables: { businessName: 'PRIVATE BUSINESS' } });
    });

    it('a new time for a grandfathered booking stays grandfathered (the first interview of the chain decides)', async () => {
      switchOn = true; switchChangedAt = new Date('2026-11-06T08:30:00.000Z'); payments = [first99];
      payDb.interview.findUnique.mockResolvedValueOnce({ createdAt: new Date('2026-11-05T08:00:00.000Z'), rescheduledFromId: null });
      prisma.interview.findUnique.mockResolvedValue(liveInterview({ createdAt: new Date('2026-11-06T08:45:00.000Z'), rescheduledFromId: 'older-interview' }));
      await service.respondFromLink('single-use-token', 'yes');
      expect(sent('job_seeker')[0]![0]).toMatchObject({ template: 'interview_booked' });
    });
  });

  describe('rule 3: phone numbers only when both sides have paid', () => {
    const row = () => ({ ...liveInterview({ status: 'confirmed' }), placement: null, rescheduledTo: null, rescheduledFrom: null });
    const listed = async () => {
      prisma.staff.findUnique.mockResolvedValue({ id: 'ceo-1', role: 'ceo' });
      prisma.interview.findMany.mockResolvedValue([row()]);
      return (await service.list('ceo-1'))[0] as unknown as { payGate?: { seeker: string; numbersMayBeShared: boolean; numbersReason: string | null } };
    };

    it('switch OFF: nothing is added to the list', async () => {
      payments = [full499];
      expect((await listed()).payGate).toBeUndefined();
    });

    it('switch ON: job seeker paid 99 only: held', async () => {
      switchOn = true; payments = [first99]; businessFirstFeePaid = true;
      expect((await listed()).payGate).toMatchObject({ seeker: 'first', numbersMayBeShared: false });
    });

    it('switch ON: job seeker fully paid but the business has not: held, with the reason', async () => {
      switchOn = true; payments = [first99, balance400];
      const gate = (await listed()).payGate!;
      expect(gate).toMatchObject({ seeker: 'full', numbersMayBeShared: false });
      expect(gate.numbersReason).toMatch(/business has not paid/);
    });

    it('switch ON: both paid (99 then 400, or 499; the business by its first fee or its placement fee): numbers may be exchanged', async () => {
      switchOn = true; payments = [first99, balance400]; businessFirstFeePaid = true;
      expect((await listed()).payGate).toMatchObject({ seeker: 'full', numbersMayBeShared: true, numbersReason: null });
      payments = [full499]; businessFirstFeePaid = false; placementPaid = true;
      expect((await listed()).payGate).toMatchObject({ seeker: 'full', numbersMayBeShared: true });
    });

    it('the list carries paid / unpaid words only, never an amount', async () => {
      switchOn = true; payments = [first99, balance400]; businessFirstFeePaid = true;
      expect(JSON.stringify((await listed()).payGate)).not.toMatch(/\d{3,}/);
    });
  });
});
