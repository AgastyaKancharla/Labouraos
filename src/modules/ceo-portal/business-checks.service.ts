import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { verificationView } from '../business/business-verification-view';
import { smallBusinessMissing } from '../business/business-owner-check.service';
import { allowedShopKinds } from '../business/business-paths';
import { validProofCount } from '../business/business-proofs';
import { tradeNameKey } from '../trade/trade.service';
import { businessPin, metresFromPin, photoPinWarningMeters } from '../../common/geo/geo.util';
import { CEO_OVERRIDE_CHECKS, CEO_OVERRIDE_MIN_REASON, TL_OWN_BUSINESS_MESSAGE, businessCheckRoute, checkWaitsFor, loadCheckDirectory, teamLeadOnboardedHimself } from '../business/business-check-route';

export interface BusinessChecksScope {
  /** Businesses the viewer may see (null: every business — the CEO). */
  business: Prisma.BusinessWhereInput | null;
  vacancy: Prisma.VacancyWhereInput | null;
  /** Businesses the viewer may decide (a Team Lead: his own team's; unowned ones he assigns first). */
  decidable?: Prisma.BusinessWhereInput | null;
  /** Who is looking: a business without documents needs THIS person's answered verification call to approve. */
  viewerId?: string | null;
}

/**
 * The Team Lead's check queue (Master Guide rev 211, B3 and B4): EVERY business the automatic
 * check sent to the Team Lead and every vacancy held for an unusual salary or many openings —
 * no sampling and no limit — oldest first, each with every failed reason, the proofs, the
 * distance to the Maps pin and which owner photos exist (pictures open through owner-photos).
 * The Team Lead approves or rejects as before (POST /businesses/:id/verification/approve|reject,
 * POST /vacancies/:id/tl-check). Households hiring help wait in the same list after their visit.
 */
/** B9 (rev 212): what the Team Lead sees of a small business's checks (never the card or address image itself). */
function smallBusinessView(b: Prisma.BusinessGetPayload<{ include: { ownerCheck: true; ownerPhotos: { select: { kind: true; takenAt: true; takenVia: true; locationStatus: true } } } }>) {
  const c = b.ownerCheck;
  const shopKinds: string[] = allowedShopKinds(b);
  const parts = {
    ownerId: { method: c?.idMethod ?? null, type: c?.idType ?? null, result: c?.idResult ?? null, last4: c?.idLast4 ?? null, failureReason: c?.idFailureReason ?? null },
    businessProof: { given: Boolean(c?.businessProofKind) || validProofCount(b) >= 1, kind: c?.businessProofKind ?? null, fromProofs: validProofCount(b) >= 1 },
    addressProof: { submitted: Boolean(c?.addressSubmittedAt), docType: c?.addressDocType ?? null, result: c?.addressResult ?? null },
    videoCall: { done: Boolean(c?.videoCallDoneAt), at: c?.videoCallDoneAt?.toISOString() ?? null },
    photos: { selfie: b.ownerPhotos.some((p) => p.kind === 'owner_selfie'), workspace: b.ownerPhotos.some((p) => shopKinds.includes(p.kind)) },
  };
  return {
    ...parts,
    ownerIdName: c?.idName ?? null,
    businessProofValue: c?.businessProofValue ?? null,
    addressMatched: c?.addressMatched ?? null,
    videoCallNote: c?.videoCallNote ?? null,
    idPhotoWaiting: Boolean(c?.idPhotoPath),
    addressPhotoWaiting: Boolean(c?.addressPhotoPath),
    missing: smallBusinessMissing(parts),
  };
}

type PinSource = {
  latitude: number | null;
  longitude: number | null;
  mapsLatitude: number | null;
  mapsLongitude: number | null;
  visits: Array<{ latitude: number; longitude: number; visitedAt: Date; staffId: string | null }>;
  ownerPhotos: Array<{ kind: string; takenAt: Date; latitude: number | null; longitude: number | null }>;
};

/**
 * 1 Dec (owner): how far the visit photos and the owner's shop photo were taken from the
 * business's pin. Over the warning distance (200 m) the Team Lead sees a warning on the check.
 */
export function photosFromPin(b: PinSource, staff: Map<string, string>) {
  const warnAboveMeters = photoPinWarningMeters();
  const photos = [
    ...b.visits.map((v) => ({ what: 'visit_photo' as const, at: v.visitedAt.toISOString(), by: v.staffId ? (staff.get(v.staffId) ?? null) : null, meters: metresFromPin(b, v) })),
    ...b.ownerPhotos
      .filter((p) => p.kind !== 'owner_selfie' && typeof p.latitude === 'number')
      .map((p) => ({ what: 'shop_photo' as const, at: p.takenAt.toISOString(), by: null, meters: metresFromPin(b, p) })),
  ].filter((p): p is typeof p & { meters: number } => p.meters !== null);
  const farthest = photos.length ? Math.max(...photos.map((p) => p.meters)) : null;
  // Every photo counts for the warning; the card lists the farthest five (an old far visit is never hidden).
  const shown = [...photos].sort((x, y) => y.meters - x.meters).slice(0, 5);
  return { pinSet: businessPin(b) !== null, warnAboveMeters, farthestMeters: farthest, warn: farthest !== null && farthest > warnAboveMeters, photos: shown };
}

@Injectable()
export class BusinessChecksService {
  constructor(private readonly prisma: PrismaService) {}

  async queue(scope: BusinessChecksScope) {
    const businessWhere: Prisma.BusinessWhereInput = {
      AND: [{ anonymisedAt: null, verificationStatus: 'pending_tl_check' }, ...(scope.business ? [scope.business] : [])],
    };
    const businesses = await this.prisma.business.findMany({
      where: businessWhere,
      orderBy: [{ autoCheckedAt: 'asc' }, { createdAt: 'asc' }],
      include: {
        ownerPhotos: { select: { kind: true, takenAt: true, takenVia: true, locationStatus: true, latitude: true, longitude: true } },
        ownerCheck: true,
        // 1 Dec: where the visit photos were taken, for the "far from the pin" warning.
        visits: { where: { boardPhotoPath: { not: null } }, orderBy: { visitedAt: 'desc' }, take: 200, select: { latitude: true, longitude: true, visitedAt: true, staffId: true } },
        agreements: { orderBy: { signedAt: 'desc' }, take: 1, select: { signedAt: true } },
        visitAssignments: { where: { status: { in: ['pending', 'assigned', 'done'] } }, orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, purpose: true, status: true } },
      },
    });
    const decidableIds = scope.decidable
      ? new Set((await this.prisma.business.findMany({ where: { AND: [businessWhere, scope.decidable] }, select: { id: true } })).map((b) => b.id))
      : null;
    // Owner decision 5 Dec 2026: who each check waits for (the onboarding agent's Team Lead, else
    // the Manager, else the CEO queue) — worked out from the reporting line (business-check-route.ts).
    const directory = await loadCheckDirectory(this.prisma);
    const staff = new Map(directory.rows.map((s) => [s.id, s.name]));
    const viewer = directory.get(scope.viewerId ?? null);
    const routes = new Map(businesses.map((b) => [b.id, businessCheckRoute(b, directory)]));
    // The viewer's own checks first (stable: oldest first inside each group).
    const mineFirst = [...businesses].sort((x, y) => Number(checkWaitsFor(routes.get(y.id)!, viewer)) - Number(checkWaitsFor(routes.get(x.id)!, viewer)));

    const vacancyWhere: Prisma.VacancyWhereInput = { AND: [{ status: 'pending_tl_check' }, ...(scope.vacancy ? [scope.vacancy] : [])] };
    const vacancies = await this.prisma.vacancy.findMany({
      where: vacancyWhere,
      orderBy: { confirmedAt: 'asc' },
      include: { business: { select: { id: true, code: true, name: true, locality: true } } },
    });
    const trades = new Map((await this.prisma.trade.findMany({ select: { nameKey: true, salaryMinPaise: true, salaryMaxPaise: true } })).map((t) => [t.nameKey, t]));
    const sameIds = await this.ownerSameIds(businesses, scope.business);
    const calls = await this.verificationCalls(businesses.filter((b) => b.documentsStatus === 'no_documents').map((b) => b.id), scope.viewerId ?? null);

    return {
      businesses: mineFirst.map((b) => ({
        id: b.id,
        code: b.code,
        name: b.name,
        area: b.locality,
        type: b.businessType,
        since: (b.autoCheckedAt ?? b.updatedAt).toISOString(),
        agreementSignedAt: b.agreements[0]?.signedAt.toISOString() ?? null,
        candidatesShownMeanwhile: Boolean(b.inPersonOnboardedAt || b.fieldVerifiedAt),
        owner: (b.accountAgentId ? staff.get(b.accountAgentId) : b.leadCreatedByStaffId ? staff.get(b.leadCreatedByStaffId) : null) ?? null,
        canDecide: decidableIds ? decidableIds.has(b.id) : true,
        // 5 Dec 2026: whose check it is ("Waiting for the CEO's check"), who onboarded it, and whether it is the viewer's.
        checkBy: { to: routes.get(b.id)!.to, name: routes.get(b.id)!.name, label: routes.get(b.id)!.label },
        onboardedBy: routes.get(b.id)!.onboardedBy
          ? { name: routes.get(b.id)!.onboardedBy!.name, role: routes.get(b.id)!.onboardedBy!.role, ownerAccount: routes.get(b.id)!.onboardedBy!.ownerAccount }
          : null,
        waitingForYou: checkWaitsFor(routes.get(b.id)!, viewer),
        // 5 Dec 2026 (AGENTS.md §7): a Team Lead does not approve a business he onboarded himself — no Approve button; his Manager decides.
        approveRefusedReason: viewer && teamLeadOnboardedHimself(b, viewer) ? TL_OWN_BUSINESS_MESSAGE : null,
        // C2-15 (owner, 5 Dec): a CEO may clear a check routed to the CEO with a written reason (POST …/verification/approve { override }).
        ceoOverride: viewer?.role === 'ceo' && routes.get(b.id)!.to === 'ceo'
          ? { minReason: CEO_OVERRIDE_MIN_REASON, checks: Object.entries(CEO_OVERRIDE_CHECKS).map(([key, label]) => ({ key, label })) }
          : null,
        visit: b.visitAssignments[0] ?? null,
        verification: verificationView(b),
        smallBusiness: b.verificationPath === 'small_business' ? { ...smallBusinessView(b), sameIdAs: sameIds.get(b.id) ?? null } : null,
        // 1 Dec: a business without documents is approved only after the decider's answered
        // verification call to the owner (business-verification.service approve()).
        verificationCall: b.documentsStatus === 'no_documents' ? { required: true, answeredAt: calls.get(b.id) ?? null } : { required: false, answeredAt: null },
        photosFromPin: photosFromPin(b, staff),
      })),
      vacancies: vacancies.map((v) => {
        const trade = trades.get(tradeNameKey(v.tradeSkill));
        return {
          id: v.id,
          code: v.code,
          trade: v.roleTitle?.trim() || v.tradeSkill,
          headcount: v.headcount,
          salaryMinPaise: v.salaryMinPaise,
          salaryMaxPaise: v.salaryMaxPaise,
          salaryPeriod: v.salaryPeriod,
          usualSalary: trade ? { minPaise: trade.salaryMinPaise, maxPaise: trade.salaryMaxPaise } : null,
          confirmedAt: v.confirmedAt?.toISOString() ?? null,
          reasons: Array.isArray(v.tlCheckReasons) ? (v.tlCheckReasons as Array<{ code: string; detail: string }>) : [],
          business: v.business,
        };
      }),
    };
  }

  /**
   * 1 Dec (owner): the owner's ID (type and last 4) matches another business owner, job seeker or
   * referral partner — a warning to compare the cards (the same person, or a reused card). Business
   * codes only for businesses the viewer may see; everyone else is a count.
   */
  private async ownerSameIds(
    businesses: Array<{ id: string; ownerCheck: { idType: string | null; idLast4: string | null; idResult: string | null } | null }>,
    visible: Prisma.BusinessWhereInput | null,
  ): Promise<Map<string, { businesses: string[]; otherBusinesses: number; people: number }>> {
    const out = new Map<string, { businesses: string[]; otherBusinesses: number; people: number }>();
    const live = ['verified', 'pending'];
    const mine = businesses
      .map((b) => ({ id: b.id, c: b.ownerCheck }))
      .filter((x): x is { id: string; c: { idType: string; idLast4: string; idResult: string | null } } =>
        Boolean(x.c?.idType && x.c.idLast4 && x.c.idResult !== 'rejected' && x.c.idResult !== 'failed'));
    if (!mine.length) return out;
    const methodOf = (type: string) => (type === 'aadhaar' ? 'aadhaar_qr' : type);
    const pairs = [...new Map(mine.map((x) => [`${x.c.idType}|${x.c.idLast4}`, { idType: x.c.idType, last4: x.c.idLast4 }])).values()];
    // One query per table for the whole queue (not three per business).
    const [owners, seekers, partners] = await Promise.all([
      this.prisma.businessOwnerCheck.findMany({
        where: { idResult: { in: live }, business: { anonymisedAt: null }, OR: pairs.map((p) => ({ idType: p.idType, idLast4: p.last4 })) },
        select: { businessId: true, idType: true, idLast4: true },
      }),
      this.prisma.identityVerification.findMany({
        where: { status: { in: live }, jobSeeker: { anonymisedAt: null }, OR: pairs.map((p) => ({ method: methodOf(p.idType), last4: p.last4 })) },
        select: { jobSeekerId: true, method: true, last4: true },
      }),
      this.prisma.referralIdentityVerification.findMany({
        where: { status: { in: live }, OR: pairs.map((p) => ({ method: methodOf(p.idType), last4: p.last4 })) },
        select: { referralId: true, method: true, last4: true },
      }),
    ]);
    const otherIds = [...new Set(owners.map((o) => o.businessId))];
    const seen = otherIds.length
      ? new Map((await this.prisma.business.findMany({ where: { AND: [{ id: { in: otherIds } }, ...(visible ? [visible] : [])] }, select: { id: true, code: true } })).map((b) => [b.id, b.code]))
      : new Map<string, string>();
    for (const x of mine) {
      const method = methodOf(x.c.idType);
      const sameOwners = [...new Set(owners.filter((o) => o.idType === x.c.idType && o.idLast4 === x.c.idLast4 && o.businessId !== x.id).map((o) => o.businessId))];
      // Distinct people: one person with several verification rows counts once.
      const people =
        new Set(seekers.filter((r) => r.method === method && r.last4 === x.c.idLast4).map((r) => r.jobSeekerId)).size +
        new Set(partners.filter((r) => r.method === method && r.last4 === x.c.idLast4).map((r) => r.referralId)).size;
      if (!sameOwners.length && !people) continue;
      const codes = sameOwners.map((id) => seen.get(id)).filter((c): c is string => Boolean(c)).sort();
      out.set(x.id, { businesses: codes.slice(0, 3), otherBusinesses: sameOwners.length - Math.min(codes.length, 3), people });
    }
    return out;
  }

  /**
   * 1 Dec: the latest answered outbound verification call to each business since it last went to
   * the Team Lead's check — the viewer's own when known (the approve rule needs the decider's call).
   */
  private async verificationCalls(businessIds: string[], viewerId: string | null): Promise<Map<string, string>> {
    if (!businessIds.length) return new Map();
    const moves = await this.prisma.statusHistory.findMany({
      where: { subjectType: 'business', subjectId: { in: businessIds }, toStatus: 'pending_tl_check' },
      orderBy: { changedAt: 'desc' },
      select: { subjectId: true, changedAt: true },
    });
    const since = new Map<string, Date>();
    for (const move of moves) if (!since.has(move.subjectId)) since.set(move.subjectId, move.changedAt);
    const calls = await this.prisma.callRecord.findMany({
      where: { subjectType: 'business', subjectId: { in: businessIds }, direction: 'outbound', purpose: 'verification', answered: true, ...(viewerId ? { staffId: viewerId } : {}) },
      orderBy: { startedAt: 'desc' },
      select: { subjectId: true, startedAt: true, answeredAt: true },
    });
    const answered = new Map<string, string>();
    for (const call of calls) {
      if (!call.subjectId || answered.has(call.subjectId)) continue;
      const from = since.get(call.subjectId);
      if (!from || !call.startedAt || call.startedAt <= from) continue;
      answered.set(call.subjectId, (call.answeredAt ?? call.startedAt).toISOString());
    }
    return answered;
  }
}
