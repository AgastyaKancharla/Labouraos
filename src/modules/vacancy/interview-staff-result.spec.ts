import { BadRequestException, ForbiddenException, HttpException, NotFoundException } from '@nestjs/common';
import { InterviewStaffResultService, resultDetailsHash } from './interview-staff-result.service';
import { interviewStaffResultOtpPurpose } from '../../common/otp/bound-otp-purposes';

/**
 * 12 Dec 2026 (matchmaker console): an office agent records the owner's interview result,
 * with the owner's code (mode A) or on his own answered call with a note (mode B).
 */
describe('InterviewStaffResultService', () => {
  const now = new Date('2026-12-12T10:00:00.000Z'); // 15:30 IST
  const slotEndsAt = new Date('2026-12-12T06:30:00.000Z');
  const agent = { id: 'agent-1', role: 'call_agent' };
  let interview: Record<string, unknown>;
  let prisma: { interview: { findUnique: jest.Mock }; callRecord: { findUnique: jest.Mock; findFirst: jest.Mock } };
  let interviews: { assertCanResendResultLink: jest.Mock; applyOwnerResult: jest.Mock; assertSelectedSalaryAllowed: jest.Mock };
  let otp: { sendBoundOtp: jest.Mock; verifyOtp: jest.Mock; consumeVerified: jest.Mock };
  let messaging: { sendPreferWhatsApp: jest.Mock };
  let service: InterviewStaffResultService;

  const ownCall = { id: 'call-own', staffId: 'agent-1', subjectType: 'business', subjectId: 'bz-1', answered: true, startedAt: new Date('2026-12-12T08:00:00.000Z'), createdAt: new Date('2026-12-12T08:00:00.000Z') };
  const selected = { decision: 'selected', salaryPaise: 1800000, joiningDate: '2026-12-15' };

  beforeEach(() => {
    interview = {
      id: 'iv-1', code: 'IV-00001', status: 'confirmed', resultRecordedAt: null, businessId: 'bz-1', jobSeekerId: 'js-1',
      slotStartsAt: new Date('2026-12-12T05:30:00.000Z'), slotEndsAt, candidateArrivedAt: null, candidateCheckAnswer: 'no_answer',
      business: { id: 'bz-1', phone: '+919800000001', additionalContactName: 'Owner', ownerName: null, contactRole: 'owner' },
      jobSeeker: { id: 'js-1', name: 'Asha Rao' },
      vacancy: { id: 'vc-1', branch: null },
    };
    prisma = {
      interview: { findUnique: jest.fn(async () => interview) },
      callRecord: { findUnique: jest.fn(), findFirst: jest.fn(async () => ownCall) },
    };
    interviews = {
      assertCanResendResultLink: jest.fn().mockResolvedValue(undefined),
      assertSelectedSalaryAllowed: jest.fn().mockResolvedValue(null),
      applyOwnerResult: jest.fn().mockResolvedValue({
        id: 'iv-1', status: 'completed', result: 'selected',
        placement: { code: 'PL-00001', status: 'awaiting_payment', placementFee: 270000, gstAmount: 0 },
      }),
    };
    otp = {
      sendBoundOtp: jest.fn().mockResolvedValue({ requestId: 'otp-1', resendAvailableAt: 'later', resendsLeft: 2 }),
      verifyOtp: jest.fn().mockResolvedValue(true),
      consumeVerified: jest.fn().mockResolvedValue(true),
    };
    messaging = { sendPreferWhatsApp: jest.fn().mockResolvedValue({ status: 'sent' }) };
    service = new InterviewStaffResultService(prisma as never, interviews as never, otp as never, messaging as never, { now: () => now } as never);
  });

  describe('POST /interviews/:id/staff-result/otp', () => {
    it('sends the owner his bound code and the approved "confirming" text, answering with the number it went to', async () => {
      const res = await service.sendOtp('iv-1', agent, selected);
      expect(otp.sendBoundOtp).toHaveBeenCalledWith('+919800000001', interviewStaffResultOtpPurpose('iv-1', resultDetailsHash(selected)), 'agent-1', undefined, undefined);
      expect(otp.sendBoundOtp.mock.calls[0][1]).toMatch(/^interview_result_staff:iv-1:[0-9a-f]{16}$/);
      expect(messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({
        template: 'interview_result_confirm_details',
        variables: expect.objectContaining({ candidateFirstName: 'Asha' }),
      }));
      // Owner, 17 Dec 2026: staff see whole numbers (the masking interceptor still cuts it for roles not allowed it, and audits).
      expect(res).toMatchObject({ otpRequestId: 'otp-1', sentToLast4: '0001', sentToPhone: '98000 00001' });
    });

    it('does not send the confirming text again on a resend', async () => {
      await service.sendOtp('iv-1', agent, { ...selected, otpRequestId: 'otp-1' });
      expect(messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
    });

    it('refuses a field agent, a Manager outside his tree and a Team Lead of another team', async () => {
      await expect(service.sendOtp('iv-1', { id: 'fa', role: 'field_agent' }, selected)).rejects.toBeInstanceOf(ForbiddenException);
      interviews.assertCanResendResultLink.mockRejectedValueOnce(new NotFoundException('Interview not found'));
      await expect(service.sendOtp('iv-1', { id: 'mg', role: 'manager' }, selected)).rejects.toBeInstanceOf(NotFoundException);
      interviews.assertCanResendResultLink.mockRejectedValueOnce(new ForbiddenException('This interview is not your team\'s'));
      // staff result otp: a Team Lead of another team is refused (403)
      await expect(service.sendOtp('iv-1', { id: 'tl', role: 'team_lead' }, selected)).rejects.toBeInstanceOf(ForbiddenException);
      expect(otp.sendBoundOtp).not.toHaveBeenCalled();
    });

    it('is a 409 once a result is recorded', async () => {
      interview.resultRecordedAt = now;
      await expect(service.sendOtp('iv-1', agent, selected)).rejects.toMatchObject({ status: 409 });
    });
  });

  describe('mode A: the owner reads the code out', () => {
    it('records through applyOwnerResult as agent_otp and answers with no fee, GST or amount', async () => {
      const res = await service.record('iv-1', agent, { ...selected, otpRequestId: 'otp-1', code: '123456' });
      expect(otp.verifyOtp).toHaveBeenCalledWith('otp-1', '123456', 'agent-1');
      expect(otp.consumeVerified).toHaveBeenCalledWith('otp-1', expect.any(String), interviewStaffResultOtpPurpose('iv-1', resultDetailsHash(selected)));
      expect(interviews.applyOwnerResult).toHaveBeenCalledWith(
        'iv-1',
        { result: 'selected', resultReason: undefined, selectedSalaryPaise: 1800000, selectedJoiningDate: '2026-12-15T00:00:00.000Z', ownerToldMinimumWage: false },
        expect.objectContaining({ otpRequestId: 'otp-1', recordedByStaffId: 'agent-1', source: 'agent_otp', callRecordId: null }),
        interview,
      );
      expect(res).toEqual({ interviewId: 'iv-1', decision: 'selected', source: 'agent_otp', placementCode: 'PL-00001', paymentLinkSent: true });
      expect(JSON.stringify(res)).not.toMatch(/fee|gst|amount|paise|270000|₹|rupee/i);
    });

    it('refuses a wrong code and records nothing', async () => {
      otp.verifyOtp.mockResolvedValue(false);
      await expect(service.record('iv-1', agent, { ...selected, otpRequestId: 'otp-1', code: '000000' })).rejects.toBeInstanceOf(BadRequestException);
      expect(interviews.applyOwnerResult).not.toHaveBeenCalled();
    });

    it('a code for another interview or phone is refused (consumeVerified false)', async () => {
      otp.consumeVerified.mockResolvedValue(false);
      await expect(service.record('iv-1', agent, { decision: 'not_selected', reason: 'skills', otpRequestId: 'otp-1', code: '123456' })).rejects.toBeInstanceOf(BadRequestException);
      expect(interviews.applyOwnerResult).not.toHaveBeenCalled();
    });

    it('the code is bound to the details the owner saw: changing salary, date, reason or decision afterwards breaks it', async () => {
      await service.sendOtp('iv-1', agent, selected);
      const sentPurpose = otp.sendBoundOtp.mock.calls[0][1] as string;
      otp.consumeVerified.mockImplementation(async (_id: string, _phone: string, purpose: string) => purpose === sentPurpose);
      const code = { otpRequestId: 'otp-1', code: '123456' };
      await expect(service.record('iv-1', agent, { ...selected, salaryPaise: 2500000, ...code })).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.record('iv-1', agent, { ...selected, joiningDate: '2026-12-20', ...code })).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.record('iv-1', agent, { decision: 'not_selected', reason: 'skills', ...code })).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.record('iv-1', agent, { decision: 'candidate_no_show', ...code })).rejects.toBeInstanceOf(BadRequestException);
      expect(interviews.applyOwnerResult).not.toHaveBeenCalled();
      // The same details still work.
      await expect(service.record('iv-1', agent, { ...selected, ...code })).resolves.toMatchObject({ source: 'agent_otp' });
    });

    it('the hash differs for each detail and ignores the note and channel', () => {
      const base = resultDetailsHash(selected);
      expect(resultDetailsHash({ ...selected, salaryPaise: 1800001 })).not.toBe(base);
      expect(resultDetailsHash({ ...selected, joiningDate: '2026-12-16' })).not.toBe(base);
      expect(resultDetailsHash({ ...selected, note: 'anything', channel: 'sms' })).toBe(base);
      expect(resultDetailsHash({ decision: 'not_selected', reason: 'skills' })).not.toBe(resultDetailsHash({ decision: 'not_selected', reason: 'other' }));
    });

    it('validates the answer: salary, joining date not in the past, reason from the list', async () => {
      await expect(service.record('iv-1', agent, { decision: 'selected', salaryPaise: 0, joiningDate: '2026-12-15', note: 'x'.repeat(10) })).rejects.toThrow('salary');
      await expect(service.record('iv-1', agent, { decision: 'selected', salaryPaise: 1800000, joiningDate: '2026-12-11' })).rejects.toThrow('past');
      await expect(service.record('iv-1', agent, { decision: 'not_selected', reason: 'because' })).rejects.toThrow('reason');
      await expect(service.record('iv-1', agent, { decision: 'maybe' })).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('mode B: no code, on the agent\'s own answered call', () => {
    const modeB = { ...selected, note: 'Owner confirmed on the call at 3 pm' };

    it('records as agent_call with the call id and the note', async () => {
      const res = await service.record('iv-1', agent, modeB);
      expect(prisma.callRecord.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ staffId: 'agent-1', subjectType: 'business', subjectId: 'bz-1', answered: true, startedAt: { gte: slotEndsAt } }),
      }));
      expect(interviews.applyOwnerResult).toHaveBeenCalledWith(
        'iv-1', expect.any(Object),
        expect.objectContaining({ otpRequestId: null, source: 'agent_call', callRecordId: 'call-own', note: 'Owner confirmed on the call at 3 pm' }),
        interview,
      );
      expect(res.source).toBe('agent_call');
    });

    it('is refused without the agent\'s own answered call to that business (403)', async () => {
      prisma.callRecord.findFirst.mockResolvedValue(null);
      await expect(service.record('iv-1', agent, modeB)).rejects.toBeInstanceOf(ForbiddenException);
      expect(interviews.applyOwnerResult).not.toHaveBeenCalled();
    });

    it('is refused on another agent\'s call, a call to another business, an unanswered call or one before the slot ended', async () => {
      // staff result: another agent's call is refused (403)
      prisma.callRecord.findUnique.mockResolvedValueOnce({ ...ownCall, id: 'call-x', staffId: 'agent-2' });
      await expect(service.record('iv-1', agent, { ...modeB, callRecordId: 'call-x' })).rejects.toBeInstanceOf(ForbiddenException);
      prisma.callRecord.findUnique.mockResolvedValueOnce({ ...ownCall, subjectId: 'bz-2' });
      await expect(service.record('iv-1', agent, { ...modeB, callRecordId: 'call-own' })).rejects.toBeInstanceOf(ForbiddenException);
      prisma.callRecord.findUnique.mockResolvedValueOnce({ ...ownCall, answered: false });
      await expect(service.record('iv-1', agent, { ...modeB, callRecordId: 'call-own' })).rejects.toBeInstanceOf(ForbiddenException);
      prisma.callRecord.findUnique.mockResolvedValueOnce({ ...ownCall, startedAt: new Date('2026-12-12T05:00:00.000Z') });
      await expect(service.record('iv-1', agent, { ...modeB, callRecordId: 'call-own' })).rejects.toBeInstanceOf(ForbiddenException);
      expect(interviews.applyOwnerResult).not.toHaveBeenCalled();
    });

    it('needs a note, and the slot must be over', async () => {
      await expect(service.record('iv-1', agent, selected)).rejects.toThrow('note is required');
      await expect(service.record('iv-1', agent, { ...selected, note: 'ok' })).rejects.toThrow('note is required');
      interview.slotEndsAt = new Date('2026-12-12T11:00:00.000Z');
      await expect(service.record('iv-1', agent, modeB)).rejects.toThrow('interview time is over');
    });

    it('no-show: refused when a field agent marked him arrived, or he said "offered yes"; allowed otherwise', async () => {
      const noShow = { decision: 'candidate_no_show', note: 'Owner says he never came' };
      interview.candidateArrivedAt = new Date('2026-12-12T05:40:00.000Z');
      await expect(service.record('iv-1', agent, noShow)).rejects.toMatchObject({ status: 409, response: expect.objectContaining({ code: 'CANDIDATE_ARRIVED' }) });
      interview.candidateArrivedAt = null;
      interview.candidateCheckAnswer = 'offered_yes';
      await expect(service.record('iv-1', agent, noShow)).rejects.toMatchObject({ status: 409, response: expect.objectContaining({ code: 'CANDIDATE_SAID_OFFERED' }) });
      expect(interviews.applyOwnerResult).not.toHaveBeenCalled();
      interview.candidateCheckAnswer = 'offered_no';
      interviews.applyOwnerResult.mockResolvedValue({ id: 'iv-1', status: 'no_show', result: 'candidate_no_show', placement: null });
      const res = await service.record('iv-1', agent, noShow);
      expect(res).toEqual({ interviewId: 'iv-1', decision: 'candidate_no_show', source: 'agent_call', placementCode: null, paymentLinkSent: false });
      expect(interviews.applyOwnerResult).toHaveBeenCalledTimes(1);
    });

    it('the no-show guard is also enforced by the write itself: a candidate who says "offered yes" after we read the interview is a 409', async () => {
      // load() saw no_answer; by the time of the write the candidate answered, so the conditional update matched nothing.
      interviews.applyOwnerResult.mockRejectedValue(new BadRequestException('This interview is no longer awaiting an owner result'));
      prisma.interview.findUnique.mockResolvedValueOnce(interview).mockResolvedValueOnce({ resultRecordedAt: null, candidateArrivedAt: null, candidateCheckAnswer: 'offered_yes' });
      await expect(service.record('iv-1', agent, { decision: 'candidate_no_show', note: 'Owner says he never came' }))
        .rejects.toMatchObject({ status: 409, response: expect.objectContaining({ code: 'CANDIDATE_SAID_OFFERED' }) });
      expect(interviews.applyOwnerResult).toHaveBeenCalledWith('iv-1', expect.any(Object), expect.objectContaining({ guardNoShowAgainstCandidate: true }), interview);
    });

    it('asks the write to guard a no-show only in mode B', async () => {
      interviews.applyOwnerResult.mockResolvedValue({ id: 'iv-1', status: 'no_show', result: 'candidate_no_show', placement: null });
      await service.record('iv-1', agent, { decision: 'candidate_no_show', otpRequestId: 'otp-1', code: '123456' });
      expect(interviews.applyOwnerResult.mock.calls[0][2]).toMatchObject({ source: 'agent_otp', guardNoShowAgainstCandidate: false });
    });

    it('with the owner\'s code a no-show is not blocked by the arrival mark (the owner\'s word is the proof)', async () => {
      interview.candidateArrivedAt = new Date('2026-12-12T05:40:00.000Z');
      interviews.applyOwnerResult.mockResolvedValue({ id: 'iv-1', status: 'no_show', result: 'candidate_no_show', placement: null });
      await expect(service.record('iv-1', agent, { decision: 'candidate_no_show', otpRequestId: 'otp-1', code: '123456' })).resolves.toMatchObject({ source: 'agent_otp' });
    });
  });

  describe('a second record', () => {
    it('is 409 when the result is already recorded', async () => {
      interview.resultRecordedAt = now;
      await expect(service.record('iv-1', agent, { ...selected, note: 'Owner confirmed on the call' })).rejects.toMatchObject({ status: 409 });
      expect(interviews.applyOwnerResult).not.toHaveBeenCalled();
    });

    it('is 409 for the loser of two records at once', async () => {
      interviews.applyOwnerResult.mockImplementation(async () => {
        interview.resultRecordedAt = now;
        throw new BadRequestException('This interview is no longer awaiting an owner result');
      });
      prisma.interview.findUnique.mockResolvedValueOnce(interview).mockResolvedValueOnce({ resultRecordedAt: now });
      const error = await service.record('iv-1', agent, { ...selected, note: 'Owner confirmed on the call' }).catch((e: HttpException) => e);
      expect((error as HttpException).getStatus()).toBe(409);
    });
  });
  describe('21 Dec 2026: a selected salary below the legal minimum needs the owner-told tick', () => {
    const tickError = new BadRequestException({ code: 'MINIMUM_WAGE_TICK_REQUIRED', message: 'This salary is below the legal minimum wage' });

    it('no code is sent and no code is used up while the tick is missing', async () => {
      interviews.assertSelectedSalaryAllowed.mockRejectedValue(tickError);
      await expect(service.sendOtp('iv-1', agent, selected)).rejects.toThrow('legal minimum');
      expect(otp.sendBoundOtp).not.toHaveBeenCalled();
      await expect(service.record('iv-1', agent, { ...selected, otpRequestId: 'otp-1', code: '123456' })).rejects.toThrow('legal minimum');
      expect(otp.verifyOtp).not.toHaveBeenCalled();
      expect(interviews.applyOwnerResult).not.toHaveBeenCalled();
    });

    it('the tick goes with the check and into the record', async () => {
      await service.record('iv-1', agent, { ...selected, ownerToldMinimumWage: true, otpRequestId: 'otp-1', code: '123456' });
      expect(interviews.assertSelectedSalaryAllowed).toHaveBeenCalledWith(interview, { result: 'selected', selectedSalaryPaise: 1800000, ownerToldMinimumWage: true });
      expect(interviews.applyOwnerResult).toHaveBeenCalledWith('iv-1', expect.objectContaining({ ownerToldMinimumWage: true }), expect.anything(), interview);
    });
  });
});
