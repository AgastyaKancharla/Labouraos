import { FollowUpService } from './follow-up.service';
import { FOLLOW_UP_KINDS } from './follow-up.constants';

/**
 * "Both said Interested" (Laboura app, switch app_jobs_and_people): staff complete the task after an answered call with
 * interview_booked or not_going_ahead, and the pair is marked. The other kinds keep their own answers.
 */
describe('Follow-up task: both said Interested', () => {
  const base = {
    id: 'task-1', code: 'FT-00001', status: 'pending', subjectType: 'job_seeker', subjectId: 'js-1', relatedType: 'vacancy', relatedId: 'vac-1',
  };
  const setup = (kind = 'mutual_interest') => {
    const prisma = {
      followUpTask: {
        findUnique: jest.fn().mockResolvedValue({ ...base, kind }),
        update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...base, kind, ...data })),
      },
      callRecord: { findUnique: jest.fn().mockResolvedValue({ id: 'call-1', answered: true, subjectType: 'job_seeker', subjectId: 'js-1', purpose: 'follow_up' }) },
      matchInterest: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const pricing = { current: jest.fn().mockResolvedValue({ noBypassMonths: 12 }) };
    const service = new FollowUpService(prisma as never, {} as never, audit as never, pricing as never, {} as never, {} as never);
    const complete = (answer: string) => service.completeTask('task-1', { callRecordId: 'call-1', answer } as never, 'ca-1', new Date('2027-01-05T06:00:00.000Z'));
    return { prisma, complete };
  };

  it('is a listed kind', () => {
    expect(FOLLOW_UP_KINDS).toContain('mutual_interest');
  });

  it.each([['interview_booked', 'booked'], ['not_going_ahead', 'closed']])('%s closes the task and marks the pair %s', async (answer, status) => {
    const { prisma, complete } = setup();
    await complete(answer);
    expect(prisma.followUpTask.update.mock.calls[0]![0].data).toMatchObject({ status: 'done', answer });
    expect(prisma.matchInterest.updateMany).toHaveBeenCalledWith({ where: { followUpTaskId: 'task-1', status: { in: ['open', 'both_yes'] } }, data: { status } });
  });

  it('any other answer is refused and nothing changes', async () => {
    const { prisma, complete } = setup();
    await expect(complete('not_working')).rejects.toThrow('interview_booked, not_going_ahead');
    expect(prisma.followUpTask.update).not.toHaveBeenCalled();
    expect(prisma.matchInterest.updateMany).not.toHaveBeenCalled();
  });

  it('its answers are not accepted on another kind, and another kind never touches a pair', async () => {
    const { prisma, complete } = setup('not_selected_day_7');
    await expect(complete('interview_booked')).rejects.toThrow('Invalid answer');
    await complete('not_working');
    expect(prisma.matchInterest.updateMany).not.toHaveBeenCalled();
  });
});
