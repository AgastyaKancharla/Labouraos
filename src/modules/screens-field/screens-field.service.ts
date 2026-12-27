import { OwnTeam } from '../../common/rbac/own-team';
import { hideBannedSubjects } from '../../common/banned/banned-ids';
import { businessCandidateAccess, SIGNED_AGREEMENT } from '../business/business-candidate-access';
import { agentSeesFullBusiness, agentViewerFor, fieldAgentCanAct } from '../business/business-agent-view';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BusinessVisit, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { calculateHaversineDistanceMeters } from '../../common/geo/geo.util';
import { getCalendarPartsInTimezone, getPeriodBoundaries } from '../../common/time/period-boundary';
import { PricingService } from '../pricing/pricing.service';
import { REVISIT_OUTCOMES } from '../field-visit/field-visit.constants';
import { onePerShop, sameShop } from '../field-visit/revisit-shops';
import { visitNextStep } from '../field-visit/field-visit.service';
import { firstOnboardingsBy } from './field-redesign.service';
import { DAY_MS, FieldVisitClock, istDateKey, istDayStart, keyFromDate } from '../field-visit/field-visit-clock';
import { handedAwayIds, handedTo, sweepHandovers } from '../field-visit/field-handover.service';
import { FIELD_REVISIT_EXCLUDE, FieldWorkExtrasService } from './field-work-extras.service';

/** Map statuses (FA13 legend): onboarded, revisit due, interested, not interested; plus lead. */
export type ShopStatus = 'onboarded' | 'revisit_due' | 'interested' | 'not_interested' | 'lead';

/** How far around the agent the map and "Near you" look by default. */
export const MAP_DEFAULT_RADIUS_M = 3000;
export const MAP_MAX_RADIUS_M = 10000;
/** Alerts look back this far. */
const ALERT_WINDOW_MS = 2 * DAY_MS;

type Actor = { sub: string; role: string };

export interface ShopPoint {
  kind: 'business' | 'prospect';
  id: string;
  /** For a prospect: the latest visit; for a business: its id. */
  businessId: string | null;
  visitId: string | null;
  code: string | null;
  name: string;
  latitude: number;
  longitude: number;
  status: ShopStatus;
  revisitOn: string | null;
  lastVisitAt: string | null;
  isMine: boolean;
  /** Rev 188: the agent may act here (own business, or his own visit to an unregistered shop). */
  canAct: boolean;
  distanceMeters?: number;
  /** 22 Nov (rev 208): the agent's own revisit due here — "Close this revisit" is offered. */
  revisitClosable?: boolean;
  /** The last visit's note ("Owner said: …"), for a revisit due. */
  note?: string | null;
}

/**
 * Reads for Laboura Field's screens (FA03 Home, FA05 Visits, FA08 Business,
 * FA12 Targets, FA13 Map, FA20 nearby shops). Every number is counted from
 * records the system holds; nothing is typed by the agent. Phone numbers are
 * masked by PiiMaskingInterceptor; field agents see no rupee totals here.
 */
@Injectable()
export class ScreensFieldService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly clock: FieldVisitClock,
    private readonly extras: FieldWorkExtrasService,
  ) {}

  // ------------------------------------------------------------- FA03 Home

  /** @deprecated Laboura Field redesign (rev 188): use GET /field-work/today. Kept until the app switches. */
  async home(actor: Actor) {
    const now = this.clock.now();
    const staffId = actor.sub;
    const dayStart = istDayStart(now);
    const today = { gte: dayStart, lt: new Date(dayStart.getTime() + DAY_MS) };
    const todayKey = istDateKey(now);
    const tomorrowKey = istDateKey(new Date(now.getTime() + DAY_MS));

    const [shopsVisited, firsts, vacanciesAdded, candidatesShown, interviewsBooked] = await Promise.all([
      // "A visit counts towards shops visited only with the photo and GPS."
      this.prisma.businessVisit.count({
        where: { staffId, visitedAt: today, OR: [{ boardPhotoHash: { not: null } }, { selfieHash: { not: null } }] },
      }),
      // B3/B24 (rev 188) and rev 189: each business once, on the day it was first onboarded.
      firstOnboardingsBy(this.prisma, staffId, today),
      this.prisma.vacancy.count({ where: { capturedByStaffId: staffId, createdAt: today, status: { not: 'draft' } } }),
      this.prisma.candidateIntroduction.count({ where: { shownByStaffId: staffId, shownAt: today } }),
      this.prisma.interview.count({ where: { proposedByStaffId: staffId, createdAt: today, rescheduledFromId: null } }),
    ]);

    const mine: Prisma.BusinessWhereInput = { OR: [{ accountAgentId: staffId }, { leadCreatedByStaffId: staffId }] };
    const since = new Date(now.getTime() - ALERT_WINDOW_MS);
    const [agreements, results] = await Promise.all([
      this.prisma.businessAgreement.findMany({
        where: { signedAt: { gte: since }, business: mine },
        orderBy: { signedAt: 'desc' },
        take: 10,
        include: { business: { select: { id: true, code: true, name: true, verificationStatus: true, inPersonOnboardedAt: true, fieldVerifiedAt: true, pausedAt: true, firstHireRequired: true, firstHirePaidAt: true, firstHirePlan: true, autoCheckReasons: true, appCheckStatus: true, ...SIGNED_AGREEMENT } } },
      }),
      this.prisma.interview.findMany({
        where: {
          resultRecordedAt: { gte: since },
          result: { not: null },
          OR: [{ proposedByStaffId: staffId }, { business: { accountAgentId: staffId } }],
        },
        orderBy: { resultRecordedAt: 'desc' },
        take: 10,
        select: { id: true, code: true, result: true, resultRecordedAt: true, business: { select: { id: true, code: true, name: true } } },
      }),
    ]);
    const alerts = [
      ...agreements.map((a) => ({
        kind: 'agreement_signed' as const,
        at: a.signedAt.toISOString(),
        business: { id: a.business.id, code: a.business.code, name: a.business.name },
        canShowCandidates: businessCandidateAccess(a.business).allowed,
      })),
      ...results.map((r) => ({
        kind: 'interview_result' as const,
        at: r.resultRecordedAt!.toISOString(),
        business: r.business,
        interviewId: r.id,
        result: r.result,
      })),
    ].sort((a, b) => b.at.localeCompare(a.at));

    const revisits = (await this.revisitsDue(staffId, tomorrowKey)).map((r) => ({
      kind: 'revisit' as const,
      due: r.revisitOn!,
      when: r.revisitOn! < todayKey ? ('overdue' as const) : r.revisitOn === todayKey ? ('today' as const) : ('tomorrow' as const),
      visitId: r.visitId,
      businessId: r.businessId,
      name: r.name,
      outcome: r.outcome,
    }));

    const tomorrowEnd = new Date(dayStart.getTime() + 2 * DAY_MS);
    const joinings = await this.prisma.placement.findMany({
      where: {
        joinedDate: null,
        joiningDate: { lt: tomorrowEnd },
        status: { in: ['confirmed', 'active'] },
        OR: [{ createdByStaffId: staffId }, { business: { accountAgentId: staffId } }],
      },
      select: {
        id: true,
        code: true,
        joiningDate: true,
        jobSeeker: { select: { name: true } },
        business: { select: { id: true, name: true } },
      },
      take: 20,
    });
    // 23 Dec 2026: a follow-up about a banned person is not offered.
    const checkIns = await hideBannedSubjects(this.prisma, await this.prisma.followUpTask.findMany({
      where: { assignedStaffId: staffId, status: 'pending', dueAt: { lt: tomorrowEnd } },
      orderBy: { dueAt: 'asc' },
      take: 20,
      select: { id: true, code: true, kind: true, dueAt: true, subjectType: true, subjectId: true, relatedType: true, relatedId: true },
    }));
    const seekerIds = checkIns.filter((c) => c.subjectType === 'job_seeker').map((c) => c.subjectId);
    const seekers = seekerIds.length
      ? await this.prisma.jobSeeker.findMany({ where: { id: { in: seekerIds } }, select: { id: true, name: true } })
      : [];
    const businessIds = checkIns.filter((c) => c.subjectType === 'business').map((c) => c.subjectId);
    const businesses = businessIds.length
      ? await this.prisma.business.findMany({ where: { id: { in: businessIds } }, select: { id: true, name: true } })
      : [];
    const names = new Map<string, string>([...seekers, ...businesses].map((x) => [x.id, x.name]));
    const whenOf = (at: Date) => {
      const key = istDateKey(at);
      return key < todayKey ? ('overdue' as const) : key === todayKey ? ('today' as const) : ('tomorrow' as const);
    };

    const todos = [
      ...revisits,
      ...joinings.map((p) => ({
        kind: 'joining' as const,
        due: istDateKey(p.joiningDate!),
        when: whenOf(p.joiningDate!),
        placementId: p.id,
        code: p.code,
        candidateFirstName: firstName(p.jobSeeker.name),
        businessId: p.business.id,
        name: p.business.name,
      })),
      ...checkIns.map((c) => ({
        kind: 'check_in' as const,
        due: istDateKey(c.dueAt),
        when: whenOf(c.dueAt),
        taskId: c.id,
        code: c.code,
        taskKind: c.kind,
        name: c.subjectType === 'job_seeker' ? firstName(names.get(c.subjectId) ?? '') : names.get(c.subjectId) ?? '',
        // Where the row opens in Laboura Field: the placement, the interview or the business.
        subjectType: c.subjectType,
        subjectId: c.subjectId,
        relatedType: c.relatedType,
        relatedId: c.relatedId,
      })),
    ].sort((a, b) => a.due.localeCompare(b.due));

    const checkIn = await this.prisma.fieldCheckIn.findFirst({
      where: { staffId, checkedInAt: today },
      orderBy: { checkedInAt: 'desc' },
    });

    return {
      now: now.toISOString(),
      today: {
        shopsVisited,
        onboarded: firsts.size,
        vacanciesAdded,
        candidatesShown,
        interviewsBooked,
      },
      alerts,
      todos,
      checkIn: checkIn
        ? { latitude: checkIn.latitude, longitude: checkIn.longitude, accuracyMeters: checkIn.accuracyMeters, at: checkIn.checkedInAt.toISOString() }
        : null,
    };
  }

  // ------------------------------------------------------------ FA05 Visits

  async visits(actor: Actor) {
    const now = this.clock.now();
    const staffId = actor.sub;
    await sweepHandovers(this.prisma, staffId, now);
    const dayStart = istDayStart(now);
    const todayKey = istDateKey(now);

    const assignments = await this.prisma.visitAssignment.findMany({
      where: { assignedStaffId: staffId, status: 'assigned' },
      orderBy: { createdAt: 'asc' },
      include: { business: { select: { id: true, code: true, name: true, locality: true, latitude: true, longitude: true } } },
    });
    const interviewIds = assignments.filter((a) => a.relatedType === 'interview' && a.relatedId).map((a) => a.relatedId!);
    const interviews = interviewIds.length
      ? await this.prisma.interview.findMany({
          where: { id: { in: interviewIds } },
          select: { id: true, slotStartsAt: true, candidateArrivedAt: true, result: true, jobSeeker: { select: { name: true } } },
        })
      : [];
    const byInterview = new Map(interviews.map((i) => [i.id, i]));
    // Rev 192 fix S4: an interview whose attendance is recorded ("candidate arrived" or
    // "didn't come") is done, not planned; it shows in Today's work as interview_attended.
    const attendanceRecorded = (interviewId: string | null) => {
      const interview = interviewId ? byInterview.get(interviewId) : undefined;
      return Boolean(interview && (interview.candidateArrivedAt || interview.result === 'candidate_no_show'));
    };
    // 21 Nov: a verification visit's job card (address, owner, phone last 4, last try) rides on its planned row.
    const cards = new Map((await this.extras.verificationJobCards(staffId)).map((c) => [c.assignmentId, c]));
    const planned = assignments.filter((a) => !(a.relatedType === 'interview' && attendanceRecorded(a.relatedId))).map((a) => {
      const interview = a.relatedId ? byInterview.get(a.relatedId) : undefined;
      return {
        assignmentId: a.id,
        purpose: a.purpose,
        business: a.business,
        job: cards.get(a.id) ?? null,
        // business_signup (customer app): the time the owner picked in the app.
        requestedFor: a.requestedFor?.toISOString() ?? null,
        interview: interview
          ? {
              id: interview.id,
              startsAt: interview.slotStartsAt.toISOString(),
              candidateName: shortName(interview.jobSeeker.name),
              candidateArrivedAt: interview.candidateArrivedAt?.toISOString() ?? null,
            }
          : null,
      };
    });

    const revisitsDue = (await this.revisitsDue(staffId, todayKey)).map((r) => ({
      ...r,
      when: r.revisitOn! < todayKey ? 'overdue' : 'today',
    }));

    const done = await this.prisma.businessVisit.findMany({
      where: { staffId, visitedAt: { gte: dayStart, lt: new Date(dayStart.getTime() + DAY_MS) } },
      orderBy: { visitedAt: 'asc' },
      include: { business: { select: { id: true, code: true, name: true } } },
    });
    return {
      now: now.toISOString(),
      planned,
      revisitsDue,
      doneToday: done.map((v) => ({
        id: v.id,
        name: v.business?.name ?? v.shopName ?? null,
        business: v.business,
        purpose: v.purpose,
        startedAt: (v.startedAt ?? v.visitedAt).toISOString(),
        durationSeconds: v.durationSeconds,
        hasBoardPhoto: Boolean(v.boardPhotoHash),
        hasSelfie: Boolean(v.selfieHash),
        outcome: v.outcome,
        needsOutcome: !v.outcome,
        needsProof: !v.outcome && Boolean(v.endedAt) && !v.selfieHash && v.purpose === 'shop_visit',
        nextStep: visitNextStep(v),
      })),
    };
  }

  // --------------------------------------------------------------- FA13 Map

  async map(actor: Actor, latValue?: string, lngValue?: string, radiusValue?: string) {
    const now = this.clock.now();
    const latitude = Number(latValue);
    const longitude = Number(lngValue);
    if (!latValue || !lngValue || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      throw new BadRequestException('lat and lng are required');
    }
    const radius = Math.min(MAP_MAX_RADIUS_M, Math.max(20, Number(radiusValue) || MAP_DEFAULT_RADIUS_M));
    const dLat = radius / 111_320;
    const dLng = radius / (111_320 * Math.max(0.2, Math.cos((latitude * Math.PI) / 180)));
    const box = { gte: latitude - dLat, lte: latitude + dLat };
    const boxLng = { gte: longitude - dLng, lte: longitude + dLng };
    const todayKey = istDateKey(now);
    const viewer = await agentViewerFor(this.prisma, actor.sub, actor.role);

    const businesses = await this.prisma.business.findMany({
      where: { anonymisedAt: null, latitude: box, longitude: boxLng },
      select: {
        id: true, code: true, name: true, latitude: true, longitude: true, verificationStatus: true,
        inPersonOnboardedAt: true, accountAgentId: true, leadCreatedByStaffId: true,
      },
      take: 500,
    });
    const latestByBusiness = new Map<string, BusinessVisit>();
    if (businesses.length) {
      const visits = await this.prisma.businessVisit.findMany({
        where: { businessId: { in: businesses.map((b) => b.id) } },
        orderBy: { visitedAt: 'desc' },
      });
      for (const v of visits) if (v.businessId && !latestByBusiness.has(v.businessId)) latestByBusiness.set(v.businessId, v);
    }
    const points: ShopPoint[] = businesses.map((b) => {
      const last = latestByBusiness.get(b.id);
      const onboarded = b.verificationStatus === 'verified' || Boolean(b.inPersonOnboardedAt) || b.verificationStatus === 'pending_tl_check';
      return {
        kind: 'business',
        id: b.id,
        businessId: b.id,
        visitId: last?.id ?? null,
        code: b.code,
        name: b.name,
        latitude: b.latitude!,
        longitude: b.longitude!,
        status: onboarded && !(last && REVISIT_OUTCOMES.includes(last.outcome ?? '') && dueBy(last, todayKey)) ? 'onboarded' : statusFromVisit(last, todayKey),
        revisitOn: last ? keyFromDate(last.revisitOn) : null,
        lastVisitAt: last ? last.visitedAt.toISOString() : null,
        isMine: b.accountAgentId === actor.sub || b.leadCreatedByStaffId === actor.sub,
        canAct: fieldAgentCanAct(b, viewer),
      };
    });
    // One pin per unregistered shop (22 Nov): the newest visit of each (same board name close by).
    const prospects = onePerShop(await this.prospectTips({ latitude: box, longitude: boxLng }));
    for (const v of prospects) {
      points.push({
        kind: 'prospect',
        id: v.id,
        businessId: null,
        visitId: v.id,
        code: null,
        name: v.shopName ?? '',
        latitude: v.latitude,
        longitude: v.longitude,
        status: statusFromVisit(v, todayKey),
        revisitOn: keyFromDate(v.revisitOn),
        lastVisitAt: v.visitedAt.toISOString(),
        isMine: v.staffId === actor.sub,
        canAct: v.staffId === actor.sub,
        note: v.note,
      });
    }
    // 22 Nov (rev 208): the agent's own revisits due show on the map too (also those handed over to
    // him), as "Revisit due" pins he can visit or close — never twice for one shop.
    for (const r of await this.revisitsDue(actor.sub, todayKey)) {
      const point = points.find((p) => p.visitId === r.visitId || (r.businessId ? p.businessId === r.businessId : p.kind === 'prospect' && sameShop({ businessId: null, shopName: p.name, latitude: p.latitude, longitude: p.longitude }, { businessId: null, shopName: r.name, latitude: r.latitude, longitude: r.longitude })));
      if (point) {
        point.status = 'revisit_due';
        point.visitId = r.visitId;
        point.canAct = true;
        point.revisitClosable = true;
        point.note = r.note;
        point.revisitOn = r.revisitOn;
        continue;
      }
      if (r.latitude < box.gte || r.latitude > box.lte || r.longitude < boxLng.gte || r.longitude > boxLng.lte) continue;
      points.push({
        kind: r.businessId ? 'business' : 'prospect', id: r.businessId ?? r.visitId, businessId: r.businessId, visitId: r.visitId, code: null,
        name: r.name, latitude: r.latitude, longitude: r.longitude, status: 'revisit_due', revisitOn: r.revisitOn, lastVisitAt: r.lastVisitAt,
        isMine: true, canAct: true, revisitClosable: true, note: r.note,
      });
    }
    for (const p of points) p.distanceMeters = Math.round(calculateHaversineDistanceMeters(latitude, longitude, p.latitude, p.longitude));
    const inRange = points.filter((p) => (p.distanceMeters ?? 0) <= radius).sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
    const policy = await this.pricing.current();
    return {
      me: { latitude, longitude },
      radiusMeters: radius,
      duplicateRadiusMeters: policy.duplicateBusinessRadiusMeters,
      shops: inRange,
      revisitsDue: inRange.filter((p) => p.status === 'revisit_due'),
    };
  }

  // ---------------------------------------------------------- FA08 Business

  /** @deprecated Laboura Field redesign (rev 188): use GET /field-work/businesses/:ref/page. Kept until the app switches. */
  async business(actor: Actor, ref: string) {
    const business = await this.prisma.business.findFirst({
      where: { OR: [{ id: ref }, { code: ref }], anonymisedAt: null },
      include: {
        ...SIGNED_AGREEMENT,
        branches: { select: { id: true, name: true, locality: true, contactPersonName: true, contactPersonRole: true } },
        vacancies: {
          where: { status: { in: ['open', 'awaiting_confirmation', 'draft'] } },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true, code: true, tradeSkill: true, headcount: true, status: true, salaryMinPaise: true, salaryMaxPaise: true,
            salaryPeriod: true, confirmedAt: true,
          },
        },
      },
    });
    if (!business) throw new NotFoundException('Business not found');
    if (actor.role === 'team_lead') {
      // The business's team (businessOwners) and the shared own-team definition (OwnTeam).
      if (!(await new OwnTeam(this.prisma).ownsBusiness(actor.sub, business))) {
        throw new ForbiddenException("A Team Lead sees their own team's businesses");
      }
    }
    const isMine = business.accountAgentId === actor.sub || (!business.accountAgentId && business.leadCreatedByStaffId === actor.sub);
    // Field agents see every business on the map, and full details of their own (guide, People and
    // roles): the shared M2 rule (account agent, lead creator, or an open verification visit).
    const full = agentSeesFullBusiness(business, await agentViewerFor(this.prisma, actor.sub, actor.role));
    const [shown, interviews, placements, inGuarantee, visits, agreement] = await Promise.all([
      this.prisma.candidateIntroduction.count({ where: { businessId: business.id } }),
      this.prisma.interview.count({ where: { businessId: business.id } }),
      this.prisma.placement.count({ where: { businessId: business.id, joinedDate: { not: null } } }),
      this.prisma.placement.count({ where: { businessId: business.id, status: 'active' } }),
      this.prisma.businessVisit.findMany({
        where: { businessId: business.id },
        orderBy: { visitedAt: 'desc' },
        take: 20,
        include: { staff: { select: { name: true, code: true } } },
      }),
      this.prisma.businessAgreement.findFirst({
        where: { businessId: business.id },
        orderBy: { signedAt: 'desc' },
        select: { signedAt: true, signedName: true, signedRole: true },
      }),
    ]);
    return {
      id: business.id,
      code: business.code,
      name: business.name,
      businessType: business.businessType,
      locality: business.locality,
      latitude: business.latitude,
      longitude: business.longitude,
      verificationStatus: business.verificationStatus,
      documentsStatus: business.documentsStatus,
      paused: Boolean(business.pausedAt),
      inPersonOnboardedAt: business.inPersonOnboardedAt?.toISOString() ?? null,
      canShowCandidates: businessCandidateAccess(business).allowed,
      isMine,
      agreement: agreement ? { signedAt: agreement.signedAt.toISOString(), signedName: full ? agreement.signedName : null } : null,
      contact: full
        ? { name: business.additionalContactName ?? business.ownerName, role: business.contactRole, phone: business.phone }
        : null,
      branches: full ? business.branches : [],
      vacancies: business.vacancies.map((v) => ({
        id: v.id,
        code: v.code,
        trade: v.tradeSkill,
        headcount: v.headcount,
        status: v.status,
        salaryMinPaise: v.salaryMinPaise,
        salaryMaxPaise: v.salaryMaxPaise,
        salaryPeriod: v.salaryPeriod,
        otpConfirmed: Boolean(v.confirmedAt),
      })),
      stats: { candidatesShown: shown, interviews, placements, inGuarantee },
      visits: visits.map((v) => ({
        id: v.id,
        at: (v.startedAt ?? v.visitedAt).toISOString(),
        durationSeconds: v.durationSeconds,
        purpose: v.purpose,
        hasBoardPhoto: Boolean(v.boardPhotoHash),
        hasSelfie: Boolean(v.selfieHash),
        outcome: v.outcome,
        staffName: v.staff?.name ?? null,
        mine: v.staffId === actor.sub,
      })),
    };
  }

  // ----------------------------------------------------------- FA12 Targets

  /** "Job seekers you activated" (decided 11 Nov: shown under placements closed, no target). */
  async targets(actor: Actor) {
    const now = this.clock.now();
    const parts = getCalendarPartsInTimezone(now, 'Asia/Kolkata');
    const period = getPeriodBoundaries(parts.year, parts.month);
    const activated = await this.prisma.jobSeeker.count({
      // Rev 211: activated = paid AND ID passed (his 30 days started in the month), not the payment alone.
      where: { registeredByStaffId: actor.sub, paymentReceivedAt: { not: null }, guaranteeStartsAt: { not: null, gte: period.startUtc, lte: period.endUtc } },
    });
    return { year: parts.year, month: parts.month, candidatesActivated: activated };
  }

  // ---------------------------------------------------------------- helpers

  /**
   * Revisits due by `byKey` (inclusive) for this agent: the latest visit of
   * each shop (business, or chain of visits to an unregistered shop) whose
   * outcome brings them back on a date.
   */
  private async revisitsDue(staffId: string, byKey: string) {
    // 21 Nov: revisits handed over to me come in, mine handed away go out, and a verification
    // visit still open is shown once, as its planned verification (not again as a revisit).
    const [handedIn, away] = await Promise.all([handedTo(this.prisma, staffId, 'revisit', this.clock.now()), handedAwayIds(this.prisma, staffId, 'revisit', this.clock.now())]);
    const rows = await this.prisma.businessVisit.findMany({
      where: {
        OR: [{ staffId }, { id: { in: handedIn.map((h) => h.recordId) } }],
        outcome: { in: [...REVISIT_OUTCOMES] },
        revisitOn: { lte: new Date(`${byKey}T00:00:00.000Z`) },
        // 22 Nov (rev 208): a closed revisit never comes back.
        revisitClosedAt: null,
      },
      orderBy: { visitedAt: 'desc' },
      include: { business: { select: { id: true, code: true, name: true, locality: true, latitude: true, longitude: true } } },
      take: 200,
    });
    const openVerification = await this.extras.openVerificationVisitIds(rows);
    const result: Array<{
      visitId: string; businessId: string | null; name: string; locality: string | null; outcome: string | null;
      revisitOn: string | null; revisitTime: string | null; note: string | null; latitude: number; longitude: number; lastVisitAt: string;
      covering: boolean;
    }> = [];
    // One row per shop (22 Nov, owner's field test: "Reddy mess" twice): the newest visit of each.
    const kept: Array<{ businessId: string | null; shopName: string | null; latitude: number; longitude: number }> = [];
    for (const v of rows) {
      if (kept.some((k) => sameShop(k, v))) continue;
      kept.push(v);
      if (away.has(v.id) || openVerification.has(v.id) || FIELD_REVISIT_EXCLUDE.has(v.purpose ?? '')) continue;
      const later = v.businessId
        ? await this.prisma.businessVisit.findFirst({ where: { businessId: v.businessId, visitedAt: { gt: v.visitedAt } }, select: { id: true } })
        : await this.prisma.businessVisit.findFirst({ where: { revisitOfVisitId: v.id }, select: { id: true } });
      if (later) continue;
      result.push({
        visitId: v.id,
        businessId: v.businessId,
        name: v.business?.name || v.shopName || v.business?.locality || 'Shop visit',
        locality: v.business?.locality ?? null,
        outcome: v.outcome,
        revisitOn: keyFromDate(v.revisitOn),
        revisitTime: v.revisitTime,
        note: v.note,
        latitude: v.business?.latitude ?? v.latitude,
        longitude: v.business?.longitude ?? v.longitude,
        lastVisitAt: v.visitedAt.toISOString(),
        covering: v.staffId !== staffId,
      });
    }
    return result.sort((a, b) => (a.revisitOn ?? '').localeCompare(b.revisitOn ?? ''));
  }

  /** Unregistered shops in the box: the latest visit of each chain. */
  private async prospectTips(where: { latitude: Prisma.FloatFilter; longitude: Prisma.FloatFilter }) {
    const visits = await this.prisma.businessVisit.findMany({
      where: { businessId: null, shopName: { not: null }, latitude: where.latitude, longitude: where.longitude },
      orderBy: { visitedAt: 'desc' },
      take: 500,
    });
    if (!visits.length) return [];
    const followed = await this.prisma.businessVisit.findMany({
      where: { revisitOfVisitId: { in: visits.map((v) => v.id) } },
      select: { revisitOfVisitId: true },
    });
    const replaced = new Set(followed.map((f) => f.revisitOfVisitId));
    return visits.filter((v) => !replaced.has(v.id));
  }
}

function dueBy(visit: BusinessVisit, todayKey: string): boolean {
  const key = keyFromDate(visit.revisitOn);
  return key !== null && key <= todayKey;
}

function statusFromVisit(visit: BusinessVisit | undefined, todayKey: string): ShopStatus {
  if (!visit || !visit.outcome) return 'lead';
  if (visit.outcome === 'onboarded' || visit.outcome === 'already_onboarded') return 'onboarded';
  if (visit.outcome === 'not_interested') return 'not_interested';
  // 22 Nov (rev 208): a closed revisit is not coming back.
  if (REVISIT_OUTCOMES.includes(visit.outcome)) return visit.revisitClosedAt ? 'not_interested' : dueBy(visit, todayKey) ? 'revisit_due' : 'interested';
  return 'lead';
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}

/** "Ramesh G." — first name and initial, never the full name (businesses see first names only). */
function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0] ?? '';
}
