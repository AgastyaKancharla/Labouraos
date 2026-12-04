import { CustomerInterviewChangeService, customerMayAskTimeChange } from './customer-interview-change.service';

/**
 * "Ask to change the time" in the Laboura app (4 Dec 2026): a follow-up task for the agent,
 * only on the caller's own upcoming interview; nothing changes on the interview itself.
 */
describe('Customer app: ask to change the interview time', () => {
  const now = new Date('2026-11-28T06:00:00.000Z');
  const row = {
    id: 'iv-1', code: 'INT-00001', status: 'confirmed', slotStartsAt: new Date('2026-11-29T05:30:00.000Z'), resultRecordedAt: null, needsNewTimeAt: null,
    proposedByStaffId: 'field-1', jobSeekerId: 'js-1', businessId: 'biz-1',
    jobSeeker: { assignedStaffId: null, registeredByStaffId: 'call-7' },
    business: { accountAgentId: 'field-1', leadCreatedByStaffId: null, city: 'Bengaluru' },
  };
  let prisma: Record<string, Record<string, jest.Mock>>;
  let audit: { log: jest.Mock };
  let scope: { profile: jest.Mock };
  let service: CustomerInterviewChangeService;

  beforeEach(() => {
    prisma = {
      customerAccount: { findUniqueOrThrow: jest.fn().mockResolvedValue({ status: 'active' }) },
      interview: { findFirst: jest.fn().mockResolvedValue(row), update: jest.fn(), updateMany: jest.fn() },
      followUpTask: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 't-1', code: 'FUT-00001' }) },
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    scope = { profile: jest.fn().mockResolvedValue({ id: 'p1', kind: 'job_seeker', jobSeekerId: 'js-1', businessId: null, branchId: null, referralId: null }) };
    service = new CustomerInterviewChangeService(prisma as never, { generateCode: jest.fn().mockResolvedValue('FUT-00001') } as never, audit as never, { now: () => now } as never, scope as never);
  });

  it("the job seeker's request becomes a task for his agent with his words; the interview is not touched", async () => {
    const result = await service.requestTimeChange('acc-1', 'p1', 'iv-1', { text: 'I have an exam that day' });
    expect(result).toEqual({ interviewId: 'iv-1', requested: true, alreadyAsked: false });
    expect(prisma.interview.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'iv-1', jobSeekerId: 'js-1' } }));
    expect(prisma.followUpTask.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ kind: 'interview_time_change', subjectType: 'job_seeker', subjectId: 'js-1', relatedId: 'iv-1', assignedStaffId: 'call-7', notes: 'I have an exam that day' }),
    }));
    expect(prisma.interview.update).not.toHaveBeenCalled();
    expect(prisma.interview.updateMany).not.toHaveBeenCalled();
    // His own words stay on the task, never in the audit log.
    expect(JSON.stringify(audit.log.mock.calls)).not.toContain('exam');
  });

  it("the business's request goes to its account agent; a second request adds nothing", async () => {
    scope.profile.mockResolvedValue({ id: 'p2', kind: 'business', jobSeekerId: null, businessId: 'biz-1', branchId: 'br-1', referralId: null });
    await service.requestTimeChange('acc-2', 'p2', 'iv-1', {});
    expect(prisma.interview.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'iv-1', businessId: 'biz-1', vacancy: { branchId: 'br-1' } } }));
    expect(prisma.followUpTask.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ subjectType: 'business', assignedStaffId: 'field-1' }) }));
    prisma.followUpTask.findFirst.mockResolvedValue({ id: 't-1', code: 'FUT-00001' });
    expect(await service.requestTimeChange('acc-2', 'p2', 'iv-1', {})).toEqual(expect.objectContaining({ alreadyAsked: true }));
    expect(prisma.followUpTask.create).toHaveBeenCalledTimes(1);
  });

  it("refuses someone else's interview (404), a past or finished one (409), a partner profile and a long text", async () => {
    prisma.interview.findFirst.mockResolvedValueOnce(null);
    await expect(service.requestTimeChange('acc-1', 'p1', 'iv-9', {})).rejects.toMatchObject({ status: 404 });
    prisma.interview.findFirst.mockResolvedValueOnce({ ...row, slotStartsAt: new Date('2026-11-28T05:00:00.000Z') });
    await expect(service.requestTimeChange('acc-1', 'p1', 'iv-1', {})).rejects.toMatchObject({ status: 409 });
    await expect(service.requestTimeChange('acc-1', 'p1', 'iv-1', { text: 'x'.repeat(301) })).rejects.toMatchObject({ status: 400 });
    scope.profile.mockResolvedValue({ id: 'p3', kind: 'referral', referralId: 'rf-1' });
    await expect(service.requestTimeChange('acc-3', 'p3', 'iv-1', {})).rejects.toMatchObject({ status: 400 });
    expect(prisma.followUpTask.create).not.toHaveBeenCalled();
  });

  it('only an upcoming offered or booked interview with no result', () => {
    expect(customerMayAskTimeChange(row, now)).toBe(true);
    expect(customerMayAskTimeChange({ ...row, status: 'rescheduled' }, now)).toBe(false);
    expect(customerMayAskTimeChange({ ...row, resultRecordedAt: now }, now)).toBe(false);
  });
});
