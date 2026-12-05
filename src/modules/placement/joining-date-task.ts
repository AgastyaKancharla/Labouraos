import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { JOINING_DATE_TASK_KIND } from '../follow-up/follow-up.constants';
import { joiningDateText } from './joining-text';

/**
 * Owner decision, 5 Dec 2026: the fee was paid after the joining date had passed. The approved
 * `joining_confirmed` message ("confirmed for {{joiningDate}}") is not sent with a past date.
 * Instead the agent who owns the placement (the one who created it, else the business's account
 * agent) gets a task to call the job seeker and agree the new date, and the placement history says
 * why no message went. One task per placement; a repeat payment delivery adds nothing.
 */
export async function openJoiningDateAgreeTask(
  prisma: PrismaService,
  ids: IdService,
  input: { placementId: string; jobSeekerId: string; businessId: string; createdByStaffId: string | null; joiningDate: Date; now: Date },
): Promise<{ created: boolean; assignedStaffId: string | null }> {
  const existing = await prisma.followUpTask.findFirst({
    // Any status: one task per placement, also after it was done, so a repeat delivery never adds a second.
    where: { kind: JOINING_DATE_TASK_KIND, relatedType: 'placement', relatedId: input.placementId },
    select: { assignedStaffId: true },
  });
  if (existing) return { created: false, assignedStaffId: existing.assignedStaffId };
  const business = await prisma.business.findUnique({ where: { id: input.businessId }, select: { accountAgentId: true } });
  const assignedStaffId = input.createdByStaffId ?? business?.accountAgentId ?? null;
  const code = await ids.generateCode('follow_up_task');
  await prisma.followUpTask.create({
    data: {
      code,
      kind: JOINING_DATE_TASK_KIND,
      subjectType: 'job_seeker',
      subjectId: input.jobSeekerId,
      relatedType: 'placement',
      relatedId: input.placementId,
      dueAt: input.now,
      assignedStaffId,
      status: 'pending',
    },
  });
  await recordStatusChange(prisma as never, {
    subjectType: 'placement',
    subjectId: input.placementId,
    fromStatus: 'confirmed',
    toStatus: 'confirmed',
    changedByStaffId: null,
    reason: `joining_date_passed_before_fee: fee paid after the joining date (${joiningDateText(input.joiningDate)}); joining message not sent; agent to call the job seeker and agree a new date`,
    changedAt: input.now,
  });
  return { created: true, assignedStaffId };
}
