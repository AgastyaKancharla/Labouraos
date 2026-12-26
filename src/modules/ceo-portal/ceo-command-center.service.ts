import { matchmakerWaitingCounts } from '../vacancy/matchmaker-waiting';
import { AUTHENTICATOR_ROLES } from '../../common/auth/sign-in-roles';
import { averageDaysToFill } from './days-to-fill';
import { loadTradeResolver } from '../trade/related-trades';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PricingService } from '../pricing/pricing.service';
import { RefundService } from '../refund/refund.service';
import { MoneyAtRiskService } from '../target/money-at-risk.service';
import { CeoMoneyService, MONEY_IN_TYPES, RECEIVED_PAYMENT_SELECT, summariseReceived, withBypassCharges } from './ceo-money.service';
import { CeoJobSeekersService, ENDED_STATUSES } from './ceo-job-seekers.service';
import { CeoBusinessesService } from './ceo-businesses.service';
import { jobSeekerFunnel } from './job-seeker-funnel';
import { bankNotLinked } from './bank-not-linked';
import { callSplit } from './call-split';
import { missedInPeriod, missedWaiting } from '../telephony/missed-people';
import { ATTENDANCE_ROLES } from '../attendance/attendance.constants';
import { NOT_OWNER_ACCOUNT } from '../staff/owner-account';
import {
  DAY_MS,
  DateRange,
  PAYOUT_DUE_STATUSES,
  RECEIVED_STATUSES,
  changePercent,
  countBy,
  daysSince,
  istDayKey,
  istStartOfDay,
  monthBuckets,
  mondayWeekBuckets,
  percent,
  previousRange,
  sumPaise,
} from './ceo-common';

/**
 * Live activity shows what changed, not who looked (CEO check 5 Dec 2026: the Login codes and
 * Password reset screens poll every few seconds and flooded it with "pending listed"). Reads,
 * lists, views and searches stay in the full audit log.
 */
export const LIVE_ACTIVITY_READ_SUFFIXES = ['listed', '_viewed', '.viewed', '_read', '.listened', 'listened'];
export const LIVE_ACTIVITY_READ_ACTIONS = ['pii.full_phone_viewed', 'search.full_number', 'read'];
export const LIVE_ACTIVITY_WHERE: Prisma.AuditLogWhereInput = {
  action: { notIn: LIVE_ACTIVITY_READ_ACTIONS },
  NOT: LIVE_ACTIVITY_READ_SUFFIXES.map((suffix) => ({ action: { endsWith: suffix } })),
};

/** IST calendar day of an instant, as the Date value an @db.Date column holds. */
function dbDate(instant: Date): Date {
  return new Date(`${istDayKey(instant)}T00:00:00.000Z`);
}

const LIVE_PLACEMENT = ['awaiting_payment', 'confirmed', 'active', 'dropped_out', 'replaced', 'completed', 'guarantee_ended'];

/**
 * The CEO Command Center (guide: "The CEO Command Center (decided 9 Nov)").
 * Every number is computed on the server for the chosen date range, so the
 * browser never downloads whole lists to add them up.
 */
@Injectable()
export class CeoCommandCenterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly money: CeoMoneyService,
    private readonly seekers: CeoJobSeekersService,
    private readonly businesses: CeoBusinessesService,
    private readonly refunds: RefundService,
    private readonly moneyAtRisk: MoneyAtRiskService,
  ) {}

  async moneyRow(actorId: string, range: DateRange, now: Date = new Date()) {
    const [totals, before, payouts, due, atRisk, raised, notLinked] = await Promise.all([
      this.money.totals(range),
      this.money.totals(previousRange(range)),
      this.money.payouts(),
      this.refunds.getRefundsDue(actorId, now),
      this.moneyAtRisk.getMoneyAtRisk(undefined, undefined, now),
      // CEO check 5 Dec 2026: a refund already raised or approved but not paid yet is still owed
      // (getRefundsDue leaves out anyone with a refund raised).
      this.prisma.payment.findMany({ where: { type: 'refund', status: { in: PAYOUT_DUE_STATUSES } }, select: { amount: true, status: true } }),
      bankNotLinked(this.prisma),
    ]);
    const raisedUnpaid = raised ?? [];
    const approvedToPay = raisedUnpaid.filter((r) => r.status !== 'pending');
    const owedNowPaise = sumPaise(due.map((r) => r.amount)) + sumPaise(raisedUnpaid.map((r) => r.amount));
    return {
      ...totals,
      previousNetPaise: before.netPaise,
      changePercent: changePercent(totals.netPaise, before.netPaise),
      // Asked without an actor (the system), so the answer carries rupees.
      refundExposure: {
        owedNowPaise,
        owedNowCount: due.length + raisedUnpaid.length,
        approvedToPayPaise: sumPaise(approvedToPay.map((r) => r.amount)),
        approvedToPayCount: approvedToPay.length,
        atRiskPaise: atRisk.totalAtRiskPaise ?? 0, totalPaise: owedNowPaise + (atRisk.totalAtRiskPaise ?? 0) },
      payouts,
      // 27 Dec 2026: money typed in from the bank that is not linked to anybody yet, so Revenue cannot show it. All days.
      bankNotLinked: notLinked,
    };
  }

  async pipeline(range: DateRange, now: Date = new Date()) {
    const r = { gte: range.from, lte: range.to };
    // CEO check 5 Dec 2026: every job seeker step counts the SAME group — the people who registered
    // (OTP-verified) in the period — and how far each of them has got by now, so "Paid 25% of
    // registered" and "Accepted 67%" compare like with like (someone registered in November who
    // got an offer in December is not in December's group).
    const [funnel, visits, signed, vacancies, filled, dropped, replacing, near, openNow] = await Promise.all([
      // C2-34: the same funnel as Reports (job-seeker-funnel.ts).
      jobSeekerFunnel(this.prisma, range),
      this.prisma.businessVisit.count({ where: { visitedAt: r } }),
      this.prisma.businessAgreement.findMany({ where: { signedAt: r }, distinct: ['businessId'], select: { businessId: true } }),
      this.prisma.vacancy.aggregate({ where: { createdAt: r }, _count: { _all: true }, _sum: { headcount: true } }),
      // 1 Dec (owner): an opening counts as filled only once the fee is paid.
      this.prisma.placement.count({ where: { paidAt: r, status: { in: LIVE_PLACEMENT } } }),
      this.prisma.replacementClaim.count({ where: { reportedAt: r } }),
      this.prisma.placement.count({ where: { status: 'dropped_out', guaranteeEndedReason: null } }),
      this.seekers.nearRefund(now),
      // 27 Dec 2026: what is open right now, written beside what was added in the period (they are different groups).
      this.prisma.vacancy.aggregate({ where: { status: 'open' }, _count: { _all: true }, _sum: { headcount: true } }),
    ]);
    const nearSummary = CeoJobSeekersService.summariseNearRefund(near.rows);
    const openingsAdded = vacancies._sum.headcount ?? 0;
    return {
      jobSeekers: {
        ...funnel,
        closeToRefund: nearSummary.jobSeekers,
      },
      businesses: {
        fieldVisits: visits,
        signedUp: signed.length,
        vacanciesAdded: vacancies._count._all,
        openingsAdded,
        openNow: { vacancies: openNow._count._all, people: openNow._sum.headcount ?? 0 },
        filled,
        fillPercent: percent(filled, openingsAdded),
        droppedOut: dropped,
        replacingNow: replacing,
        closeToRefund: nearSummary.businesses,
      },
      windowDays: near.windowDays,
    };
  }

  async verticals(range: DateRange, now: Date = new Date()) {
    const policy = await this.pricing.current();
    const today = { gte: istStartOfDay(istDayKey(now)), lte: now };
    const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
    const seekerSummary = await this.seekers.summary(now, policy.jobSeekerGuaranteeDays, policy.maxHits);
    const [
      partners,
      referredJoined,
      payouts,
      activeBiz,
      signedMonth,
      geofenceVisits,
      areas,
      openVac,
      filledRecently,
      working,
      replacing,
      paused,
      cleared,
      received,
      processing,
      settled,
      withCeo,
      calls,
      missedPeriod,
      missedNow,
      loggedIn,
      expectedStaff,
      visitsToday,
      vacanciesWeek,
      geofenceToday,
      fieldAgentsToday,
      staff,
      liveSessions,
    ] = await Promise.all([
      this.prisma.referral.groupBy({ by: ['type'], where: { anonymisedAt: null }, _count: { _all: true } }),
      this.prisma.placement.count({ where: { joinedDate: { not: null }, jobSeeker: { referredById: { not: null } } } }),
      this.money.payouts(),
      this.prisma.business.count({ where: { verificationStatus: 'verified', pausedAt: null, anonymisedAt: null } }),
      this.prisma.businessAgreement.findMany({ where: { signedAt: { gte: range.from, lte: range.to } }, distinct: ['businessId'], select: { businessId: true } }),
      this.prisma.businessVisit.count({ where: { geofenceFlag: true, visitedAt: { gte: range.from, lte: range.to } } }),
      // CEO check 5 Dec 2026: "Top area" is where the signed clients are (a business with a signed
      // agreement), not where most leads were verified.
      this.prisma.business.groupBy({ by: ['locality'], where: { anonymisedAt: null, locality: { not: null }, agreements: { some: {} } }, _count: { _all: true }, orderBy: { _count: { locality: 'desc' } }, take: 1 }),
      this.prisma.vacancy.findMany({ where: { status: 'open' }, select: { headcount: true, createdAt: true, replacementForPlacementId: true } }),
      // The openings filled (fee paid) in the period, like the Manager's "Days to fill" (CEO check 5 Dec).
      this.prisma.placement.findMany({ where: { paidAt: { gte: range.from, lte: range.to }, status: { in: LIVE_PLACEMENT } }, select: { paidAt: true, vacancyId: true, vacancy: { select: { createdAt: true } } } }),
      this.prisma.placement.count({ where: { status: { in: ['confirmed', 'active'] }, joinedDate: { not: null } } }),
      this.prisma.placement.count({ where: { status: 'dropped_out', guaranteeEndedReason: null } }),
      this.prisma.placement.count({ where: { guaranteeEndedReason: 'two_rejections', status: 'dropped_out' } }),
      this.prisma.placement.count({ where: { status: 'completed' } }),
      this.money.totals(range),
      this.prisma.payment.count({ where: { status: 'processing' } }),
      // Money in settled in the period, as "received incl. GST" next to it counts it (CEO check 5 Dec):
      // the ₹0 request "covered by the ₹499" is no payment, and refunds or payouts are money out.
      this.prisma.payment.count({ where: { status: { in: RECEIVED_STATUSES }, type: { in: MONEY_IN_TYPES }, amount: { gt: 0 }, OR: [{ confirmedAt: { gte: range.from, lte: range.to } }, { confirmedAt: null, paidAt: { gte: range.from, lte: range.to } }] } }),
      this.prisma.payment.findMany({ where: { type: 'refund', status: 'pending', ceoApprovalReason: { not: null } }, select: { amount: true, placementId: true, businessId: true, jobSeekerId: true, sentToCeoAt: true, createdAt: true } }),
      // 27 Dec 2026: calls and staff follow the days chosen at the top of the page (they were always today).
      callSplit(this.prisma, range),
      missedInPeriod(this.prisma, range),
      missedWaiting(this.prisma, now),
      this.prisma.attendanceDay.findMany({
        where: { date: { gte: dbDate(range.from), lte: dbDate(range.to) }, loginAt: { not: null }, staff: { role: { in: ATTENDANCE_ROLES }, ...NOT_OWNER_ACCOUNT } },
        distinct: ['staffId'],
        select: { staffId: true },
      }),
      this.prisma.staff.findMany({ where: { role: { in: ATTENDANCE_ROLES }, status: 'active', ...NOT_OWNER_ACCOUNT }, select: { id: true } }),
      this.prisma.businessVisit.count({ where: { visitedAt: today } }),
      this.prisma.vacancy.count({ where: { createdAt: { gte: weekAgo, lte: now }, capturedBy: { role: 'field_agent' } } }),
      this.prisma.businessVisit.count({ where: { visitedAt: today, geofenceFlag: true } }),
      this.prisma.fieldCheckIn.findMany({ where: { checkedInAt: today }, distinct: ['staffId'], select: { staffId: true } }),
      this.prisma.staff.findMany({ where: { status: { not: 'deactivated' } }, select: { status: true, role: true, totpEnabled: true } }),
      this.prisma.staffSession.findMany({ where: { revokedAt: null, endedReason: null, expiresAt: { gt: now } }, distinct: ['staffId'], select: { staffId: true } }),
    ]);
    // Everyone who signs in with an authenticator: CEO, Manager, Finance and Team Lead (rev 174–175).
    const management = staff.filter((s) => AUTHENTICATOR_ROLES.includes(s.role) && s.status === 'active');
    // A business refund is one on a placement, or a business's own (the ₹499 first hire) — never a job seeker's.
    const isBusinessRefund = (w: { placementId: string | null; businessId?: string | null; jobSeekerId?: string | null }) => Boolean(w.placementId) || (Boolean(w.businessId) && !w.jobSeekerId);
    const business = withCeo.filter(isBusinessRefund);
    return {
      jobSeekers: { activeInPool: seekerSummary.activeInPool, nearRefund: seekerSummary.withinFiveDaysOfRefund, atTwoHits: seekerSummary.atTwoOfThreeHits, waitingOnKyc: seekerSummary.waitingOnKyc },
      referrals: {
        partners: partners.reduce((s, p) => s + p._count._all, 0),
        individual: partners.find((p) => p.type === 'individual')?._count._all ?? 0,
        business: partners.find((p) => p.type === 'business')?._count._all ?? 0,
        referredJoined,
        payoutsDueCount: payouts.referralDueCount,
        payoutsDuePaise: payouts.referralDuePaise,
      },
      businesses: { active: activeBiz, signedInRange: signedMonth.length, geofenceFlagged: geofenceVisits, topArea: areas[0]?.locality ?? null, topAreaSigned: areas[0]?._count._all ?? 0 },
      vacancies: {
        open: openVac.length,
        positions: openVac.reduce((s, v) => s + v.headcount, 0),
        over15Days: openVac.filter((v) => daysSince(v.createdAt, now) > 15).length,
        replacements: openVac.filter((v) => v.replacementForPlacementId).length,
        averageDaysToFill: await averageDaysToFill(this.prisma, filledRecently),
      },
      placements: { working, replacing, paused, cleared },
      payments: { receivedInclGstPaise: received.receivedInclGstPaise, failed: payouts.failedCount, processing, settled },
      refunds: {
        waiting: withCeo.length,
        waitingPaise: sumPaise(withCeo.map((w) => w.amount)),
        businessCount: business.length,
        businessPaise: sumPaise(business.map((w) => w.amount)),
        jobSeekerCount: withCeo.length - business.length,
        jobSeekerPaise: sumPaise(withCeo.filter((w) => !isBusinessRefund(w)).map((w) => w.amount)),
        oldestDays: withCeo.length ? Math.max(...withCeo.map((w) => daysSince(w.sentToCeoAt ?? w.createdAt, now))) : null,
      },
      callCenter: {
        // Calls we made and calls to us, never added together; the connect rate is for calls we made only.
        callsMade: calls.made,
        madePickedUp: calls.madePickedUp,
        connectPercent: calls.madeConnectPercent,
        incomingPickedUp: calls.incomingPickedUp,
        // Missed calls that came in during the period, as people and as rings.
        missedPeople: missedPeriod.people,
        missedRings: missedPeriod.rings,
        // Missed calls still waiting for a call back, all days: the one number the Calls menu and Calls screen show too.
        missedWaiting: missedNow.people,
        missedWaitingRings: missedNow.rings,
      },
      // Staff who started their day in the period, of the people expected (active staff with attendance, plus anyone who
      // worked in the period and has since left).
      staffStarted: {
        started: loggedIn.length,
        expected: new Set([...expectedStaff.map((x) => x.id), ...loggedIn.map((x) => x.staffId)]).size,
      },
      fieldOps: { visitsToday, vacanciesThisWeek: vacanciesWeek, geofenceToday, agentsInField: fieldAgentsToday.length },
      team: {
        accounts: staff.length,
        twoFactorOnAllManagement: management.every((s) => s.totpEnabled),
        invitesPending: staff.filter((s) => s.status === 'pending_invite').length,
        signedInNow: liveSessions.length,
      },
    };
  }

  async insights(range: DateRange, now: Date = new Date()) {
    // Real weeks, Monday to Sunday (owner, 27 Dec 2026); the one that has not finished is marked `running`.
    const weeks = mondayWeekBuckets(range.to, 6, now);
    const policy = await this.pricing.current();
    const today = { gte: istStartOfDay(istDayKey(now)), lte: now };
    const sixWeeksAgo = weeks[0].from;
    const trades = await loadTradeResolver(this.prisma);
    const [receivedRows, refunds, joined, poolTrades, openVac, calls, fieldVacancies, activity] = await Promise.all([
      this.prisma.payment.findMany({
        where: { status: { in: RECEIVED_STATUSES }, type: { in: MONEY_IN_TYPES }, OR: [{ confirmedAt: { gte: sixWeeksAgo, lte: range.to } }, { confirmedAt: null, paidAt: { gte: sixWeeksAgo, lte: range.to } }] },
        select: { ...RECEIVED_PAYMENT_SELECT, confirmedAt: true, paidAt: true },
      }),
      this.prisma.payment.findMany({ where: { type: 'refund', status: { in: RECEIVED_STATUSES }, paidAt: { gte: sixWeeksAgo, lte: range.to } }, select: { amount: true, paidAt: true } }),
      this.prisma.placement.findMany({ where: { joinedDate: { gte: sixWeeksAgo, lte: range.to } }, select: { joinedDate: true } }),
      this.businesses.poolByTrade(trades),
      this.prisma.vacancy.findMany({ where: { status: 'open' }, select: { tradeSkill: true, headcount: true, locality: true, business: { select: { locality: true } } } }),
      this.prisma.callRecord.findMany({ where: { createdAt: today, staff: { role: 'call_agent' } }, select: { answered: true, staffId: true, staff: { select: { name: true } } } }),
      this.prisma.vacancy.findMany({
        where: { createdAt: { gte: new Date(now.getTime() - 7 * DAY_MS), lte: now }, capturedBy: { role: 'field_agent' } },
        select: { capturedByStaffId: true, capturedBy: { select: { name: true } }, locality: true },
      }),
      this.prisma.auditLog.findMany({ where: LIVE_ACTIVITY_WHERE, orderBy: { createdAt: 'desc' }, take: 8, select: { id: true, action: true, entityType: true, entityCode: true, createdAt: true, actor: { select: { name: true } } } }),
    ]);
    const received = await withBypassCharges(this.prisma, receivedRows);
    const revenueByWeek = weeks.map((w) => {
      const inWeek = received.filter((p) => {
        const at = p.confirmedAt ?? p.paidAt;
        return at && at >= w.from && at <= w.to;
      });
      const refundsInWeek = refunds.filter((p) => p.paidAt && p.paidAt >= w.from && p.paidAt <= w.to);
      return { week: w.start, weekEnd: w.end, end: w.end, running: w.running, netPaise: summariseReceived(inWeek, refundsInWeek).netPaise };
    });
    const joinedByWeek = weeks.map((w) => ({ week: w.start, weekEnd: w.end, running: w.running, count: joined.filter((p) => p.joinedDate && p.joinedDate >= w.from && p.joinedDate <= w.to).length }));

    const openByTrade = new Map<string, { trade: string; open: number }>();
    for (const v of openVac) {
      const key = trades.key(v.tradeSkill);
      const entry = openByTrade.get(key) ?? { trade: trades.resolve(v.tradeSkill), open: 0 };
      entry.open += v.headcount;
      openByTrade.set(key, entry);
    }
    const tradeKeys = new Set([...poolTrades.keys(), ...openByTrade.keys()]);
    const supplyDemand = [...tradeKeys]
      .map((k) => ({ trade: openByTrade.get(k)?.trade ?? (trades.resolve(k) === k ? k.replace(/\b\w/g, (c) => c.toUpperCase()) : trades.resolve(k)), pool: poolTrades.get(k) ?? 0, open: openByTrade.get(k)?.open ?? 0 }))
      .sort((a, b) => b.pool + b.open - (a.pool + a.open))
      .slice(0, 6);
    const short = supplyDemand.filter((t) => t.open > 0 && t.pool < t.open * 2).map((t) => t.trade);

    const byAgent = new Map<string, { name: string; calls: number; connects: number }>();
    for (const c of calls) {
      if (!c.staffId) continue;
      const entry = byAgent.get(c.staffId) ?? { name: c.staff?.name ?? '', calls: 0, connects: 0 };
      entry.calls += 1;
      if (c.answered) entry.connects += 1;
      byAgent.set(c.staffId, entry);
    }
    const callAgents = [...byAgent.entries()]
      .map(([id, v]) => ({ id, ...v, connectPercent: percent(v.connects, v.calls) }))
      .sort((a, b) => b.connects - a.connects)
      .slice(0, 5);
    const fieldMap = new Map<string, { id: string; name: string; vacancies: number; areas: string[] }>();
    for (const v of fieldVacancies) {
      if (!v.capturedByStaffId) continue;
      const entry = fieldMap.get(v.capturedByStaffId) ?? { id: v.capturedByStaffId, name: v.capturedBy?.name ?? '', vacancies: 0, areas: [] };
      entry.vacancies += 1;
      if (v.locality) entry.areas.push(v.locality);
      fieldMap.set(v.capturedByStaffId, entry);
    }
    const fieldAgents = [...fieldMap.values()]
      .map((f) => ({ id: f.id, name: f.name, vacancies: f.vacancies, topArea: countBy(f.areas, (a) => a)[0]?.name ?? null }))
      .sort((a, b) => b.vacancies - a.vacancies)
      .slice(0, 5);

    return {
      revenueByWeek,
      joinedByWeek,
      supplyDemand,
      shortTrades: short,
      team: { callAgents, fieldAgents },
      openVacanciesByArea: countBy(openVac, (v) => v.locality ?? v.business.locality).slice(0, 6),
      openVacanciesTotal: openVac.length,
      activity: activity.map((a) => ({ id: a.id, at: a.createdAt.toISOString(), actor: a.actor?.name ?? null, action: a.action, entityType: a.entityType, entityCode: a.entityCode })),
      pricing: {
        activationFeePaise: policy.activationFeePaise,
        guaranteeDays: policy.jobSeekerGuaranteeDays,
        placementFeePercent: policy.placementFeePercent,
        gstPercent: policy.gstPercent,
        replacementWindowDays: policy.replacementWindowDays,
        replacementSearchDays: policy.replacementSearchDays,
        referralPayoutPaise: policy.referralPayoutPaise,
        // CEO check 5 Dec 2026: the business ₹499 first hire and the no-bypass charge are in force too.
        firstHireFeePaise: policy.firstHireFeePaise,
        firstHireRefundDays: policy.firstHireRefundDays,
        noBypassMonths: policy.noBypassMonths,
        // The agreement's figure: fee percent × (100 + penalty) / 100 (legal-documents.ts).
        noBypassPercent: Math.round(((policy.placementFeePercent * (100 + policy.noBypassPenaltyPercent)) / 100) * 100) / 100,
        effectiveFrom: policy.effectiveFrom.toISOString(),
      },
    };
  }

  /** Reports (C-Reports): growth, funnel, sources, areas, trades and a cohort. */
  async reports(range: DateRange, now: Date = new Date()) {
    const policy = await this.pricing.current();
    const r = { gte: range.from, lte: range.to };
    const months = monthBuckets(range.to, 5);
    const trades = await loadTradeResolver(this.prisma);
    const [totals, before, staffCount, filledInRange, closedInRange, funnel, reached60, still60, monthly, sources, placementsInRange, poolTrades, openVac] =
      await Promise.all([
        this.money.totals(range),
        this.money.totals(previousRange(range)),
        this.prisma.staff.count({ where: { role: { in: ['call_agent', 'field_agent'] }, status: 'active' } }),
        this.prisma.placement.findMany({ where: { paidAt: r, status: { in: LIVE_PLACEMENT } }, select: { paidAt: true, vacancyId: true, vacancy: { select: { createdAt: true } } } }),
        this.prisma.vacancy.count({ where: { status: 'cancelled', updatedAt: r } }),
        // C2-34 (CEO check 5 Dec 2026): the Command Center's funnel, the same people at every step.
        jobSeekerFunnel(this.prisma, range),
        this.prisma.placement.count({ where: { replacementNumber: 0, joinedDate: { lte: new Date(now.getTime() - policy.replacementWindowDays * DAY_MS) } } }),
        this.prisma.placement.count({ where: { replacementNumber: 0, status: 'completed' } }),
        Promise.all(months.map((m) => this.money.totals({ from: m.from, to: m.to }).then((t) => ({ month: m.month, netPaise: t.netPaise })))),
        this.prisma.jobSeeker.findMany({ where: { createdAt: r }, select: { heardFrom: true, paymentReceivedAt: true, placements: { select: { placementFee: true, paidAt: true } } } }),
        this.prisma.placement.findMany({ where: { paidAt: r }, select: { placementFee: true, business: { select: { locality: true } } } }),
        this.businesses.poolByTrade(trades),
        this.prisma.vacancy.findMany({ where: { status: 'open' }, select: { tradeSkill: true, headcount: true } }),
      ]);
    const sourceMap = new Map<string, { source: string; registered: number; paid: number; placed: number; revenuePaise: number }>();
    for (const s of sources) {
      const key = s.heardFrom ?? 'unknown';
      const entry = sourceMap.get(key) ?? { source: key, registered: 0, paid: 0, placed: 0, revenuePaise: 0 };
      entry.registered += 1;
      if (s.paymentReceivedAt) entry.paid += 1;
      const paidPlacements = s.placements.filter((p) => p.paidAt);
      if (paidPlacements.length) entry.placed += 1;
      entry.revenuePaise += sumPaise(paidPlacements.map((p) => p.placementFee));
      sourceMap.set(key, entry);
    }
    const areaMap = new Map<string, { area: string; revenuePaise: number; placements: number }>();
    for (const p of placementsInRange) {
      const area = p.business.locality ?? 'unknown';
      const entry = areaMap.get(area) ?? { area, revenuePaise: 0, placements: 0 };
      entry.revenuePaise += p.placementFee;
      entry.placements += 1;
      areaMap.set(area, entry);
    }
    const openByTrade = new Map<string, number>();
    for (const v of openVac) openByTrade.set(trades.resolve(v.tradeSkill), (openByTrade.get(trades.resolve(v.tradeSkill)) ?? 0) + v.headcount);
    const tradesToRecruit = [...openByTrade.entries()]
      .map(([trade, open]) => ({ trade, open, pool: poolTrades.get(trades.key(trade)) ?? 0 }))
      .sort((a, b) => b.open - b.pool - (a.open - a.pool))
      .slice(0, 5);

    // Cohort: job seekers whose 30 days started (paid AND ID passed, rev 211) in the month before the period's month — their 30 days are over.
    const cohortMonth = monthBuckets(range.to, 2)[0];
    const cohort = await this.prisma.jobSeeker.findMany({
      where: { guaranteeStartsAt: { gte: cohortMonth.from, lte: cohortMonth.to } },
      select: { status: true, guaranteeStartsAt: true, placements: { select: { selectedAt: true } }, payments: { where: { type: 'refund', status: { notIn: ['failed', 'rejected', 'reversed'] } }, select: { id: true } } },
    });
    const placedWithin = cohort.filter((c) => c.placements.some((p) => p.selectedAt && c.guaranteeStartsAt && p.selectedAt.getTime() - c.guaranteeStartsAt.getTime() <= policy.jobSeekerGuaranteeDays * DAY_MS)).length;
    const refunded = cohort.filter((c) => c.payments.length > 0).length;
    const deactivated = cohort.filter((c) => c.status === 'deactivated').length;
    const placementCount = totals.placementCount;
    return {
      kpis: {
        netPaise: totals.netPaise,
        changePercent: changePercent(totals.netPaise, before.netPaise),
        averageFeePaise: placementCount ? Math.round(totals.placementFeePaise / placementCount) : null,
        revenuePerAgentPaise: staffCount ? Math.round(totals.netPaise / staffCount) : null,
        fillRatePercent: percent(filledInRange.length, filledInRange.length + closedInRange),
        averageDaysToFill: await averageDaysToFill(this.prisma, filledInRange),
        refundsPercentOfRevenue: percent(totals.refundsPaidPaise, totals.grossPaise),
      },
      totals,
      monthly,
      // 12 Dec 2026: results waiting and selections unpaid, as counts and ages at the time of the report (never cancelled for being unpaid).
      matchmaker: await matchmakerWaitingCounts(this.prisma, now),
      funnel: {
        registered: funnel.registered,
        paid: funnel.paid,
        offered: funnel.offered,
        accepted: funnel.accepted,
        joined: funnel.joined,
        paidPercent: funnel.paidPercent,
        offeredPercent: funnel.offeredPercent,
        acceptedPercent: funnel.acceptedPercent,
        joinedPercent: funnel.joinedPercent,
        cohort: funnel.cohort,
        stillWorkingDay60Percent: percent(still60, reached60),
      },
      sources: [...sourceMap.values()].sort((a, b) => b.registered - a.registered),
      bestAreas: [...areaMap.values()].sort((a, b) => b.revenuePaise - a.revenuePaise).slice(0, 5),
      tradesToRecruit,
      cohort: {
        month: cohortMonth.month,
        size: cohort.length,
        placedWithinGuaranteePercent: percent(placedWithin, cohort.length),
        refundedPercent: percent(refunded, cohort.length),
        deactivatedPercent: percent(deactivated, cohort.length),
        stillLookingPercent: percent(cohort.filter((c) => !ENDED_STATUSES.includes(c.status) && c.payments.length === 0).length, cohort.length),
      },
    };
  }
}
