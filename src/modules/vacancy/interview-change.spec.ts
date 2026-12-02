import { ForbiddenException } from '@nestjs/common';
import { InterviewService } from './interview.service';

// The real Prisma.sql when the client is generated (CI); a stand-in where it is not.
jest.mock('@prisma/client', () => {
  const actual = jest.requireActual('@prisma/client');
  const sql = actual.Prisma?.sql ?? ((strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }));
  return { ...actual, Prisma: { ...actual.Prisma, sql } };
});

/** 3 Dec 2026 (deep check item 18): an agent cancels or moves an interview; both sides are told. */
describe('InterviewService: cancel and move by staff', () => {
  const now = new Date('2026-12-03T06:00:00Z');
  const interview = {
    id: 'iv1', code: 'INT-00001', status: 'confirmed', vacancyId: 'v1', businessId: 'b1', jobSeekerId: 'js1',
    vacancyInterviewSlotId: 's1', slotStartsAt: new Date('2026-12-04T04:30:00Z'), businessDetailsSentAt: new Date('2026-12-03T05:00:00Z'),
    proposedByStaffId: 'agent-a',
    business: { name: 'Sri Sai Bakery', city: 'Bengaluru', accountAgentId: 'agent-a', leadCreatedByStaffId: null },
    jobSeeker: { name: 'Ravi Kumar' },
  };
  let messaging: { sendPreferWhatsApp: jest.Mock };
  let audit: { log: jest.Mock };
  let service: InterviewService;
  const staff: Record<string, { id: string; role: string }> = {
    'agent-a': { id: 'agent-a', role: 'call_agent' },
    'agent-b': { id: 'agent-b', role: 'call_agent' },
    lead: { id: 'lead', role: 'team_lead' },
  };

  const makePrisma = () => {
    const tx = {
      interview: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), count: jest.fn().mockResolvedValue(0) },
      statusHistory: { create: jest.fn() },
      statusChange: { create: jest.fn() },
      $queryRaw: jest.fn(),
      vacancyInterviewSlot: { findUnique: jest.fn().mockResolvedValue({ id: 's2', vacancyId: 'v1', startsAt: new Date('2026-12-05T05:30:00Z'), endsAt: new Date('2026-12-05T06:30:00Z'), capacity: 2 }) },
    };
    return {
      interview: { findFirst: jest.fn().mockResolvedValue(interview) },
      staff: { findUnique: jest.fn(({ where }: { where: { id: string } }) => Promise.resolve(staff[where.id] ?? null)) },
      vacancy: { findUnique: jest.fn().mockResolvedValue({ branchId: null }) },
      businessBranch: { findUnique: jest.fn() },
      $transaction: jest.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
      tx,
    };
  };
  let prisma: ReturnType<typeof makePrisma>;

  beforeEach(() => {
    prisma = makePrisma();
    messaging = { sendPreferWhatsApp: jest.fn().mockResolvedValue({ status: 'sent' }) };
    audit = { log: jest.fn() };
    service = new InterviewService(
      prisma as never, {} as never, audit as never,
      { current: jest.fn().mockResolvedValue({ interviewResultDeadline: '20:00' }) } as never,
      { now: () => now } as never, {} as never, messaging as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never,
    );
  });

  it("another agent cannot cancel someone else's interview (403)", async () => {
    await expect(service.cancelByStaff('iv1', 'agent-b', { reason: 'owner closed today' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
  });

  it("another agent cannot move someone else's interview (403)", async () => {
    await expect(service.rescheduleByStaff('iv1', 'agent-b', { slotId: 's2', reason: 'owner asked' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('the booking agent cancels with a reason: job seeker and owner are told, no hit', async () => {
    const out = await service.cancelByStaff('iv1', 'agent-a', { reason: 'owner closed the shop today' });
    expect(out).toMatchObject({ status: 'cancelled', told: { jobSeeker: true, owner: true } });
    expect(messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({ template: 'interview_cancelled_by_laboura', subjectId: 'js1', variables: expect.objectContaining({ businessName: 'Sri Sai Bakery' }) }));
    expect(messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({ template: 'interview_cancelled_owner', subjectId: 'b1', variables: expect.objectContaining({ candidateFirstName: 'Ravi' }) }));
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'interview.cancelled_by_staff', reason: 'owner closed the shop today' }));
  });

  it('a reason is required', async () => {
    await expect(service.cancelByStaff('iv1', 'agent-a', {})).rejects.toThrow(/reason/);
  });

  it('a Team Lead moves it to another slot of the same vacancy; both hear the new time', async () => {
    const out = await service.rescheduleByStaff('iv1', 'lead', { slotId: 's2', reason: 'owner asked for Saturday' });
    expect(out.slotStartsAt.toISOString()).toBe('2026-12-05T05:30:00.000Z');
    expect(prisma.tx.interview.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ vacancyInterviewSlotId: 's2' }) }));
    expect(messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({ template: 'interview_rescheduled' }));
    expect(messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({ template: 'interview_rescheduled_owner' }));
  });

  it('a full slot is refused', async () => {
    prisma.tx.interview.count.mockResolvedValue(2);
    await expect(service.rescheduleByStaff('iv1', 'lead', { slotId: 's2', reason: 'owner asked' })).rejects.toThrow(/no remaining capacity/);
  });

  it('before the owner had the details, only the job seeker is told, without the business name', async () => {
    prisma.interview.findFirst.mockResolvedValue({ ...interview, status: 'offered', businessDetailsSentAt: null });
    await service.cancelByStaff('iv1', 'agent-a', { reason: 'vacancy filled' });
    expect(messaging.sendPreferWhatsApp).toHaveBeenCalledTimes(1);
    expect(messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({ variables: expect.objectContaining({ businessName: 'the business' }) }));
  });
});
