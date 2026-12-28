import { PrismaService } from '../../common/prisma/prisma.service';
import { ProgressStep, PROGRESS_STEPS } from './matchmaking.types';

/**
 * ONE function for the seven dots (owner, 28 Dec 2026): He said yes, Owner said yes, Booked, Went, Result, Paid, Joined. The
 * desk and both profile trackers read it, so they can never show different things. `at` null = not reached.
 */
export async function matchProgress(prisma: PrismaService, vacancyId: string, jobSeekerId: string): Promise<ProgressStep[]> {
  const [interest, interview] = await Promise.all([
    prisma.matchInterest.findUnique({ where: { vacancyId_jobSeekerId: { vacancyId, jobSeekerId } } }),
    prisma.interview.findFirst({
      where: { vacancyId, jobSeekerId, status: { notIn: ['cancelled', 'rescheduled', 'declined', 'no_reply'] } },
      orderBy: { createdAt: 'desc' },
      include: { placement: { select: { paidAt: true, joinedDate: true } } },
    }),
  ]);
  const went = interview && interview.status !== 'no_show' ? interview.candidateArrivedAt ?? (interview.result ? interview.resultRecordedAt : null) : null;
  const reached: Record<(typeof PROGRESS_STEPS)[number], [Date | null, string | null]> = {
    said_yes: [interest?.seekerSaidAt ?? null, interest?.seekerSaidAt ? interest.seekerSaidBy ?? 'app' : null],
    owner_yes: [interest?.businessSaidAt ?? null, interest?.businessSaidAt ? interest.businessSaidBy ?? 'app' : null],
    booked: [interview?.proposedAt ?? null, interview?.proposedByStaffId ?? null],
    went: [went, interview?.candidateArrivedByStaffId ?? null],
    result: [interview?.result ? interview.resultRecordedAt : null, interview?.resultRecordedByStaffId ?? null],
    paid: [interview?.placement?.paidAt ?? null, null],
    joined: [interview?.placement?.joinedDate ?? null, null],
  };
  return PROGRESS_STEPS.map((key) => ({ key, at: reached[key][0], by: reached[key][1] }));
}
