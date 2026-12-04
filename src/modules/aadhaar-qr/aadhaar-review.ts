import type { PrismaService } from '../../common/prisma/prisma.service';
import { isAadhaarNameReview } from './team-lead-review';
import { Comparison, compareDetails, staffWording, StaffPartlyVerified } from './partly-verified';

type ReviewPrisma = Pick<PrismaService, 'identityVerification' | 'idCheckDetail'>;

/** A genuine Aadhaar of this job seeker whose name differs, waiting for the Team Lead, with what was read from it. */
export interface AadhaarReview {
  verificationId: string;
  createdAt: Date;
  phoneLinked: string | null;
  anotherIdRequestedAt: Date | null;
  aadhaar: { name: string; dateOfBirth: string | null; gender: string | null; area: string | null; pincode: string | null };
}

/** The latest ID check when it is an Aadhaar waiting for the Team Lead's name decision; else null. */
export async function aadhaarReviewOf(prisma: ReviewPrisma, jobSeekerId: string): Promise<AadhaarReview | null> {
  const latest = await prisma.identityVerification.findFirst({
    where: { jobSeekerId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, status: true, vendor: true, phoneLinked: true, createdAt: true, anotherIdRequestedAt: true },
  });
  if (!isAadhaarNameReview(latest)) return null;
  const detail = await prisma.idCheckDetail.findUnique({
    where: { verificationId: latest!.id },
    select: { nameOnId: true, dateOfBirth: true, gender: true, area: true, pincode: true },
  });
  if (!detail?.nameOnId) return null;
  return {
    verificationId: latest!.id,
    createdAt: latest!.createdAt,
    phoneLinked: latest!.phoneLinked ?? null,
    anotherIdRequestedAt: latest!.anotherIdRequestedAt ?? null,
    aadhaar: { name: detail.nameOnId, dateOfBirth: detail.dateOfBirth, gender: detail.gender, area: detail.area, pincode: detail.pincode },
  };
}

/**
 * §3 of the design, for staff who may already see this person (call agent, field agent, Team Lead,
 * Manager, CEO — every caller sits behind the job seeker's read scope): the status, the reason with
 * both names, the hint and what to tell him. Null unless an Aadhaar waits for the name decision.
 */
export async function staffPartlyVerifiedOf(
  prisma: ReviewPrisma,
  seeker: { id: string; name: string },
): Promise<(StaffPartlyVerified & { anotherIdRequested: boolean }) | null> {
  const review = await aadhaarReviewOf(prisma, seeker.id);
  if (!review) return null;
  return { ...staffWording(seeker.name, review.aadhaar.name), anotherIdRequested: Boolean(review.anotherIdRequestedAt) };
}

/** §4: the registered details next to the Aadhaar's (only for those who decide it — the callers check that). */
export function comparisonOf(
  review: AadhaarReview,
  seeker: { name: string; dateOfBirth: Date | null; gender: string | null; locality: string | null; pincode: string | null; phone: string },
): Comparison {
  return compareDetails({
    registered: {
      name: seeker.name,
      dateOfBirth: seeker.dateOfBirth,
      gender: seeker.gender,
      area: seeker.locality,
      pincode: seeker.pincode,
      phoneLast4: seeker.phone ? seeker.phone.replace(/\D/g, '').slice(-4) : null,
    },
    aadhaar: { ...review.aadhaar, phoneLinked: review.phoneLinked },
  });
}
