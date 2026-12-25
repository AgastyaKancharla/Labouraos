import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';

type Client = PrismaService | Prisma.TransactionClient;

/** The follow-up task made when a job seeker and a business both said Interested in the Laboura app. */
export const MUTUAL_INTEREST_TASK_KIND = 'mutual_interest';

/**
 * Opens the "Both said Interested" follow-up task for an agent (the existing follow-up mechanism: My follow-ups, the call
 * agent's work list and Laboura Field's Today). Staff call both and book the interview exactly as today; the app books
 * nothing. One task per job seeker and vacancy, ever: the caller holds the pair's MatchInterest row locked, and a task that
 * already exists (whatever its status) is returned instead of a second one.
 */
export async function openMutualInterestTask(
  prisma: Client,
  ids: IdService,
  input: { vacancyId: string; vacancyCode: string; trade: string; jobSeekerId: string; assignedStaffId: string | null; now: Date },
): Promise<{ id: string; code: string; created: boolean }> {
  const existing = await prisma.followUpTask.findFirst({
    where: { kind: MUTUAL_INTEREST_TASK_KIND, relatedType: 'vacancy', relatedId: input.vacancyId, subjectType: 'job_seeker', subjectId: input.jobSeekerId },
    select: { id: true, code: true },
  });
  if (existing) return { ...existing, created: false };
  const code = await ids.generateCode('follow_up_task');
  const task = await prisma.followUpTask.create({
    data: {
      code,
      kind: MUTUAL_INTEREST_TASK_KIND,
      subjectType: 'job_seeker',
      subjectId: input.jobSeekerId,
      relatedType: 'vacancy',
      relatedId: input.vacancyId,
      dueAt: input.now,
      assignedStaffId: input.assignedStaffId,
      // Codes and the trade only: no name and no phone number.
      notes: `Both said Interested in the app: ${input.vacancyCode}, ${input.trade}. Call both and fix the interview.`,
    },
    select: { id: true, code: true },
  });
  return { ...task, created: true };
}

/**
 * The agent answered the task: "interview_booked" marks the pair booked, "not_going_ahead" closes it (the app stops showing
 * the two to each other for this vacancy; staff matching is not touched). The one place a pair gets those statuses.
 */
export async function settleMutualInterest(prisma: Client, taskId: string, answer: string): Promise<void> {
  if (answer !== 'interview_booked' && answer !== 'not_going_ahead') return;
  await prisma.matchInterest.updateMany({
    where: { followUpTaskId: taskId, status: 'both_yes' },
    data: { status: answer === 'interview_booked' ? 'booked' : 'closed' },
  });
}
