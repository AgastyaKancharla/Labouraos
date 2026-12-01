import { BadRequestException } from '@nestjs/common';
import { InterviewService } from './interview.service';

/**
 * 1 Dec: a walk-in vacancy with no slot (added in Laboura Field) — the call agent picks a day and the
 * slot is that day at the usual walk-in hours from Settings, made once per day.
 */
describe('InterviewService.walkInSlotFor (walk-in day for a vacancy with no slot)', () => {
  const now = new Date('2026-12-01T06:00:00.000Z'); // Tue 1 Dec, 11:30 AM IST
  let prisma: {
    staff: { findUnique: jest.Mock };
    vacancy: { findFirst: jest.Mock };
    vacancyInterviewSlot: { findFirst: jest.Mock; create: jest.Mock };
    $executeRaw: jest.Mock;
    $transaction: jest.Mock;
  };
  let service: InterviewService;

  beforeEach(() => {
    prisma = {
      staff: { findUnique: jest.fn() },
      vacancy: { findFirst: jest.fn().mockResolvedValue({ id: 'vac-1', interviewType: 'walk_in' }) },
      vacancyInterviewSlot: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'slot-new', ...data })),
      },
      $executeRaw: jest.fn().mockResolvedValue(1),
      $transaction: jest.fn().mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma)),
    };
    const pricing = { current: jest.fn().mockResolvedValue({ walkInStart: '10:30', walkInEnd: '18:00' }) };
    const args: unknown[] = new Array(16).fill(undefined);
    args[0] = prisma;
    args[3] = pricing;
    args[4] = { now: () => now };
    service = new (InterviewService as unknown as new (...a: unknown[]) => InterviewService)(...args);
  });

  it('makes the slot for the picked day at the walk-in hours (IST)', async () => {
    await expect(service.walkInSlotFor('vac-1', '2026-12-02')).resolves.toBe('slot-new');
    expect(prisma.vacancyInterviewSlot.create).toHaveBeenCalledWith({
      data: {
        vacancyId: 'vac-1',
        startsAt: new Date('2026-12-02T05:00:00.000Z'),
        endsAt: new Date('2026-12-02T12:30:00.000Z'),
        capacity: null,
      },
    });
    // The get-or-create runs under a lock for this vacancy and day (two bookings at once make one slot).
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('a field agent booking a business outside his account is refused before any slot is made', async () => {
    prisma.staff.findUnique.mockResolvedValue({ id: 'field-2', role: 'field_agent' });
    prisma.vacancy.findFirst.mockResolvedValue({
      id: 'vac-1', status: 'open', interviewType: 'walk_in',
      business: { verificationStatus: 'verified', accountAgentId: 'field-1', runsFromHome: false },
    });
    await expect(service.book({ vacancyId: 'vac-1', jobSeekerId: 'js-1', walkInDate: '2026-12-02' }, 'field-2'))
      .rejects.toThrow('Field agents may only book interviews for their account businesses');
    expect(prisma.vacancyInterviewSlot.create).not.toHaveBeenCalled();
  });

  it('reuses the slot already made for that day', async () => {
    prisma.vacancyInterviewSlot.findFirst.mockResolvedValue({ id: 'slot-old' });
    await expect(service.walkInSlotFor('vac-1', '2026-12-02')).resolves.toBe('slot-old');
    expect(prisma.vacancyInterviewSlot.create).not.toHaveBeenCalled();
  });

  it("refuses today once the walk-in has started, a day too far ahead, a bad date and a job with set slots", async () => {
    await expect(service.walkInSlotFor('vac-1', '2026-12-01')).rejects.toThrow('Pick a walk-in day in the future');
    await expect(service.walkInSlotFor('vac-1', '2026-12-20')).rejects.toThrow('Pick a walk-in day within 14 days');
    await expect(service.walkInSlotFor('vac-1', '2 Dec')).rejects.toBeInstanceOf(BadRequestException);
    prisma.vacancy.findFirst.mockResolvedValue({ id: 'vac-1', interviewType: 'scheduled' });
    await expect(service.walkInSlotFor('vac-1', '2026-12-02')).rejects.toThrow('Pick one of the interview slots for this job');
    expect(prisma.vacancyInterviewSlot.create).not.toHaveBeenCalled();
  });
});
