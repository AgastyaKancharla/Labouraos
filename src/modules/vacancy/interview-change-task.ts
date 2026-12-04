import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';
import { TIME_CHANGE_TASK_KIND } from './interview-change';

type Client = PrismaService | Prisma.TransactionClient;

/** Longest request text kept on the task (the person's own words; never sent to the audit log). */
export const TIME_CHANGE_NOTE_MAX = 300;

/**
 * Opens a "change the interview time" follow-up task for an agent (the existing follow-up
 * mechanism: it shows on the call agent's My follow-ups and Laboura Field's Today). One open
 * task per interview and side: a second request adds nothing new and returns the open task.
 * Staff then use "Change time" (or "Cancel"), which closes the task.
 */
export async function openTimeChangeTask(
  prisma: Client,
  ids: IdService,
  input: {
    interviewId: string;
    subjectType: 'job_seeker' | 'business';
    subjectId: string;
    assignedStaffId: string | null;
    note: string;
    now: Date;
  },
): Promise<{ id: string; code: string; created: boolean }> {
  const existing = await prisma.followUpTask.findFirst({
    where: { kind: TIME_CHANGE_TASK_KIND, relatedType: 'interview', relatedId: input.interviewId, subjectType: input.subjectType, status: 'pending' },
    select: { id: true, code: true },
  });
  if (existing) return { ...existing, created: false };
  const code = await ids.generateCode('follow_up_task');
  const task = await prisma.followUpTask.create({
    data: {
      code,
      kind: TIME_CHANGE_TASK_KIND,
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      relatedType: 'interview',
      relatedId: input.interviewId,
      dueAt: input.now,
      assignedStaffId: input.assignedStaffId,
      notes: input.note.trim().slice(0, TIME_CHANGE_NOTE_MAX) || null,
    },
    select: { id: true, code: true },
  });
  return { ...task, created: true };
}

/** "Change time" or "Cancel" done: the open time-change tasks of that interview close themselves. */
export async function closeTimeChangeTasks(prisma: Client, interviewId: string, answer: 'rescheduled' | 'cancelled' | 'declined', now: Date) {
  return prisma.followUpTask.updateMany({
    where: { kind: TIME_CHANGE_TASK_KIND, relatedType: 'interview', relatedId: interviewId, status: 'pending' },
    data: { status: 'done', completedAt: now, answer },
  });
}
