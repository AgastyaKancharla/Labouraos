import { OwnTeam } from '../../common/rbac/own-team';
import { RegistrationStepsPolicy } from '../registration-steps/registration-steps.policy';
import { REFUND_FORFEITING_HIT_REASONS } from '../job-seeker/job-seeker-refund-guards';
import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { refundGuaranteeDeadline } from '../../common/money/money';
import { candidateAge } from './interview-result-window';
import { ConsentClock } from '../consent/consent-clock';
import { PricingPolicy, PricingService } from '../pricing/pricing.service';
import { isUnconfirmedVacancyStatus, isVacancyWaitingForTeamLead, VACANCY_WAITS_FOR_TEAM_LEAD_MESSAGE } from './vacancy-confirmation.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { jobSeekerHasTrade } from '../job-seeker/job-seeker-legacy-read';
import { loadTradeResolver } from '../trade/related-trades';
import { compareMatches, refundPriorityOf } from '../refund-priority/refund-priority.rules';
import { shiftFits, vacancyShiftCategory } from '../business/business-shift';
import {
  loadPreferredAreaCentres, nearestTravelOrigin, preferredCentresOf, PreferredAreaCentre, TravelOrigin, travelOrigins,
} from './travel-distance';
import {
  BUSINESS_PAUSED_MESSAGE, FIRST_HIRE_UNPAID_MESSAGE,
  businessCandidateAccess,
  BusinessCandidateAccessInput,
} from '../business/business-candidate-access';
import {
  CANDIDATE_PHOTO_LINK_TTL_SECONDS,
  CANDIDATE_PHOTO_STORAGE,
  CandidatePhotoStorage,
} from '../job-seeker/photo-storage';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEIGHT_KEYS = ['clock', 'distance', 'experience', 'salary', 'reliability', 'completeness', 'pastResults'] as const;

const OPTIONAL_PROFILE_FIELDS = [
  'gender', 'whatsappPhone', 'photoStoragePath', 'photoTakenAt', 'locality', 'pincode', 'latitude', 'longitude',
  'travelDistanceKm', 'preferredLocalities', 'willingToRelocate', 'needsAccommodation',
  'salaryPeriod', 'availableFrom', 'lookingSince', 'shiftPreference', 'jobType',
  'currentlyWorking', 'lastEmployer', 'lastRole', 'lastSalaryPaise', 'educationLevel',
  'certificates', 'drivingLicenceType', 'ownVehicle', 'policeVerified', 'hasSmartphone',
  'cvStoragePath', 'keySkills', 'qualification', 'currentSalaryPaise',
] as const;

type FactorName = (typeof WEIGHT_KEYS)[number];
type MatchCandidate = {
  id: string;
  status: string;
  name: string;
  minSalary: number;
  maxSalary: number;
  salaryPeriod: string | null;
  guaranteeFloorPaise: number | null;
  paymentReceivedAt: Date | null;
  /** Rev 211: when his 30 days started (paid and ID passed); the clock factor counts from here. */
  guaranteeStartsAt: Date | null;
  dateOfBirth: Date | null;
  gender: string | null;
  latitude: number | null;
  longitude: number | null;
  travelDistanceKm: number | null;
  availableFrom: Date | null;
  shiftPreference: string | null;
  drivingLicenceType: string | null;
  certificates: string[];
  preferredLocalities: string[];
  /** Owner, 21 Dec 2026: centres of his preferred work areas (set when the pool is loaded); an area without a centre is absent. */
  preferredAreaCentres?: PreferredAreaCentre[];
  willingToRelocate: boolean | null;
  needsAccommodation: boolean | null;
  whatsappPhone: string | null;
  locality: string | null;
  pincode: string | null;
  lookingSince: Date | null;
  jobType: string | null;
  currentlyWorking: boolean | null;
  lastEmployer: string | null;
  lastRole: string | null;
  lastSalaryPaise: number | null;
  educationLevel: string | null;
  ownVehicle: boolean | null;
  policeVerified: boolean | null;
  hasSmartphone: boolean | null;
  cvStoragePath: string | null;
  keySkills: string[];
  qualification: string | null;
  currentSalaryPaise: number | null;
  photoStoragePath: string | null;
  photoTakenAt: Date | null;
  trades: Array<{ trade: string; yearsExperience: number; isPrimary: boolean }>;
  languages: Array<{ language: string; speaks: boolean }>;
  hits: Array<{ reason: string; reversedAt: Date | null }>;
  placements: Array<{ businessId: string; status: string; paymentDueAt?: Date | null; replacementCandidates: Array<{ status: string }> }>;
  replacementCandidateOffers: Array<{ status: string; placement: { businessId: string } }>;
  payments: Array<{ type: string; status: string; createdAt: Date }>;
  interviews: Array<{ status: string; businessId: string; result: string | null; offerSentAt: Date | null }>;
  consents: Array<{ purpose: string; granted: boolean; grantedAt: Date | null; withdrawnAt: Date | null }>;
};

type VacancyForMatching = {
  id: string;
  code: string;
  status: string;
  headcount?: number;
  city: string;
  businessId: string;
  tradeSkill: string;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  latitude: number | null;
  longitude: number | null;
  experienceRequiredYears: number | null;
  languagesRequired: string[];
  licencesRequired: string[];
  availableFrom: Date | null;
  startDate: Date | null;
  ageMin: number | null;
  ageMax: number | null;
  genderRequirement: string | null;
  shift: string | null;
  /** The picked business shift's times (17 Nov): day/night is read from them. */
  shiftStartTime?: string | null;
  shiftEndTime?: string | null;
  business: BusinessCandidateAccessInput;
};

type CandidateMatch = {
  jobSeekerId: string;
  score: number;
  /** Close to a refund (Phase 21 Task 7): shown before others with an equal match. */
  priority?: boolean;
  daysLeft?: number | null;
  matchReasons: string[];
  salaryWarning?: 'below_minimum_ask_him';
  photoStoragePath: string | null;
  card: {
    firstName: string;
    photoUrl: string | null;
    photoUrlExpiresInSeconds: number | null;
    age: number;
    trade: string;
    yearsExperience: number;
    languages: string[];
    distanceKm: number;
    expectedSalary: { minPaise: number; maxPaise: number };
    matchReasons: string[];
  };
};

@Injectable()
export class MatchingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricingService: PricingService,
    private readonly clock: ConsentClock,
    @Optional() @Inject(CANDIDATE_PHOTO_STORAGE) private readonly photoStorage?: CandidatePhotoStorage,
    /** Owner, 21 Dec 2026: a consent-only job seeker is in the pool before he pays (see consentOnlyMatchableIds). */
    @Optional() private readonly registrationSteps?: RegistrationStepsPolicy,
  ) {}

  /**
   * Owner, 22 Dec 2026: a person who has not paid is not matched. Only `active` people (who have paid) are in the pool.
   * The consent-only rule stays in RegistrationStepsPolicy for the Rs 99 registration step that comes next.
   */
  private async consentOnlyIds(): Promise<string[]> {
    return [];
  }

  /** The pool filter: `active` people, plus consent-only people. `extra` narrows both (a Team Lead's own team). */
  private async matchablePoolWhere(extra: Prisma.JobSeekerWhereInput = {}): Promise<Prisma.JobSeekerWhereInput> {
    const ids = await this.consentOnlyIds();
    if (ids.length === 0) return { status: 'active', ...extra };
    return { AND: [{ OR: [{ status: 'active' }, { id: { in: ids } }] }, extra] };
  }

  /**
   * The ranked candidates for a vacancy. `viewer` narrows the pool for the
   * person looking: a Team Lead sees only job seekers their own team
   * registered (owner decision, 14 Nov; OwnTeam). Everyone else, and the
   * internal callers that pass no viewer, see the city-wide pool.
   */
  async match(vacancyId: string, options: { page: number; viewer?: { id: string; role: string }; allowPaidNotFieldChecked?: boolean }) {
    if (!Number.isInteger(options.page) || options.page < 1) {
      throw new BadRequestException('page must be a positive integer');
    }

    const vacancy = (await this.prisma.vacancy.findFirst({
      where: vacancyId.startsWith('VC-') ? { code: vacancyId } : { id: vacancyId },
      include: { business: true },
    })) as VacancyForMatching | null;
    if (!vacancy) throw new NotFoundException(`Vacancy '${vacancyId}' not found`);
    if (isUnconfirmedVacancyStatus(vacancy.status)) {
      throw new BadRequestException('Candidates are shown only after the contact person confirms this vacancy by OTP');
    }
    if (isVacancyWaitingForTeamLead(vacancy.status)) throw new BadRequestException(VACANCY_WAITS_FOR_TEAM_LEAD_MESSAGE);
    const access = businessCandidateAccess(vacancy.business, undefined, { allowPaidNotFieldChecked: options.allowPaidNotFieldChecked });
    if (!access.allowed) {
      throw new ForbiddenException(access.reason === 'paused'
        ? BUSINESS_PAUSED_MESSAGE
        : access.reason === 'first_hire_unpaid'
          ? FIRST_HIRE_UNPAID_MESSAGE
          : 'Candidates are hidden until the business is verified');
    }

    // Owner, 22 Dec 2026: another name for the same work counts as that trade. Related work never does (not here).
    const trades = await loadTradeResolver(this.prisma);
    const listedTrade = await this.prisma.trade.findFirst({
      where: { active: true, nameKey: trades.key(vacancy.tradeSkill) },
      select: { id: true },
    });
    const full = (await this.fullVacancyIds([vacancy])).has(vacancy.id);
    if (!listedTrade || full) {
      return {
        vacancyId: vacancy.id,
        page: options.page,
        pageSize: (await this.pricingService.current()).matchPageSize,
        total: 0,
        leftOut: { no_location: 0, no_travel_distance: 0, consent_missing: 0 },
        matches: [],
        ...(full ? { vacancyFull: true } : {}),
      };
    }

    const policy = await this.pricingService.current();
    const weights = this.readWeights(policy.matchingWeights);
    const now = this.clock.now();
    const teamWhere: Prisma.JobSeekerWhereInput = {};
    if (options.viewer?.role === 'team_lead') {
      teamWhere.registeredByStaffId = { in: await new OwnTeam(this.prisma).memberIds(options.viewer.id) };
    }
    const consentOnly = new Set(await this.consentOnlyIds());
    const poolWhere = await this.matchablePoolWhere(teamWhere);
    const pool = (await this.loadCandidatePool(poolWhere)).filter((seeker) => seeker.status === 'active' || (seeker.status === 'consented' && consentOnly.has(seeker.id)));
    const { matches, nearMisses, leftOut } = this.evaluate({ ...vacancy, tradeSkill: trades.resolve(vacancy.tradeSkill) }, pool, policy, weights, now, options.allowPaidNotFieldChecked);

    // Close to a refund: a priority candidate goes before others with an equal match.
    const byId = new Map(pool.map((seeker) => [seeker.id, seeker]));
    for (const match of matches) {
      const seeker = byId.get(match.jobSeekerId);
      const marker = seeker
        ? refundPriorityOf(seeker, now, policy.jobSeekerGuaranteeDays, policy.refundPriorityWindowDays)
        : { priority: false, daysLeft: null };
      match.priority = marker.priority;
      match.daysLeft = marker.priority ? marker.daysLeft : null;
    }
    matches.sort(compareMatches);
    const pageSize = policy.matchPageSize;
    const offset = (options.page - 1) * pageSize;
    const pageMatches = await Promise.all(matches.slice(offset, offset + pageSize).map(async (match) => {
      const { photoStoragePath, ...publicMatch } = match;
      const photoUrl = photoStoragePath
        ? await this.requirePhotoStorage().signedUrl(photoStoragePath, CANDIDATE_PHOTO_LINK_TTL_SECONDS)
        : null;
      return {
        ...publicMatch,
        card: {
          ...match.card,
          photoUrl,
          photoUrlExpiresInSeconds: photoUrl ? CANDIDATE_PHOTO_LINK_TTL_SECONDS : null,
        },
      };
    }));
    const pageNearMisses = await Promise.all(nearMisses.slice(offset, offset + pageSize).map(async (match) => {
      const { photoStoragePath, ...publicMatch } = match;
      const photoUrl = photoStoragePath
        ? await this.requirePhotoStorage().signedUrl(photoStoragePath, CANDIDATE_PHOTO_LINK_TTL_SECONDS)
        : null;
      return {
        ...publicMatch,
        card: {
          ...match.card,
          photoUrl,
          photoUrlExpiresInSeconds: photoUrl ? CANDIDATE_PHOTO_LINK_TTL_SECONDS : null,
        },
      };
    }));

    return {
      vacancyId: vacancy.id,
      page: options.page,
      pageSize,
      total: matches.length,
      nearMissesTotal: nearMisses.length,
      leftOut,
      matches: pageMatches,
      nearMisses: pageNearMisses,
    };
  }

  /**
   * The same Step 1 rules as match(), for many vacancies at once, without pages,
   * photos or scores leaving the service. Used by the growth sweeps (shortage
   * tasks, win-back list). For each vacancy: the ids of job seekers who pass every
   * rule (near misses on salary are not counted), or null when candidates cannot
   * be shown for it at all (not confirmed, business not verified or paused, trade
   * not on the list).
   */
  async suitableSeekerIds(
    vacancyIds: string[],
    seekerWhere?: Prisma.JobSeekerWhereInput,
  ): Promise<Map<string, string[] | null>> {
    const result = new Map<string, string[] | null>();
    if (vacancyIds.length === 0) return result;
    const vacancies = (await this.prisma.vacancy.findMany({
      where: { id: { in: vacancyIds } },
      include: { business: true },
    })) as unknown as VacancyForMatching[];
    const listedTrades = new Set(
      (await this.prisma.trade.findMany({ where: { active: true }, select: { nameKey: true } })).map((row) => row.nameKey),
    );
    const policy = await this.pricingService.current();
    const weights = this.readWeights(policy.matchingWeights);
    const now = this.clock.now();
    const pool = await this.loadCandidatePool(seekerWhere ?? (await this.matchablePoolWhere()));
    const full = await this.fullVacancyIds(vacancies);
    const trades = await loadTradeResolver(this.prisma);
    for (const vacancy of vacancies) {
      if (
        full.has(vacancy.id) ||
        isUnconfirmedVacancyStatus(vacancy.status) ||
        isVacancyWaitingForTeamLead(vacancy.status) ||
        !businessCandidateAccess(vacancy.business).allowed ||
        !listedTrades.has(trades.key(vacancy.tradeSkill))
      ) {
        result.set(vacancy.id, null);
        continue;
      }
      const { matches } = this.evaluate({ ...vacancy, tradeSkill: trades.resolve(vacancy.tradeSkill) }, pool, policy, weights, now);
      result.set(vacancy.id, matches.map((match) => match.jobSeekerId));
    }
    return result;
  }

  /**
   * The other direction of the same rules: open vacancies that suit one job
   * seeker (the call agent's "Best matching jobs" and "Book an interview").
   * A vacancy is listed only if the seeker passes that vacancy's own Step 1
   * filters (evaluate(), nothing relaxed; salary near misses are left out).
   * Nearest first, then the better-paid job. Business names are never
   * returned: they stay hidden until he says yes to the offer.
   */
  /**
   * FA15x "No more matches": why there aren't more. Among active job seekers
   * with this trade and consent who live within their own travel distance:
   * how many there are, how many are left out by salary (their guaranteed
   * floor is above the vacancy's top, beyond the near-miss band) and by
   * shift, and what top salary would bring the salary ones in. Counts only:
   * no names, no scores.
   */
  async whyNoMore(vacancyRef: string) {
    const vacancy = (await this.prisma.vacancy.findFirst({
      where: vacancyRef.startsWith('VC-') ? { code: vacancyRef } : { id: vacancyRef },
      include: { business: true },
    })) as VacancyForMatching | null;
    if (!vacancy) throw new NotFoundException(`Vacancy '${vacancyRef}' not found`);
    const policy = await this.pricingService.current();
    const pool = await this.loadCandidatePool(await this.matchablePoolWhere());
    let withinDistance = 0;
    let salaryAbove = 0;
    let shiftOnly = 0;
    // 29 Nov (browser test): "1 within distance, 0 left out" with nobody shown. Matching also leaves
    // out anyone available after the start date and anyone failing the other rules (language,
    // licence, age, gender, a live offer, a business that turned him down); they are counted too.
    let availableLater = 0;
    let otherRules = 0;
    const now = this.clock.now();
    let highestFloor = 0;
    const vacancyMax = vacancy.salaryMinPaise === null
      ? 0
      : monthlyAmount(vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise, vacancy.salaryPeriod, policy.salaryDaysPerMonth);
    const wantedTrade = (await loadTradeResolver(this.prisma)).resolve(vacancy.tradeSkill);
    for (const seeker of pool) {
      if (!jobSeekerHasTrade(seeker, wantedTrade)) continue;
      const purposes = new Set(seeker.consents.filter((c) => c.granted && c.grantedAt && !c.withdrawnAt).map((c) => c.purpose));
      if (!purposes.has('job_matching') || !purposes.has('profile_sharing')) continue;
      if (vacancy.latitude === null || vacancy.longitude === null) continue;
      const nearestOrigin = nearestTravelOrigin(originsOf(seeker), vacancy.latitude, vacancy.longitude);
      if (nearestOrigin === null) continue;
      if (seeker.travelDistanceKm === null) continue;
      if (nearestOrigin.distanceKm > seeker.travelDistanceKm) continue;
      withinDistance += 1;
      if (vacancy.salaryMinPaise !== null && this.salarySuitability(seeker, vacancy, policy.salaryDaysPerMonth) === false) {
        salaryAbove += 1;
        const floor = seeker.guaranteeFloorPaise ?? monthlyAmount(seeker.minSalary, seeker.salaryPeriod, policy.salaryDaysPerMonth);
        highestFloor = Math.max(highestFloor, floor);
        continue;
      }
      const vacancyShift = vacancyShiftCategory(vacancy);
      if (seeker.shiftPreference && vacancyShift && !shiftFits(seeker.shiftPreference, vacancyShift)) {
        shiftOnly += 1;
        continue;
      }
      if (seeker.availableFrom && vacancy.startDate && seeker.availableFrom.getTime() > vacancy.startDate.getTime()) {
        availableLater += 1;
        continue;
      }
      if (!this.passesBeforeDistanceRules(seeker, { ...vacancy, tradeSkill: wantedTrade }) || !this.passesAfterDistanceRules(seeker, vacancy, policy.adultMinimumAge, now)) {
        otherRules += 1;
      }
    }
    // Round the suggestion up to the next ₹1,000 (100,000 paise).
    const raiseToPaise = salaryAbove > 0 ? Math.ceil(highestFloor / 100_000) * 100_000 : null;
    return {
      vacancyId: vacancy.id,
      trade: vacancy.tradeSkill,
      vacancyMaxPaise: vacancyMax,
      withinDistance,
      leftOutSalaryAbove: salaryAbove,
      leftOutShift: shiftOnly,
      leftOutAvailableLater: availableLater,
      leftOutOther: otherRules,
      raiseToPaise,
    };
  }

  async jobsForSeeker(jobSeekerRef: string, options: { page: number; vacancyId?: string }) {
    if (!Number.isInteger(options.page) || options.page < 1) {
      throw new BadRequestException('page must be a positive integer');
    }
    const policy = await this.pricingService.current();
    const pageSize = policy.matchPageSize;
    const now = this.clock.now();
    const [seeker] = await this.loadCandidatePool(
      jobSeekerRef.startsWith('JS-') ? { code: jobSeekerRef } : { id: jobSeekerRef },
    );
    if (!seeker) throw new NotFoundException(`Job seeker '${jobSeekerRef}' not found`);
    const empty = (reason: string) => ({ jobSeekerId: seeker.id, page: options.page, pageSize, total: 0, blockedReason: reason, jobs: [] });
    // 30 Nov: a placed worker is working; say so instead of "registration not complete".
    if (seeker.status === 'placed') return empty('placed');
    if (seeker.status !== 'active' && !(seeker.status === 'consented' && (await this.consentOnlyIds()).includes(seeker.id))) return empty('not_active');
    const purposes = new Set(seeker.consents.filter((c) => c.granted && c.grantedAt && !c.withdrawnAt).map((c) => c.purpose));
    if (!purposes.has('job_matching') || !purposes.has('profile_sharing')) return empty('consent_missing');
    if (this.hasLiveOffer(seeker.id, seeker)) return empty('live_offer');
    if (originsOf(seeker).length === 0) return empty('no_location');
    if (seeker.travelDistanceKm === null) return empty('no_travel_distance');
    const listedTrades = new Set(
      (await this.prisma.trade.findMany({ where: { active: true }, select: { nameKey: true } })).map((row) => row.nameKey),
    );
    const trades = await loadTradeResolver(this.prisma);
    const seekerTrades = seeker.trades.map((t) => trades.key(t.trade)).filter((key) => listedTrades.has(key));
    if (seekerTrades.length === 0) return empty('no_listed_trade');

    const weights = this.readWeights(policy.matchingWeights);
    const vacancies = await this.prisma.vacancy.findMany({
      where: { status: 'open', latitude: { not: null }, longitude: { not: null }, ...(options.vacancyId ? { id: options.vacancyId } : {}) },
      include: {
        business: true,
        interviewSlots: {
          where: { startsAt: { gt: now } },
          orderBy: { startsAt: 'asc' },
          take: 6,
          include: { interviews: { where: { status: { in: ['offered', 'confirmed'] } }, select: { id: true } } },
        },
      },
    });
    const suitable: Array<{ vacancy: (typeof vacancies)[number]; distanceKm: number; monthlyMax: number; origin: TravelOrigin | null }> = [];
    const seekerOrigins = originsOf(seeker);
    const full = await this.fullVacancyIds(vacancies);
    for (const row of vacancies) {
      if (full.has(row.id)) continue;
      const vacancy = row as unknown as VacancyForMatching;
      if (!seekerTrades.includes(trades.key(vacancy.tradeSkill))) continue;
      if (!businessCandidateAccess(vacancy.business).allowed) continue;
      const { matches } = this.evaluate({ ...vacancy, tradeSkill: trades.resolve(vacancy.tradeSkill) }, [seeker], policy, weights, now);
      if (matches.length === 0) continue;
      // Owner, 21 Dec 2026: the smallest distance from his home or any preferred work area.
      const nearest = nearestTravelOrigin(seekerOrigins, vacancy.latitude!, vacancy.longitude!);
      if (nearest === null) continue;
      const distanceKm = nearest.distanceKm;
      const monthlyMax = monthlyAmount(vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise ?? 0, vacancy.salaryPeriod, policy.salaryDaysPerMonth);
      suitable.push({ vacancy: row, distanceKm, monthlyMax, origin: nearest.origin });
    }
    suitable.sort((a, b) =>
      a.distanceKm - b.distanceKm || b.monthlyMax - a.monthlyMax || a.vacancy.code.localeCompare(b.vacancy.code));
    const offset = (options.page - 1) * pageSize;
    const round = (km: number) => Math.round(km * 10) / 10;
    const jobs = suitable.slice(offset, offset + pageSize).map(({ vacancy, distanceKm, origin }) => ({
      vacancyId: vacancy.id,
      vacancyCode: vacancy.code,
      trade: vacancy.tradeSkill,
      roleTitle: vacancy.roleTitle,
      locality: vacancy.locality,
      businessType: vacancy.business.businessType,
      salaryMinPaise: monthlyAmount(vacancy.salaryMinPaise ?? 0, vacancy.salaryPeriod, policy.salaryDaysPerMonth),
      salaryMaxPaise: monthlyAmount(vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise ?? 0, vacancy.salaryPeriod, policy.salaryDaysPerMonth),
      shift: vacancy.shift,
      workingHours: vacancy.workingHours,
      weeklyOff: vacancy.weeklyOff,
      extras: vacancy.extras,
      interviewType: vacancy.interviewType,
      // 1 Dec: the usual walk-in hours (Settings) — a walk-in job with no slot is booked for a picked day at these.
      walkIn: { start: policy.walkInStart, end: policy.walkInEnd },
      distanceKm: round(distanceKm),
      /** Which place the distance is measured from: his home, or one of his preferred work areas (named). */
      distanceFrom: origin?.kind === 'preferred' ? { kind: 'preferred' as const, area: origin.area } : { kind: 'home' as const, area: null },
      suitability: {
        sameTrade: true,
        salaryInRange: true,
        distanceKm: round(distanceKm),
        travelDistanceKm: seeker.travelDistanceKm,
        shift: vacancy.shift ?? seeker.shiftPreference,
      },
      slots: vacancy.interviewSlots.map((slot) => ({
        id: slot.id,
        startsAt: slot.startsAt.toISOString(),
        endsAt: slot.endsAt.toISOString(),
        placesLeft: slot.capacity === null ? null : Math.max(0, slot.capacity - slot.interviews.length),
      })),
    }));
    return { jobSeekerId: seeker.id, page: options.page, pageSize, total: suitable.length, blockedReason: null, jobs };
  }

  private async loadCandidatePool(seekerWhere: Prisma.JobSeekerWhereInput): Promise<MatchCandidate[]> {
    const seekers = (await this.prisma.jobSeeker.findMany({
      where: seekerWhere,
      include: {
        trades: true,
        languages: true,
        // Only hits of the current guarantee: paying ₹499 again supersedes earlier ones.
        hits: { where: { supersededAt: null }, select: { reason: true, reversedAt: true } },
        placements: { include: { replacementCandidates: { select: { status: true } } } },
        interviews: { select: { status: true, businessId: true, result: true, offerSentAt: true } },
        replacementCandidateOffers: { include: { placement: { select: { businessId: true } } } },
        payments: { select: { type: true, status: true, createdAt: true } },
      },
    })) as unknown as MatchCandidate[];
    const activeConsents = await this.prisma.consent.findMany({
      where: {
        subjectType: 'job_seeker',
        subjectId: { in: seekers.map((seeker) => seeker.id) },
        purpose: { in: ['job_matching', 'profile_sharing'] },
        granted: true,
        grantedAt: { not: null },
        withdrawnAt: null,
      },
      select: { subjectId: true, purpose: true, granted: true, grantedAt: true, withdrawnAt: true },
    });
    const consentsBySeeker = new Map<string, MatchCandidate['consents']>();
    for (const consent of activeConsents) {
      const rows = consentsBySeeker.get(consent.subjectId) ?? [];
      rows.push(consent);
      consentsBySeeker.set(consent.subjectId, rows);
    }
    // Owner, 21 Dec 2026: the centres of his preferred work areas, from our Area list (one query for the whole pool).
    const centres = await loadPreferredAreaCentres(this.prisma, seekers);
    // His trades under their listed names (in memory only; nothing is written).
    const trades = await loadTradeResolver(this.prisma);
    return seekers.map((seeker) => ({
      ...seeker,
      trades: (seeker.trades ?? []).map((row) => ({ ...row, trade: trades.resolve(row.trade) })),
      consents: consentsBySeeker.get(seeker.id) ?? [],
      preferredAreaCentres: preferredCentresOf(seeker.preferredLocalities, centres),
    }));
  }

  private evaluate(
    vacancy: VacancyForMatching,
    pool: MatchCandidate[],
    policy: PricingPolicy,
    weights: Record<FactorName, number>,
    now: Date,
    allowPaidNotFieldChecked = false,
  ): { matches: CandidateMatch[]; nearMisses: CandidateMatch[]; leftOut: { no_location: number; no_travel_distance: number; consent_missing: number } } {
    const leftOut = { no_location: 0, no_travel_distance: 0, consent_missing: 0 };
    const matches: CandidateMatch[] = [];
    const nearMisses: CandidateMatch[] = [];
    for (const seeker of pool) {
      const consentPurposes = new Set(
        seeker.consents
          .filter((row) => row.granted && row.grantedAt && !row.withdrawnAt)
          .map((row) => row.purpose),
      );
      const hasConsent = consentPurposes.has('job_matching') && consentPurposes.has('profile_sharing');
      if (!hasConsent) {
        leftOut.consent_missing += 1;
        continue;
      }
      const salarySuitability = this.salarySuitability(seeker, vacancy, policy.salaryDaysPerMonth);
      if (!salarySuitability || !this.passesBeforeDistanceRules(seeker, vacancy)) continue;
      const nearest = vacancy.latitude === null || vacancy.longitude === null
        ? null
        : nearestTravelOrigin(originsOf(seeker), vacancy.latitude, vacancy.longitude);
      if (nearest === null) {
        leftOut.no_location += 1;
        continue;
      }
      if (seeker.travelDistanceKm === null) {
        leftOut.no_travel_distance += 1;
        continue;
      }
      const distanceKm = nearest.distanceKm;
      if (distanceKm > seeker.travelDistanceKm) continue;
      if (!this.passesAfterDistanceRules(seeker, vacancy, policy.adultMinimumAge, now, allowPaidNotFieldChecked)) continue;
      const match = this.score(
        seeker,
        vacancy,
        distanceKm,
        weights,
        policy.jobSeekerGuaranteeDays,
        policy.salaryDaysPerMonth,
        policy.maxHits,
        now,
      );
      if (salarySuitability === 'near_miss') {
        nearMisses.push({ ...match, salaryWarning: 'below_minimum_ask_him' });
      } else {
        matches.push(match);
      }
    }
    return { matches, nearMisses, leftOut };
  }

  private salarySuitability(
    seeker: MatchCandidate,
    vacancy: VacancyForMatching,
    salaryDaysPerMonth: number,
  ): 'suitable' | 'near_miss' | false {
    if (vacancy.salaryMinPaise === null) return false;
    const vacancyMax = monthlyAmount(vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise, vacancy.salaryPeriod, salaryDaysPerMonth);
    const guaranteeFloor = seeker.guaranteeFloorPaise ?? monthlyAmount(seeker.minSalary, seeker.salaryPeriod, salaryDaysPerMonth);
    if (vacancyMax >= guaranteeFloor) return 'suitable';
    if (vacancyMax >= Math.ceil(guaranteeFloor * 0.9)) return 'near_miss';
    return false;
  }

  private passesBeforeDistanceRules(
    seeker: MatchCandidate,
    vacancy: VacancyForMatching,
  ): boolean {
    if (!jobSeekerHasTrade(seeker, vacancy.tradeSkill)) return false;
    if (vacancy.salaryMinPaise === null) return false;
    if (this.hasLiveOffer(seeker.id, seeker)) return false;
    return true;
  }

  private passesAfterDistanceRules(
    seeker: MatchCandidate,
    vacancy: VacancyForMatching,
    adultMinimumAge: number,
    now: Date,
    allowPaidNotFieldChecked = false,
  ): boolean {
    if (this.businessRejected(vacancy.businessId, seeker.id, seeker)) return false;

    const providedLanguages = seeker.languages.filter((row) => row.speaks).map((row) => row.language.toLowerCase());
    if (vacancy.languagesRequired.some((language) => !providedLanguages.includes(language.toLowerCase()))) return false;
    const licences = [seeker.drivingLicenceType, ...seeker.certificates].filter((value): value is string => !!value)
      .map((value) => value.toLowerCase());
    if (vacancy.licencesRequired.some((licence) => !licences.includes(licence.toLowerCase()))) return false;

    if (seeker.availableFrom && vacancy.startDate && seeker.availableFrom.getTime() > vacancy.startDate.getTime()) return false;
    if (!seeker.dateOfBirth) return false;
    const age = ageOn(seeker.dateOfBirth, now);
    if (age < adultMinimumAge || (vacancy.ageMin !== null && age < vacancy.ageMin) || (vacancy.ageMax !== null && age > vacancy.ageMax)) return false;
    if (vacancy.genderRequirement && !['none', 'any'].includes(vacancy.genderRequirement.toLowerCase()) &&
      seeker.gender?.toLowerCase() !== vacancy.genderRequirement.toLowerCase()) return false;
    // 17 Nov: a vacancy that picked a business shift is day or night by its times; older ones by their word.
    // 25 Dec: a vacancy open to any shift fits day, night and rotational people alike (it used to be hidden from them).
    if (!shiftFits(seeker.shiftPreference, vacancyShiftCategory(vacancy))) return false;
    if (!businessCandidateAccess(vacancy.business, undefined, { allowPaidNotFieldChecked }).allowed) return false;
    return true;
  }

  private score(
    seeker: MatchCandidate,
    vacancy: VacancyForMatching,
    distanceKm: number,
    weights: Record<FactorName, number>,
    guaranteeDays: number,
    salaryDaysPerMonth: number,
    maxHits: number,
    now: Date,
  ): CandidateMatch {
    const matchedTrade = seeker.trades.find((trade) => trade.trade.trim().toLowerCase() === vacancy.tradeSkill.trim().toLowerCase());
    const experience = matchedTrade?.yearsExperience ?? 0;
    const travelDistance = seeker.travelDistanceKm ?? 0;
    const deadline = seeker.guaranteeStartsAt ? refundGuaranteeDeadline(seeker.guaranteeStartsAt, guaranteeDays) : null;
    const daysLeft = deadline ? Math.ceil((deadline.getTime() - now.getTime()) / DAY_MS) : guaranteeDays;
    const clockScore = deadline && now > deadline && this.refundStillOwed(seeker) ? 1 : clip((guaranteeDays - daysLeft) / guaranteeDays);
    const experienceScore = vacancy.experienceRequiredYears
      ? clip(experience / vacancy.experienceRequiredYears)
      : 1;
    const vacancyMin = monthlyAmount(vacancy.salaryMinPaise ?? 0, vacancy.salaryPeriod, salaryDaysPerMonth);
    const vacancyMax = monthlyAmount(vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise ?? 0, vacancy.salaryPeriod, salaryDaysPerMonth);
    const seekerMin = monthlyAmount(seeker.minSalary, seeker.salaryPeriod, salaryDaysPerMonth);
    const salaryScore = vacancyMax <= vacancyMin
      ? (seekerMin <= vacancyMin ? 1 : 0)
      : clip(1 - Math.max(0, seekerMin - vacancyMin) / (vacancyMax - vacancyMin));
    const reliabilityScore = clip(1 - seeker.hits.filter((hit) => !hit.reversedAt).length / maxHits);
    const completenessScore = completeness(seeker);
    const results = [...seeker.placements.flatMap((placement) => {
      if (placement.status === 'rejected') return [false];
      if (['confirmed', 'active', 'completed', 'replaced', 'dropped_out'].includes(placement.status)) return [true];
      return [];
    }), ...seeker.placements.flatMap((placement) => placement.replacementCandidates.map((candidate) => candidate.status === 'accepted' ? true : candidate.status === 'rejected' ? false : null).filter((v): v is boolean => v !== null))];
    const selected = results.filter(Boolean).length;
    const pastResultsScore = results.length ? selected / results.length : 0.5;
    const factors: Record<FactorName, number> = {
      clock: clockScore,
      distance: clip(1 - distanceKm / travelDistance),
      experience: experienceScore,
      salary: salaryScore,
      reliability: reliabilityScore,
      completeness: completenessScore,
      pastResults: pastResultsScore,
    };
    const score = (Object.keys(weights) as FactorName[]).reduce((total, key) => total + factors[key] * weights[key], 0);
    const tradeYears = matchedTrade?.yearsExperience ?? 0;
    const matchReasons = [
      `${vacancy.tradeSkill}, ${tradeYears} yrs`,
      `${Math.round(distanceKm)} km away`,
      'Salary fits',
      deadline ? `Day ${Math.min(guaranteeDays, Math.max(1, guaranteeDays - daysLeft))} of ${guaranteeDays}` : `Day 1 of ${guaranteeDays}`,
    ];
    return {
      jobSeekerId: seeker.id,
      score,
      matchReasons,
      photoStoragePath: seeker.photoStoragePath,
      card: {
        firstName: seeker.name.trim().split(/\s+/)[0] ?? '',
        photoUrl: null,
        photoUrlExpiresInSeconds: null,
        age: ageOn(seeker.dateOfBirth!, now),
        trade: matchedTrade?.trade ?? vacancy.tradeSkill,
        yearsExperience: experience,
        languages: seeker.languages.filter((language) => language.speaks).map((language) => language.language),
        distanceKm: Math.round(distanceKm),
        expectedSalary: {
          minPaise: seekerMin,
          maxPaise: monthlyAmount(seeker.maxSalary, seeker.salaryPeriod, salaryDaysPerMonth),
        },
        matchReasons,
      },
    };
  }

  private requirePhotoStorage(): CandidatePhotoStorage {
    if (!this.photoStorage) throw new Error('Candidate photo storage is not configured');
    return this.photoStorage;
  }

  private refundStillOwed(seeker: MatchCandidate): boolean {
    // A day-30 refund can only be owed once his 30 days started (rev 211).
    if (!seeker.guaranteeStartsAt) return false;
    const hasPaidActivation = seeker.paymentReceivedAt !== null || seeker.payments.some((payment) => payment.type === 'activation' && ['succeeded', 'completed'].includes(payment.status));
    const alreadyRefunded = seeker.payments.some((payment) => payment.type === 'refund' && ['succeeded', 'completed'].includes(payment.status));
    const refundForfeitingHit = seeker.hits.some((hit) => !hit.reversedAt && (REFUND_FORFEITING_HIT_REASONS as readonly string[]).includes(hit.reason));
    return hasPaidActivation && !alreadyRefunded && !refundForfeitingHit;
  }

  /**
   * 30 Nov: vacancies whose every opening is taken. A seat is taken by a
   * placement that is not cancelled, dropped out or replaced; one awaiting
   * the owner's fee holds its seat only while the fee window is open (the
   * same rule as a live offer). Only replacement vacancies are ever marked
   * 'filled', so a full vacancy otherwise stays 'open' and kept getting
   * candidates.
   */
  private async fullVacancyIds(vacancies: Array<{ id: string; headcount?: number }>): Promise<Set<string>> {
    const left = await this.openingsLeft(vacancies);
    return new Set(vacancies.filter((v) => (left.get(v.id) ?? 0) <= 0).map((v) => v.id));
  }

  /**
   * Openings still free on each vacancy: its headcount less the placements that hold a place (an unpaid selection holds
   * one only while its fee window is open). The same rule decides when a vacancy is full for matching.
   */
  async openingsLeft(vacancies: Array<{ id: string; headcount?: number }>): Promise<Map<string, number>> {
    if (vacancies.length === 0) return new Map();
    const now = this.clock.now();
    const rows = await this.prisma.placement.findMany({
      where: { vacancyId: { in: vacancies.map((v) => v.id) }, status: { notIn: ['cancelled', 'dropped_out', 'replaced'] } },
      select: { vacancyId: true, status: true, paymentDueAt: true },
    });
    const taken = new Map<string, number>();
    for (const row of rows) {
      if (row.status === 'awaiting_payment' && row.paymentDueAt && row.paymentDueAt <= now) continue;
      taken.set(row.vacancyId, (taken.get(row.vacancyId) ?? 0) + 1);
    }
    return new Map(vacancies.map((v) => [v.id, Math.max(0, Math.max(1, v.headcount ?? 1) - (taken.get(v.id) ?? 0))]));
  }

  private hasLiveOffer(_jobSeekerId: string, seeker: MatchCandidate): boolean {
    // awaiting_payment: the owner has selected him and the fee is due — he is
    // taken while the fee window is open. Once the deadline passes unpaid
    // (#219 review) he is offered to other businesses again.
    const now = this.clock.now();
    const feeWindowOpen = (row: { paymentDueAt?: Date | null }) => !row.paymentDueAt || row.paymentDueAt > now;
    return seeker.placements.some((row) =>
      row.status === 'offered' || row.status === 'confirmed' || (row.status === 'awaiting_payment' && feeWindowOpen(row))) ||
      seeker.interviews.some((row) => row.status === 'offered' || row.status === 'confirmed') ||
      seeker.replacementCandidateOffers.some((row) => row.status === 'offered');
  }

  private businessRejected(businessId: string, _jobSeekerId: string, seeker: MatchCandidate): boolean {
    return seeker.placements.some((row) => row.businessId === businessId && (
      row.status === 'rejected' || row.replacementCandidates.some((candidate) => candidate.status === 'rejected')
    )) || seeker.interviews.some((interview) => interview.businessId === businessId && interview.result === 'not_selected');
  }

  private readWeights(value: Prisma.JsonValue): Record<FactorName, number> {
    const object = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, Prisma.JsonValue> : {};
    const weights = {} as Record<FactorName, number>;
    for (const key of WEIGHT_KEYS) {
      const configured = object[key];
      if (typeof configured !== 'number' || !Number.isFinite(configured) || configured < 0) {
        throw new Error(`PricingPolicy matchingWeights.${key} must be a non-negative number`);
      }
      weights[key] = configured;
    }
    return weights;
  }
}

/** His home pin and his preferred work areas' centres (owner, 21 Dec 2026): where a job's distance is measured from. */
function originsOf(seeker: MatchCandidate): TravelOrigin[] {
  return travelOrigins(seeker, seeker.preferredAreaCentres);
}

/** The Trade.nameKey form of a trade name (the same normalisation as the trade list). */
export function tradeKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-IN');
}

function monthlyAmount(amount: number, period: string | null, daysPerMonth: number): number {
  return period?.toLowerCase() === 'daily' ? amount * daysPerMonth : amount;
}

/** Age on the IST day of `now`. */
function ageOn(dateOfBirth: Date, now: Date): number {
  return candidateAge(dateOfBirth, now);
}

function completeness(seeker: MatchCandidate): number {
  const row = seeker as unknown as Record<string, unknown>;
  const filled = OPTIONAL_PROFILE_FIELDS.filter((field) => {
    const value = row[field];
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === 'string') return value.trim().length > 0;
    return value !== null && value !== undefined;
  }).length;
  return OPTIONAL_PROFILE_FIELDS.length ? filled / OPTIONAL_PROFILE_FIELDS.length : 0;
}

function clip(value: number): number {
  return Math.max(0, Math.min(1, value));
}
