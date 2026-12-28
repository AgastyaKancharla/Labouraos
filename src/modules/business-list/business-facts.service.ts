/**
 * The one loader behind the Businesses list and the one-page business profile: what each record says about a business,
 * read in batched queries (no query per row). Read-only. The meanings are in business.rules.ts.
 */
import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { mobileLookupValues } from '../../common/phone/indian-mobile';
import { PrismaService } from '../../common/prisma/prisma.service';
import { businessCandidateAccess } from '../business/business-candidate-access';
import { RECEIVED_STATUSES } from '../ceo-portal/ceo-common';
import { ACCEPTED_INTERVIEW_STATUSES } from '../ceo-portal/job-seeker-funnel';
import { BUSINESS_PAID_TYPES } from '../ceo-portal/ceo-businesses.service';
import { eitherWheres, RecordWheres } from '../ceo-portal/record-scope';
import { FIRST_HIRE_OUTSIDE_CONFIRMED_BY, FIRST_HIRE_PAYMENT_TYPE, normaliseFirstHirePlan, planHasGuarantee } from '../first-hire/first-hire.rules';
import { POOL_SEEKER_STATUSES } from '../matches/match-preview.rules';
import { PricingService } from '../pricing/pricing.service';
import { ManagerRecordsService } from '../screens-manager/manager-records.service';
import { RecordSection } from '../screens-manager/record-section-scope';
import { TeamLeadRecordsService } from '../screens-team-lead/team-lead-records.service';
import { loadTradeResolver, TradeResolver } from '../trade/related-trades';
import { BusinessShape, Link499State, PoolCount, Promise499, promise499, VacancyFact } from './business.rules';

const MAX_BUSINESSES = 5000;
const DEAD_PAYMENT = ['failed', 'rejected', 'cancelled', 'expired', 'reversed'];

export interface Actor {
  id: string;
  role: string;
}

export type ListSection = RecordSection | 'all';

export interface PaymentRow {
  id: string;
  code: string;
  type: string;
  status: string;
  amount: number;
  expectedAmountPaise: number | null;
  refundKind: string | null;
  confirmedBy: string | null;
  confirmedAt: Date | null;
  paidAt: Date | null;
  createdAt: Date;
  placementId: string | null;
}

export interface PlacementRow {
  id: string;
  code: string;
  vacancyId: string;
  status: string;
  jobSeekerId: string;
  rootPlacementId: string | null;
  replacementNumber: number;
  countsAsReplacement: boolean;
  firstHirePlan: string | null;
  firstHireCreditPaise: number;
  paidAt: Date | null;
  paymentDueAt: Date | null;
  joiningDate: Date | null;
  joinedDate: Date | null;
  createdAt: Date;
}

export interface InterviewRow {
  id: string;
  vacancyId: string;
  status: string;
  result: string | null;
  resultRecordedAt: Date | null;
  slotStartsAt: Date;
}

export interface BusinessFact extends BusinessShape {
  id: string;
  code: string;
  name: string;
  legalName: string | null;
  ownerName: string | null;
  contactName: string | null;
  contactRole: string | null;
  phone: string;
  whatsappPhone: string | null;
  area: string | null;
  pincode: string | null;
  zone: number;
  type: string | null;
  typeOther: string | null;
  size: string | null;
  hasGst: boolean;
  hasFssai: boolean;
  heardFrom: string | null;
  createdAt: Date;
  addedById: string | null;
  accountAgentId: string | null;
  signedAt: Date | null;
  agreementVersion: string | null;
  agreementLinkAt: Date | null;
  paid499At: Date | null;
  /** When the pending first-hire request was made (link_sent only). */
  link499At: Date | null;
  promise: Promise499 | null;
  visited: boolean;
  waitingForReply: boolean;
  neverCalled: boolean;
  lastContactAt: Date | null;
  payments: PaymentRow[];
  placements: PlacementRow[];
  interviews: InterviewRow[];
}

export const received = (p: { status: string }) => RECEIVED_STATUSES.includes(p.status);

function group<T>(rows: T[], key: (row: T) => string | null): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    if (!k) continue;
    const list = out.get(k);
    if (list) list.push(row);
    else out.set(k, [row]);
  }
  return out;
}

@Injectable()
export class BusinessFactsService {
  private readonly log = new Logger(BusinessFactsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly managerRecords: ManagerRecordsService,
    private readonly teamLeadRecords: TeamLeadRecordsService,
  ) {}

  /** A Team Lead's or Manager's records: "My team", "Not assigned" or both (what a profile lets them open). Null = no limit. */
  async sectionWheres(actor: Actor, section: ListSection): Promise<RecordWheres | null> {
    if (actor.role !== 'team_lead' && actor.role !== 'manager') return null;
    const s = actor.role === 'team_lead' ? await this.teamLeadRecords.scope(actor) : await this.managerRecords.sectionScope(actor);
    if (section === 'team') return s.team;
    if (section === 'unassigned') return s.unassigned;
    return eitherWheres(s.team, s.unassigned);
  }

  /** Permanently banned businesses (D11): left out of every list and count. */
  async bannedIds(): Promise<string[]> {
    const rows = await this.prisma.permanentBan.findMany({ where: { subjectType: 'business', liftedAt: null }, select: { subjectId: true } });
    return [...new Set(rows.map((r) => r.subjectId))];
  }

  /**
   * Every fact about the businesses `where` names (anonymised and app-review test shops never). `seekers` limits whose job
   * seekers are counted as "our job seekers of that work" (null = all).
   */
  async load(where: Prisma.BusinessWhereInput, seekers: Prisma.JobSeekerWhereInput | null, at: Date = new Date()): Promise<{ facts: BusinessFact[]; resolver: TradeResolver; truncated: boolean }> {
    const [rows, resolver, policy] = await Promise.all([
      this.prisma.business.findMany({
        where: { AND: [{ anonymisedAt: null, storeReview: false }, where] },
        orderBy: { createdAt: 'asc' },
        take: MAX_BUSINESSES,
        select: {
          id: true, code: true, name: true, legalName: true, ownerName: true, additionalContactName: true, contactRole: true,
          phone: true, contactWhatsAppPhone: true, locality: true, pincode: true, minimumWageZone: true, businessType: true,
          businessTypeOther: true, employeeCountBand: true, gstNumber: true, fssaiNumber: true, heardFrom: true, createdAt: true,
          leadCreatedByStaffId: true, accountAgentId: true, verificationStatus: true, inPersonOnboardedAt: true, fieldVerifiedAt: true,
          pausedAt: true, suspendedAt: true, suspendedUntil: true, firstHireRequired: true, firstHirePaidAt: true,
          firstHirePaidOutside: true, firstHirePlan: true,
        },
      }),
      loadTradeResolver(this.prisma),
      this.pricing.current(),
    ]);
    const truncated = rows.length >= MAX_BUSINESSES;
    if (truncated) this.log.warn('business facts were cut at the hard row limit');
    const ids = rows.map((r) => r.id);
    const inIds = { businessId: { in: ids } };
    const phones = [...new Set(rows.flatMap((r) => [r.phone, r.contactWhatsAppPhone].filter((p): p is string => Boolean(p)).flatMap((p) => mobileLookupValues(p))))];

    const [vacancies, agreements, payments, placements, interviews, links, visits, calls, chats, pool] = await Promise.all([
      this.prisma.vacancy.findMany({
        where: { ...inIds, status: { not: 'cancelled' } },
        orderBy: [{ createdAt: 'asc' }, { code: 'asc' }],
        select: { id: true, businessId: true, code: true, tradeSkill: true, roleTitle: true, headcount: true, status: true, salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true, createdAt: true, confirmedAt: true, confirmationMethod: true },
      }),
      this.prisma.businessAgreement.findMany({ where: inIds, orderBy: { signedAt: 'asc' }, select: { businessId: true, signedAt: true, version: true } }),
      this.prisma.payment.findMany({
        where: { OR: [inIds, { placement: { businessId: { in: ids } } }] },
        orderBy: { createdAt: 'asc' },
        select: { id: true, code: true, type: true, status: true, amount: true, expectedAmountPaise: true, refundKind: true, confirmedBy: true, confirmedAt: true, paidAt: true, createdAt: true, placementId: true, businessId: true, jobSeekerId: true, placement: { select: { businessId: true } } },
      }),
      this.prisma.placement.findMany({
        where: { ...inIds, status: { not: 'cancelled' } },
        orderBy: { createdAt: 'asc' },
        select: { id: true, businessId: true, code: true, vacancyId: true, status: true, jobSeekerId: true, rootPlacementId: true, replacementNumber: true, countsAsReplacement: true, firstHirePlan: true, firstHireCreditPaise: true, paidAt: true, paymentDueAt: true, joiningDate: true, joinedDate: true, createdAt: true },
      }),
      this.prisma.interview.findMany({
        where: inIds,
        select: { id: true, businessId: true, vacancyId: true, status: true, result: true, resultRecordedAt: true, slotStartsAt: true },
      }),
      this.prisma.publicLink.findMany({ where: { purpose: 'business_agreement', subjectType: 'business', subjectId: { in: ids }, revokedAt: null }, orderBy: { createdAt: 'asc' }, select: { subjectId: true, createdAt: true } }),
      this.prisma.businessVisit.findMany({ where: inIds, select: { businessId: true } }),
      this.prisma.callRecord.findMany({
        where: { subjectType: 'business', subjectId: { in: ids }, providerStatus: { not: 'failed' } },
        select: { subjectId: true, createdAt: true },
      }),
      this.prisma.whatsAppConversation.findMany({
        where: { OR: [{ subjectType: 'business', subjectId: { in: ids } }, ...(phones.length ? [{ phone: { in: phones } }] : [])] },
        select: { subjectType: true, subjectId: true, phone: true, status: true, waitingSince: true, lastMessageAt: true },
      }),
      this.pool(resolver, seekers),
    ]);
    // Which first-fee requests had every message about them fail: those were never really "sent".
    const pendingFirst = payments.filter((p) => p.type === FIRST_HIRE_PAYMENT_TYPE && !received(p) && !DEAD_PAYMENT.includes(p.status));
    const messages = pendingFirst.length
      ? await this.prisma.messageLog.findMany({ where: { relatedType: 'payment', relatedId: { in: pendingFirst.map((p) => p.id) } }, select: { relatedId: true, status: true } })
      : [];
    const messagesOf = group(messages, (m) => m.relatedId);
    const neverSent = (paymentId: string) => {
      const mine = messagesOf.get(paymentId);
      return Boolean(mine?.length) && mine!.every((m) => m.status === 'failed' || m.status === 'blocked');
    };

    const vacanciesOf = group(vacancies, (v) => v.businessId);
    const agreementsOf = group(agreements, (a) => a.businessId);
    // A business's own money only: a payment to a referral partner or a job seeker's refund also hangs on its placement.
    const paymentsOf = group(
      payments.filter((p) => BUSINESS_PAID_TYPES.includes(p.type) || (p.type === 'refund' && p.businessId !== null && p.jobSeekerId === null)),
      (p) => p.businessId ?? p.placement?.businessId ?? null,
    );
    const placementsOf = group(placements, (p) => p.businessId);
    const interviewsOf = group(interviews, (i) => i.businessId);
    const linksOf = group(links, (l) => l.subjectId);
    const visited = new Set(visits.map((v) => v.businessId));
    const callsOf = group(calls, (c) => c.subjectId);

    const facts = rows.map((b): BusinessFact => {
      const own = paymentsOf.get(b.id) ?? [];
      const signed = agreementsOf.get(b.id)?.at(-1) ?? null;
      const plan = normaliseFirstHirePlan(b.firstHirePlan);
      const firstFee = own.filter((p) => p.type === FIRST_HIRE_PAYMENT_TYPE && received(p)).at(0) ?? null;
      const paid499At = b.firstHirePaidAt ?? (firstFee ? (firstFee.confirmedAt ?? firstFee.paidAt ?? firstFee.createdAt) : null);
      const request = own.filter((p) => p.type === FIRST_HIRE_PAYMENT_TYPE && !received(p) && !DEAD_PAYMENT.includes(p.status) && !neverSent(p.id)).at(-1) ?? null;
      const link499: Link499State = paid499At ? 'paid' : plan === 'full_at_selection' ? 'at_selection' : request ? 'link_sent' : 'not_asked';
      const placed = placementsOf.get(b.id) ?? [];
      const booked = interviewsOf.get(b.id) ?? [];
      const refunds = own.filter((p) => p.type === 'refund' && p.refundKind === 'first_hire_unfilled' && !DEAD_PAYMENT.includes(p.status));
      const promise = paid499At
        ? promise499({
          paidAt: paid499At,
          now: at,
          days: policy.firstHireRefundDays,
          turnDownLimit: policy.firstHireRefundTurnDowns,
          turnDowns: booked.filter((i) => i.result === 'not_selected' && i.resultRecordedAt !== null && i.resultRecordedAt >= paid499At).length,
          anySelection: placed.length > 0,
          recordedByHand: b.firstHirePaidOutside || firstFee?.confirmedBy === FIRST_HIRE_OUTSIDE_CONFIRMED_BY,
          refund: refunds.some(received) ? 'paid' : refunds.length ? 'asked' : 'none',
        })
        : null;
      const numbers = new Set([b.phone, b.contactWhatsAppPhone].filter((p): p is string => Boolean(p)).flatMap((p) => mobileLookupValues(p)));
      const mine = chats.filter((c) => (c.subjectType === 'business' && c.subjectId === b.id) || numbers.has(c.phone));
      const rang = callsOf.get(b.id) ?? [];
      const contactTimes = [...rang.map((c) => c.createdAt), ...mine.map((c) => c.lastMessageAt)].filter((d): d is Date => d !== null).map((d) => d.getTime());
      const access = businessCandidateAccess({ ...b, agreements: agreementsOf.get(b.id) ?? [] }, at);
      return {
        id: b.id, code: b.code, name: b.name, legalName: b.legalName, ownerName: b.ownerName, contactName: b.additionalContactName,
        contactRole: b.contactRole, phone: b.phone, whatsappPhone: b.contactWhatsAppPhone, area: b.locality, pincode: b.pincode,
        zone: b.minimumWageZone, type: b.businessType, typeOther: b.businessTypeOther, size: b.employeeCountBand,
        hasGst: Boolean(b.gstNumber), hasFssai: Boolean(b.fssaiNumber), heardFrom: b.heardFrom, createdAt: b.createdAt,
        addedById: b.leadCreatedByStaffId, accountAgentId: b.accountAgentId,
        signed: signed !== null, signedAt: signed?.signedAt ?? null, agreementVersion: signed?.version ?? null,
        agreementLinkAt: linksOf.get(b.id)?.at(-1)?.createdAt ?? null,
        plan, link499, paid499: paid499At !== null, paid499At, link499At: link499 === 'link_sent' ? request!.createdAt : null, promise,
        suspended: !access.allowed && access.reason === 'suspended',
        paused: b.pausedAt !== null,
        vacancies: (vacanciesOf.get(b.id) ?? []).map((v): VacancyFact => ({
          id: v.id, code: v.code, trade: v.tradeSkill, roleTitle: v.roleTitle, headcount: v.headcount, status: v.status,
          salaryMinPaise: v.salaryMinPaise, salaryMaxPaise: v.salaryMaxPaise, salaryPeriod: v.salaryPeriod, createdAt: v.createdAt,
          confirmedAt: v.confirmedAt, confirmationMethod: v.confirmationMethod,
          pool: pool.get(resolver.key(v.tradeSkill)) ?? { total: 0, paid: 0 },
          accessBlocker: access.allowed ? null : access.reason,
        })),
        interviewsBooked: booked.filter((i) => ACCEPTED_INTERVIEW_STATUSES.includes(i.status)).length,
        selected: placed.length,
        joined: placed.filter((p) => p.joinedDate !== null).length,
        percentFeeReceived: own.some((p) => BUSINESS_PAID_TYPES.includes(p.type) && p.type !== FIRST_HIRE_PAYMENT_TYPE && p.type !== 'bypass_charge' && p.amount > 0 && received(p)),
        visited: visited.has(b.id) || b.fieldVerifiedAt !== null || b.inPersonOnboardedAt !== null,
        waitingForReply: mine.some((c) => c.status === 'open' && c.waitingSince !== null),
        neverCalled: rang.length === 0,
        lastContactAt: contactTimes.length ? new Date(Math.max(...contactTimes)) : null,
        payments: own, placements: placed, interviews: booked,
      };
    });
    return { facts, resolver, truncated };
  }

  /** Our job seekers of each work (same trade only), and how many of them paid. */
  private async pool(resolver: TradeResolver, scope: Prisma.JobSeekerWhereInput | null): Promise<Map<string, PoolCount>> {
    const rows = await this.prisma.jobSeeker.findMany({
      where: { AND: [{ anonymisedAt: null }, NOT_BANNED_SEEKER, { status: { in: [...POOL_SEEKER_STATUSES] } }, ...(scope ? [scope] : [])] },
      select: { paymentReceivedAt: true, trades: { select: { trade: true } } },
    });
    const out = new Map<string, PoolCount>();
    for (const s of rows) {
      for (const key of new Set(s.trades.map((t) => resolver.key(t.trade)))) {
        const c = out.get(key) ?? { total: 0, paid: 0 };
        c.total += 1;
        if (s.paymentReceivedAt) c.paid += 1;
        out.set(key, c);
      }
    }
    return out;
  }

  /** Names (and whether still working) of the staff named on these records. */
  async staff(ids: Array<string | null | undefined>): Promise<Map<string, { id: string; name: string; active: boolean }>> {
    const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (!wanted.length) return new Map();
    const rows = await this.prisma.staff.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true, status: true } });
    return new Map(rows.map((r) => [r.id, { id: r.id, name: r.name, active: r.status !== 'deactivated' }]));
  }
}

/** Whether a selection on this placement carries the 60-day guarantee. */
export const placementHasGuarantee = (p: { firstHirePlan: string | null }) => p.firstHirePlan === null || planHasGuarantee(p.firstHirePlan);
