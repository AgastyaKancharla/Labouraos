import { HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { agentForBusiness, agentForJobSeeker } from '../vacancy/interview-change';
import { openTimeChangeTask, TIME_CHANGE_NOTE_MAX } from '../vacancy/interview-change-task';

/** Whether a customer may ask to change this interview's time: an upcoming offered or booked interview. */
export function customerMayAskTimeChange(
  interview: { status: string; slotStartsAt: Date; resultRecordedAt: Date | null; needsNewTimeAt?: Date | null },
  now: Date,
): boolean {
  if (interview.status !== 'offered' && interview.status !== 'confirmed') return false;
  if (interview.resultRecordedAt) return false;
  return Boolean(interview.needsNewTimeAt) || interview.slotStartsAt.getTime() > now.getTime();
}

/**
 * "Ask to change the time" in the Laboura app (4 Dec 2026): the job seeker on his upcoming
 * interview, the business (owner or branch manager) on one of its own. Nothing changes on the
 * interview: a follow-up task with the request text goes to the job seeker's agent (assigned,
 * else who registered him) or the business's account agent, who then uses "Change time".
 * Works only on the caller's own interview (docs/customer-app-api.md §20).
 */
@Injectable()
export class CustomerInterviewChangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ids: IdService,
    private readonly audit: AuditService,
    private readonly clock: CustomerAuthClock,
    private readonly scope: CustomerScopeService,
  ) {}

  async requestTimeChange(accountId: string, profileId: string, interviewId: string, body: Record<string, unknown>) {
    const account = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { status: true } });
    if (account.status === 'deletion_requested') {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.DELETION_PENDING, 'This account is being deleted. Cancel the deletion first.');
    }
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (text.length > TIME_CHANGE_NOTE_MAX) {
      throw new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, `Keep it under ${TIME_CHANGE_NOTE_MAX} characters`, { field: 'text' });
    }
    const profile = await this.scope.profile(accountId, profileId);
    if (profile.kind === 'referral') throw new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.PROFILE_KIND_MISMATCH, 'This is for a job seeker or business profile');
    const own = profile.kind === 'job_seeker'
      ? { jobSeekerId: profile.jobSeekerId! }
      : { businessId: profile.businessId!, ...(profile.branchId ? { vacancy: { branchId: profile.branchId } } : {}) };
    const interview = typeof interviewId === 'string' && interviewId
      ? await this.prisma.interview.findFirst({
          where: { id: interviewId, ...own },
          select: {
            id: true, code: true, status: true, slotStartsAt: true, resultRecordedAt: true, needsNewTimeAt: true, proposedByStaffId: true,
            jobSeekerId: true, businessId: true,
            jobSeeker: { select: { assignedStaffId: true, registeredByStaffId: true } },
            business: { select: { accountAgentId: true, leadCreatedByStaffId: true, city: true } },
          },
        })
      : null;
    if (!interview) throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'That interview is not one of yours');
    const now = this.clock.now();
    if (!customerMayAskTimeChange(interview, now)) {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'This interview can no longer be changed');
    }
    const fromJobSeeker = profile.kind === 'job_seeker';
    const task = await openTimeChangeTask(this.prisma, this.ids, {
      interviewId: interview.id,
      subjectType: fromJobSeeker ? 'job_seeker' : 'business',
      subjectId: fromJobSeeker ? interview.jobSeekerId : interview.businessId,
      assignedStaffId: fromJobSeeker
        ? agentForJobSeeker(interview.jobSeeker, interview.proposedByStaffId)
        : agentForBusiness(interview.business, interview.proposedByStaffId),
      note: text || (fromJobSeeker ? 'The job seeker asked in the app to change the interview time.' : 'The business asked in the app to change the interview time.'),
      now,
    });
    if (task.created) {
      // The person's own words stay on the task, never in the audit log.
      await this.audit.log({
        actorId: `customer:${accountId}`,
        action: 'interview.time_change_requested',
        entityType: 'Interview',
        entityCode: interview.code,
        city: interview.business.city,
        after: { followUpTaskCode: task.code, from: fromJobSeeker ? 'job_seeker' : 'business' },
        changedFields: ['followUpTask'],
      });
    }
    return { interviewId: interview.id, requested: true, alreadyAsked: !task.created };
  }
}
