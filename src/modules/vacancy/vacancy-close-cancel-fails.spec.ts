import { Logger } from '@nestjs/common';
import { InterviewChangeService } from './interview-change.service';
import { VacancyController } from './vacancy.controller';

/** A close that is already saved never answers with an error because an interview cancel failed. */
describe('Closing a vacancy when an interview cancel fails', () => {
  const req = { user: { sub: 'staff-1', role: 'call_agent' } } as never;
  const vacancyService = { close: jest.fn().mockResolvedValue({ id: 'vac-1', status: 'closed' }) };

  function setup(statusAfterFailure: string) {
    const prisma = {
      interview: {
        findMany: jest.fn().mockResolvedValue([{ id: 'a' }, { id: 'b' }, { id: 'c' }]),
        findFirst: jest.fn(async ({ where }: { where: { id: string } }) => ({
          id: where.id, status: 'offered', resultRecordedAt: null,
          slotStartsAt: new Date('2030-01-01T05:00:00Z'), slotEndsAt: new Date('2030-01-01T06:00:00Z'),
        })),
        findUnique: jest.fn().mockResolvedValue({ status: statusAfterFailure }),
      },
    };
    const clock = { now: () => new Date('2026-12-28T05:00:00Z') };
    const changes = new InterviewChangeService(
      prisma as never, {} as never, {} as never, {} as never, clock as never, {} as never, {} as never, {} as never,
    );
    const cancel = jest.spyOn(changes as never as { cancelLoaded: (i: { id: string }) => Promise<unknown> }, 'cancelLoaded')
      .mockImplementation(async (i) => {
        if (i.id === 'b') throw new Error('database went away');
        return {};
      });
    const controller = new VacancyController(vacancyService as never, {} as never, {} as never, {} as never, {} as never, changes);
    return { controller, cancel, prisma };
  }

  beforeEach(() => jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('answers OK, cancels the others and counts only what was cancelled', async () => {
    const { controller, cancel } = setup('offered');
    await expect(controller.close('vac-1', { reason: 'Filled' }, req)).resolves.toEqual({ id: 'vac-1', status: 'closed', interviewsCancelled: 2 });
    expect(cancel).toHaveBeenCalledTimes(3);
    expect(Logger.prototype.error).toHaveBeenCalledTimes(1);
  });

  it('counts the interview when the failure came after its cancel was saved', async () => {
    const { controller } = setup('cancelled');
    await expect(controller.close('vac-1', { reason: 'Filled' }, req)).resolves.toMatchObject({ interviewsCancelled: 3 });
  });

  it('answers OK when the interviews cannot even be listed', async () => {
    const { controller, prisma } = setup('offered');
    prisma.interview.findMany.mockRejectedValue(new Error('database went away'));
    await expect(controller.close('vac-1', { reason: 'Filled' }, req)).resolves.toMatchObject({ status: 'closed', interviewsCancelled: 0 });
  });
});
