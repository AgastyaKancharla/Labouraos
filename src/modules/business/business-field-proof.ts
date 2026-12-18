import { Prisma } from '@prisma/client';

/**
 * Field onboarding needs no extra owner photos (Master Guide rev 213, 25 Nov). When a field
 * agent onboarded the business in person, the visit itself is the proof: the live photo of the
 * shop's name board with GPS, the agent's selfie in front of the board, and the owner's OTP.
 * That visit counts as the shop photo (and its GPS for the 200 m Maps check) and in place of the
 * owner's selfie; a small business onboarded this way needs no Team Lead video call.
 *
 * A visit counts only when it was made by a staff member, has both the board photo and the
 * proof selfie, and none of the faked-GPS or geofence checks flagged it.
 */
export interface FieldVisitProof {
  visitId: string;
  latitude: number;
  longitude: number;
}

type VisitReader = {
  businessVisit: {
    findFirst(args: {
      where: Record<string, unknown>;
      orderBy: Record<string, 'asc' | 'desc'>;
      select: { id: true; latitude: true; longitude: true };
    }): Promise<{ id: string; latitude: number; longitude: number } | null>;
  };
};

export const FIELD_VISIT_PROOF_WHERE = {
  staffId: { not: null },
  boardPhotoPath: { not: null },
  selfieUrl: { not: null },
  geofenceFlag: false,
  gpsSuspect: false,
} as const;

export async function findFieldVisitProof(prisma: VisitReader, businessId: string): Promise<FieldVisitProof | null> {
  const visit = await prisma.businessVisit.findFirst({
    where: { businessId, ...FIELD_VISIT_PROOF_WHERE },
    orderBy: { visitedAt: 'desc' },
    select: { id: true, latitude: true, longitude: true },
  });
  return visit ? { visitId: visit.id, latitude: visit.latitude, longitude: visit.longitude } : null;
}

/**
 * Owner decision 18 Dec 2026 ("their field agent is doing the visit, taking the pictures; that is
 * enough"): a field agent's visit at the shop is the business's verification, with no Team Lead
 * check. It counts when the visit:
 * - was made at this business by a staff member whose role is field_agent,
 * - has the proof selfie (stored, with its hash) and a live photo (the live camera's photo of the
 *   visit, the name-board photo, or, for a visit recorded with the registration, the business's
 *   live storefront photo),
 * - was inside the geofence of the business's pin (geofenceFlag false; a business with no pin
 *   cannot be checked against it) with no faked-GPS sign,
 * - has no open "photo far from the pin" flag, and was not made by an agent whose own move of the
 *   pin is still open (gps_mismatch, pin_moved_at_visit): measured against his own pin it proves
 *   nothing (21 Nov rule, kept).
 */
export interface FieldAgentShopProof {
  visitId: string;
  staffId: string;
  visitedAt: Date;
}

type ProofReader = Pick<Prisma.TransactionClient, 'businessVisit' | 'reviewFlag'>;

export async function findFieldAgentShopProof(
  db: ProofReader,
  business: { id: string; latitude: number | null; longitude: number | null; storefrontPhotoPath: string | null; storefrontPhotoLive: boolean | null },
): Promise<FieldAgentShopProof | null> {
  if (business.latitude === null || business.longitude === null) return null;
  const livePhoto: Prisma.BusinessVisitWhereInput[] = [{ photoLive: true }, { boardPhotoPath: { not: null } }];
  if (business.storefrontPhotoPath && business.storefrontPhotoLive) livePhoto.push({ photoLive: null });
  const visits = await db.businessVisit.findMany({
    where: {
      businessId: business.id,
      staff: { role: 'field_agent' },
      selfieUrl: { not: null },
      selfieHash: { not: null },
      geofenceFlag: false,
      gpsSuspect: false,
      OR: livePhoto,
    },
    orderBy: { visitedAt: 'desc' },
    take: 20,
    select: { id: true, staffId: true, visitedAt: true },
  });
  if (!visits.length) return null;
  const [farFlags, pinMoves] = await Promise.all([
    db.reviewFlag.findMany({
      where: { kind: 'visit_far_from_pin', subjectType: 'business_visit', subjectId: { in: visits.map((v) => v.id) }, status: 'open' },
      select: { subjectId: true },
    }),
    db.reviewFlag.findMany({
      where: { kind: 'gps_mismatch', subjectType: 'business', subjectId: business.id, status: 'open' },
      select: { raisedForStaffId: true, details: true },
    }),
  ]);
  const far = new Set(farFlags.map((f) => f.subjectId));
  const movedPin = new Set(
    pinMoves
      .filter((f) => (f.details as { reason?: string } | null)?.reason === 'pin_moved_at_visit')
      .map((f) => f.raisedForStaffId),
  );
  const visit = visits.find((v) => v.staffId && !far.has(v.id) && !movedPin.has(v.staffId));
  return visit && visit.staffId ? { visitId: visit.id, staffId: visit.staffId, visitedAt: visit.visitedAt } : null;
}
