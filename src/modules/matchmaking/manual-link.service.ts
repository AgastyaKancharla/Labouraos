import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuditService } from '../../common/audit/audit.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { NOT_BANNED_SEEKER, isBanned } from '../../common/banned/not-banned';
import { PrismaService } from '../../common/prisma/prisma.service';
import { isBusinessSuspended } from '../business/business-candidate-access';
import { blocksFor, liveBlocks } from '../call/contact-block';
import { ConsentClock } from '../consent/consent-clock';
import { POOL_SEEKER_STATUSES, POOL_VACANCY_STATUSES } from '../matches/match-preview.rules';
import { PayGateService } from '../pay-gates/pay-gate.service';
import { PricingService } from '../pricing/pricing.service';
import { loadTradeResolver } from '../trade/related-trades';
import { MatchingService } from '../vacancy/matching.service';
import { anywhereApplies, loadPreferredAreaCentres, preferredCentresOf, travelOrigins, travelReach } from '../vacancy/travel-distance';
import { fitLabel } from './desk-fit';

export const MANUAL_LINK_SOURCE = 'manual_link';
const SEARCH_LIMIT = 20;
const DAY_MS = 86_400_000;

const VACANCY_SELECT = {
  id: true, code: true, status: true, tradeSkill: true, roleTitle: true, headcount: true, locality: true, city: true, latitude: true,
  longitude: true, salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true,
  business: { select: { id: true, code: true, name: true, locality: true, suspendedAt: true, suspendedUntil: true, anonymisedAt: true } },
} satisfies Prisma.VacancySelect;
const SEEKER_SELECT = {
  id: true, code: true, name: true, status: true, anonymisedAt: true, locality: true, dateOfBirth: true, minSalary: true, salaryPeriod: true,
  guaranteeFloorPaise: true, latitude: true, longitude: true, travelDistanceKm: true, preferredLocalities: true, preferredAreaKm: true,
  anywhereInCity: true, city: true, pincode: true, trades: { select: { trade: true } },
} satisfies Prisma.JobSeekerSelect;

export interface LinkWarning {
  code: 'trade' | 'distance' | 'pay' | 'registration' | 'not_confirmed';
  message: string;
}

const ref = (value: unknown, prefix: 'VC-' | 'JS-', name: string) => {
  if (typeof value !== 'string' || !value.trim()) throw new BadRequestException(`${name} is required`);
  const v = value.trim();
  return v.startsWith(prefix) ? { code: v } : { id: v };
};

/**
 * The manual "Link" button (owner, 28 Dec 2026): the CEO or a call agent joins a job seeker to a vacancy by hand. Both sides are
 * marked yes on the same row as the normal answers (MatchInterest), so every count and profile shows it, and the interview is
 * then booked with the ordinary booking. Fit never blocks it: it only warns. Matching and its scoring are not touched.
 */
@Injectable()
export class ManualLinkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ConsentClock,
    private readonly pricing: PricingService,
    private readonly matching: MatchingService,
    private readonly payGates: PayGateService,
  ) {}

  /** Open vacancies with an opening left, by business name, work or VC- code. */
  async vacancies(q: string) {
    const term = q.trim().slice(0, 80);
    const like = { contains: term, mode: 'insensitive' as const };
    const rows = await this.prisma.vacancy.findMany({
      where: {
        status: { in: [...POOL_VACANCY_STATUSES] },
        business: { anonymisedAt: null },
        ...(term ? { OR: [{ code: like }, { tradeSkill: like }, { roleTitle: like }, { business: { name: like } }] } : {}),
      },
      select: VACANCY_SELECT,
      orderBy: { createdAt: 'desc' },
      take: SEARCH_LIMIT * 3,
    });
    const left = await this.matching.openingsLeft(rows);
    return {
      rows: rows.filter((v) => (left.get(v.id) ?? 0) > 0).slice(0, SEARCH_LIMIT).map((v) => ({
        id: v.id, code: v.code, trade: v.roleTitle?.trim() || v.tradeSkill, business: v.business.name,
        area: v.locality ?? v.business.locality, openings: left.get(v.id) ?? 0,
      })),
    };
  }

  /** People who can be linked, by name or JS- code. Never by phone, and no phone is returned. */
  async jobSeekers(q: string) {
    const term = q.trim().slice(0, 80);
    const like = { contains: term, mode: 'insensitive' as const };
    const rows = await this.prisma.jobSeeker.findMany({
      where: {
        AND: [NOT_BANNED_SEEKER, { status: { in: [...POOL_SEEKER_STATUSES] }, anonymisedAt: null }, term ? { OR: [{ code: like }, { name: like }] } : {}],
      },
      select: { id: true, code: true, name: true, locality: true, trades: { select: { trade: true } } },
      orderBy: { createdAt: 'desc' },
      take: SEARCH_LIMIT * 2,
    });
    const blocked = await liveBlocks(this.prisma, rows.map((r) => ({ subjectType: 'job_seeker', subjectId: r.id })));
    return {
      rows: rows.filter((r) => !blocked.has(`job_seeker:${r.id}`)).slice(0, SEARCH_LIMIT).map((r) => ({
        id: r.id, code: r.code, name: r.name, area: r.locality, trades: r.trades.map((t) => t.trade),
      })),
    };
  }

  /** What the dialog shows before the link: the refusals (as errors) and the gaps (as warnings). */
  async preview(vacancyRef: string, seekerRef: string) {
    const { vacancy, seeker } = await this.check(vacancyRef, seekerRef);
    return { warnings: await this.warnings(vacancy, seeker) };
  }

  async link(actor: JwtPayload, body: Record<string, unknown>) {
    const { vacancy, seeker } = await this.check(body.vacancyId, body.jobSeekerId);
    const warnings = await this.warnings(vacancy, seeker);
    const now = this.clock.now();
    const pair = { vacancyId_jobSeekerId: { vacancyId: vacancy.id, jobSeekerId: seeker.id } };
    const interest = await this.prisma.$transaction(async (tx) => {
      const before = await tx.matchInterest.upsert({
        where: pair,
        create: { vacancyId: vacancy.id, jobSeekerId: seeker.id, businessId: vacancy.business.id, ref: randomBytes(18).toString('base64url') },
        update: {},
      });
      // A yes already given keeps its time and who took it.
      const seekerYes = before.seekerAnswer === 'yes' || (before.seekerAnswer === null && before.seekerSaidAt !== null);
      const ownerYes = before.businessAnswer === 'yes' || (before.businessAnswer === null && before.businessSaidAt !== null);
      const row = await tx.matchInterest.update({
        where: pair,
        data: {
          seekerSaidAt: seekerYes ? before.seekerSaidAt ?? now : now,
          seekerSaidBy: seekerYes ? before.seekerSaidBy : actor.sub,
          businessSaidAt: ownerYes ? before.businessSaidAt ?? now : now,
          businessSaidBy: ownerYes ? before.businessSaidBy : actor.sub,
          seekerAnswer: 'yes', businessAnswer: 'yes', status: 'both_yes', closedReason: null, maybeUntil: null,
          source: MANUAL_LINK_SOURCE, linkedByStaffId: actor.sub, linkedAt: now,
        },
      });
      // An earlier "not for this job" or "not looking" is over: he is linked now.
      await tx.vacancyMatchMark.updateMany({
        where: { jobSeekerId: seeker.id, liftedAt: null, OR: [{ vacancyId: vacancy.id, kind: 'not_for_job' }, { kind: 'not_looking' }] },
        data: { liftedAt: now, liftedByStaffId: actor.sub, liftedReason: MANUAL_LINK_SOURCE, liveKey: null },
      });
      return row;
    });
    await this.audit.log({
      actorId: actor.sub, action: 'matchmaking.manual_link', entityType: 'job_seeker', entityCode: seeker.code, city: vacancy.city,
      after: { source: MANUAL_LINK_SOURCE, vacancy: vacancy.code, business: vacancy.business.code, warnings: warnings.map((w) => w.code) },
      changedFields: ['matchInterest'],
    });
    const [signed, paid] = await Promise.all([
      this.prisma.businessAgreement.count({ where: { businessId: vacancy.business.id } }),
      this.payGates.states([seeker.id]),
    ]);
    return {
      matchInterestId: interest.id,
      vacancyId: vacancy.id,
      signed: signed > 0,
      jobSeeker: { id: seeker.id, code: seeker.code, name: seeker.name, paid99: (paid.get(seeker.id) ?? 'unpaid') !== 'unpaid' },
      warnings,
    };
  }

  /** Who and what can never be linked, whatever the fit. */
  private async check(vacancyRef: unknown, seekerRef: unknown) {
    const [vacancy, seeker, policy] = await Promise.all([
      this.prisma.vacancy.findFirst({ where: ref(vacancyRef, 'VC-', 'vacancyId'), select: VACANCY_SELECT }),
      this.prisma.jobSeeker.findFirst({ where: ref(seekerRef, 'JS-', 'jobSeekerId'), select: SEEKER_SELECT }),
      this.pricing.current(),
    ]);
    if (!vacancy || vacancy.business.anonymisedAt) throw new NotFoundException('Vacancy not found');
    if (!seeker || seeker.anonymisedAt) throw new NotFoundException('Job seeker not found');
    const now = this.clock.now();
    if (isBanned(seeker)) throw new ConflictException('This person is banned and cannot be linked');
    if (!(POOL_SEEKER_STATUSES as readonly string[]).includes(seeker.status)) throw new ConflictException('This job seeker is not looking through Laboura now');
    if (seeker.dateOfBirth && (now.getTime() - seeker.dateOfBirth.getTime()) / (365.2425 * DAY_MS) < policy.adultMinimumAge) {
      throw new ConflictException('This person is under age and cannot be linked');
    }
    for (const [subjectType, subjectId, who] of [['job_seeker', seeker.id, 'job seeker'], ['business', vacancy.business.id, 'business']] as const) {
      const blocks = await blocksFor(this.prisma, { subjectType, subjectId });
      if (blocks.has('do_not_call')) throw new ConflictException(`This ${who} asked not to be called`);
      if (blocks.has('wrong_number')) throw new ConflictException(`This ${who} has a wrong number marked. Correct the number first.`);
    }
    if (isBusinessSuspended(vacancy.business, now)) throw new ConflictException('This business is suspended');
    const open = (POOL_VACANCY_STATUSES as readonly string[]).includes(vacancy.status);
    if (!open || ((await this.matching.openingsLeft([vacancy])).get(vacancy.id) ?? 0) <= 0) {
      throw new ConflictException('This vacancy is closed or filled');
    }
    const booked = await this.prisma.interview.findFirst({
      where: { vacancyId: vacancy.id, jobSeekerId: seeker.id, OR: [{ status: { in: ['offered', 'confirmed'] } }, { result: 'selected' }] },
      select: { id: true },
    });
    if (booked) throw new ConflictException('He is already booked for this vacancy');
    return { vacancy, seeker };
  }

  private async warnings(
    vacancy: Prisma.VacancyGetPayload<{ select: typeof VACANCY_SELECT }>,
    seeker: Prisma.JobSeekerGetPayload<{ select: typeof SEEKER_SELECT }>,
  ): Promise<LinkWarning[]> {
    const [resolver, policy, centres] = await Promise.all([
      loadTradeResolver(this.prisma), this.pricing.current(), loadPreferredAreaCentres(this.prisma, [seeker]),
    ]);
    const out: LinkWarning[] = [];
    const wanted = resolver.key(vacancy.tradeSkill);
    if (!seeker.trades.some((t) => resolver.key(t.trade) === wanted)) {
      out.push({ code: 'trade', message: `Different work: the job is ${vacancy.tradeSkill}, he does ${seeker.trades.map((t) => t.trade).join(', ') || 'no listed work'}` });
    }
    const reach = vacancy.latitude !== null && vacancy.longitude !== null
      ? travelReach(
          travelOrigins(seeker, preferredCentresOf(seeker.preferredLocalities, centres, seeker.preferredAreaKm)),
          vacancy.latitude, vacancy.longitude, seeker.travelDistanceKm, anywhereApplies(seeker, vacancy.city),
        )
      : null;
    const days = policy.salaryDaysPerMonth;
    const monthly = (amount: number, period: string | null) => (period === 'daily' ? amount * days : amount);
    const fit = fitLabel({
      distanceKm: reach ? Math.round(reach.distanceKm * 10) / 10 : null,
      limitKm: reach?.limitKm ?? seeker.travelDistanceKm,
      floorPaise: seeker.guaranteeFloorPaise ?? monthly(seeker.minSalary, seeker.salaryPeriod),
      topPaise: monthly(vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise ?? 0, vacancy.salaryPeriod),
    });
    if (reach && !reach.within && fit.distanceKm !== null) {
      out.push({ code: 'distance', message: `Far: ${fit.distanceKm} km, ${fit.kmOverLimit} km more than he goes` });
    }
    // One person's pay against one job's pay, in words and his own figure: not a money total.
    if (fit.payGapPaise > 0) out.push({ code: 'pay', message: `Pay gap: the job pays ₹${Math.round(fit.payGapPaise / 100).toLocaleString('en-IN')} a month less than he asks` });
    if (seeker.status !== 'active') out.push({ code: 'registration', message: 'His registration or payment is not complete: the booking may ask for it first' });
    if (vacancy.status !== 'open') out.push({ code: 'not_confirmed', message: 'The vacancy is not confirmed yet: the interview can be booked once it is' });
    return out;
  }
}
