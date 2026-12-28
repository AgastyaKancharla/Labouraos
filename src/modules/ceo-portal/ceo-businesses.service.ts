import { attachLastContact, contactKey, loadLastContact, type LastContact } from '../../common/last-contact/last-contact';
import { businessCheckRequired } from '../business/business-check-switch';
import { SEEKER_NOT_BANNED } from '../../common/banned/not-banned';
import { Injectable, NotFoundException } from '@nestjs/common';
import { loadTradeResolver, TradeResolver } from '../trade/related-trades';
import { businessAreaFacets, businessAreaWhere } from '../area/area-filter';
import { effectiveResultSource, RESULT_SOURCE_AGENT_CALL } from '../vacancy/interview-result-source';
import { matchmakerWaitingCounts } from '../vacancy/matchmaker-waiting';
import { inPool } from './ceo-job-seekers.service';
import { AuditHistoryRow, BUSINESS_HISTORY_ACTIONS, businessAuditHistoryRow } from './audit-history';
import { averageDaysToFill, averageDaysToFillBy } from './days-to-fill';
import { isBusinessSuspended, heldForPermanentBan, noCheckLeft, waitsForBusinessCheck } from '../business/business-candidate-access';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PricingService } from '../pricing/pricing.service';
import {
  DAY_MS,
  DateRange,
  PageRequest,
  RECEIVED_STATUSES,
  contains,
  countBy,
  dateFilter,
  daysSince,
  istStartOfMonth,
  percent,
  sumPaise,
} from './ceo-common';
import { phoneSearchWhere } from '../../common/phone/indian-mobile';
import { verificationView } from '../business/business-verification-view';
import { isHouseholdBusiness } from '../business/business-auto-check.service';
import { businessCheckRoutes } from '../business/business-check-route';
import { businessStage } from '../business/business-stage';
import { LIVE_VACANCY_STATUSES, liveVacancyCount } from '../vacancy/live-vacancy-count';

export interface ListQuery {
  range: Partial<DateRange>;
  page: PageRequest;
  search?: string;
  status?: string;
  agent?: string;
  area?: string;
  /** Owner, 21 Dec 2026: several shop areas at once (area-filter.ts); the shop's own area, never a branch's. */
  areas?: string[];
  type?: string;
  trade?: string;
  age?: string;
  outcome?: string;
  /** Manager portal: only these businesses (record-scope.ts). The CEO passes none. */
  businessScope?: Prisma.BusinessWhereInput;
  /** Manager portal: only these vacancies (record-scope.ts). The CEO passes none. */
  vacancyScope?: Prisma.VacancyWhereInput;
  /** The CEO's own list only: digits match anywhere in the phone (he sees full numbers; AC-2). Never for Managers or Team Leads. */
  phoneContains?: boolean;
  /** Standard row (23 Dec 2026): whose chats the viewer may read in the "last chat" line; absent = every chat (CEO). */
  chatPeople?: string[] | null;
}

const LIVE_PLACEMENT = ['awaiting_payment', 'confirmed', 'active', 'dropped_out', 'replaced', 'completed', 'guarantee_ended'];
/**
 * 4 Dec 2026 (live test, BZ-00013 showed "₹0 paid"): what a business has paid counts every kind of
 * business money once — the ₹499 first hire (in the app or recorded as paid outside), fees, a
 * guarantee added later, a replacement's salary difference and a no-bypass charge
 * (docs/audits/money-totals-2026-12-04.md). A fee covered by the ₹499 is a ₹0 row, so nothing twice.
 */
export const BUSINESS_PAID_TYPES = ['placement_fee', 'replacement_upgrade', 'first_hire_fee', 'guarantee_upgrade', 'position_fee', 'bypass_charge'];
/**
 * 4 Dec 2026 (live test): a vacancy's opening is filled by a placement whose fee is paid (AGENTS.md
 * §6, owner 1 Dec) and whose worker still holds the seat — not one waiting for the fee, cancelled,
 * dropped out or replaced (a replacement fills its own replacement vacancy).
 */
const FILLS_A_SEAT: Prisma.PlacementWhereInput = { paidAt: { not: null }, status: { in: ['confirmed', 'active', 'completed'] } };

/**
 * The Introductions register's outcome for one business × job seeker pair. It follows the latest
 * interview's own status, so a declined, unanswered or cancelled offer no longer reads "Interview
 * booked" (CEO browser test 5 Dec, NB-05: JS-T0004 declined at Reddy mess — a hit — but the
 * register, the anti-bypass evidence, still said "Interview booked").
 */
export function introductionOutcome(input: {
  bypassSuspected: boolean;
  placed: boolean;
  interview: { status: string; result: string | null } | null;
}): string {
  const { interview } = input;
  if (input.bypassSuspected && !input.placed) return 'bypass_suspected';
  if (input.placed) return 'selected';
  if (!interview) return 'shown';
  // The owner said "selected" even if the placement row is not there (yet): never "waiting for the result".
  if (interview.result === 'selected') return 'selected';
  if (interview.result === 'not_selected') return 'not_selected';
  if (interview.result === 'no_show' || interview.result === 'candidate_no_show' || interview.status === 'no_show') return 'no_show';
  if (interview.status === 'declined' || interview.status === 'offer_declined' || interview.status === 'offer_rejected') return 'declined';
  if (interview.status === 'no_reply') return 'no_reply';
  if (interview.status === 'cancelled') return 'cancelled';
  if (interview.status === 'completed' || interview.status === 'no_result') return 'waiting_for_result';
  return 'interview_booked';
}

@Injectable()
export class CeoBusinessesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
  ) {}

  private staffNames(ids: (string | null | undefined)[]) {
    const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
    if (!unique.length) return Promise.resolve(new Map<string, string>());
    return this.prisma.staff
      .findMany({ where: { id: { in: unique } }, select: { id: true, name: true } })
      .then((rows) => new Map(rows.map((r) => [r.id, r.name])));
  }

  // ---------------------------------------------------------------- businesses

  /** The area picker of the list (owner, 21 Dec 2026): the shop's own area, with counts, of the businesses `scope` allows. */
  areaFacets(scope?: Prisma.BusinessWhereInput) {
    return businessAreaFacets(this.prisma, scope ?? {});
  }

  async listBusinesses(q: ListQuery, now: Date = new Date()) {
    const and: Prisma.BusinessWhereInput[] = [{ anonymisedAt: null }];
    if (q.businessScope) and.push(q.businessScope);
    const created = dateFilter(q.range);
    if (created) and.push({ createdAt: created });
    if (q.search) {
      const phoneMatch = phoneSearchWhere(q.search, { contains: q.phoneContains === true });
      and.push({
        OR: [
          { name: contains(q.search) },
          { legalName: contains(q.search) },
          { code: contains(q.search) },
          { gstNumber: contains(q.search) },
          ...(phoneMatch ? [phoneMatch] : []),
        ],
      });
    }
    if (q.status === 'verified') and.push({ verificationStatus: 'verified', pausedAt: null });
    if (q.status === 'tl_review') and.push({ verificationStatus: 'pending_tl_check' });
    if (q.status === 'lead') and.push({ verificationStatus: { in: ['lead', 'pending_visit'] } });
    if (q.status === 'no_documents') and.push({ documentsStatus: 'no_documents' });
    if (q.status === 'paused') and.push({ pausedAt: { not: null } });
    if (q.status === 'rejected') and.push({ verificationStatus: 'rejected' });
    // The "Signed this month" tile's rows: first agreement signed this month (same rule as the tile).
    if (q.status === 'signed_this_month') {
      const monthStart = istStartOfMonth(now);
      and.push({ agreements: { some: { signedAt: { gte: monthStart } }, none: { signedAt: { lt: monthStart } } } });
    }
    if (q.agent) and.push({ accountAgentId: q.agent });
    if (q.area) and.push({ locality: { equals: q.area, mode: 'insensitive' } });
    const areaWhere = await businessAreaWhere(this.prisma, q.areas);
    if (areaWhere) and.push(areaWhere);
    if (q.type) and.push({ businessType: q.type });
    const where: Prisma.BusinessWhereInput = { AND: and };

    const [total, businesses] = await Promise.all([
      this.prisma.business.count({ where }),
      this.prisma.business.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: q.page.skip,
        take: q.page.pageSize,
        select: {
          id: true,
          code: true,
          name: true,
          phone: true,
          businessType: true,
          locality: true,
          pincode: true,
          city: true,
          verificationStatus: true,
          documentsStatus: true,
          pausedAt: true,
          geofenceFlag: true,
          accountAgentId: true,
          leadCreatedByStaffId: true,
          createdAt: true,
          // 18 Dec 2026 (owner): every live vacancy, open or still waiting (live-vacancy-count.ts).
          vacancies: { where: { status: { in: LIVE_VACANCY_STATUSES } }, select: { status: true, headcount: true, tradeSkill: true, roleTitle: true, salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true } },
          placements: { where: { status: { in: LIVE_PLACEMENT } }, select: { id: true } },
          payments: { where: { type: { in: BUSINESS_PAID_TYPES }, status: { in: RECEIVED_STATUSES } }, select: { amount: true } },
          visits: { orderBy: { visitedAt: 'desc' }, take: 1, select: { visitedAt: true } },
          // 18 Dec 2026 (owner): the stage says "Visited · waiting for owner to sign", not "Lead · visit needed".
          agreements: { select: { id: true }, take: 1 },
          visitAssignments: { where: { status: 'assigned' }, select: { id: true }, take: 1 },
        },
      }),
    ]);
    const ids = businesses.map((b) => b.id);
    const flags = ids.length
      ? await this.prisma.reviewFlag.findMany({ where: { subjectType: 'business', subjectId: { in: ids }, status: 'open' }, select: { subjectId: true, kind: true } })
      : [];
    const names = await this.staffNames(businesses.map((b) => b.accountAgentId));
    // Owner decision 5 Dec 2026: a business in "Team Lead check" says whose check it waits for.
    const checkRoutes = await businessCheckRoutes(this.prisma, businesses.filter(waitsForBusinessCheck));
    const rows = businesses.map((b) => {
      const open = b.vacancies.filter((v) => v.status === 'open');
      return {
        id: b.id,
        code: b.code,
        name: b.name,
        phone: b.phone,
        type: b.businessType,
        area: b.locality,
        // Owner, 20 Dec 2026 (cards): where the shop is and what it is hiring for.
        pincode: b.pincode,
        city: b.city,
        vacancyTrades: vacancyTrades(b.vacancies),
        status: b.pausedAt ? 'paused' : (b.verificationStatus ?? 'lead'),
        checkWaitingFor: checkRoutes.get(b.id)?.label ?? null,
        stage: businessStage({
          verificationStatus: b.verificationStatus,
          paused: Boolean(b.pausedAt),
          agreementSigned: b.agreements.length > 0,
          visited: b.visits.length > 0,
          visitAssigned: b.visitAssignments.length > 0,
          checkWaitingFor: checkRoutes.get(b.id)?.label ?? null,
          heldForBan: heldForPermanentBan(b),
        }),
        noDocuments: b.documentsStatus === 'no_documents',
        accountAgent: b.accountAgentId ? (names.get(b.accountAgentId) ?? null) : null,
        // Open (matching) only, as before; `vacancies` below is what the screens show.
        openVacancies: open.length,
        openPositions: open.reduce((s, v) => s + v.headcount, 0),
        vacancies: liveVacancyCount(b.vacancies),
        placements: b.placements.length,
        feesPaidPaise: sumPaise(b.payments.map((p) => p.amount)),
        lastVisitAt: b.visits[0]?.visitedAt.toISOString() ?? null,
        flags: [...(b.geofenceFlag ? ['geofence'] : []), ...flags.filter((f) => f.subjectId === b.id).map((f) => f.kind)],
        createdAt: b.createdAt.toISOString(),
      };
    });

    // Tiles and side panels describe the whole book of businesses, not the filtered page.
    const all = await this.prisma.business.findMany({
      where: q.businessScope ? { anonymisedAt: null, AND: [q.businessScope] } : { anonymisedAt: null },
      select: {
        id: true,
        businessType: true,
        locality: true,
        verificationStatus: true,
        documentsStatus: true,
        pausedAt: true,
        accountAgentId: true,
        agreements: { select: { signedAt: true }, orderBy: { signedAt: 'asc' }, take: 1 },
        placements: { where: { status: { in: LIVE_PLACEMENT } }, select: { id: true } },
        visits: { orderBy: { visitedAt: 'desc' }, take: 1, select: { visitedAt: true } },
      },
    });
    const active = all.filter((b) => b.verificationStatus === 'verified' && !b.pausedAt);
    const monthStart = istStartOfMonth(now);
    const openFlags = await this.prisma.reviewFlag.count({
      where: { subjectType: 'business', status: 'open', ...(q.businessScope ? { subjectId: { in: all.map((b) => b.id) } } : {}) },
    });
    const repeat = all.filter((b) => b.placements.length > 1).length;
    const withPlacements = all.filter((b) => b.placements.length > 0).length;
    const revisitBefore = new Date(now.getTime() - 30 * DAY_MS + 7 * DAY_MS);
    const agentNames = await this.staffNames(all.map((b) => b.accountAgentId));
    const listed = await attachLastContact(this.prisma, rows, (r) => ({ type: 'business', id: r.id }), { chatPeople: q.chatPeople });
    return {
      rows: listed,
      total,
      page: q.page.page,
      pageSize: q.page.pageSize,
      summary: {
        active: active.length,
        signedThisMonth: all.filter((b) => b.agreements[0] && b.agreements[0].signedAt >= monthStart).length,
        noDocuments: all.filter((b) => b.documentsStatus === 'no_documents').length,
        hiredMoreThanOnce: repeat,
        flags: openFlags,
        // Revisit every 30 days (guide: agent revisits); due this week = last visit 23+ days ago.
        revisitsDueThisWeek: active.filter((b) => !b.visits[0] || b.visits[0].visitedAt <= revisitBefore).length,
        repeatPercent: percent(repeat, withPlacements),
        withPlacements,
      },
      byType: countBy(all, (b) => b.businessType ?? 'other').slice(0, 6),
      byArea: countBy(all, (b) => b.locality).slice(0, 6),
      facets: {
        agents: [...agentNames.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
        areas: countBy(all, (b) => b.locality).map((a) => a.name),
        types: countBy(all, (b) => b.businessType).map((a) => a.name),
      },
    };
  }

  /** Owner decision 5 Dec 2026: whose check a business in "Team Lead check" waits for, and who onboarded it. */
  private async checkOf(b: Parameters<typeof businessCheckRoutes>[1][number] & { verificationStatus: string | null }) {
    if (!waitsForBusinessCheck(b)) return null;
    const route = (await businessCheckRoutes(this.prisma, [b])).get(b.id)!;
    return { to: route.to, name: route.name, label: route.label, onboardedBy: route.onboardedBy ? { name: route.onboardedBy.name, role: route.onboardedBy.role, ownerAccount: route.onboardedBy.ownerAccount } : null };
  }

  /**
   * Owner, 18 Dec 2026: "like how the Registration status is shown in CEO, same in Agent console." The
   * business's onboarding as the CEO's profile shows it (status and whose check, agreement, call-recording
   * consent, the automatic verification and proofs), with nothing else: no fee or GST percentages, no
   * no-bypass charge, no amount, no reasons for a pause or suspension, no photos. The caller checks who may
   * open the record (call agent: CallWorkService).
   */
  async registrationStatus(id: string, now: Date = new Date()) {
    const b = await this.prisma.business.findFirst({
      where: { OR: [{ id }, { code: id }] },
      include: {
        agreements: { orderBy: { signedAt: 'desc' }, take: 1 },
        ownerPhotos: { select: { kind: true, takenAt: true, takenVia: true, locationStatus: true } },
      },
    });
    if (!b) throw new NotFoundException(`Business '${id}' not found`);
    const [consent, names] = await Promise.all([
      this.prisma.consent.findFirst({ where: { subjectType: 'business', subjectId: b.id, purpose: 'call_recording' }, orderBy: { createdAt: 'desc' } }),
      this.staffNames([b.accountAgentId]),
    ]);
    const suspended = isBusinessSuspended(b, now);
    // Which owner photos exist is left out: the pictures open only for those who check them.
    const view = verificationView(b);
    const verification = { household: view.household, runsFromHome: view.runsFromHome, autoCheck: view.autoCheck, proofs: view.proofs, mapsPlaceName: view.mapsPlaceName, googleListing: view.googleListing, otherLicences: view.otherLicences };
    const agreement = b.agreements[0];
    return {
      id: b.id,
      code: b.code,
      name: b.name,
      status: b.pausedAt ? 'paused' : (b.verificationStatus ?? 'lead'),
      check: await this.checkOf(b),
      suspension: suspended ? { since: b.suspendedAt?.toISOString() ?? null, until: b.suspendedUntil?.toISOString() ?? null, permanent: !b.suspendedUntil } : null,
      noDocuments: b.documentsStatus === 'no_documents',
      accountAgent: b.accountAgentId ? { id: b.accountAgentId, name: names.get(b.accountAgentId) ?? null } : null,
      agreement: agreement
        ? { signedAt: agreement.signedAt.toISOString(), signedName: agreement.signedName, signedRole: agreement.signedRole, version: agreement.version, noBypassMonths: agreement.noBypassMonths }
        : null,
      callRecordingConsent: consent ? consent.granted && !consent.withdrawnAt : null,
      verification,
      createdAt: b.createdAt.toISOString(),
    };
  }

  async businessDetail(id: string, now: Date = new Date()) {
    const b = await this.prisma.business.findFirst({
      where: { OR: [{ id }, { code: id }] },
      include: {
        branches: true,
        agreements: { orderBy: { signedAt: 'desc' } },
        vacancies: { orderBy: { createdAt: 'desc' }, include: { _count: { select: { interviews: true, candidateIntroductions: true } } } },
        placements: { orderBy: { createdAt: 'desc' }, include: { jobSeeker: { select: { id: true, code: true, name: true } } } },
        payments: { where: { type: { in: BUSINESS_PAID_TYPES }, status: { in: RECEIVED_STATUSES } }, select: { amount: true } },
        visits: { orderBy: { visitedAt: 'desc' }, take: 10, include: { staff: { select: { name: true } } } },
        ownerPhotos: { select: { kind: true, takenAt: true, takenVia: true, locationStatus: true } },
        visitAssignments: { where: { status: 'assigned' }, select: { id: true }, take: 1 },
        candidateIntroductions: {
          orderBy: { shownAt: 'desc' },
          take: 50,
          include: { jobSeeker: { select: { id: true, code: true, name: true } }, shownBy: { select: { name: true } } },
        },
      },
    });
    if (!b) throw new NotFoundException(`Business '${id}' not found`);
    const policy = await this.pricing.current();
    const [interviews, history, consent, names, audited] = await Promise.all([
      this.prisma.interview.findMany({ where: { businessId: b.id }, select: { id: true, jobSeekerId: true, status: true, result: true, slotStartsAt: true } }),
      this.prisma.statusHistory.findMany({
        where: { subjectType: 'business', subjectId: b.id },
        orderBy: { changedAt: 'desc' },
        take: 30,
        include: { changedByStaff: { select: { name: true } } },
      }),
      this.prisma.consent.findFirst({ where: { subjectType: 'business', subjectId: b.id, purpose: 'call_recording' }, orderBy: { createdAt: 'desc' } }),
      this.staffNames([b.accountAgentId, b.leadCreatedByStaffId, b.verifiedByStaffId, ...b.vacancies.map((v) => v.capturedByStaffId)]),
      // C2-16 / C2-19: pause, suspension, zone and name changes are in the audit trail, not the status history.
      this.prisma.auditLog.findMany({
        where: { entityType: { in: ['business', 'Business'] }, entityCode: b.code, action: { in: BUSINESS_HISTORY_ACTIONS } },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: { action: true, before: true, after: true, reason: true, changedFields: true, createdAt: true, actor: { select: { name: true } } },
      }),
    ]);
    const introCount = await this.prisma.candidateIntroduction.count({
      where: { businessId: b.id, shownAt: { gte: new Date(now.getTime() - policy.noBypassMonths * 30 * DAY_MS) } },
    });
    const latestBySeeker = new Map<string, (typeof interviews)[number]>();
    for (const i of interviews) {
      // 4 Dec 2026: a time that was changed is the same interview; its latest time stands for it.
      if (i.status === 'rescheduled') continue;
      const prev = latestBySeeker.get(i.jobSeekerId);
      if (!prev || prev.slotStartsAt < i.slotStartsAt) latestBySeeker.set(i.jobSeekerId, i);
    }
    const placedSeekers = new Map(b.placements.map((p) => [p.jobSeeker.id, p]));
    const checkRoute = waitsForBusinessCheck(b) ? ((await businessCheckRoutes(this.prisma, [b])).get(b.id) ?? null) : null;
    const liveVacancies = liveVacancyCount(b.vacancies);
    return {
      id: b.id,
      code: b.code,
      name: b.name,
      legalName: b.legalName ?? b.gstLegalName,
      phone: b.phone,
      gstNumber: b.gstNumber,
      gstVerified: b.gstVerified,
      type: b.businessType,
      employeeCount: b.employeeCount,
      employeeCountBand: b.employeeCountBand,
      address: [b.shopNumber, b.street, b.landmark, b.locality, b.pincode].filter(Boolean).join(', ') || b.address,
      hasPin: b.latitude !== null && b.longitude !== null,
      city: b.city,
      // Rev 193: legal minimum wage zone (1 Greater Bengaluru, 2 other corporations / district HQs, 3 rest of Karnataka).
      minimumWageZone: b.minimumWageZone,
      minimumWageZoneSource: b.minimumWageZoneSource,
      contact: { name: b.ownerName, role: b.contactRole, phone: b.phone, verified: b.phoneVerified },
      branches: b.branches.map((br) => ({ id: br.id, name: br.name, locality: br.locality, contact: br.contactPersonName })),
      accountAgent: b.accountAgentId ? { id: b.accountAgentId, name: names.get(b.accountAgentId) ?? null, since: b.accountAgentAssignedAt?.toISOString() ?? null } : null,
      heardFrom: b.heardFrom,
      leadChannel: b.leadChannel,
      status: b.pausedAt ? 'paused' : (b.verificationStatus ?? 'lead'),
      // Owner decision 5 Dec 2026: whose check a business in "Team Lead check" waits for, and who onboarded it.
      check: checkRoute
        ? { to: checkRoute.to, name: checkRoute.name, label: checkRoute.label, onboardedBy: checkRoute.onboardedBy ? { name: checkRoute.onboardedBy.name, role: checkRoute.onboardedBy.role, ownerAccount: checkRoute.onboardedBy.ownerAccount } : null }
        : null,
      // 18 Dec 2026 (owner): what is really happening ("Visited · waiting for owner to sign"), from the facts.
      stage: businessStage({
        verificationStatus: b.verificationStatus,
        paused: Boolean(b.pausedAt),
        agreementSigned: b.agreements.length > 0,
        visited: b.visits.length > 0,
        visitAssigned: b.visitAssignments.length > 0,
        checkWaitingFor: checkRoute?.label ?? null,
        heldForBan: heldForPermanentBan(b),
      }),
      pausedAt: b.pausedAt?.toISOString() ?? null,
      pauseReason: b.pauseReason,
      // D6 (rev 176): CEO suspension (30–90 days or permanent).
      suspension: isBusinessSuspended(b, now)
        ? { since: b.suspendedAt?.toISOString() ?? null, until: b.suspendedUntil?.toISOString() ?? null, permanent: !b.suspendedUntil, reason: b.suspensionReason }
        : null,
      noDocuments: b.documentsStatus === 'no_documents',
      // 25 Nov (rev 211): the automatic verification, proofs and owner photos (pictures via owner-photos).
      verification: verificationView(b),
      createdAt: b.createdAt.toISOString(),
      tiles: {
        openVacancies: b.vacancies.filter((v) => v.status === 'open').length,
        openPositions: b.vacancies.filter((v) => v.status === 'open').reduce((s, v) => s + v.headcount, 0),
        // 18 Dec 2026 (owner): every live vacancy, open or still waiting for the owner or the check.
        vacancies: liveVacancies,
        candidatesShown: introCount,
        noBypassMonths: policy.noBypassMonths,
        interviews: interviews.filter((i) => i.status !== 'rescheduled').length,
        placements: b.placements.filter((p) => LIVE_PLACEMENT.includes(p.status)).length,
        feesPaidPaise: sumPaise(b.payments.map((p) => p.amount)),
        replacementsUsed: b.placements.filter((p) => p.replacementNumber > 0).length,
      },
      agreement: b.agreements[0]
        ? {
            signedAt: b.agreements[0].signedAt.toISOString(),
            signedName: b.agreements[0].signedName,
            signedRole: b.agreements[0].signedRole,
            version: b.agreements[0].version,
            feePercent: b.agreements[0].feePercent,
            gstPercent: b.agreements[0].gstPercent,
            noBypassMonths: b.agreements[0].noBypassMonths,
            noBypassPenaltyPercent: b.agreements[0].noBypassPenaltyPercent,
          }
        : null,
      callRecordingConsent: consent ? consent.granted && !consent.withdrawnAt : null,
      vacancies: b.vacancies.map((v) => ({
        id: v.id,
        code: v.code,
        role: v.roleTitle ?? v.tradeSkill,
        headcount: v.headcount,
        salaryMinPaise: v.salaryMinPaise,
        salaryMaxPaise: v.salaryMaxPaise,
        belowLegalMinimum: v.belowLegalMinimum,
        confirmed: Boolean(v.confirmedAt),
        confirmationMethod: v.confirmationMethod,
        openDays: daysSince(v.createdAt, now),
        status: v.status,
        interviews: v._count.interviews,
      })),
      introductions: b.candidateIntroductions.map((ci) => {
        const interview = latestBySeeker.get(ci.jobSeekerId);
        const placement = placedSeekers.get(ci.jobSeekerId);
        return {
          at: ci.shownAt.toISOString(),
          jobSeeker: ci.jobSeeker,
          shownBy: ci.shownBy.name,
          channel: ci.channel,
          outcome: placement ? `placed_${placement.status}` : interview ? (interview.result ?? interview.status) : 'shown',
        };
      }),
      visits: b.visits.map((v) => ({
        // The id opens the visit's photos (GET .../businesses/:id/visits/:visitId/photos, signed links only).
        id: v.id,
        at: v.visitedAt.toISOString(),
        by: v.staff?.name ?? null,
        purpose: v.purpose,
        geofenceFlag: v.geofenceFlag,
        hasSelfie: Boolean(v.selfieUrl),
        hasBoardPhoto: Boolean(v.boardPhotoPath),
        photoLive: v.photoLive,
      })),
      history: [
        ...history.map((h) => ({ at: h.changedAt.toISOString(), status: h.toStatus, by: h.changedByStaff?.name ?? null, reason: h.reason })),
        ...(audited ?? []).map(businessAuditHistoryRow).filter((r): r is AuditHistoryRow => r !== null),
      ].sort((x, y) => y.at.localeCompare(x.at)),
    };
  }

  /** Leads to visit, agreements to sign and Team Lead reviews (C-Biz-Pending). */
  async waiting(now: Date = new Date()) {
    const businesses = await this.prisma.business.findMany({
      where: { anonymisedAt: null, verificationStatus: { in: ['lead', 'pending_visit', 'pending_tl_check'] } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        code: true,
        name: true,
        locality: true,
        verificationStatus: true,
        leadChannel: true,
        leadCreatedByStaffId: true,
        accountAgentId: true,
        inPersonOnboardedAt: true,
        createdAt: true,
        businessType: true,
        autoCheckStatus: true,
        autoCheckReasons: true,
        autoCheckDistanceMeters: true,
        appCheckStatus: true,
        agreements: { select: { id: true }, take: 1 },
        visitAssignments: {
          where: { status: { in: ['pending', 'assigned'] } },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, status: true, suggestedStaffId: true, assignedStaffId: true },
        },
        candidateIntroductions: { select: { id: true }, take: 1 },
      },
    });
    const names = await this.staffNames(
      businesses.flatMap((b) => [b.leadCreatedByStaffId, b.accountAgentId, b.visitAssignments[0]?.suggestedStaffId, b.visitAssignments[0]?.assignedStaffId]),
    );
    const checkRoutes = await businessCheckRoutes(this.prisma, businesses.filter(waitsForBusinessCheck));
    // 27 Dec 2026: with the business check off a signed business waits for nothing, so it is not in this list.
    const rows = businesses.filter((b) => !noCheckLeft(b, b.agreements.length > 0)).map((b) => {
      const assignment = b.visitAssignments[0] ?? null;
      let waitingFor: string;
      // 25 Nov (rev 211, B5): only households wait for a verification visit; every other business
      // waits for its agreement (with the owner photos), then the automatic check decides.
      // 18 Dec 2026 (owner: no Team Lead check): a signed business whose check failed and that no field
      // agent has proven yet waits in pending_visit for the verification visit.
      const household = isHouseholdBusiness(b.businessType);
      if (waitsForBusinessCheck(b)) waitingFor = 'tl_review';
      // Check off: what is left is an owner who has not signed (or one staff turned down on the app's shop call).
      else if (!businessCheckRequired()) waitingFor = b.agreements.length ? 'auto_check' : 'agreement';
      else if (!household && !b.agreements.length) waitingFor = 'agreement';
      else if (!household && b.verificationStatus === 'pending_visit') waitingFor = 'visit';
      else if (!household) waitingFor = 'auto_check';
      else if (!b.agreements.length && b.inPersonOnboardedAt === null && b.verificationStatus === 'pending_visit') waitingFor = 'agreement';
      else waitingFor = 'visit';
      const failed = Array.isArray(b.autoCheckReasons)
        ? (b.autoCheckReasons as Array<{ ok?: boolean; detail?: string }>).filter((r) => r && r.ok === false).map((r) => String(r.detail ?? ''))
        : [];
      return {
        id: b.id,
        code: b.code,
        name: b.name,
        area: b.locality,
        cameFrom: b.inPersonOnboardedAt ? 'in_person' : (b.leadChannel ?? 'call_agent_lead'),
        cameBy: (b.inPersonOnboardedAt ? names.get(b.accountAgentId ?? '') : names.get(b.leadCreatedByStaffId ?? '')) ?? null,
        since: b.createdAt.toISOString(),
        waitingDays: daysSince(b.createdAt, now),
        waitingFor,
        // Owner decision 5 Dec 2026: "Waiting for the CEO's check" / "… the Team Lead's check (name)".
        checkWaitingFor: checkRoutes.get(b.id)?.label ?? null,
        checkTo: checkRoutes.get(b.id)?.to ?? null,
        agreementSigned: b.agreements.length > 0,
        household,
        autoCheck: b.autoCheckStatus ? { status: b.autoCheckStatus, failed, distanceMeters: b.autoCheckDistanceMeters } : null,
        candidatesShown: b.candidateIntroductions.length > 0,
        assignment: assignment
          ? {
              id: assignment.id,
              status: assignment.status,
              suggested: assignment.suggestedStaffId ? { id: assignment.suggestedStaffId, name: names.get(assignment.suggestedStaffId) ?? null } : null,
              assigned: assignment.assignedStaffId ? { id: assignment.assignedStaffId, name: names.get(assignment.assignedStaffId) ?? null } : null,
            }
          : null,
      };
    });
    const fieldAgents = await this.prisma.staff.findMany({ where: { role: 'field_agent', status: 'active' }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
    return { rows, fieldAgents };
  }

  /** Who was shown to which business, and when — never edited (C-Introductions). */
  async introductions(q: ListQuery) {
    const policy = await this.pricing.current();
    const and: Prisma.CandidateIntroductionWhereInput[] = [];
    const shown = dateFilter(q.range);
    if (shown) and.push({ shownAt: shown });
    if (q.search) {
      and.push({
        OR: [
          { business: { name: contains(q.search) } },
          { business: { code: contains(q.search) } },
          { jobSeeker: { name: contains(q.search) } },
          { jobSeeker: { code: contains(q.search) } },
        ],
      });
    }
    const where: Prisma.CandidateIntroductionWhereInput = and.length ? { AND: and } : {};
    const intros = await this.prisma.candidateIntroduction.findMany({
      where,
      orderBy: { shownAt: 'desc' },
      take: 5000,
      include: {
        business: { select: { id: true, code: true, name: true } },
        jobSeeker: { select: { id: true, code: true, name: true } },
        vacancy: { select: { code: true, tradeSkill: true } },
        shownBy: { select: { name: true } },
      },
    });
    const pairs = intros.map((i) => ({ businessId: i.businessId, jobSeekerId: i.jobSeekerId }));
    const [interviews, placements, bypass] = pairs.length
      ? await Promise.all([
          this.prisma.interview.findMany({
            where: { OR: pairs.slice(0, 2000) },
            select: { businessId: true, jobSeekerId: true, status: true, result: true, slotStartsAt: true },
          }),
          this.prisma.placement.findMany({ where: { OR: pairs.slice(0, 2000) }, select: { businessId: true, jobSeekerId: true, status: true } }),
          this.prisma.reviewFlag.findMany({
            where: { kind: { in: ['bypass_suspected', 'interview_result_mismatch'] }, status: 'open', subjectType: 'job_seeker', subjectId: { in: intros.map((i) => i.jobSeekerId) } },
            select: { subjectId: true },
          }),
        ])
      : [[], [], []];
    const key = (b: string, j: string) => `${b}:${j}`;
    const interviewMap = new Map<string, (typeof interviews)[number]>();
    for (const i of interviews) {
      const k = key(i.businessId, i.jobSeekerId);
      const prev = interviewMap.get(k);
      if (!prev || prev.slotStartsAt < i.slotStartsAt) interviewMap.set(k, i);
    }
    const placementMap = new Map(placements.map((p) => [key(p.businessId, p.jobSeekerId), p]));
    const bypassSet = new Set(bypass.map((b) => b.subjectId));
    let rows = intros.map((i) => {
      const k = key(i.businessId, i.jobSeekerId);
      const placement = placementMap.get(k);
      const interview = interviewMap.get(k);
      const outcome = introductionOutcome({ bypassSuspected: bypassSet.has(i.jobSeekerId), placed: Boolean(placement), interview: interview ?? null });
      const until = new Date(i.shownAt);
      until.setUTCMonth(until.getUTCMonth() + policy.noBypassMonths);
      return {
        id: i.id,
        at: i.shownAt.toISOString(),
        business: i.business,
        jobSeeker: i.jobSeeker,
        trade: i.vacancy.tradeSkill,
        vacancyCode: i.vacancy.code,
        channel: i.channel,
        shownBy: i.shownBy.name,
        noBypassUntil: until.toISOString(),
        outcome,
      };
    });
    if (q.outcome) rows = rows.filter((r) => r.outcome === q.outcome);
    const total = rows.length;
    return {
      rows: rows.slice(q.page.skip, q.page.skip + q.page.pageSize),
      total,
      page: q.page.page,
      pageSize: q.page.pageSize,
      summary: {
        shown: total,
        selected: rows.filter((r) => r.outcome === 'selected').length,
        notSelected: rows.filter((r) => r.outcome === 'not_selected').length,
        bypassSuspected: rows.filter((r) => r.outcome === 'bypass_suspected').length,
        noBypassMonths: policy.noBypassMonths,
      },
    };
  }

  // ---------------------------------------------------------------- vacancies

  async listVacancies(q: ListQuery, now: Date = new Date()) {
    const and: Prisma.VacancyWhereInput[] = [];
    if (q.vacancyScope) and.push(q.vacancyScope);
    const scoped = (where: Prisma.VacancyWhereInput): Prisma.VacancyWhereInput => (q.vacancyScope ? { AND: [where, q.vacancyScope] } : where);
    const created = dateFilter(q.range);
    if (created) and.push({ createdAt: created });
    if (q.search) {
      and.push({ OR: [{ code: contains(q.search) }, { tradeSkill: contains(q.search) }, { roleTitle: contains(q.search) }, { business: { name: contains(q.search) } }] });
    }
    const status = q.status ?? 'open';
    if (status === 'open') and.push({ status: 'open' });
    if (status === 'filled') and.push({ status: 'filled' });
    if (status === 'closed') and.push({ status: 'cancelled' });
    if (status === 'draft') and.push({ status: { notIn: ['open', 'filled', 'cancelled'] } });
    // The tiles' own rows (clicking a tile sets its filter; same rules as the tiles).
    if (status === 'replacement') and.push({ status: 'open', replacementForPlacementId: { not: null } });
    if (status === 'below_minimum') and.push({ status: 'open', belowLegalMinimum: true });
    if (q.trade) and.push({ tradeSkill: { equals: q.trade, mode: 'insensitive' } });
    if (q.area) and.push({ OR: [{ locality: { equals: q.area, mode: 'insensitive' } }, { business: { locality: { equals: q.area, mode: 'insensitive' } } }] });
    if (q.age === 'over_15') and.push({ createdAt: { lte: new Date(now.getTime() - 15 * DAY_MS) } });
    const where: Prisma.VacancyWhereInput = and.length ? { AND: and } : {};
    const [total, vacancies] = await Promise.all([
      this.prisma.vacancy.count({ where }),
      this.prisma.vacancy.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        skip: q.page.skip,
        take: q.page.pageSize,
        include: {
          business: { select: { id: true, name: true, locality: true } },
          _count: { select: { interviews: true } },
        },
      }),
    ]);
    const trades = await loadTradeResolver(this.prisma);
    const pool = await this.poolByTrade(trades);
    const filledRows = vacancies.length
      ? await this.prisma.placement.groupBy({ by: ['vacancyId'], where: { vacancyId: { in: vacancies.map((v) => v.id) }, ...FILLS_A_SEAT }, _count: { _all: true } })
      : [];
    const filledBy = new Map(filledRows.map((r) => [r.vacancyId, r._count._all]));
    // 5 Dec (browser test N3): "Shown" counts job seekers shown to the owner, once each — the
    // same number as the vacancy page's "Shown to owner" (an introduction can repeat).
    const intros = vacancies.length
      ? await this.prisma.candidateIntroduction.groupBy({ by: ['vacancyId', 'jobSeekerId'], where: { vacancyId: { in: vacancies.map((v) => v.id) } } })
      : [];
    const shownBy = new Map<string, number>();
    for (const row of intros) if (row.vacancyId) shownBy.set(row.vacancyId, (shownBy.get(row.vacancyId) ?? 0) + 1);
    const rows = vacancies.map((v) => ({
      id: v.id,
      code: v.code,
      trade: v.tradeSkill,
      role: v.roleTitle ?? v.tradeSkill,
      headcount: v.headcount,
      filled: filledBy.get(v.id) ?? 0,
      business: v.business,
      area: v.locality ?? v.business.locality,
      salaryMinPaise: v.salaryMinPaise,
      salaryMaxPaise: v.salaryMaxPaise,
      salaryPeriod: v.salaryPeriod,
      belowLegalMinimum: v.belowLegalMinimum,
      // Below the minimum only warns (1 Dec): the owner was told and ticked, so it can be live (B7, 5 Dec).
      ownerToldMinimumWage: v.belowLegalMinimum ? v.ownerToldMinimumWage === true : false,
      replacement: Boolean(v.replacementForPlacementId),
      openDays: daysSince(v.createdAt, now),
      // Active, paid job seekers in the same trade (the matching page narrows by distance, salary and shift).
      matches: pool.get(trades.key(v.tradeSkill)) ?? 0,
      shown: shownBy.get(v.id) ?? 0,
      interviews: v._count.interviews,
      status: v.status,
      createdAt: v.createdAt.toISOString(),
    }));

    const [open, filledInMonth, closedInMonth, below] = await Promise.all([
      this.prisma.vacancy.findMany({
        where: scoped({ status: 'open' }),
        select: { tradeSkill: true, headcount: true, createdAt: true, replacementForPlacementId: true, salaryMaxPaise: true, businessId: true, locality: true },
      }),
      this.prisma.placement.findMany({
        // 1 Dec (owner): filled once the fee is paid, so time to fill runs to the payment.
        where: { paidAt: { gte: istStartOfMonth(now) }, status: { in: LIVE_PLACEMENT }, ...(q.vacancyScope ? { vacancy: q.vacancyScope } : {}) },
        select: { paidAt: true, vacancyId: true, vacancy: { select: { createdAt: true, tradeSkill: true } } },
      }),
      this.prisma.vacancy.count({ where: scoped({ status: 'cancelled', updatedAt: { gte: istStartOfMonth(now) } }) }),
      this.prisma.vacancy.count({ where: scoped({ status: 'open', belowLegalMinimum: true }) }),
    ]);
    // One "time to fill" for the CEO, C-Vacancies and the Manager (days-to-fill.ts).
    const averageFill = await averageDaysToFill(this.prisma, filledInMonth);
    const byTrade = await averageDaysToFillBy(this.prisma, filledInMonth, (f) => (f as (typeof filledInMonth)[number]).vacancy.tradeSkill);
    const openTrades = countBy(open, (v) => v.tradeSkill);
    const shortTrades = openTrades.filter((t) => (pool.get(t.name.toLowerCase()) ?? 0) < t.count).map((t) => t.name);
    const overdueResults = await this.prisma.interview.findMany({
      // Scoped like the rest of the list: a Manager or Team Lead sees only his own vacancies' owners.
      where: { status: { in: ['confirmed', 'completed', 'no_result'] }, result: null, resultDueAt: { lt: now }, ...(q.vacancyScope ? { vacancy: q.vacancyScope } : {}) },
      select: { business: { select: { name: true } } },
    });
    const slowOwners = countBy(overdueResults, (i) => i.business.name);
    // Standard row: the last call and chat line of the vacancy's business.
    const contact = await loadLastContact(this.prisma, [...new Set(rows.map((r) => r.business.id))].map((id) => ({ type: 'business' as const, id })), { chatPeople: q.chatPeople });
    const listedVacancies = rows.map((r) => ({ ...r, lastContact: contact.get(contactKey('business', r.business.id)) ?? null }));
    return {
      rows: listedVacancies,
      total,
      page: q.page.page,
      pageSize: q.page.pageSize,
      summary: {
        open: open.length,
        openPositions: open.reduce((s, v) => s + v.headcount, 0),
        openOver15Days: open.filter((v) => daysSince(v.createdAt, now) > 15).length,
        replacements: open.filter((v) => v.replacementForPlacementId).length,
        averageDaysToFill: averageFill,
        fillRatePercent: percent(filledInMonth.length, filledInMonth.length + closedInMonth),
        belowLegalMinimum: below,
      },
      whyOpen: { shortTrades: shortTrades.slice(0, 4), slowOwners: slowOwners.slice(0, 3).map((s) => s.name), slowOwnerCount: slowOwners.length },
      timeToFillByTrade: [...byTrade.entries()].map(([trade, days]) => ({ trade, days })).sort((a, b) => a.days - b.days).slice(0, 8),
      facets: { trades: openTrades.map((t) => t.name), areas: countBy(open, (v) => v.locality).map((a) => a.name) },
    };
  }

  /** Job seekers in the pool (paid, active, not placed; inPool) by trade (lower-cased), any of their trades. */
  /** Paid, active job seekers per trade, keyed by the listed trade's name (same work counts as one). */
  async poolByTrade(resolver: TradeResolver): Promise<Map<string, number>> {
    const trades = await this.prisma.jobSeekerTrade.findMany({
      where: { jobSeeker: { ...inPool(), anonymisedAt: null } },
      select: { trade: true },
    });
    const map = new Map<string, number>();
    for (const t of trades) map.set(resolver.key(t.trade), (map.get(resolver.key(t.trade)) ?? 0) + 1);
    return map;
  }

  async vacancyDetail(id: string, now: Date = new Date()) {
    const v = await this.prisma.vacancy.findFirst({
      where: { OR: [{ id }, { code: id }] },
      include: {
        business: { select: { id: true, code: true, name: true, locality: true } },
        capturedBy: { select: { name: true, role: true } },
        candidateIntroductions: { orderBy: { shownAt: 'desc' }, include: { jobSeeker: { select: { id: true, code: true, name: true, dateOfBirth: true, locality: true } } } },
        interviews: {
          orderBy: { slotStartsAt: 'desc' },
          include: { jobSeeker: { select: { id: true, code: true, name: true } } },
        },
        placements: { select: { id: true, code: true, status: true, paidAt: true, jobSeeker: { select: { name: true } } } },
      },
    });
    if (!v) throw new NotFoundException(`Vacancy '${id}' not found`);
    const filled = await this.prisma.placement.count({ where: { vacancyId: v.id, ...FILLS_A_SEAT } });
    const trades = await loadTradeResolver(this.prisma);
    const pool = await this.poolByTrade(trades);
    const history = await this.prisma.statusHistory.findMany({
      where: { subjectType: 'vacancy', subjectId: v.id },
      orderBy: { changedAt: 'desc' },
      take: 30,
      include: { changedByStaff: { select: { name: true } } },
    });
    const seen = new Set<string>();
    const candidates: { id: string; code: string; name: string; locality: string | null; age: number | null; status: string; at: string }[] = [];
    for (const i of v.interviews) {
      if (seen.has(i.jobSeeker.id)) continue;
      seen.add(i.jobSeeker.id);
      candidates.push({ id: i.jobSeeker.id, code: i.jobSeeker.code, name: i.jobSeeker.name, locality: null, age: null, status: i.result ?? i.status, at: i.slotStartsAt.toISOString() });
    }
    for (const ci of v.candidateIntroductions) {
      if (seen.has(ci.jobSeeker.id)) continue;
      seen.add(ci.jobSeeker.id);
      const dob = ci.jobSeeker.dateOfBirth;
      candidates.push({
        id: ci.jobSeeker.id,
        code: ci.jobSeeker.code,
        name: ci.jobSeeker.name,
        locality: ci.jobSeeker.locality,
        age: dob ? Math.floor((now.getTime() - dob.getTime()) / (365.25 * DAY_MS)) : null,
        status: 'shown',
        at: ci.shownAt.toISOString(),
      });
    }
    return {
      id: v.id,
      code: v.code,
      status: v.status,
      business: v.business,
      trade: v.tradeSkill,
      role: v.roleTitle ?? v.tradeSkill,
      description: v.description,
      headcount: v.headcount,
      /** Openings filled: placements paid for and still in the seat (4 Dec 2026). */
      filled,
      salaryMinPaise: v.salaryMinPaise,
      salaryMaxPaise: v.salaryMaxPaise,
      salaryPeriod: v.salaryPeriod,
      belowLegalMinimum: v.belowLegalMinimum,
      ownerToldMinimumWage: v.ownerToldMinimumWage,
      legalMinimumPaise: v.legalMinimumPaise,
      shift: v.shift,
      workingHours: v.workingHours,
      weeklyOff: v.weeklyOff,
      extras: v.extras,
      locality: v.locality ?? v.business.locality,
      confirmedAt: v.confirmedAt?.toISOString() ?? null,
      confirmationMethod: v.confirmationMethod,
      confirmedByName: v.confirmedByName,
      capturedBy: v.capturedBy,
      replacementFor: v.replacementForPlacementId,
      openDays: daysSince(v.createdAt, now),
      createdAt: v.createdAt.toISOString(),
      tiles: {
        matching: pool.get(trades.key(v.tradeSkill)) ?? 0,
        shown: new Set(v.candidateIntroductions.map((c) => c.jobSeekerId)).size,
        interviews: v.interviews.length,
        openDays: daysSince(v.createdAt, now),
      },
      candidates,
      placements: v.placements.map((p) => ({ id: p.id, code: p.code, status: p.status, name: p.jobSeeker.name })),
      history: history.map((h) => ({ at: h.changedAt.toISOString(), status: h.toStatus, by: h.changedByStaff?.name ?? null, reason: h.reason })),
    };
  }

  // ---------------------------------------------------------------- interviews

  async interviews(range: DateRange, now: Date = new Date(), scope?: Prisma.InterviewWhereInput, chatPeople?: string[] | null) {
    // 23 Dec 2026: an interview of a banned job seeker is in none of these lists or counts.
    const scoped = (where: Prisma.InterviewWhereInput): Prisma.InterviewWhereInput => ({ AND: [where, SEEKER_NOT_BANNED, ...(scope ? [scope] : [])] });
    const include = {
      jobSeeker: { select: { id: true, code: true, name: true } },
      business: { select: { id: true, code: true, name: true, ownerName: true } },
      vacancy: { select: { id: true, code: true, tradeSkill: true, interviewType: true } },
      // 4 Dec 2026: a changed time shows "Rescheduled to <time>" and the earlier time it replaced.
      rescheduledTo: { select: { id: true, code: true, slotStartsAt: true, status: true } },
      rescheduledFrom: { select: { id: true, code: true, slotStartsAt: true } },
    } satisfies Prisma.InterviewInclude;
    const [inRange, resultsPending, mismatches, awaiting, noShowsWeek] = await Promise.all([
      this.prisma.interview.findMany({
        where: scoped({ slotStartsAt: { gte: range.from, lte: range.to }, status: { not: 'cancelled' } }),
        orderBy: { slotStartsAt: 'asc' },
        take: 2000,
        include,
      }),
      this.prisma.interview.findMany({
        where: scoped({ result: null, status: { in: ['confirmed', 'completed', 'no_result'] }, slotEndsAt: { lte: now } }),
        orderBy: { resultDueAt: 'asc' },
        take: 200,
        include,
      }),
      this.prisma.interview.findMany({
        where: scoped({ result: 'not_selected', candidateCheckAnswer: 'offered_yes' }),
        orderBy: { candidateCheckAt: 'desc' },
        take: 200,
        include,
      }),
      this.prisma.interview.findMany({ where: scoped({ status: 'offered', replyDueAt: { gte: now }, needsNewTimeAt: null }), orderBy: { replyDueAt: 'asc' }, take: 200, include }),
      this.prisma.interview.count({ where: scoped({ status: 'no_show', slotStartsAt: { gte: new Date(now.getTime() - 7 * DAY_MS), lte: now } }) }),
    ]);
    // 12 Dec 2026: who recorded each result (the agent or the field agent), so the lead sees how it was recorded.
    const recorderIds = [...inRange, ...resultsPending].map((i) => i.resultRecordedByStaffId);
    const agentIds = [...inRange.filter((i) => i.agentAttendanceRequired).map((i) => i.proposedByStaffId), ...recorderIds];
    const names = await this.staffNames(agentIds);
    const matchmaker = await matchmakerWaitingCounts(this.prisma, now, { interview: scope, placement: scope ? { interview: scope } : undefined });
    const todayStart = new Date(now.getTime() - ((now.getTime() + 5.5 * 3600 * 1000) % DAY_MS));
    const todayEnd = new Date(todayStart.getTime() + DAY_MS - 1);
    const todays = await this.prisma.interview.count({ where: scoped({ slotStartsAt: { gte: todayStart, lte: todayEnd }, status: { notIn: ['cancelled', 'rescheduled', 'declined'] } }) });
    // 12 Dec 2026: resultDueAt is the next morning's chase time, so today's chase list is the ones whose chase falls today.
    const dueToday = resultsPending.filter((i) => i.resultDueAt >= todayStart && i.resultDueAt <= todayEnd).length;
    // Standard row: the candidate's last call and chat line (words and times only).
    const seekerIds = [...new Set([...inRange, ...resultsPending, ...mismatches, ...awaiting].map((i) => i.jobSeeker.id))];
    const contacts = await loadLastContact(this.prisma, seekerIds.map((id) => ({ type: 'job_seeker' as const, id })), { chatPeople });
    const map = (i: (typeof inRange)[number]) => ({
      lastContact: (contacts.get(contactKey('job_seeker', i.jobSeeker.id)) ?? null) as LastContact | null,
      id: i.id,
      code: i.code,
      slotStartsAt: i.slotStartsAt.toISOString(),
      slotEndsAt: i.slotEndsAt.toISOString(),
      jobSeeker: i.jobSeeker,
      trade: i.vacancy.tradeSkill,
      vacancy: { id: i.vacancy.id, code: i.vacancy.code },
      business: { id: i.business.id, code: i.business.code, name: i.business.name },
      owner: i.business.ownerName,
      // 30 Nov: the interview's own type first (an in-shop call read "Walk in", the vacancy's default).
      type: i.interviewType ?? (i.agentAttendanceRequired ? 'in_person' : (i.vacancy.interviewType ?? 'walk_in')),
      fieldAgent: i.agentAttendanceRequired ? (names.get(i.proposedByStaffId) ?? null) : null,
      status: i.status,
      result: i.result,
      resultDueAt: i.resultDueAt.toISOString(),
      // A moved or cancelled interview, or one waiting for a new time, has no result to wait for.
      overdue: !i.result && i.resultDueAt < now && !['rescheduled', 'cancelled'].includes(i.status) && !i.needsNewTimeAt,
      resultRequestSentAt: i.resultRequestSentAt?.toISOString() ?? null,
      resultRecordedAt: i.resultRecordedAt?.toISOString() ?? null,
      // owner_link, owner_app, field_otp, agent_otp or agent_call; older rows read as owner_link or field_otp.
      resultSource: effectiveResultSource(i),
      resultRecordedBy: i.resultRecordedByStaffId ? (names.get(i.resultRecordedByStaffId) ?? null) : null,
      // The agent's own note of a call-recorded result (agent_call only), for the lead to read.
      resultNote: i.resultSource === RESULT_SOURCE_AGENT_CALL ? i.resultNote : null,
      offerSentAt: i.offerSentAt.toISOString(),
      replyDueAt: i.replyDueAt.toISOString(),
      candidateCheckAnswer: i.candidateCheckAnswer,
      rescheduledTo: i.rescheduledTo ? { id: i.rescheduledTo.id, code: i.rescheduledTo.code, slotStartsAt: i.rescheduledTo.slotStartsAt.toISOString(), status: i.rescheduledTo.status } : null,
      rescheduledFrom: i.rescheduledFrom ? { id: i.rescheduledFrom.id, code: i.rescheduledFrom.code, slotStartsAt: i.rescheduledFrom.slotStartsAt.toISOString() } : null,
      rescheduleAskedBy: i.rescheduleAskedBy,
      rescheduleReason: i.rescheduleReason,
      rescheduleCount: i.rescheduleCount,
      cancelReason: i.cancelReason,
      needsNewTime: Boolean(i.needsNewTimeAt),
    });
    return {
      summary: {
        today: todays,
        inRange: inRange.length,
        resultsDueToday: dueToday,
        resultsOverdue: resultsPending.filter((i) => i.resultDueAt < now).length,
        mismatches: mismatches.length,
        awaitingReply: awaiting.length,
        noShowsThisWeek: noShowsWeek,
        // Counts and ages only (no rupees): results still missing more than 24 h after the slot, fees unpaid after 24 h.
        resultsOlderThan24h: matchmaker.resultsWaiting.olderThan24hCount,
        oldestResultWaitingDays: matchmaker.resultsWaiting.oldestDays,
        feesUnpaid: matchmaker.feeUnpaid.count,
        feesUnpaidPast24h: matchmaker.feeUnpaid.pastWindowCount,
        oldestFeeUnpaidDays: matchmaker.feeUnpaid.oldestDays,
      },
      rows: inRange.map(map),
      resultsPending: resultsPending.map(map),
      mismatches: mismatches.map(map),
      awaitingReply: awaiting.map(map),
    };
  }
}

export interface VacancyTrade {
  trade: string;
  positions: number;
  /** 21 Dec 2026 (owner): what the business offers for this trade, paise; null when no vacancy of the trade says. */
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
}

/**
 * "Cook × 2 · Helper × 1": the trades of a business's live vacancies with their positions, most positions first.
 * 21 Dec 2026 (owner): each trade carries its offered salary (lowest minimum, highest maximum). The same trade at a
 * different salary period (monthly vs daily) is a separate row, so a daily and a monthly figure are never mixed.
 */
export function vacancyTrades(
  vacancies: Array<{ tradeSkill: string; roleTitle?: string | null; headcount: number; salaryMinPaise?: number | null; salaryMaxPaise?: number | null; salaryPeriod?: string | null }>,
): VacancyTrade[] {
  const by = new Map<string, VacancyTrade>();
  for (const v of vacancies) {
    const name = (v.roleTitle?.trim() || v.tradeSkill).trim();
    const period = v.salaryPeriod?.trim() || null;
    const key = `${name.toLowerCase()}|${period ?? ''}`;
    const row = by.get(key) ?? { trade: name, positions: 0, salaryMinPaise: null, salaryMaxPaise: null, salaryPeriod: period };
    row.positions += Math.max(1, v.headcount);
    const min = v.salaryMinPaise ?? null;
    const max = v.salaryMaxPaise ?? v.salaryMinPaise ?? null;
    if (min !== null) row.salaryMinPaise = row.salaryMinPaise === null ? min : Math.min(row.salaryMinPaise, min);
    if (max !== null) row.salaryMaxPaise = row.salaryMaxPaise === null ? max : Math.max(row.salaryMaxPaise, max);
    by.set(key, row);
  }
  return [...by.values()].sort((a, b) => b.positions - a.positions || a.trade.localeCompare(b.trade));
}
