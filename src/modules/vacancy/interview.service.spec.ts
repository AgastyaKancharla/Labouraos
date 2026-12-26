import { withSendingRules } from '../../test-support/messaging-double';
import { BadRequestException } from '@nestjs/common';
import { InterviewService, publicOwnerResult } from './interview.service';

describe('InterviewService booking', () => {
  type Mock = jest.Mock;
  type TxMock = {
    $queryRaw: Mock;
    vacancyInterviewSlot: { findUnique: Mock };
    interview: { findFirst: Mock; findUnique: Mock; findMany: Mock; count: Mock; create: Mock; update: Mock; updateMany: Mock };
    candidateIntroduction: { create: Mock };
    replacementCandidate: { create: Mock; updateMany: Mock };
    statusHistory: { create: Mock };
  };
  type PrismaMock = {
    staff: { findUnique: Mock; findFirst: Mock; findMany: Mock };
    vacancy: { findFirst: Mock };
    jobSeeker: { findFirst: Mock };
    vacancyInterviewSlot: { findUnique: Mock; findMany: Mock };
    interview: { findFirst: Mock; findUnique: Mock; findMany: Mock; update: Mock; updateMany: Mock; count: Mock };
    callRecord: { findUnique: Mock; findFirst: Mock };
    messageLog: { findMany: Mock };
    reviewFlag: { findFirst: Mock };
    businessBranch: { findUnique: Mock };
    trade: { findFirst: Mock };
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

  beforeEach(() => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.example';
    tx = {
      $queryRaw: jest.fn(),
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
      vacancy: { findFirst: jest.fn().mockResolvedValue(vacancy) },
      jobSeeker: { findFirst: jest.fn().mockResolvedValue(seeker) },
      vacancyInterviewSlot: { findUnique: jest.fn().mockResolvedValue(slot), findMany: jest.fn().mockResolvedValue([]) },
      interview: { findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn().mockResolvedValue({}), updateMany: jest.fn().mockResolvedValue({ count: 1 }), count: jest.fn().mockResolvedValue(0) },
      callRecord: { findUnique: jest.fn(), findFirst: jest.fn() },
      messageLog: { findMany: jest.fn().mockResolvedValue([{ channel: 'sms' }, { channel: 'whatsapp' }]) },
      reviewFlag: { findFirst: jest.fn().mockResolvedValue(null) },
      businessBranch: { findUnique: jest.fn().mockResolvedValue(null) },
      trade: { findFirst: jest.fn().mockResolvedValue({ minimumWageLevel: 'skilled' }) },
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
        // Legal minimum wage (paise a month) for the selected-salary check: ₹12,000 for skilled work in Zone 1 here.
        salaryDaysPerMonth: 26,
        legalMinimumWageUnskilledPaise: 1000000, legalMinimumWageSemiSkilledPaise: 1100000, legalMinimumWageSkilledPaise: 1200000, legalMinimumWageHighlySkilledPaise: 1300000,
        legalMinimumWageZone2UnskilledPaise: 900000, legalMinimumWageZone2SemiSkilledPaise: 1000000, legalMinimumWageZone2SkilledPaise: 1100000, legalMinimumWageZone2HighlySkilledPaise: 1200000,
        legalMinimumWageZone3UnskilledPaise: 800000, legalMinimumWageZone3SemiSkilledPaise: 900000, legalMinimumWageZone3SkilledPaise: 1000000, legalMinimumWageZone3HighlySkilledPaise: 1100000,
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
    );
  });

  afterAll(() => {
    if (previousPublicAppUrl === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousPublicAppUrl;
  });

  it('H3 (rev 176): no booking and no accepted offer while he must accept the updated terms (RECONSENT_REQUIRED); declining still works', async () => {
    legal.status.mockResolvedValue({ documentKey: 'job_seeker_terms', currentVersion: '1.1', acceptedVersion: '1.0', needsReconsent: true });
    await expect(service.book({ vacancyId: 'vacancy-id', jobSeekerId: 'seeker-id', slotId: 'slot-id' }, 'call-1')).rejects.toThrow('Send them their terms link');
    expect(tx.interview.create).not.toHaveBeenCalled();
    prisma.interview.findUnique.mockResolvedValue(liveInterview());
    await expect(service.respondFromLink('single-use-token', 'yes')).rejects.toThrow('accept the updated terms');
    prisma.interview.findUnique.mockResolvedValue(liveInterview());
    expect((await service.respondFromLink('single-use-token', 'no')).status).toBe('declined');
  });

  it('M10 (rev 178): a suspended business interviews no one — no booking (replacement vacancies included) and no accepted offer', async () => {
    const suspended = { ...vacancy.business, suspendedAt: new Date('2026-11-01T00:00:00Z'), suspendedUntil: null };
    prisma.vacancy.findFirst.mockResolvedValue({ ...vacancy, replacementForPlacementId: 'placement-id', business: suspended });
    await expect(service.book({ vacancyId: 'vacancy-id', jobSeekerId: 'seeker-id', slotId: 'slot-id' }, 'call-1')).rejects.toThrow('suspended');
    expect(tx.interview.create).not.toHaveBeenCalled();
    prisma.interview.findUnique.mockResolvedValue({ ...liveInterview(), business: { ...liveInterview().business, suspendedAt: new Date('2026-11-01T00:00:00Z'), suspendedUntil: null } });
    await expect(service.respondFromLink('single-use-token', 'yes')).rejects.toThrow('suspended');
  });

  it('refuses candidates absent from the current Phase 14 matching results', async () => {
    matching.match.mockResolvedValue({ total: 0, pageSize: 10, matches: [] });
    await expect(service.book({ vacancyId: 'vacancy-id', jobSeekerId: 'seeker-id', slotId: 'slot-id' }, 'call-1'))
      .rejects.toThrow(BadRequestException);
    expect(tx.interview.create).not.toHaveBeenCalled();
  });

  it('refuses a full slot', async () => {
    tx.interview.count.mockResolvedValue(2);
    await expect(service.book({ vacancyId: 'vacancy-id', jobSeekerId: 'seeker-id', slotId: 'slot-id' }, 'call-1'))
      .rejects.toThrow('The interview slot has no remaining capacity');
  });

  it('allows replacement vacancies and records replacement candidate history', async () => {
    prisma.vacancy.findFirst.mockResolvedValue({ ...vacancy, replacementForPlacementId: 'placement-id' });
    await service.book({ vacancyId: 'vacancy-id', jobSeekerId: 'seeker-id', slotId: 'slot-id' }, 'call-1');
    expect(tx.replacementCandidate.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          placementId: 'placement-id',
          jobSeekerId: 'seeker-id',
          status: 'offered',
        }),
      }),
    );
  });

  it('sends SMS and WhatsApp without business details, records an introduction, and uses the policy reply window', async () => {
    await service.book({ vacancyId: 'vacancy-id', jobSeekerId: 'seeker-id', slotId: 'slot-id' }, 'call-1');

    expect(messaging.send).toHaveBeenCalledTimes(2);
    for (const call of messaging.send.mock.calls) {
      expect(call[0].template).toBe('interview_offer');
      expect(call[0].variables.link).toMatch(/^https:\/\//);
      expect(JSON.stringify(call[0].variables)).not.toContain('PRIVATE BUSINESS');
      expect(JSON.stringify(call[0].variables)).not.toContain('PRIVATE ADDRESS');
      expect(call[0].variables.jobType).toBe('Cook');
      expect(call[0].variables.area).toBe('Indiranagar');
      expect(call[0].variables.salaryRange).toBeTruthy();
      expect(call[0].variables.shift).toBe('day');
      expect(call[0].variables.interviewDay).toBeTruthy();
      expect(call[0].variables.interviewTime).toBeTruthy();
    }
    expect(tx.interview.create.mock.calls[0][0].data.replyDueAt).toEqual(new Date('2026-11-08T09:00:00.000Z'));
    // 12 Dec 2026: chase from the next morning 10:30 IST (11 Nov), not 8 PM on the slot day.
    expect(tx.interview.create.mock.calls[0][0].data.resultDueAt).toEqual(new Date('2026-11-11T05:00:00.000Z'));
    expect(tx.candidateIntroduction.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ channel: 'interview', businessId: 'business-id', jobSeekerId: 'seeker-id' }),
    }));
    expect(tx.interview.create.mock.calls[0][0].data.suitabilitySnapshot).toMatchObject({
      trade: { vacancy: 'cook', matched: 'cook' }, salary: { passed: true }, distance: { passed: true }, shift: { passed: true }, slot: { passed: true },
    });
    expect(tx.interview.create.mock.calls[0][0].data.agentAttendanceRequired).toBe(true);
    expect(attendance.createInterviewAttendanceAssignment).not.toHaveBeenCalled();
  });

  const liveInterview = () => ({
    id: 'interview-id', code: 'INT-00001', status: 'offered', jobSeekerId: 'seeker-id', businessId: 'business-id',
    vacancyId: 'vacancy-id', offerSentAt: now, replyDueAt: new Date(now.getTime() + 48 * 60 * 60 * 1000),
    candidateRespondedAt: null, slotStartsAt: slot.startsAt, slotEndsAt: slot.endsAt, callRecordId: null, offerMessageLogIds: ['msg-sms', 'msg-whatsapp'],
    agentAttendanceRequired: true, proposedByStaffId: 'call-1',
    business: { id: 'business-id', name: 'PRIVATE BUSINESS', address: 'PRIVATE ADDRESS', locality: 'Indiranagar', ownerName: 'Owner', additionalContactName: 'Manager', contactName: null },
    jobSeeker: {
      id: 'seeker-id', name: 'Candidate Sample', photoStoragePath: null,
      minSalary: 1600000, salaryPeriod: 'monthly', guaranteeFloorPaise: 1600000,
    },
    vacancy: { locality: 'Indiranagar', salaryMinPaise: 1600000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly' },
  });

  it('a Yes link confirms and then sends business details to the candidate and only first name, photo and time to the owner', async () => {
    prisma.interview.findUnique.mockResolvedValue(liveInterview());
    const result = await service.respondFromLink('single-use-token', 'yes');

    expect(result.status).toBe('confirmed');
    expect(tx.interview.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'confirmed' }) }));
    // WhatsApp first, SMS as backup (rev 211): one message each to the candidate and the owner.
    expect(messaging.send).toHaveBeenCalledTimes(2);
    const candidateMessages = messaging.send.mock.calls.filter(([input]) => input.subjectType === 'job_seeker');
    expect(candidateMessages).toHaveLength(1);
    expect(candidateMessages[0][0]).toMatchObject({ channel: 'whatsapp' });
    expect(candidateMessages[0][0]).toMatchObject({ template: 'interview_booked', variables: { businessName: 'PRIVATE BUSINESS', address: 'PRIVATE ADDRESS' } });
    const ownerMessages = messaging.send.mock.calls.filter(([input]) => input.subjectType === 'business');
    expect(ownerMessages).toHaveLength(1);
    expect(ownerMessages[0][0]).toMatchObject({
      template: 'interview_candidate_for_owner',
      // No photo yet: Meta refuses an empty parameter, so the text says so.
      variables: { firstName: 'Candidate', photoLink: 'not available yet.', interviewTime: expect.any(String) },
    });
    expect(Object.keys(ownerMessages[0][0].variables).sort()).toEqual(['firstName', 'interviewTime', 'photoLink']);
    expect(linkService.consumeInterviewActionToken).toHaveBeenCalledWith('single-use-token', 'candidate_reply');
    expect(prisma.interview.update).toHaveBeenCalledWith(expect.objectContaining({ data: { businessDetailsSentAt: now } }));
    expect(attendance.createInterviewAttendanceAssignment).toHaveBeenCalledWith('business-id', 'interview-id', 'call-1');
  });

  describe('4 Dec 2026: a Yes after the interview slot has ended', () => {
    const late = () => ({
      ...liveInterview(),
      slotStartsAt: new Date('2026-11-06T04:30:00.000Z'),
      slotEndsAt: new Date('2026-11-06T05:30:00.000Z'),
      jobSeeker: { ...liveInterview().jobSeeker, assignedStaffId: null, registeredByStaffId: 'agent-7' },
    });
    let followUpTask: { findFirst: jest.Mock; create: jest.Mock };
    beforeEach(() => {
      followUpTask = { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 'task-1', code: 'FUT-00001' }) };
      (prisma as unknown as { followUpTask: typeof followUpTask }).followUpTask = followUpTask;
    });

    it('is recorded as his reply, confirms nothing, sends no business details and gives his agent a task to set a new time', async () => {
      prisma.interview.findUnique.mockResolvedValue(late());
      const result = await service.respondFromLink('single-use-token', 'yes');
      expect(result).toEqual({ id: 'interview-id', status: 'offered', timePassed: true });
      expect(prisma.interview.updateMany).toHaveBeenCalledWith({
        where: { id: 'interview-id', status: 'offered', candidateRespondedAt: null },
        data: { candidateRespondedAt: now, needsNewTimeAt: now, callRecordId: null },
      });
      // Not confirmed: no status change, no messages, no attendance visit, no hit.
      expect(tx.interview.updateMany).not.toHaveBeenCalled();
      expect(messaging.send).not.toHaveBeenCalled();
      expect(attendance.createInterviewAttendanceAssignment).not.toHaveBeenCalled();
      expect(hits.recordHit).not.toHaveBeenCalled();
      expect(followUpTask.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ kind: 'interview_time_change', subjectType: 'job_seeker', subjectId: 'seeker-id', relatedType: 'interview', relatedId: 'interview-id', assignedStaffId: 'agent-7' }),
      }));
      expect(linkService.consumeInterviewActionToken).toHaveBeenCalledWith('single-use-token', 'candidate_reply');
    });

    it('opening the used link again still says the time has passed, until he gets a new time (PR 270 review)', async () => {
      const { BadRequestException } = await import('@nestjs/common');
      linkService.validateInterviewActionToken.mockRejectedValue(new BadRequestException('Consent link has already been used'));
      prisma.interview.findUnique.mockResolvedValue({ ...late(), candidateRespondedAt: now, needsNewTimeAt: now, slotEndsAt: new Date('2026-11-06T05:30:00.000Z') });
      const details = await service.candidateReplyDetails('single-use-token');
      expect(linkService.readUsedInterviewActionToken).toHaveBeenCalledWith('single-use-token', 'candidate_reply');
      expect(details).toMatchObject({ needsNewTime: true, awaitingReply: false });
      expect(JSON.stringify(details)).not.toContain('PRIVATE');

      // Moved (rescheduled) or cancelled since: the old link is closed again.
      prisma.interview.findUnique.mockResolvedValue({ ...late(), status: 'rescheduled', candidateRespondedAt: now, needsNewTimeAt: now });
      await expect(service.candidateReplyDetails('single-use-token')).rejects.toThrow('already been used');
    });

    it('a used link from an ordinary yes or no stays closed', async () => {
      const { BadRequestException } = await import('@nestjs/common');
      linkService.validateInterviewActionToken.mockRejectedValue(new BadRequestException('Consent link has already been used'));
      prisma.interview.findUnique.mockResolvedValue({ ...late(), status: 'confirmed', candidateRespondedAt: now, needsNewTimeAt: null });
      await expect(service.candidateReplyDetails('single-use-token')).rejects.toThrow('already been used');
      prisma.interview.findUnique.mockResolvedValue({ ...late(), status: 'declined', candidateRespondedAt: now, needsNewTimeAt: null });
      await expect(service.candidateReplyDetails('single-use-token')).rejects.toThrow('already been used');
      // An expired link is never read as used.
      linkService.validateInterviewActionToken.mockRejectedValue(new BadRequestException('Consent link has expired'));
      linkService.readUsedInterviewActionToken.mockClear();
      await expect(service.candidateReplyDetails('single-use-token')).rejects.toThrow('expired');
      expect(linkService.readUsedInterviewActionToken).not.toHaveBeenCalled();
    });

    it('is no reason for a no-reply hit later: the reply sweep leaves answered offers alone', async () => {
      prisma.interview.findMany.mockResolvedValue([]);
      await service.processDueReplies(new Date('2026-11-08T10:00:00.000Z'));
      expect(prisma.interview.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ status: 'offered', candidateRespondedAt: null, needsNewTimeAt: null }),
      }));
      expect(hits.recordHit).not.toHaveBeenCalled();
    });

    it('a Yes while the walk-in window is still open confirms as before', async () => {
      prisma.interview.findUnique.mockResolvedValue({ ...late(), slotEndsAt: new Date('2026-11-06T12:30:00.000Z') });
      const result = await service.respondFromLink('single-use-token', 'yes');
      expect(result.status).toBe('confirmed');
      expect(followUpTask.create).not.toHaveBeenCalled();
    });

    it('a No after the slot works as today: declined, a hit', async () => {
      prisma.interview.findUnique.mockResolvedValue(late());
      const result = await service.respondFromLink('single-use-token', 'no');
      expect(result.status).toBe('declined');
      expect(hits.recordHit).toHaveBeenCalledWith('seeker-id', 'offer_declined', undefined, 'system', undefined, expect.objectContaining({ interviewId: 'interview-id' }));
    });
  });

  it('a No link declines and records one offer_declined hit', async () => {
    prisma.interview.findUnique.mockResolvedValue(liveInterview());
    const result = await service.respondFromLink('single-use-token', 'no');
    expect(result.status).toBe('declined');
    expect(hits.recordHit).toHaveBeenCalledWith('seeker-id', 'offer_declined', undefined, 'system', undefined, {
      interviewId: 'interview-id', callRecordId: undefined,
    });
    expect(messaging.send).toHaveBeenCalledTimes(0);
  });

  it('does not count declining an offer below the guarantee floor as a hit', async () => {
    const interview = liveInterview();
    interview.vacancy.salaryMinPaise = 1456000;
    interview.vacancy.salaryMaxPaise = 1456000;
    prisma.interview.findUnique.mockResolvedValue(interview);
    const result = await service.respondFromLink('single-use-token', 'no');
    expect(result.status).toBe('declined');
    expect(hits.recordHit).not.toHaveBeenCalled();
  });

  it('accepts only an answered offer call and records the call id on a declined reply hit', async () => {
    const interview = liveInterview();
    prisma.staff.findUnique.mockResolvedValue({ id: 'call-1', role: 'call_agent' });
    prisma.interview.findUnique.mockResolvedValue(interview);
    prisma.callRecord.findUnique.mockResolvedValue({
      id: 'call-record-id', purpose: 'offer', subjectType: 'job_seeker', subjectId: 'seeker-id', answered: true,
      createdAt: new Date(now.getTime() + 1000), startedAt: null, staffId: 'call-1',
    });
    const result = await service.respondFromCall('interview-id', 'call-record-id', 'rejected_offer', 'Salary too low', 'call-1');
    expect(result.status).toBe('declined');
    expect(calls.recordOutcome).toHaveBeenCalledWith(
      { id: 'call-1', role: 'call_agent' }, 'call-record-id', { agentOutcome: 'rejected_offer', reason: 'Salary too low' },
    );
    expect(hits.recordHit).toHaveBeenCalledWith('seeker-id', 'offer_declined', 'Salary too low', 'system', undefined, {
      interviewId: 'interview-id', callRecordId: 'call-record-id',
    });
  });

  it('refuses a reply call that is not answered', async () => {
    prisma.staff.findUnique.mockResolvedValue({ id: 'call-1', role: 'call_agent' });
    prisma.interview.findUnique.mockResolvedValue(liveInterview());
    calls.recordOutcome.mockRejectedValue(new BadRequestException('A call that was not answered cannot have an outcome'));
    await expect(service.respondFromCall('interview-id', 'call-record-id', 'accepted_offer', undefined, 'call-1'))
      .rejects.toThrow('A call that was not answered cannot have an outcome');
  });

  it('refuses used or expired Phase 12 reply tokens', async () => {
    linkService.validateInterviewActionToken.mockImplementation(() => {
      throw new BadRequestException('Consent link has expired');
    });
    await expect(service.respondFromLink('expired-token', 'yes')).rejects.toThrow('Consent link has expired');
    expect(prisma.interview.findUnique).not.toHaveBeenCalled();
  });

  it('closes a due reply after a documented call and sent messages as no_reply with one hit', async () => {
    prisma.interview.findMany.mockResolvedValue([liveInterview()]);
    prisma.callRecord.findFirst.mockResolvedValue({ id: 'call-record-id' });
    const result = await service.processDueReplies(new Date(now.getTime() + 48 * 60 * 60 * 1000));
    expect(result.processed).toBe(1);
    expect(tx.interview.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'no_reply', cancelReason: null } }));
    expect(hits.recordHit).toHaveBeenCalledWith('seeker-id', 'offer_no_reply', expect.any(String), 'system', undefined, {
      interviewId: 'interview-id', callRecordId: 'call-record-id',
    });
  });

  it('keeps an offer that went on WhatsApp when the SMS could not go (SMS off, 3 Dec 2026)', async () => {
    messaging.send.mockImplementation(({ channel }: { channel: string }) =>
      Promise.resolve(channel === 'sms' ? { id: 'msg-sms', status: 'failed' } : { id: 'msg-whatsapp', status: 'sent' }));
    await expect(service.book({ vacancyId: 'vacancy-id', jobSeekerId: 'seeker-id', slotId: 'slot-id' }, 'call-1')).resolves.toBeTruthy();
    expect(tx.interview.update).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'cancelled' }) }));
  });

  it('cancels the offer only when neither WhatsApp nor SMS went', async () => {
    messaging.send.mockImplementation(({ channel }: { channel: string }) => Promise.resolve({ id: `msg-${channel}`, status: 'failed' }));
    await expect(service.book({ vacancyId: 'vacancy-id', jobSeekerId: 'seeker-id', slotId: 'slot-id' }, 'call-1'))
      .rejects.toThrow('The interview offer could not be delivered on WhatsApp or by SMS');
  });

  it('counts the no-reply hit after a call and a WhatsApp message alone (no SMS needed)', async () => {
    prisma.interview.findMany.mockResolvedValue([liveInterview()]);
    prisma.callRecord.findFirst.mockResolvedValue({ id: 'call-record-id' });
    prisma.messageLog.findMany.mockResolvedValue([{ channel: 'whatsapp' }]);
    await service.processDueReplies(new Date(now.getTime() + 48 * 60 * 60 * 1000));
    expect(tx.interview.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'no_reply', cancelReason: null } }));
    expect(hits.recordHit).toHaveBeenCalledWith('seeker-id', 'offer_no_reply', expect.any(String), 'system', undefined, expect.any(Object));
  });

  it('cancels an offer that was never followed up with a call without recording a hit', async () => {
    prisma.interview.findMany.mockResolvedValue([liveInterview()]);
    prisma.callRecord.findFirst.mockResolvedValue(null);
    const result = await service.processDueReplies(new Date(now.getTime() + 48 * 60 * 60 * 1000));
    expect(result.processed).toBe(1);
    expect(tx.interview.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'cancelled', cancelReason: 'offer_not_followed_up' } }));
    expect(hits.recordHit).not.toHaveBeenCalled();
  });

  it('requires attendance for the first interview and open flags, and always for no-documents businesses', async () => {
    await service.book({ vacancyId: 'vacancy-id', jobSeekerId: 'seeker-id', slotId: 'slot-id' }, 'call-1');
    expect(tx.interview.create.mock.calls[0][0].data.agentAttendanceRequired).toBe(true);

    prisma.interview.count.mockResolvedValue(1);
    await service.book({ vacancyId: 'vacancy-id', jobSeekerId: 'seeker-id', slotId: 'slot-id' }, 'call-1');
    expect(tx.interview.create.mock.calls[1][0].data.agentAttendanceRequired).toBe(false);

    prisma.reviewFlag.findFirst.mockResolvedValue({ id: 'flag-id' });
    await service.book({ vacancyId: 'vacancy-id', jobSeekerId: 'seeker-id', slotId: 'slot-id' }, 'call-1');
    expect(tx.interview.create.mock.calls[2][0].data.agentAttendanceRequired).toBe(true);

    prisma.reviewFlag.findFirst.mockResolvedValue(null);
    prisma.vacancy.findFirst.mockResolvedValue({ ...vacancy, business: { ...vacancy.business, documentsStatus: 'no_documents' } });
    await service.book({ vacancyId: 'vacancy-id', jobSeekerId: 'seeker-id', slotId: 'slot-id' }, 'call-1');
    expect(tx.interview.create.mock.calls[3][0].data.agentAttendanceRequired).toBe(true);
  });

  const confirmedInterview = () => ({
    id: 'interview-id', code: 'INT-00001', status: 'confirmed', resultRecordedAt: null,
    slotStartsAt: slot.startsAt, slotEndsAt: slot.endsAt, resultDueAt: new Date('2026-11-11T05:00:00.000Z'), // next morning 10:30 IST
    resultRequestSentAt: null, candidateCheckAnswer: null, businessId: 'business-id',
    jobSeekerId: 'seeker-id', proposedByStaffId: 'call-1',
    business: { ...vacancy.business, phone: '+911234567890' },
    jobSeeker: { ...seeker, name: 'Candidate Sample', photoStoragePath: null },
    vacancy: { ...vacancy },
  });

  it('records a result only after the owner OTP is verified and sends the candidate check', async () => {
    prisma.interview.findUnique.mockResolvedValue(confirmedInterview());
    const result = await service.submitOwnerResult('single-use-token', {
      otpRequestId: 'otp-request-id', otpCode: '123456', result: 'selected',
      selectedSalaryPaise: 1600000, selectedJoiningDate: '2026-11-20',
    });

    expect(linkService.verifyInterviewOwnerOtp).toHaveBeenCalledWith('single-use-token', 'otp-request-id', '123456');
    expect(result).toMatchObject({ status: 'completed', result: 'selected', placement: { id: 'placement-id', status: 'awaiting_payment' } });
    expect(placements.createAwaitingPaymentFromInterview).toHaveBeenCalledWith('interview-id', now);
    expect(tx.interview.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'interview-id', status: 'confirmed', resultRecordedAt: null },
      data: expect.objectContaining({
        status: 'completed', result: 'selected', resultOtpRequestId: 'otp-request-id',
        selectedSalaryPaise: 1600000, selectedJoiningDate: new Date('2026-11-20T00:00:00.000Z'),
      }),
    }));
    expect(messaging.send).not.toHaveBeenCalled();
    expect(linkService.consumeInterviewActionToken).toHaveBeenCalledWith('single-use-token', 'owner_result');
  });

  it('a replacement awaiting its salary-upgrade payment (D3) gets no "joining confirmed" yet; a free replacement does', async () => {
    const replacement = () => ({ ...confirmedInterview(), vacancy: { ...vacancy, replacementForPlacementId: 'root-placement' } });
    const answer = { otpRequestId: 'otp-request-id', otpCode: '123456', result: 'selected' as const, selectedSalaryPaise: 1800000, selectedJoiningDate: '2026-11-20' };
    prisma.interview.findUnique.mockResolvedValue(replacement());
    placements.createAwaitingPaymentFromInterview.mockResolvedValueOnce({ id: 'placement-up', status: 'awaiting_payment' });
    await service.submitOwnerResult('single-use-token', answer);
    expect(messaging.send).not.toHaveBeenCalledWith(expect.objectContaining({ template: 'joining_confirmed' }));

    prisma.interview.findUnique.mockResolvedValue(replacement());
    placements.createAwaitingPaymentFromInterview.mockResolvedValueOnce({ id: 'placement-free', status: 'confirmed' });
    await service.submitOwnerResult('single-use-token', answer);
    expect(messaging.send).toHaveBeenCalledWith(expect.objectContaining({ template: 'joining_confirmed', relatedId: 'placement-free' }));
  });

  it('M10 (review M4): a suspended business cannot record a "selected" result', async () => {
    prisma.interview.findUnique.mockResolvedValue({ ...confirmedInterview(), business: { ...confirmedInterview().business, suspendedAt: new Date('2026-11-01T00:00:00Z'), suspendedUntil: null } });
    await expect(service.submitOwnerResult('single-use-token', { otpRequestId: 'otp-request-id', otpCode: '123456', result: 'selected', selectedSalaryPaise: 1600000, selectedJoiningDate: '2026-11-20' })).rejects.toThrow('suspended');
    expect(placements.createAwaitingPaymentFromInterview).not.toHaveBeenCalled();
  });

  it('does not record an owner result when OTP verification fails', async () => {
    linkService.verifyInterviewOwnerOtp.mockRejectedValue(new BadRequestException('Valid owner OTP is required'));
    await expect(service.submitOwnerResult('single-use-token', {
      otpRequestId: 'otp-request-id', otpCode: '000000', result: 'not_selected', resultReason: 'skills',
    })).rejects.toThrow('Valid owner OTP is required');
    expect(tx.interview.updateMany).not.toHaveBeenCalled();
  });

  it('26 Nov: "did not come" is refused while the slot is still running (a walk-in window may not be over)', async () => {
    prisma.interview.findUnique.mockResolvedValue({ ...confirmedInterview(), slotStartsAt: new Date('2026-11-06T04:30:00.000Z'), slotEndsAt: new Date('2026-11-06T12:30:00.000Z') });
    await expect(service.submitOwnerResult('single-use-token', {
      otpRequestId: 'otp-request-id', otpCode: '123456', result: 'candidate_no_show',
    })).rejects.toThrow('once the interview time is over');
    expect(hits.recordHit).not.toHaveBeenCalled();
    expect(tx.interview.updateMany).not.toHaveBeenCalled();
  });

  it('records a no-show hit but never a hit for not selected', async () => {
    prisma.interview.findUnique.mockResolvedValue({ ...confirmedInterview(), slotStartsAt: new Date('2026-11-06T07:00:00.000Z'), slotEndsAt: new Date('2026-11-06T08:00:00.000Z') });
    await service.submitOwnerResult('single-use-token', {
      otpRequestId: 'otp-request-id', otpCode: '123456', result: 'candidate_no_show',
    });
    expect(hits.recordHit).toHaveBeenCalledWith('seeker-id', 'interview_no_show', undefined, 'system', undefined, {
      interviewId: 'interview-id',
    });

    hits.recordHit.mockClear();
    prisma.interview.findUnique.mockResolvedValue(confirmedInterview());
    await service.submitOwnerResult('single-use-token', {
      otpRequestId: 'otp-request-id', otpCode: '123456', result: 'not_selected', resultReason: 'skills',
    });
    expect(hits.recordHit).not.toHaveBeenCalled();
  });

  it('raises an idempotent mismatch flag when the candidate says yes and the owner did not select them', async () => {
    prisma.interview.findUnique.mockResolvedValue({
      ...confirmedInterview(), status: 'completed', result: 'not_selected', resultRecordedAt: now,
      candidateCheckAnswer: 'offered_yes',
    });
    await service.submitCandidateOfferCheck('single-use-token', 'yes');
    expect(reviewFlags.raise).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'interview_result_mismatch', subjectType: 'interview', subjectId: 'interview-id',
    }));
  });

  it('item 17 (3 Dec 2026): flags the other direction too — the owner selected him but he says no offer — for the job seeker\'s agent', async () => {
    const selectedRow = { ...confirmedInterview(), status: 'completed', result: 'selected', resultRecordedAt: now, jobSeeker: { registeredByStaffId: 'agent-of-seeker' } };
    prisma.interview.findUnique
      .mockResolvedValueOnce({ ...selectedRow, candidateCheckAnswer: 'no_answer' })
      .mockResolvedValue({ ...selectedRow, candidateCheckAnswer: 'offered_no' });
    await service.submitCandidateOfferCheck('single-use-token', 'no');
    expect(reviewFlags.raise).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'interview_result_mismatch', subjectType: 'interview', subjectId: 'interview-id', raisedForStaffId: 'agent-of-seeker',
      details: expect.objectContaining({ ownerResult: 'selected', candidateAnswer: 'offered_no' }),
    }));
  });

  it('12 Dec 2026: the "call the owner" notice is not raised at 8 PM the same day, only from the next morning 10:30 IST', async () => {
    prisma.interview.findMany.mockResolvedValue([{ ...confirmedInterview(), resultRequestSentAt: new Date('2026-11-10T07:00:00.000Z') }]);
    // 10 Nov 20:00 IST = 14:30Z: the old deadline. Nothing is raised, nothing closes.
    const evening = await service.processResultDeadlines(new Date('2026-11-10T14:30:00.000Z'));
    expect(evening).toMatchObject({ dueNotices: 0, overdueFlags: 0, closed: 0 });
    expect(reviewFlags.raise).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'interview_result_due' }));
    // 11 Nov 10:29 IST: still not. 10:30 IST: raised, still no Team Lead step and no close.
    await service.processResultDeadlines(new Date('2026-11-11T04:59:00.000Z'));
    expect(reviewFlags.raise).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'interview_result_due' }));
    const morning = await service.processResultDeadlines(new Date('2026-11-11T05:00:00.000Z'));
    expect(morning).toMatchObject({ dueNotices: 1, overdueFlags: 0, closed: 0 });
    expect(reviewFlags.raise).toHaveBeenCalledWith(expect.objectContaining({ kind: 'interview_result_due' }));
  });

  it('sends the owner result request, due notice, overdue flag and no-result close once at their deadlines', async () => {
    const interview = confirmedInterview();
    prisma.interview.findMany.mockResolvedValue([interview]);
    const result = await service.processResultDeadlines(new Date('2026-11-12T06:30:00.000Z'));
    expect(result).toMatchObject({ requestsSent: 1, dueNotices: 1, overdueFlags: 1, closed: 1 });
    // WhatsApp first, SMS as backup (rev 211): one message each.
    expect(messaging.send).toHaveBeenCalledTimes(2);
    expect(messaging.send.mock.calls.filter(([input]) => input.template === 'interview_result_request')).toHaveLength(1);
    expect(messaging.send.mock.calls.filter(([input]) => input.template === 'candidate_offer_check')).toHaveLength(1);
    expect(reviewFlags.raise).toHaveBeenCalledWith(expect.objectContaining({ kind: 'interview_result_due' }));
    expect(reviewFlags.raise).toHaveBeenCalledWith(expect.objectContaining({ kind: 'interview_result_overdue' }));
    expect(reviewFlags.raise).toHaveBeenCalledWith(expect.objectContaining({ kind: 'interview_no_result' }));
    expect(tx.interview.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'no_result', candidateCheckAnswer: 'no_answer' }),
    }));
    expect(hits.recordHit).not.toHaveBeenCalled();
  });

  describe('21 Dec 2026: the candidate is asked "Were you offered the job?" whatever the owner said, also early', () => {
    const earlyNotSelected = () => ({
      ...confirmedInterview(), status: 'completed', result: 'not_selected', resultReason: 'salary_expectation',
      resultRecordedAt: new Date('2026-11-10T05:00:00.000Z'), candidateCheckAnswer: 'no_answer', candidateCheckSentAt: null,
    });

    it('an owner who said "Not selected" before the slot ended: the sweep after the slot sends the candidate check once, and no owner link', async () => {
      prisma.interview.findMany.mockResolvedValue([earlyNotSelected()]);
      const result = await service.processResultDeadlines(new Date('2026-11-10T06:00:00.000Z'));
      expect(result).toMatchObject({ requestsSent: 0, candidateChecksSent: 1, closed: 0 });
      // The sweep reads confirmed interviews and early results inside the answer window.
      expect(prisma.interview.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { OR: [{ status: 'confirmed' }, expect.objectContaining({ status: { in: ['completed', 'no_show'] }, candidateCheckSentAt: null, resultRequestSentAt: null })] },
      }));
      expect(prisma.interview.updateMany).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: 'interview-id', candidateCheckSentAt: null, resultRequestSentAt: null }),
        data: { candidateCheckSentAt: new Date('2026-11-10T06:00:00.000Z') },
      });
      expect(messaging.send.mock.calls.filter(([input]) => input.template === 'candidate_offer_check')).toHaveLength(1);
      expect(messaging.send.mock.calls.filter(([input]) => input.template === 'interview_result_request')).toHaveLength(0);
      expect(linkService.createInterviewActionToken).toHaveBeenCalledWith('interview-id', 'candidate_check', seeker.phone, new Date('2026-11-12T05:30:00.000Z'));
      // No reminder, chase or no-result close for an interview that already has its result.
      expect(reviewFlags.raise).not.toHaveBeenCalled();
    });

    it('a second sweep (or one running at the same moment) sends nothing more: the claim is taken once', async () => {
      prisma.interview.findMany.mockResolvedValue([earlyNotSelected()]);
      prisma.interview.updateMany.mockResolvedValue({ count: 0 });
      const result = await service.processResultDeadlines(new Date('2026-11-10T06:05:00.000Z'));
      expect(result.candidateChecksSent).toBe(0);
      expect(messaging.send).not.toHaveBeenCalled();
      // Already sent (a row read before the claim): nothing at all.
      prisma.interview.findMany.mockResolvedValue([{ ...earlyNotSelected(), candidateCheckSentAt: new Date('2026-11-10T06:00:00.000Z') }]);
      prisma.interview.updateMany.mockClear();
      await service.processResultDeadlines(new Date('2026-11-10T06:10:00.000Z'));
      expect(prisma.interview.updateMany).not.toHaveBeenCalled();
    });

    it('nothing before the slot is over, and nothing once the answer window has closed', async () => {
      prisma.interview.findMany.mockResolvedValue([earlyNotSelected()]);
      await service.processResultDeadlines(new Date('2026-11-10T05:10:00.000Z'));
      await service.processResultDeadlines(new Date('2026-11-12T05:31:00.000Z'));
      expect(messaging.send).not.toHaveBeenCalled();
    });

    it('selected early, and a no-show given after the slot but before the sweep, are asked too', async () => {
      prisma.interview.findMany.mockResolvedValue([
        { ...earlyNotSelected(), result: 'selected', resultReason: null },
        { ...earlyNotSelected(), id: 'interview-2', status: 'no_show', result: 'candidate_no_show', resultReason: null },
      ]);
      const result = await service.processResultDeadlines(new Date('2026-11-10T06:00:00.000Z'));
      expect(result.candidateChecksSent).toBe(2);
    });

    it('the result request at the end of the slot marks the candidate check as sent with it', async () => {
      prisma.interview.findMany.mockResolvedValue([confirmedInterview()]);
      await service.processResultDeadlines(new Date('2026-11-10T06:00:00.000Z'));
      expect(prisma.interview.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ resultRequestSentAt: new Date('2026-11-10T06:00:00.000Z'), candidateCheckSentAt: new Date('2026-11-10T06:00:00.000Z') }),
      }));
    });

    it('his "yes, I was offered" against the early "Not selected" raises the mismatch flag for the business\'s agent', async () => {
      prisma.interview.findUnique
        .mockResolvedValueOnce({ ...earlyNotSelected(), candidateCheckSentAt: new Date('2026-11-10T06:00:00.000Z') })
        .mockResolvedValue({ ...earlyNotSelected(), candidateCheckAnswer: 'offered_yes', jobSeeker: { registeredByStaffId: null } });
      await service.submitCandidateOfferCheck('single-use-token', 'yes');
      expect(reviewFlags.raise).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'interview_result_mismatch', subjectId: 'interview-id', raisedForStaffId: 'field-1',
        details: expect.objectContaining({ ownerResult: 'not_selected', candidateAnswer: 'offered_yes' }),
      }));
    });
  });

  describe('21 Dec 2026: the salary given at "Selected" (business scenario test)', () => {
    const auditLog = () => (service as unknown as { auditService: { log: jest.Mock } }).auditService.log;
    const select = (salary: number, extra: Record<string, unknown> = {}) => service.submitOwnerResult('single-use-token', {
      otpRequestId: 'otp-request-id', otpCode: '123456', result: 'selected', selectedSalaryPaise: salary, selectedJoiningDate: '2026-11-20', ...extra,
    });

    it('below the legal minimum for the trade and zone without the owner\'s tick: refused before his code is used up, nothing recorded', async () => {
      prisma.interview.findUnique.mockResolvedValue(confirmedInterview());
      const error = await select(800000).catch((e: BadRequestException) => e);
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toMatchObject({ code: 'MINIMUM_WAGE_TICK_REQUIRED', legalMinimumPaise: 1200000, selectedSalaryPaise: 800000 });
      expect(linkService.verifyInterviewOwnerOtp).not.toHaveBeenCalled();
      expect(tx.interview.updateMany).not.toHaveBeenCalled();
      expect(placements.createAwaitingPaymentFromInterview).not.toHaveBeenCalled();
      // "yes" or 1 is not a tick.
      await expect(select(800000, { ownerToldMinimumWage: 'yes' })).rejects.toThrow('legal minimum');
    });

    it('with the tick it is recorded as given (the fee path is unchanged) and the audit row keeps the tick; below the offer it is flagged', async () => {
      prisma.interview.findUnique.mockResolvedValue(confirmedInterview());
      await select(800000, { ownerToldMinimumWage: true });
      expect(placements.createAwaitingPaymentFromInterview).toHaveBeenCalledWith('interview-id', now);
      expect(tx.interview.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ selectedSalaryPaise: 800000 }) }));
      expect(auditLog()).toHaveBeenCalledWith(expect.objectContaining({
        after: expect.objectContaining({ selectedSalaryPaise: 800000, belowLegalMinimum: true, ownerToldMinimumWage: true, legalMinimumPaise: 1200000, offeredSalaryFromPaise: 1600000, belowOffer: true }),
      }));
      expect(reviewFlags.raise).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'selected_salary_below_offer', subjectType: 'interview', subjectId: 'interview-id', raisedForStaffId: 'field-1',
        details: expect.objectContaining({ selectedSalaryPaise: 800000, offeredSalaryFromPaise: 1600000, belowLegalMinimum: true, placementId: 'placement-id', resultSource: 'owner_link' }),
      }));
    });

    it('above the legal minimum but below the vacancy\'s own lowest offer: recorded, never blocked, flagged for the business\'s agent and Team Lead', async () => {
      prisma.interview.findUnique.mockResolvedValue(confirmedInterview());
      const result = await select(1300000);
      expect(result).toMatchObject({ status: 'completed', result: 'selected' });
      expect(reviewFlags.raise).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'selected_salary_below_offer', details: expect.objectContaining({ selectedSalaryPaise: 1300000, offeredSalaryFromPaise: 1600000, belowLegalMinimum: false }),
      }));
    });

    it('at or above the offer: no flag and no tick needed', async () => {
      prisma.interview.findUnique.mockResolvedValue(confirmedInterview());
      await select(1600000);
      expect(reviewFlags.raise).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'selected_salary_below_offer' }));
    });

    it('a daily-wage vacancy is compared as a month (the daily wage times the days a month), and the zone of the business counts', async () => {
      prisma.interview.findUnique.mockResolvedValue({ ...confirmedInterview(), vacancy: { ...vacancy, salaryMinPaise: 60000, salaryPeriod: 'daily' }, business: { ...confirmedInterview().business, minimumWageZone: 3 } });
      // ₹600 a day × 26 = ₹15,600 a month; Zone 3 skilled minimum here is ₹10,000.
      await select(1000000);
      expect(reviewFlags.raise).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'selected_salary_below_offer', details: expect.objectContaining({ offeredSalaryFromPaise: 1560000, legalMinimumPaise: 1000000, belowLegalMinimum: false }),
      }));
    });

    it('Not selected and Did not come are not checked', async () => {
      prisma.interview.findUnique.mockResolvedValue(confirmedInterview());
      await service.submitOwnerResult('single-use-token', { otpRequestId: 'otp-request-id', otpCode: '123456', result: 'not_selected', resultReason: 'skills' });
      expect(prisma.trade.findFirst).not.toHaveBeenCalled();
    });

    it('the result page (P05 and the app) gets the legal minimum and the lowest offer as monthly figures', async () => {
      prisma.interview.findUnique.mockResolvedValue(confirmedInterview());
      linkService.validateInterviewActionToken.mockResolvedValue({ interviewId: 'interview-id', phone: '+911234567890' });
      const details = await service.ownerResultDetails('single-use-token');
      expect(details).toMatchObject({ legalMinimumPaise: 1200000, offeredSalaryFromPaise: 1600000, vacancySalaryMinPaise: 1600000 });
    });

    it('assertSelectedSalaryAllowed (the field agent\'s and the call agent\'s paths) refuses the same way', async () => {
      const iv = confirmedInterview();
      await expect(service.assertSelectedSalaryAllowed(iv as never, { result: 'selected', selectedSalaryPaise: 800000 })).rejects.toThrow('legal minimum');
      await expect(service.assertSelectedSalaryAllowed(iv as never, { result: 'selected', selectedSalaryPaise: 800000, ownerToldMinimumWage: true })).resolves.toMatchObject({ belowLegalMinimum: true, belowOffer: true });
      await expect(service.assertSelectedSalaryAllowed(iv as never, { result: 'not_selected' })).resolves.toBeNull();
    });

    it('26 Dec: the owner\'s Selected from the app (no tick box there) is never refused below the legal minimum; it is recorded and flagged', async () => {
      prisma.interview.findUnique.mockResolvedValue(confirmedInterview());
      const result = await service.applyOwnerResult('interview-id', { result: 'selected', selectedSalaryPaise: 800000, selectedJoiningDate: '2026-11-20' },
        { otpRequestId: null, recordedByStaffId: null, reason: 'Owner tapped Selected in the app', source: 'owner_app' } as never, confirmedInterview() as never);
      expect(result).toMatchObject({ result: 'selected' });
      expect(reviewFlags.raise).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'selected_salary_below_offer', details: expect.objectContaining({ selectedSalaryPaise: 800000, belowLegalMinimum: true, resultSource: 'owner_app' }),
      }));
    });
  });

  describe('25 Dec 2026: the job seeker hears selected / not selected in the app', () => {
    const interviewResultRecorded = jest.fn();
    const meta = { otpRequestId: 'otp-1', recordedByStaffId: 'field-1', reason: 'Owner confirmed in the shop', source: 'field_otp' as const };
    beforeEach(() => {
      interviewResultRecorded.mockReset().mockResolvedValue(undefined);
      (service as unknown as { customerNotifications: { interviewResultRecorded: jest.Mock } }).customerNotifications = { interviewResultRecorded };
    });

    it('tells the hook once the result is saved, from the owner\'s link and from staff', async () => {
      prisma.interview.findUnique.mockResolvedValue(confirmedInterview());
      await service.submitOwnerResult('single-use-token', {
        otpRequestId: 'otp-request-id', otpCode: '123456', result: 'selected', selectedSalaryPaise: 1600000, selectedJoiningDate: '2026-11-20',
      });
      expect(interviewResultRecorded.mock.calls).toEqual([['interview-id']]);
      expect(tx.interview.updateMany.mock.invocationCallOrder[0]).toBeLessThan(interviewResultRecorded.mock.invocationCallOrder[0]);
      await service.applyOwnerResult('interview-id', { result: 'not_selected', resultReason: 'skills' }, meta, confirmedInterview() as never);
      expect(interviewResultRecorded).toHaveBeenCalledTimes(2);
    });

    it('never for a no-show, and never when the result was not saved', async () => {
      const past = { ...confirmedInterview(), slotEndsAt: new Date('2026-11-05T05:30:00.000Z') };
      await service.applyOwnerResult('interview-id', { result: 'candidate_no_show' }, meta, past as never);
      tx.interview.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.applyOwnerResult('interview-id', { result: 'not_selected', resultReason: 'skills' }, meta, confirmedInterview() as never)).rejects.toThrow('no longer awaiting');
      expect(interviewResultRecorded).not.toHaveBeenCalled();
    });
  });

  describe('12 Dec 2026: who recorded a result and how (matchmaker console)', () => {
    const auditLog = () => (service as unknown as { auditService: { log: jest.Mock } }).auditService.log;

    it('the owner\'s link stores owner_link and the audit row names the source, never a note', async () => {
      prisma.interview.findUnique.mockResolvedValue(confirmedInterview());
      await service.submitOwnerResult('single-use-token', {
        otpRequestId: 'otp-request-id', otpCode: '123456', result: 'not_selected', resultReason: 'skills',
      });
      expect(tx.interview.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ resultSource: 'owner_link', resultCallRecordId: null, resultNote: null }),
      }));
      const row = auditLog().mock.calls.map(([r]) => r).find((r) => r.action === 'interview.result_recorded');
      expect(row.after).toMatchObject({ resultSource: 'owner_link', resultCallRecordId: null });
      expect(row.changedFields).toEqual(expect.arrayContaining(['resultSource', 'resultCallRecordId', 'resultNote']));
    });

    it('an agent\'s call-recorded no-show stores source, call id and note, audits ids only, and the hit fires once', async () => {
      const past = { ...confirmedInterview(), slotEndsAt: new Date('2026-11-05T05:30:00.000Z') };
      await service.applyOwnerResult('interview-id', { result: 'candidate_no_show' }, {
        otpRequestId: null, recordedByStaffId: 'call-1', reason: 'Agent recorded the result on his own answered call to the owner, without a code',
        source: 'agent_call', callRecordId: 'call-record-1', note: 'Owner said he never came, SECRET-NOTE-TEXT',
      }, past as never);
      expect(tx.interview.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ status: 'no_show', result: 'candidate_no_show', resultSource: 'agent_call', resultCallRecordId: 'call-record-1', resultNote: 'Owner said he never came, SECRET-NOTE-TEXT' }),
      }));
      expect(hits.recordHit).toHaveBeenCalledTimes(1);
      expect(hits.recordHit).toHaveBeenCalledWith('seeker-id', 'interview_no_show', undefined, 'system', undefined, { interviewId: 'interview-id' });
      const row = auditLog().mock.calls.map(([r]) => r).find((r) => r.action === 'interview.result_recorded');
      expect(row.actorId).toBe('call-1');
      expect(JSON.stringify(row)).not.toContain('SECRET-NOTE-TEXT');
      expect(row.after).toMatchObject({ resultSource: 'agent_call', resultCallRecordId: 'call-record-1' });
    });

    it('a guarded no-show asks the write itself to refuse an arrived or "offered yes" candidate, and fires no hit when it does', async () => {
      const past = { ...confirmedInterview(), slotEndsAt: new Date('2026-11-05T05:30:00.000Z') };
      const meta = { otpRequestId: null, recordedByStaffId: 'call-1', reason: 'x', source: 'agent_call' as const, callRecordId: 'c', note: 'n', guardNoShowAgainstCandidate: true };
      await service.applyOwnerResult('interview-id', { result: 'candidate_no_show' }, meta, past as never);
      expect(tx.interview.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'interview-id', status: 'confirmed', resultRecordedAt: null, candidateArrivedAt: null, OR: [{ candidateCheckAnswer: null }, { candidateCheckAnswer: { not: 'offered_yes' } }] },
      }));
      hits.recordHit.mockClear();
      tx.interview.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.applyOwnerResult('interview-id', { result: 'candidate_no_show' }, meta, past as never)).rejects.toThrow('no longer awaiting');
      expect(hits.recordHit).not.toHaveBeenCalled();
      // Not guarded (the owner's code) or not a no-show: the plain condition.
      tx.interview.updateMany.mockClear();
      tx.interview.updateMany.mockResolvedValue({ count: 1 });
      await service.applyOwnerResult('interview-id', { result: 'candidate_no_show' }, { ...meta, guardNoShowAgainstCandidate: false }, past as never);
      expect(tx.interview.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'interview-id', status: 'confirmed', resultRecordedAt: null } }));
    });

    it('a second record changes nothing and fires no second hit', async () => {
      const past = { ...confirmedInterview(), slotEndsAt: new Date('2026-11-05T05:30:00.000Z') };
      tx.interview.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.applyOwnerResult('interview-id', { result: 'candidate_no_show' }, {
        otpRequestId: null, recordedByStaffId: 'call-1', reason: 'x', source: 'agent_call', callRecordId: 'c', note: 'n',
      }, past as never)).rejects.toThrow('no longer awaiting');
      expect(hits.recordHit).not.toHaveBeenCalled();
    });
  });

  describe('4 Dec 2026 (live test): a recorded result closes the "result due" reminders', () => {
    let resolveAutomatically: jest.Mock;
    let flagFindMany: jest.Mock;
    beforeEach(() => {
      resolveAutomatically = jest.fn().mockResolvedValue(undefined);
      flagFindMany = jest.fn().mockResolvedValue([{ id: 'flag-due' }, { id: 'flag-overdue' }]);
      (reviewFlags as unknown as { resolveAutomatically: jest.Mock }).resolveAutomatically = resolveAutomatically;
      (prisma.reviewFlag as unknown as { findMany: jest.Mock }).findMany = flagFindMany;
    });

    it('the owner\'s "Selected" on the result link resolves the open result-due and result-overdue flags as the system', async () => {
      prisma.interview.findUnique.mockResolvedValue(confirmedInterview());
      await service.submitOwnerResult('single-use-token', {
        otpRequestId: 'otp-request-id', otpCode: '123456', result: 'selected',
        selectedSalaryPaise: 1800000, selectedJoiningDate: '2026-12-07',
      });
      expect(flagFindMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { kind: { in: ['interview_result_due', 'interview_result_overdue'] }, subjectType: 'interview', subjectId: 'interview-id', status: 'open' },
      }));
      expect(resolveAutomatically).toHaveBeenCalledWith('flag-due', 'The interview result was recorded (selected)');
      expect(resolveAutomatically).toHaveBeenCalledWith('flag-overdue', 'The interview result was recorded (selected)');
    });

    it('a field agent recording the owner\'s "Not selected" in the shop (same applyOwnerResult path) closes them too', async () => {
      await service.applyOwnerResult('interview-id', { result: 'not_selected', resultReason: 'skills' },
        { otpRequestId: 'otp-1', recordedByStaffId: 'field-1', reason: 'Owner confirmed in the shop', source: 'field_otp' }, confirmedInterview() as never);
      expect(resolveAutomatically).toHaveBeenCalledWith('flag-due', 'The interview result was recorded (not selected)');
    });

    it('closing the reminders never blocks the result', async () => {
      resolveAutomatically.mockRejectedValue(new Error('db down'));
      prisma.interview.findUnique.mockResolvedValue(confirmedInterview());
      await expect(service.submitOwnerResult('single-use-token', {
        otpRequestId: 'otp-request-id', otpCode: '123456', result: 'selected',
        selectedSalaryPaise: 1800000, selectedJoiningDate: '2026-12-07',
      })).resolves.toMatchObject({ result: 'selected' });
    });

    it('a result recorded while the sweep runs closes the reminder the sweep just raised', async () => {
      const interview = confirmedInterview();
      prisma.interview.findMany.mockResolvedValue([interview]);
      // Read once at the sweep's start (no result), then again after raising: the owner answered meanwhile.
      prisma.interview.findUnique.mockResolvedValue({ resultRecordedAt: new Date('2026-11-10T14:31:00.000Z'), result: 'selected' });
      flagFindMany.mockResolvedValue([{ id: 'flag-due' }]);
      await service.processResultDeadlines(new Date('2026-11-11T05:01:00.000Z'));
      expect(reviewFlags.raise).toHaveBeenCalledWith(expect.objectContaining({ kind: 'interview_result_due' }));
      expect(resolveAutomatically).toHaveBeenCalledWith('flag-due', 'The interview result was recorded (selected)');
    });

    it('the sweep does not re-read interviews it raised nothing for', async () => {
      prisma.interview.findMany.mockResolvedValue([{ ...confirmedInterview(), resultRequestSentAt: new Date('2026-11-10T05:31:00.000Z') }]);
      prisma.reviewFlag.findFirst.mockResolvedValue({ id: 'already-raised' });
      await service.processResultDeadlines(new Date('2026-11-11T05:01:00.000Z'));
      expect(prisma.interview.findUnique).not.toHaveBeenCalled();
      expect(resolveAutomatically).not.toHaveBeenCalled();
    });
  });

  it('sends a branch vacancy interview result request and OTP to its branch contact', async () => {
    const interview = confirmedInterview();
    interview.vacancy = { ...vacancy, branchId: 'branch-1' };
    prisma.interview.findMany.mockResolvedValue([interview]);
    prisma.businessBranch.findUnique.mockResolvedValue({ contactPersonPhone: '+919999999999' });

    await service.processResultDeadlines(new Date('2026-11-10T05:31:00.000Z'));

    expect(linkService.createInterviewActionToken).toHaveBeenCalledWith(
      'interview-id', 'owner_result', '+919999999999', expect.any(Date),
    );
    expect(messaging.send).toHaveBeenCalledWith(expect.objectContaining({
      template: 'interview_result_request', recipientPhone: '+919999999999',
    }));
  });

  it('lists only the agent’s interviews and exposes a reply call only after an answered offer call', async () => {
    const interview = {
      id: 'interview-id', jobSeekerId: 'seeker-id', offerSentAt: now, status: 'offered',
      jobSeeker: { id: 'seeker-id', code: 'JS-00001', name: 'Candidate' },
      vacancy: { id: 'vacancy-id', code: 'VC-00001', tradeSkill: 'cook', roleTitle: 'Cook' },
      placement: null,
    };
    prisma.interview.findMany.mockResolvedValue([interview]);
    prisma.callRecord.findFirst.mockResolvedValue({ id: 'answered-offer-call' });

    const rows = await service.list('call-1', { vacancyId: 'VC-00001' });

    expect(prisma.interview.findMany).toHaveBeenCalledWith(expect.objectContaining({
      // 23 Dec 2026: and never an interview of a banned job seeker.
      where: { AND: [{ proposedByStaffId: 'call-1', vacancyId: 'vacancy-id' }, { jobSeeker: { is: { status: { not: 'banned' } } } }] },
    }));
    expect(prisma.callRecord.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ purpose: 'offer', answered: true, subjectId: 'seeker-id' }),
    }));
    expect(rows[0].answeredOfferCallId).toBe('answered-offer-call');
  });

  it('restricts team lead interview lists to their own team', async () => {
    prisma.staff.findUnique.mockResolvedValue({ id: 'lead-1', role: 'team_lead' });
    prisma.staff.findMany.mockResolvedValue([{ id: 'lead-1' }, { id: 'agent-1' }]);
    prisma.interview.findMany.mockResolvedValue([]);

    await service.list('lead-1');
    expect(prisma.interview.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: [{ proposedByStaffId: { in: ['lead-1', 'agent-1'] } }, { jobSeeker: { is: { status: { not: 'banned' } } } }] },
    }));
    await expect(service.list('lead-1', { agentId: 'outside-agent' })).rejects.toThrow('your team');
  });

  it('lists future slots with remaining capacity calculated from live interviews', async () => {
    prisma.vacancyInterviewSlot.findMany.mockResolvedValue([slot]);
    prisma.interview.count.mockResolvedValue(1);

    const rows = await service.listSlots('VC-00001', 'call-1');

    expect(rows).toEqual([{ ...slot, booked: 1, remainingCapacity: 1 }]);
  });

  describe('public phone pages (P03, P03b, P05, P06)', () => {
    it('shows the offer without the business name or address, with the reply deadline', async () => {
      prisma.interview.findUnique.mockResolvedValue({
        ...liveInterview(), slotEndsAt: slot.endsAt,
        vacancy: { ...vacancy, salaryMinPaise: 1600000, salaryMaxPaise: 1800000 },
        jobSeeker: { ...liveInterview().jobSeeker, messageLanguage: 'kn' },
      });
      const details = await service.candidateReplyDetails('single-use-token');
      expect(details).toMatchObject({
        firstName: 'Candidate', job: 'Cook', area: 'Indiranagar', salaryMinPaise: 1600000, salaryMaxPaise: 1800000,
        salaryPeriod: 'monthly', shift: 'day', awaitingReply: true, belowGuaranteeFloor: false, language: 'en',
        replyHours: 48,
      });
      expect(JSON.stringify(details)).not.toContain('PRIVATE');
    });

    it('a Yes answer returns the booked business, address, time and contact (P03b)', async () => {
      prisma.interview.findUnique.mockResolvedValue({ ...liveInterview(), slotEndsAt: slot.endsAt, vacancy: { ...vacancy } });
      const result = await service.respondFromLink('single-use-token', 'yes');
      expect(result).toMatchObject({
        status: 'confirmed',
        booked: { businessName: 'PRIVATE BUSINESS', address: 'PRIVATE ADDRESS', area: 'Indiranagar', contactPerson: 'Manager' },
      });
    });

    it('a No answer returns no business details', async () => {
      prisma.interview.findUnique.mockResolvedValue(liveInterview());
      const result = await service.respondFromLink('single-use-token', 'no');
      expect(result).not.toHaveProperty('booked');
    });

    it('lets the candidate answer "Did they offer you the job?" before the owner records a result', async () => {
      prisma.interview.findUnique.mockResolvedValue({
        ...confirmedInterview(), resultRequestSentAt: now, resultRecordedAt: null, candidateCheckAnswer: 'no_answer',
      });
      await expect(service.submitCandidateOfferCheck('single-use-token', 'yes')).resolves.toMatchObject({ candidateCheckAnswer: 'offered_yes' });
      expect(prisma.interview.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'interview-id', candidateCheckAnswer: 'no_answer' },
      }));
      expect(reviewFlags.raise).not.toHaveBeenCalled();

      prisma.interview.findUnique.mockResolvedValue({ ...confirmedInterview(), resultRequestSentAt: null, resultRecordedAt: null });
      await expect(service.submitCandidateOfferCheck('single-use-token', 'yes')).rejects.toThrow('not waiting for your answer');
    });

    it('keeps the candidate\'s earlier "yes" when the owner then says not selected, and flags it for the Team Lead', async () => {
      prisma.interview.findUnique
        .mockResolvedValueOnce({ ...confirmedInterview(), candidateCheckAnswer: 'offered_yes' })
        .mockResolvedValue({
          ...confirmedInterview(), status: 'completed', result: 'not_selected', resultRecordedAt: now, candidateCheckAnswer: 'offered_yes',
        });
      await service.submitOwnerResult('single-use-token', {
        otpRequestId: 'otp-request-id', otpCode: '123456', result: 'not_selected', resultReason: 'skills',
      });
      expect(tx.interview.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ candidateCheckAnswer: 'offered_yes' }),
      }));
      expect(reviewFlags.raise).toHaveBeenCalledWith(expect.objectContaining({ kind: 'interview_result_mismatch' }));
    });

    it('shows the owner who, where and the deadline, and the reason list (P05)', async () => {
      linkService.validateInterviewActionToken.mockReturnValue({ interviewId: 'interview-id', phone: '+911234568812' });
      prisma.interview.findUnique.mockResolvedValue({
        ...confirmedInterview(), business: { ...confirmedInterview().business, contactLanguage: 'hi' },
      });
      const details = await service.ownerResultDetails('single-use-token');
      expect(details).toMatchObject({
        candidateFirstName: 'Candidate', businessName: 'PRIVATE BUSINESS', maskedPhone: '******8812',
        awaitingResult: true, language: 'en', vacancySalaryMinPaise: 1600000,
      });
      expect(details.reasons).toContain('skills');
      expect(JSON.stringify(details)).not.toContain('+919876543210');
    });

    it('12 Dec 2026: never gives the owner an answer-by time, early, on the day or long after', async () => {
      linkService.validateInterviewActionToken.mockReturnValue({ interviewId: 'interview-id', phone: '+911234568812' });
      prisma.interview.findUnique.mockResolvedValue(confirmedInterview());
      expect(await service.ownerResultDetails('single-use-token')).toMatchObject({ answerBy: null, resultOverdue: false });
      prisma.interview.findUnique.mockResolvedValue({ ...confirmedInterview(), resultDueAt: new Date('2026-11-05T05:00:00.000Z') });
      expect(await service.ownerResultDetails('single-use-token')).toMatchObject({ answerBy: null, resultOverdue: false });
    });

    it('the public owner result never carries the candidate record, only his first name', () => {
      const out = publicOwnerResult({
        id: 'i', status: 'completed', result: 'selected',
        placement: {
          id: 'pl', status: 'awaiting_payment', agreedSalary: 1600000,
          jobSeeker: { name: 'Ramesh Kumar', phone: '+919876543210' }, business: { phone: '+911111111111' }, vacancy: {}, payments: [],
          payment: { upiReference: 'PAY-1-ab' },
        },
      });
      expect(out.placement).toMatchObject({ id: 'pl', candidateFirstName: 'Ramesh', payment: { upiReference: 'PAY-1-ab' } });
      expect(JSON.stringify(out)).not.toContain('+91');
      expect(JSON.stringify(out)).not.toContain('Kumar');
      expect(publicOwnerResult({ id: 'i', placement: null }).placement).toBeNull();
    });
  });
});
