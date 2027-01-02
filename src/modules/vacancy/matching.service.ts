import { OwnTeam } from '../../common/rbac/own-team';
import { RegistrationStepsPolicy } from '../registration-steps/registration-steps.policy';
import { REFUND_FORFEITING_HIT_REASONS } from '../job-seeker/job-seeker-refund-guards';
import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { refundGuaranteeDeadline } from '../../common/money/money';
import { openBanReview } from '../conduct/permanent-ban.check';
import { candidateAge } from './interview-result-window';
import { ConsentClock } from '../consent/consent-clock';
import { PricingPolicy, PricingService } from '../pricing/pricing.service';
import { isUnconfirmedVacancyStatus, isVacancyWaitingForTeamLead, VACANCY_WAITS_FOR_TEAM_LEAD_MESSAGE } from './vacancy-confirmation.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { BusyGate } from '../../common/busy-gate';
import { jobSeekerHasTrade } from '../job-seeker/job-seeker-legacy-read';
import { loadTradeResolver, tradeTier } from '../trade/related-trades';
import { compareMatches, refundPriorityOf } from '../refund-priority/refund-priority.rules';
import { loadHiddenSeekerIds, loadRemovedPeople } from '../vacancy-marks/vacancy-marks.read';
import { shiftFits, vacancyShiftCategory } from '../business/business-shift';
import {
  DEFAULT_MATCH_KM, anywhereApplies, distanceInKm, loadPreferredAreaCentres, travelReach, preferredCentresOf, PreferredAreaCentre, TravelOrigin, travelOrigins,
} from './travel-distance';
import { BUSINESS_PAUSED_MESSAGE, FIRST_HIRE_UNPAID_MESSAGE, businessAccessMessage, businessCandidateAccess, BusinessCandidateAccessInput, SIGNED_AGREEMENT } from '../business/business-candidate-access';
import { wantedExtrasOf } from '../job-seeker/job-needs';
import {
  CANDIDATE_PHOTO_LINK_TTL_SECONDS,
  CANDIDATE_PHOTO_STORAGE,
  CandidatePhotoStorage,
} from '../job-seeker/photo-storage';

/**
 * Only what the app's job lists read (load test, 28 Dec 2026): a list goes over hundreds of vacancies, and whole rows
 * (vacancy 60 columns, business 90) took most of the server's time. A rule that reads a new column adds it here.
 */
const APP_BUSINESS_SELECT = {
  name: true, businessType: true, locality: true, storeReview: true, verificationStatus: true, inPersonOnboardedAt: true, fieldVerifiedAt: true,
  pausedAt: true, suspendedAt: true, suspendedUntil: true, firstHireRequired: true, firstHirePaidAt: true, firstHirePlan: true,
  autoCheckReasons: true, appCheckStatus: true, appHiddenAt: true, ...SIGNED_AGREEMENT,
} satisfies Prisma.BusinessSelect;
const APP_VACANCY_SELECT = {
  id: true, code: true, status: true, headcount: true, city: true, businessId: true, tradeSkill: true, salaryMinPaise: true, salaryMaxPaise: true,
  salaryPeriod: true, latitude: true, longitude: true, experienceRequiredYears: true, languagesRequired: true, licencesRequired: true, startDate: true,
  ageMin: true, ageMax: true, genderRequirement: true, shift: true, shiftStartTime: true, shiftEndTime: true, createdAt: true,
  roleTitle: true, locality: true, workingHours: true, weeklyOff: true, extras: true, description: true,
  business: { select: APP_BUSINESS_SELECT },
} satisfies Prisma.VacancySelect;
/** Columns of a job seeker that matching never reads; everything else of the row stays. */
const SEEKER_UNREAD = {
  code: true, phone: true, phoneVerified: true, preferredCallWindowStart: true, preferredCallWindowEnd: true, hitCount: true, referredById: true,
  registeredByStaffId: true, assignedStaffId: true, assignedAt: true, termsAcceptedAt: true, termsAcceptedFloorPaise: true, termsAcceptedVersion: true,
  termsAcceptedLanguage: true, termsAcceptedHash: true, messageLanguage: true, heardFrom: true, updatedAt: true, pausedAt: true, foundOwnJobAt: true,
} satisfies Prisma.JobSeekerOmit;

const DAY_MS = 24 * 60 * 60 * 1000;
const WEIGHT_KEYS = ['clock', 'distance', 'experience', 'salary', 'reliability', 'completeness', 'pastResults'] as const;

const OPTIONAL_PROFILE_FIELDS = [
  'gender', 'whatsappPhone', 'photoStoragePath', 'photoTakenAt', 'locality', 'pincode', 'latitude', 'longitude',
  'travelDistanceKm', 'preferredLocalities', 'preferredAreaKm', 'anywhereInCity', 'willingToRelocate', 'needsAccommodation',
  'salaryPeriod', 'availableFrom', 'lookingSince', 'shiftPreference', 'jobType',
  'currentlyWorking', 'lastEmployer', 'lastRole', 'lastSalaryPaise', 'educationLevel',
  'certificates', 'drivingLicenceType', 'ownVehicle', 'policeVerified', 'hasSmartphone',
  'cvStoragePath', 'keySkills', 'qualification', 'currentSalaryPaise',
] as const;

type FactorName = (typeof WEIGHT_KEYS)[number];
type MatchCandidate = {
  id: string;
  /** Made with a store reviewer's number: meets only the other store review account. */
  storeReview?: boolean;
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
  /** The Laboura app's lists only (`forApp`): vacancies with an interview offered, fixed or declined. */
  heldVacancyIds?: ReadonlySet<string>;
  createdAt?: Date;
  shiftPreference: string | null;
  drivingLicenceType: string | null;
  certificates: string[];
  preferredLocalities: string[];
  /** Owner, 28 Dec 2026: each work place's own km, his city, and "anywhere in the city". */
  preferredAreaKm?: unknown;
  anywhereInCity?: boolean;
  city?: string;
  /** Owner, 21 Dec 2026: centres of his preferred work areas (set when the pool is loaded); an area without a centre is absent. */
  preferredAreaCentres?: PreferredAreaCentre[];
  willingToRelocate: boolean | null;
  needsAccommodation: boolean | null;
  jobNeeds?: string[];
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
  business: BusinessCandidateAccessInput & { storeReview?: boolean };
};

/** What a both-yes booking warns about. distanceUnknown: 'place' = a location is missing, 'limit' = how far he goes is not known. */
export interface BookingGap {
  kmOverLimit: number;
  payGapPaise: number;
  distanceUnknown: 'place' | 'limit' | null;
  payNotSet: boolean;
}

type CandidateMatch = {
  jobSeekerId: string;
  score: number;
  /** Close to a refund (Phase 21 Task 7): shown before others with an equal match. */
  priority?: boolean;
  daysLeft?: number | null;
  matchReasons: string[];
  salaryWarning?: 'below_minimum_ask_him';
  /** Set only for a booking where both said yes despite distance or pay. */
  gap?: BookingGap;
  photoStoragePath: string | null;
  card: {
    firstName: string;
    photoUrl: string | null;
    photoUrlExpiresInSeconds: number | null;
    age: number;
    trade: string;
    yearsExperience: number;
    languages: string[];
    distanceKm: number | null;
    expectedSalary: { minPaise: number; maxPaise: number };
    matchReasons: string[];
  };
};

/**
 * The Laboura app's "Jobs for me" also shows a preview to someone who gave his consents but is not active yet (not paid,
 * or his ID check not passed): these statuses only. `lead` has not given every consent; every other status is in a job,
 * ended, paused or banned.
 */
export const APP_PREVIEW_SEEKER_STATUSES: readonly string[] = ['consented', 'pending_activation', 'paid_waiting_id'];

/** Why the app shows no jobs to a job seeker, and no people for a vacancy (docs/customer-app-api.md §24). */
export type AppJobsWaiting = 'consent' | 'details' | 'placed' | 'offer_open' | 'paused';
export type AppPeopleWaiting = 'not_confirmed' | 'not_approved' | 'fee_due' | 'paused' | 'full' | 'closed';
export type AppPairCheck = 'suitable' | 'sign_up_not_finished' | 'work_not_added' | 'not_suitable';
/** Where a job or a person is outside what was asked. `start` is told to the business only. */
export type AppNote =
  | { code: 'distance'; distanceKm: number; limitKm: number }
  | { code: 'pay'; payUpToPaise: number; wantedPaise: number }
  | { code: 'shift'; shift: string }
  | { code: 'start'; date: string };
/** With no open job in his works: this many open vacancies of other works. */
const OTHER_OPENINGS = 10;

/**
 * Paid interviews in the app (switch app_interviews, owner 26 Dec 2026): looking and tapping Interested are free, so someone
 * who gave consent takes part before the fee and the ID check, a business before any fee, and an interview already fixed with
 * another business hides nothing.
 *
 * Never a dead end (owner, 28 Dec 2026): in the app's lists, free or not, distance, pay, shift and start date hide nothing.
 * What is outside what was asked is marked (`fits: false`, `notes`) and comes after what fits (`appLook`). The office's
 * matching (`evaluate`) is not changed by any of this.
 */
export interface AppMatchOptions {
  freeMatching?: boolean;
  /** Looking only (the new app's "All jobs"): needs the person's permission to use the details, not the one to be shown to businesses. */
  lookOnly?: boolean;
}

/** The five things a match is made of, each worth 20 points. Null: one side did not say it. */
export interface AppMatchParts { work: boolean; distance: boolean | null; pay: boolean | null; shift: boolean | null; start: boolean | null }
export const matchPercent = (parts: AppMatchParts): number => Object.values(parts).filter((fits) => fits === true).length * 20;

export interface AppJob {
  vacancyId: string;
  trade: string;
  roleTitle: string | null;
  businessKind: string | null;
  area: string | null;
  salaryMinPaise: number;
  salaryMaxPaise: number;
  shift: string | null;
  workingHours: string | null;
  weeklyOff: string | null;
  extras: string[];
  /** Whole kilometres; null when a map point is missing. */
  distanceKm: number | null;
  fits: boolean;
  notes: AppNote[];
  parts: AppMatchParts;
  /** day, night, rotational or any, when the vacancy says so. */
  shiftKind: string | null;
  /** For the new app's job page; free text that names the business or a number is null. */
  experienceYears: number | null;
  openings: number;
  startDate: string | null;
  postedAt: string | null;
  about: string | null;
}
/** One open job of any work, for "All jobs". `mine`: a work he has on his profile, so he can apply at once. */
export interface AppOpenJob extends AppJob { mine: boolean; category: string | null }
export interface AppJobsPage {
  page: number;
  pageSize: number;
  total: number;
  waiting: AppJobsWaiting | null;
  canSayInterested: boolean;
  jobs: AppJob[];
  /** With no job that fits: the ones ONE answer of his keeps from fitting, as counts (first page only; for older apps). */
  almost?: AppAlmost[];
  /** Only when no job of his works is open to him: open jobs of other works (first page only, else empty). */
  otherOpenings?: AppJob[];
}
/** A job further than this is another town: moving there is not one changed answer. */
const ALMOST_WITHIN_KM = 40;
/** A job may ask for its start this many days before he can come, and is still worth asking both. */
export const START_GRACE_DAYS = 15;

/**
 * Can he come in time? The start date is the day the business would LIKE someone: a vacancy still open after it needs a person
 * now. Until 26 Dec 2026 a passed date hid the job from everyone (18 of the 20 open vacancies).
 */
export function canStartInTime(availableFrom: Date | null, startDate: Date | null, now: Date): boolean {
  if (!availableFrom || !startDate) return true;
  return availableFrom.getTime() <= Math.max(startDate.getTime(), now.getTime()) + START_GRACE_DAYS * 24 * 60 * 60 * 1000;
}
export type AppAlmostReason = 'pay' | 'distance' | 'shift';
export interface AppAlmost {
  reason: AppAlmostReason;
  jobs: number;
  /** pay: the most any of them pays, a month. */
  payUpToPaise: number | null;
  /** distance: the nearest of them, in whole kilometres. */
  nearestKm: number | null;
}
export interface AppPerson {
  /** For the caller only: the app gets an opaque ref instead. */
  jobSeekerId: string;
  firstName: string;
  age: number | null;
  trade: string;
  yearsExperience: number | null;
  languages: string[];
  distanceKm: number | null;
  shift: string | null;
  fits: boolean;
  notes: AppNote[];
  /** The day he says he can join (YYYY-MM-DD), or null when he gave none. */
  availableFrom: string | null;
  /** What he wants besides the pay (VACANCY_EXTRAS). */
  wants: string[];
  parts: AppMatchParts;
  /** The least he asked for, a month. */
  wantedPayPaise: number | null;
}
export interface AppPeoplePage {
  page: number;
  pageSize: number;
  total: number;
  waiting: AppPeopleWaiting | null;
  people: AppPerson[];
}

/** People the free lists may show: consent is checked by evaluate(); anyone not active yet must be using the app himself. */
const FREE_MATCHING_POOL: Prisma.JobSeekerWhereInput = {
  OR: [
    { status: 'active' },
    // Everyone who gave the permission to be shown, in the app or on our link (owner, 28 Dec 2026: "we have a lot of
    // kitchen helpers, why does it not show them?"). appLook() still asks for both permissions of each person.
    { status: { in: [...APP_PREVIEW_SEEKER_STATUSES] } },
  ],
  // Someone who asked us to delete the account is shown to nobody while it waits.
  NOT: { customerProfiles: { some: { status: 'active', account: { status: 'deletion_requested' } } } },
};

/** The same person without the interviews and offers still running (free matching: they block nothing). Results stay. */
function forFreeSeeker(seeker: MatchCandidate): MatchCandidate {
  return {
    ...seeker,
    interviews: seeker.interviews.filter((row) => row.status !== 'offered' && row.status !== 'confirmed'),
  };
}

/** `km` is the unrounded distance, for ordering only: it never leaves the service. */
type AppLook = { fits: boolean; notes: AppNote[]; distanceKm: number | null; km: number | null; parts: AppMatchParts };

/** A person as the app's lists read them: from a rough place, with the vacancies that have an offer or a no on them. */
function forApp(loaded: MatchCandidate, options: AppMatchOptions): MatchCandidate {
  const held = loaded.interviews.filter((row) => ['offered', 'confirmed', 'declined'].includes(row.status));
  return withRoughPlace({
    ...(options.freeMatching ? forFreeSeeker(loaded) : loaded),
    heldVacancyIds: new Set(held.map((row) => (row as { vacancyId?: string }).vacancyId ?? '')),
  });
}

/** Unknown places last. */
function nearestFirst(a: number | null, b: number | null): number {
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  return a - b;
}

/** For older apps: with nothing that fits, how many ONE answer keeps from fitting (his pay, how far he goes, his shift). */
function appAlmost(shown: ReadonlyArray<AppLook & { monthlyMax: number }>): AppAlmost[] {
  if (shown.some((job) => job.fits)) return [];
  return (['pay', 'distance', 'shift'] as const).flatMap((reason) => {
    const jobs = shown.filter((job) => job.notes.length === 1 && job.notes[0]!.code === reason && (reason !== 'distance' || job.distanceKm! <= ALMOST_WITHIN_KM));
    if (jobs.length === 0) return [];
    return [{
      reason,
      jobs: jobs.length,
      payUpToPaise: reason === 'pay' ? Math.max(...jobs.map((job) => job.monthlyMax)) : null,
      nearestKm: reason === 'distance' ? Math.min(...jobs.map((job) => job.distanceKm!)) : null,
    }];
  });
}

/**
 * About a kilometre. The app's lists measure from a rough place, never the exact pin: both sides can move their own pin and
 * watch the distance (or the list) change, which with exact places would lead a stranger to a person's home or to the shop.
 */
const ROUGH_PLACE_DEGREES = 0.01;
const roughly = (degrees: number | null) => (degrees === null ? null : Number((Math.round(degrees / ROUGH_PLACE_DEGREES) * ROUGH_PLACE_DEGREES).toFixed(2)));

/** The same person or vacancy with its pin moved to the middle of its square kilometre. For the Laboura app's lists only. */
export function withRoughPlace<T extends { latitude: number | null; longitude: number | null }>(row: T): T {
  return { ...row, latitude: roughly(row.latitude), longitude: roughly(row.longitude) };
}

/** A square that surely holds every place within `km` (and the rough pin's own half kilometre), for a database filter. */
export function squareAround(at: { latitude: number; longitude: number }, km: number): { latitude: { gte: number; lte: number }; longitude: { gte: number; lte: number } } {
  const lat = (km + 2) / 110;
  const lon = lat / Math.max(0.1, Math.cos(((Math.abs(at.latitude) + lat) * Math.PI) / 180));
  return { latitude: { gte: at.latitude - lat, lte: at.latitude + lat }, longitude: { gte: at.longitude - lon, lte: at.longitude + lon } };
}

/** Not turned down, only not looked at yet. A match with a banned business waits in pending_tl_check and is not in this list. */
export const NOT_CHECKED_YET_STATUSES: readonly string[] = ['lead', 'pending_visit'];

/**
 * Free matching (the owner, 26 Dec 2026: nobody waits for us to look, post a vacancy or tap Interested): the first-hire fee,
 * the business check and the check of an unusual vacancy hold nothing here. Suspended, paused, turned-down and possibly banned
 * businesses stay blocked. The check, when it is asked for, comes before the business pays for an interview
 * (AppMeetingService, switch app_business_check).
 */
function forFreeMatching(vacancy: VacancyForMatching): VacancyForMatching {
  const failed = (vacancy.business as { appCheckStatus?: string | null }).appCheckStatus === 'failed';
  const status = failed ? 'rejected' : vacancy.business.verificationStatus ?? 'lead';
  return {
    ...vacancy,
    status: isVacancyWaitingForTeamLead(vacancy.status) ? 'open' : vacancy.status,
    business: { ...vacancy.business, firstHireRequired: false, verificationStatus: NOT_CHECKED_YET_STATUSES.includes(status) ? 'verified' : status },
  };
}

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
  /**
   * Owner, 26 Dec 2026: who is left off a vacancy's list: a person taken off THAT vacancy ("not for this job", a live mark on
   * the vacancy work card) or "not looking now" until a date (every vacancy). Read once per call; the answer is a pair test.
   */
  private async offListFor(vacancyIds: string[], now: Date): Promise<(vacancyId: string, jobSeekerId: string) => boolean> {
    const [removed, hidden] = await Promise.all([loadRemovedPeople(this.prisma, { vacancyIds }), loadHiddenSeekerIds(this.prisma, now)]);
    return (vacancyId, jobSeekerId) => hidden.has(jobSeekerId) || removed.get(vacancyId)?.has(jobSeekerId) === true;
  }

  private async consentOnlyIds(): Promise<string[]> {
    return [];
  }

  /** The pool filter: `active` people, plus consent-only people. `extra` narrows both (a Team Lead's own team). */
  private async matchablePoolWhere(extra: Prisma.JobSeekerWhereInput = {}, allowId?: string): Promise<Prisma.JobSeekerWhereInput> {
    const ids = [...(await this.consentOnlyIds()), ...(allowId ? [allowId] : [])];
    // A store reviewer's record is never offered to a real shop.
    if (ids.length === 0) return { status: 'active', storeReview: false, ...extra };
    return { AND: [{ storeReview: false, OR: [{ status: 'active' }, { id: { in: ids } }] }, extra] };
  }

  /**
   * The ranked candidates for a vacancy. `viewer` narrows the pool for the
   * person looking: a Team Lead sees only job seekers their own team
   * registered (owner decision, 14 Nov; OwnTeam). Everyone else, and the
   * internal callers that pass no viewer, see the city-wide pool.
   */
  async match(vacancyId: string, options: { page: number; viewer?: { id: string; role: string }; allowPaidNotFieldChecked?: boolean; allowConsentedId?: string; bothSaidYesId?: string }) {
    if (!Number.isInteger(options.page) || options.page < 1) {
      throw new BadRequestException('page must be a positive integer');
    }

    const vacancy = (await this.prisma.vacancy.findFirst({
      where: vacancyId.startsWith('VC-') ? { code: vacancyId } : { id: vacancyId },
      include: { business: { include: SIGNED_AGREEMENT } },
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
          : businessAccessMessage(access, 'Candidates are hidden until the business is verified'));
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
    // Owner, 28 Dec 2026: the ₹99 never blocks a booking. Booking passes the one consented, unpaid person it is booking.
    if (options.allowConsentedId) consentOnly.add(options.allowConsentedId);
    const poolWhere = await this.matchablePoolWhere(teamWhere, options.allowConsentedId);
    // Owner, 26 Dec 2026: a person taken off THIS vacancy ("not for this job") or "not looking now" is not shown for it.
    const offList = await this.offListFor([vacancy.id], now);
    const pool = (await this.loadCandidatePool(poolWhere)).filter((seeker) => (seeker.status === 'active' || (['consented', 'pending_activation'].includes(seeker.status) && consentOnly.has(seeker.id))) && !offList(vacancy.id, seeker.id));
    const { matches, nearMisses, leftOut } = this.evaluate({ ...vacancy, tradeSkill: trades.resolve(vacancy.tradeSkill) }, pool, policy, weights, now, options.allowPaidNotFieldChecked, options.bothSaidYesId);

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
      where: { id: { in: vacancyIds }, business: { storeReview: false } },
      include: { business: { include: SIGNED_AGREEMENT } },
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
    const offList = await this.offListFor(vacancies.map((x) => x.id), now);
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
      result.set(vacancy.id, matches.map((match) => match.jobSeekerId).filter((id) => !offList(vacancy.id, id)));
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
      include: { business: { include: SIGNED_AGREEMENT } },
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
      const reach = reachOf(seeker, vacancy);
      if (reach === null) continue;
      if (!reach.within) continue;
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
    const listedTrades = new Set(
      (await this.prisma.trade.findMany({ where: { active: true }, select: { nameKey: true } })).map((row) => row.nameKey),
    );
    const trades = await loadTradeResolver(this.prisma);
    const seekerTrades = seeker.trades.map((t) => trades.key(t.trade)).filter((key) => listedTrades.has(key));
    if (seekerTrades.length === 0) return empty('no_listed_trade');

    const weights = this.readWeights(policy.matchingWeights);
    const vacancies = await this.prisma.vacancy.findMany({
      where: { status: 'open', business: { storeReview: false }, latitude: { not: null }, longitude: { not: null }, ...(options.vacancyId ? { id: options.vacancyId } : {}) },
      include: {
        business: { include: SIGNED_AGREEMENT },
        interviewSlots: {
          where: { startsAt: { gt: now } },
          orderBy: { startsAt: 'asc' },
          take: 6,
          include: { interviews: { where: { status: { in: ['offered', 'confirmed'] } }, select: { id: true } } },
        },
      },
    });
    const suitable: Array<{ vacancy: (typeof vacancies)[number]; distanceKm: number; monthlyMax: number; origin: TravelOrigin | null }> = [];
    const full = await this.fullVacancyIds(vacancies);
    // Owner, 26 Dec 2026: a vacancy he was taken off ("not for this job") is not listed for him.
    const offList = await this.offListFor(vacancies.map((x) => x.id), now);
    for (const row of vacancies) {
      if (full.has(row.id) || offList(row.id, seeker.id)) continue;
      const vacancy = row as unknown as VacancyForMatching;
      if (!seekerTrades.includes(trades.key(vacancy.tradeSkill))) continue;
      if (!businessCandidateAccess(vacancy.business).allowed) continue;
      const { matches } = this.evaluate({ ...vacancy, tradeSkill: trades.resolve(vacancy.tradeSkill) }, [seeker], policy, weights, now);
      if (matches.length === 0) continue;
      // Owner, 21 Dec 2026: the smallest distance from his home or any preferred work area.
      const nearest = reachOf(seeker, vacancy);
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

  // ─── The Laboura app: "Jobs for me" and "People for my vacancy" (read-only; staff matching above is unchanged) ───

  /**
   * Jobs for one job seeker, for the app: the same suitability as jobsForSeeker (evaluate(), nothing relaxed, no near
   * misses), nearest first. Someone who gave consent but is not active yet gets the same list as a preview
   * (`canSayInterested` false). Never the business's name, place or contact, the vacancy's code or its slots.
   * `hiddenVacancyIds`: vacancies staff already closed for him. `firstVacancyIds`: businesses that already said
   * Interested in him and wait for his answer: they lead the list, so they are always on page 1 (owner, 28 Dec 2026).
   */
  async appJobsForSeeker(jobSeekerId: string, options: { page: number; hiddenVacancyIds?: readonly string[]; firstVacancyIds?: readonly string[] } & AppMatchOptions): Promise<AppJobsPage> {
    if (!Number.isInteger(options.page) || options.page < 1) {
      throw new BadRequestException('page must be a positive integer');
    }
    const policy = await this.pricingService.current();
    const pageSize = policy.matchPageSize;
    const [loaded] = await this.loadCandidatePool({ id: jobSeekerId });
    if (!loaded) throw new NotFoundException('Job seeker not found');
    const seeker = forApp(loaded, options);
    const waiting = await this.appSeekerWaiting(seeker, policy);
    if (waiting) return { page: options.page, pageSize, total: 0, waiting, canSayInterested: false, jobs: [] };
    const hidden = new Set(options.hiddenVacancyIds ?? []);
    const waitsForHim = new Set(options.firstVacancyIds ?? []);
    // Both lists below ask the same trade list and the same open works: read once.
    const works = await this.appOpenWorks(options);
    const shown = (await this.appOpenVacancies(seeker, policy, options, works))
      .filter(({ vacancy }) => !hidden.has(vacancy.id))
      .sort((a, b) => Number(waitsForHim.has(b.vacancy.id)) - Number(waitsForHim.has(a.vacancy.id)));
    // With jobs of his own: only close work he could do today ("Store keeper" also sees "Store helper", owner 28 Dec 2026).
    const others = options.page === 1
      ? (await this.appOpenVacancies(seeker, policy, { ...options, otherWorks: shown.length === 0 ? true : 'similar' }, works)).filter(({ vacancy }) => !hidden.has(vacancy.id)).slice(0, OTHER_OPENINGS)
      : [];
    const card = (row: (typeof shown)[number]) => this.appJobCard(row, policy);
    const offset = (options.page - 1) * pageSize;
    return {
      page: options.page,
      pageSize,
      total: shown.length,
      waiting: null,
      canSayInterested: options.freeMatching === true || seeker.status === 'active',
      jobs: shown.slice(offset, offset + pageSize).map(card),
      almost: options.page === 1 ? appAlmost(shown) : [],
      otherOpenings: others.map(card),
    };
  }

  /** A job as the app shows it: never the business's name, place or contact, nor free text that gives one of them away. */
  private appJobCard(
    { vacancy, distanceKm, fits, notes, parts }: AppLook & { vacancy: OpenVacancies['vacancies'][number] }, policy: PricingPolicy,
  ): AppJob {
    const text = (value: string | null) => withoutBusinessDetails(value, vacancy.business.name);
    return {
      vacancyId: vacancy.id,
      trade: vacancy.tradeSkill,
      roleTitle: text(vacancy.roleTitle),
      businessKind: vacancy.business.businessType,
      area: text(vacancy.locality) ?? text(vacancy.business.locality),
      salaryMinPaise: monthlyAmount(vacancy.salaryMinPaise ?? 0, vacancy.salaryPeriod, policy.salaryDaysPerMonth),
      salaryMaxPaise: monthlyAmount(vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise ?? 0, vacancy.salaryPeriod, policy.salaryDaysPerMonth),
      shift: text(vacancy.shift),
      workingHours: text(vacancy.workingHours),
      weeklyOff: text(vacancy.weeklyOff),
      extras: vacancy.extras,
      // Whole kilometres: he can move his own pin, so a finer distance would give the shop's place away.
      distanceKm,
      fits,
      notes,
      parts,
      shiftKind: ['day', 'night', 'rotational', 'any'].find((kind) => kind === vacancyShiftCategory(vacancy)?.trim()) ?? null,
      experienceYears: vacancy.experienceRequiredYears,
      openings: vacancy.headcount,
      startDate: vacancy.startDate?.toISOString().slice(0, 10) ?? null,
      postedAt: vacancy.createdAt?.toISOString() ?? null,
      about: aboutJob(text(vacancy.description ?? null), vacancy),
    };
  }

  /**
   * Every open job of every work that may be shown to him, for the new app's "All jobs" (docs §30.8): the same rules and the same
   * limits as the lists above (appLook), his own works marked `mine`. Looking needs only the permission to use his details, and
   * having no listed work yet is no reason to show nothing. The caller filters, sorts and pages.
   */
  async appAllOpenJobs(jobSeekerId: string, options: { hiddenVacancyIds?: readonly string[]; onlyVacancyId?: string } & AppMatchOptions): Promise<{ waiting: AppJobsWaiting | null; jobs: AppOpenJob[] }> {
    const policy = await this.pricingService.current();
    const [loaded] = await this.loadCandidatePool({ id: jobSeekerId });
    if (!loaded) throw new NotFoundException('Job seeker not found');
    const look = { ...options, lookOnly: true };
    const seeker = forApp(loaded, look);
    const waiting = await this.appSeekerWaiting(seeker, policy, true);
    if (waiting && waiting !== 'details') return { waiting, jobs: [] };
    const works = await this.appOpenWorks(look);
    const [mine, others, trades] = await Promise.all([
      this.appOpenVacancies(seeker, policy, look, works),
      this.appOpenVacancies(seeker, policy, { ...look, otherWorks: true }, works),
      this.prisma.trade.findMany({ where: { active: true }, select: { name: true, nameKey: true, category: true } }),
    ]);
    const category = new Map(trades.map((trade) => [trade.nameKey, trade.category]));
    const hidden = new Set(options.hiddenVacancyIds ?? []);
    const card = (own: boolean) => (row: (typeof mine)[number]): AppOpenJob => ({
      ...this.appJobCard(row, policy), parts: { ...row.parts, work: own }, mine: own, category: category.get(works.trades.key(row.vacancy.tradeSkill)) ?? null,
    });
    const seen = (row: (typeof mine)[number]) => !hidden.has(row.vacancy.id);
    return { waiting: null, jobs: [...mine.filter(seen).map(card(true)), ...others.filter(seen).map(card(false))] };
  }

  /**
   * The cards of these vacancies for him, open or not, in no order: "My applications" shows a job also after it closed. Nothing is
   * said here about whether he may still apply.
   */
  async appCardsFor(jobSeekerId: string, vacancyIds: readonly string[], options: AppMatchOptions = {}): Promise<Map<string, AppJob>> {
    const out = new Map<string, AppJob>();
    if (vacancyIds.length === 0) return out;
    const policy = await this.pricingService.current();
    const [loaded] = await this.loadCandidatePool({ id: jobSeekerId });
    if (!loaded) return out;
    const seeker = forApp(loaded, options);
    const trades = await loadTradeResolver(this.prisma);
    const vacancies = await this.prisma.vacancy.findMany({ where: { id: { in: [...vacancyIds] } }, select: APP_VACANCY_SELECT });
    for (const row of vacancies) {
      const rough = withRoughPlace(row);
      const nearest = reachOf(seeker, rough as unknown as VacancyForMatching);
      const km = nearest === null ? null : nearest.distanceKm;
      const look: AppLook = {
        fits: false, notes: [], km, distanceKm: km === null ? null : nearest!.within ? Math.round(km) : Math.ceil(km),
        parts: { work: jobSeekerHasTrade(seeker, trades.resolve(row.tradeSkill)), distance: null, pay: null, shift: null, start: null },
      };
      out.set(row.id, this.appJobCard({ ...look, vacancy: row }, policy));
    }
    return out;
  }

  /** Open jobs as plain numbers around a place, for the sign-up (before anyone has a profile): no job, no business, no id. */
  async appOpenJobFacts(options: AppMatchOptions, at: { latitude: number; longitude: number } | null): Promise<Array<{ trade: string; category: string | null; payMaxPaise: number; km: number | null }>> {
    const policy = await this.pricingService.current();
    const now = this.clock.now();
    const [open, trades, listed] = await Promise.all([
      this.openVacancies(), loadTradeResolver(this.prisma), this.prisma.trade.findMany({ where: { active: true }, select: { nameKey: true, category: true } }),
    ]);
    const category = new Map(listed.map((trade) => [trade.nameKey, trade.category]));
    const left = openingsLeftOf(open.vacancies, open.placements, now);
    const facts = [];
    for (const row of open.vacancies) {
      const key = trades.key(row.tradeSkill);
      if (!category.has(key) || (left.get(row.id) ?? 0) <= 0 || row.business.storeReview || row.business.appHiddenAt || (!options.freeMatching && row.status !== 'open')) continue;
      const asStored = row as unknown as VacancyForMatching;
      const vacancy = withRoughPlace(options.freeMatching ? forFreeMatching(asStored) : asStored);
      if (!businessCandidateAccess(vacancy.business).allowed) continue;
      const km = at && vacancy.latitude !== null && vacancy.longitude !== null ? distanceInKm(withRoughPlace(at).latitude, withRoughPlace(at).longitude, vacancy.latitude, vacancy.longitude) : null;
      facts.push({
        trade: trades.resolve(row.tradeSkill), category: category.get(key) ?? null,
        payMaxPaise: monthlyAmount(vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise ?? 0, vacancy.salaryPeriod, policy.salaryDaysPerMonth), km,
      });
    }
    return facts;
  }

  /**
   * People for one vacancy, for the app: exactly the people match() returns as matches (no near misses, no left-out
   * counts), in the same order, only while the business may see candidates today (businessCandidateAccess). No score,
   * priority, salary, photo or photo link leaves this method; `jobSeekerId` is for the caller, which sends an opaque
   * ref instead. `hiddenJobSeekerIds`: people staff already closed for this vacancy.
   */
  async appPeopleForVacancy(vacancyId: string, options: { page: number; hiddenJobSeekerIds?: readonly string[]; /** Only these people, all on one page ("People who applied", or one person). */ onlyJobSeekerIds?: readonly string[] } & AppMatchOptions): Promise<AppPeoplePage> {
    if (!Number.isInteger(options.page) || options.page < 1) {
      throw new BadRequestException('page must be a positive integer');
    }
    const policy = await this.pricingService.current();
    const pageSize = policy.matchPageSize;
    const loaded = (await this.prisma.vacancy.findFirst({
      where: { id: vacancyId },
      include: { business: { include: SIGNED_AGREEMENT } },
    })) as VacancyForMatching | null;
    if (!loaded) throw new NotFoundException('Vacancy not found');
    const vacancy = withRoughPlace(options.freeMatching ? forFreeMatching(loaded) : loaded);
    const empty = (waiting: AppPeopleWaiting | null): AppPeoplePage => ({ page: options.page, pageSize, total: 0, waiting, people: [] });
    if (isUnconfirmedVacancyStatus(vacancy.status)) return empty('not_confirmed');
    if (isVacancyWaitingForTeamLead(vacancy.status)) return empty('not_approved');
    if (vacancy.status !== 'open') return empty('closed');
    const access = businessCandidateAccess(vacancy.business);
    if (!access.allowed) {
      if (access.reason === 'first_hire_unpaid') return empty('fee_due');
      return empty(access.reason === 'not_verified' ? 'not_approved' : 'paused');
    }
    if ((await this.fullVacancyIds([vacancy])).has(vacancy.id)) return empty('full');
    const trades = await loadTradeResolver(this.prisma);
    const listedTrade = await this.prisma.trade.findFirst({
      where: { active: true, nameKey: trades.key(vacancy.tradeSkill) },
      select: { id: true },
    });
    if (!listedTrade) return empty(null);

    // A store reviewer's shop never sees a real person, whichever way the lists work.
    if (loaded.business.storeReview && !options.freeMatching) return empty(null);

    const now = this.clock.now();
    // Only people who do this work are read; a different trade never fits (jobSeekerHasTrade), so nobody is missed.
    const wanted = trades.key(vacancy.tradeSkill);
    const names = (await this.prisma.jobSeekerTrade.groupBy({ by: ['trade'] })).map((row) => row.trade).filter((name) => trades.key(name) === wanted);
    if (names.length === 0) return empty(null);
    const sameWork: Prisma.JobSeekerWhereInput = { trades: { some: { trade: { in: names } } }, ...(options.onlyJobSeekerIds ? { id: { in: [...options.onlyJobSeekerIds] } } : {}) };
    const stopped = await this.stoppedSeekerIds();
    const pool = (options.freeMatching
      // The two store review accounts meet only each other.
      ? await this.loadCandidatePool({ AND: [FREE_MATCHING_POOL, sameWork, { storeReview: loaded.business.storeReview === true }] })
      : (await this.loadCandidatePool({ AND: [await this.matchablePoolWhere(), sameWork] })).filter((seeker) => seeker.status === 'active'))
      .filter((seeker) => !(seeker as MatchCandidate & { anonymisedAt?: Date | null }).anonymisedAt && !stopped.has(seeker.id))
      .map((seeker) => forApp(seeker, options));
    const stored = { ...vacancy, tradeSkill: trades.resolve(vacancy.tradeSkill) };
    const weights = this.readWeights(policy.matchingWeights);
    const fitting: CandidateMatch[] = [];
    const rest: Array<{ match: CandidateMatch; km: number | null; createdAt: number }> = [];
    const looks = new Map<string, AppLook>();
    for (const seeker of pool) {
      if (!jobSeekerHasTrade(seeker, stored.tradeSkill)) continue;
      const look = this.appLook('business', seeker, stored, policy, now);
      if (!look) continue;
      looks.set(seeker.id, look);
      // The score's distance part needs a limit; someone who gave none is scored against the widest.
      const scored = { ...seeker, travelDistanceKm: seeker.travelDistanceKm ?? ALMOST_WITHIN_KM };
      const match = this.score(scored, stored, look.distanceKm ?? 0, weights, policy.jobSeekerGuaranteeDays, policy.salaryDaysPerMonth, policy.maxHits, now);
      if (!look.fits) {
        rest.push({ match, km: look.km, createdAt: seeker.createdAt?.getTime() ?? 0 });
        continue;
      }
      const marker = refundPriorityOf(seeker, now, policy.jobSeekerGuaranteeDays, policy.refundPriorityWindowDays);
      match.priority = marker.priority;
      match.daysLeft = marker.priority ? marker.daysLeft : null;
      fitting.push(match);
    }
    fitting.sort(compareMatches);
    rest.sort((a, b) => nearestFirst(a.km, b.km) || b.createdAt - a.createdAt || a.match.jobSeekerId.localeCompare(b.match.jobSeekerId));
    const byId = new Map(pool.map((seeker) => [seeker.id, seeker]));
    const hidden = new Set(options.hiddenJobSeekerIds ?? []);
    const offList = await this.offListFor([vacancy.id], now);
    const shown = [...fitting, ...rest.map((row) => row.match)].filter((match) => !hidden.has(match.jobSeekerId) && !offList(vacancy.id, match.jobSeekerId));
    const perPage = options.onlyJobSeekerIds ? Math.max(1, shown.length) : pageSize;
    const offset = (options.page - 1) * perPage;
    return {
      page: options.page,
      pageSize,
      total: shown.length,
      waiting: null,
      people: shown.slice(offset, offset + perPage).map((match) => {
        const look = looks.get(match.jobSeekerId)!;
        return {
          jobSeekerId: match.jobSeekerId,
          firstName: match.card.firstName,
          age: match.card.age,
          trade: match.card.trade,
          yearsExperience: match.card.yearsExperience,
          languages: match.card.languages,
          distanceKm: look.distanceKm,
          shift: byId.get(match.jobSeekerId)?.shiftPreference ?? null,
          fits: look.fits,
          notes: look.notes,
          availableFrom: byId.get(match.jobSeekerId)?.availableFrom?.toISOString().slice(0, 10) ?? null,
          wants: wantedExtrasOf(byId.get(match.jobSeekerId)?.jobNeeds ?? []),
          parts: look.parts,
          wantedPayPaise: this.wantedPay(byId.get(match.jobSeekerId)!, policy.salaryDaysPerMonth),
        };
      }),
    };
  }

  /** Never shown to a business: a standing under-18 stop, an open ban review, or a request to be erased (appSeekerWaiting's rules, for a whole list). */
  private async stoppedSeekerIds(): Promise<Set<string>> {
    // `?.`: unit tests hand in a partial Prisma double.
    const [minors, reviews, erasures] = await Promise.all([
      this.prisma.identityVerification?.findMany?.({ where: { method: 'aadhaar_qr', vendor: 'uidai_secure_qr', isAdult: false, under18LiftedAt: null }, select: { jobSeekerId: true } }) ?? [],
      this.prisma.reviewFlag?.findMany?.({ where: { kind: 'possible_banned_person', subjectType: 'job_seeker', status: 'open' }, select: { subjectId: true } }) ?? [],
      this.prisma.dataRequest?.findMany?.({ where: { kind: 'erasure', subjectType: 'job_seeker', status: { not: 'closed' } }, select: { subjectId: true } }) ?? [],
    ]);
    return new Set([...minors.map((r) => r.jobSeekerId), ...reviews.map((r) => r.subjectId), ...erasures.map((r) => r.subjectId)]);
  }

  /** "Is this pair still suitable?", asked right before an interest is saved: the same rules as the two lists above. */
  async appPairCheck(vacancyId: string, jobSeekerId: string, options: AppMatchOptions = {}): Promise<AppPairCheck> {
    const policy = await this.pricingService.current();
    const [loaded] = await this.loadCandidatePool({ id: jobSeekerId });
    if (!loaded) return 'not_suitable';
    const seeker = forApp(loaded, options);
    const waiting = await this.appSeekerWaiting(seeker, policy);
    const stillSigningUp = seeker.status === 'lead' || APP_PREVIEW_SEEKER_STATUSES.includes(seeker.status);
    if (stillSigningUp && ((!waiting && !options.freeMatching) || waiting === 'consent' || waiting === 'details')) return 'sign_up_not_finished';
    if (waiting || (seeker.status !== 'active' && !options.freeMatching)) return 'not_suitable';
    if ((await this.appOpenVacancies(seeker, policy, { ...options, onlyVacancyId: vacancyId })).length > 0) return 'suitable';
    // Shown under "other openings": he has to add the work to his details first.
    const other = await this.appOpenVacancies(seeker, policy, { ...options, onlyVacancyId: vacancyId, otherWorks: true });
    return other.length > 0 ? 'work_not_added' : 'not_suitable';
  }

  /** Why the app lists no jobs for him now, or null. Anything that is not clearly allowed reads as "paused". */
  private async appSeekerWaiting(seeker: MatchCandidate, policy: PricingPolicy, lookOnly = false): Promise<AppJobsWaiting | null> {
    if (seeker.status === 'placed') return 'placed';
    if (!['lead', 'active', ...APP_PREVIEW_SEEKER_STATUSES].includes(seeker.status)) return 'paused';
    if ((seeker as MatchCandidate & { anonymisedAt?: Date | null }).anonymisedAt) return 'paused';
    if (seeker.dateOfBirth && ageOn(seeker.dateOfBirth, this.clock.now()) < policy.adultMinimumAge) return 'paused';
    const [banReview, under18Stop, deleting] = await Promise.all([
      openBanReview(this.prisma, 'job_seeker', seeker.id),
      // The standing under-18 stop of a signed Aadhaar QR (Under18StopService), whatever date of birth he typed.
      this.prisma.identityVerification.findFirst({
        where: { jobSeekerId: seeker.id, method: 'aadhaar_qr', vendor: 'uidai_secure_qr', isAdult: false, under18LiftedAt: null },
        select: { id: true },
      }),
      this.prisma.customerProfile.findFirst({
        where: { jobSeekerId: seeker.id, status: 'active', account: { status: 'deletion_requested' } },
        select: { id: true },
      }),
    ]);
    if (banReview || under18Stop || deleting) return 'paused';
    const purposes = new Set(seeker.consents.filter((c) => c.granted && c.grantedAt && !c.withdrawnAt).map((c) => c.purpose));
    if (!purposes.has('job_matching') || (!lookOnly && (seeker.status === 'lead' || !purposes.has('profile_sharing')))) return 'consent';
    if (this.hasLiveOffer(seeker.id, seeker)) return 'offer_open';
    // No pin or no travel distance hides nothing (never a dead end): only with no listed work is there nothing to look for.
    const trades = await loadTradeResolver(this.prisma);
    const listedTrades = await this.listedTradeKeys();
    return seeker.trades.some((row) => listedTrades.has(trades.key(row.trade))) ? null : 'details';
  }

  private async listedTradeKeys(): Promise<Set<string>> {
    return new Set((await this.prisma.trade.findMany({ where: { active: true }, select: { nameKey: true } })).map((row) => row.nameKey));
  }

  /**
   * Every open vacancy with its placements, read once and kept while nothing in them changed (load test, 28 Dec 2026: each
   * person who opened Jobs read them all again). One small question to the database tells whether anything changed; half a
   * minute at most, for a change saved out of order. The rows are shared by every request: read them, never change them.
   */
  private openKept: { stamp: string; until: number; rows: Promise<OpenVacancies> } | null = null;

  private async openVacancies(): Promise<OpenVacancies> {
    // `?.`: unit tests hand in a partial Prisma double; without a stamp nothing is kept.
    const [row] = (await this.prisma.$queryRaw?.<Array<{ stamp: string }>>(Prisma.sql`
      SELECT concat_ws('|',
        (SELECT concat(count(*), '/', max("updatedAt")) FROM "Vacancy" WHERE "status" IN ('open', 'pending_tl_check')),
        (SELECT concat(count(*), '/', max("updatedAt")) FROM "Business"),
        (SELECT count(*) FROM "BusinessAgreement"),
        (SELECT concat(count(*), '/', max("updatedAt")) FROM "Placement")) AS stamp`)) ?? [];
    if (!row) return this.readOpenVacancies();
    if (this.openKept?.stamp === row.stamp && this.openKept.until > Date.now()) return this.openKept.rows;
    const rows = this.readOpenVacancies();
    const kept = { stamp: row.stamp, until: Date.now() + 30_000, rows };
    this.openKept = kept;
    // A read that failed is not kept.
    rows.catch(() => { if (this.openKept === kept) this.openKept = null; });
    return rows;
  }

  private async readOpenVacancies(): Promise<OpenVacancies> {
    const status = { in: ['open', 'pending_tl_check'] };
    const [vacancies, placements] = await Promise.all([
      this.prisma.vacancy.findMany({ where: { status }, select: APP_VACANCY_SELECT }),
      this.prisma.placement.findMany({
        where: { vacancy: { status }, status: { notIn: ['cancelled', 'dropped_out', 'replaced'] } },
        select: { vacancyId: true, status: true, paymentDueAt: true },
      }),
    ]);
    return { vacancies, placements };
  }

  /** The trade list and the works that have an open vacancy now. */
  private async appOpenWorks(options: AppMatchOptions) {
    const status = options.freeMatching ? { in: ['open', 'pending_tl_check'] } : 'open';
    const [trades, listedTrades, open] = await Promise.all([
      loadTradeResolver(this.prisma), this.listedTradeKeys(), this.prisma.vacancy.groupBy({ by: ['tradeSkill'], where: { status } }),
    ]);
    return { trades, listedTrades, openNames: open.map((row) => row.tradeSkill) };
  }

  /**
   * Every open vacancy of his works (or, with `otherWorks`, of every other work, close work first; 'similar': close work only) that may be shown to him: the ones that fit
   * first (nearest, then best paid), then the others, nearest and then newest. Distance never narrows the read any more.
   */
  private async appOpenVacancies(
    seeker: MatchCandidate, policy: PricingPolicy, options: AppMatchOptions & { onlyVacancyId?: string; otherWorks?: boolean | 'similar' } = {},
    works?: Awaited<ReturnType<MatchingService['appOpenWorks']>>,
  ) {
    const now = this.clock.now();
    const { trades, listedTrades, openNames } = works ?? (await this.appOpenWorks(options));
    const his = new Set(seeker.trades.map((row) => trades.key(row.trade)));
    const other = options.otherWorks === true || options.otherWorks === 'similar';
    const similar = (name: string) => {
      const tier = tradeTier(seeker.trades, name, trades);
      return tier?.tier === 'related' && !tier.needsExperience;
    };
    const names = openNames
      .filter((name) => his.has(trades.key(name)) !== other && listedTrades.has(trades.key(name)) && (options.otherWorks !== 'similar' || similar(name)));
    if (names.length === 0) return [];
    const wanted = new Set(names);
    const open = await this.openVacancies();
    const vacancies = open.vacancies.filter((row) => wanted.has(row.tradeSkill) && (options.freeMatching || row.status === 'open')
      && (row.business.storeReview === true) === (seeker.storeReview === true) && (!options.onlyVacancyId || row.id === options.onlyVacancyId));
    const left = openingsLeftOf(vacancies, open.placements, now);
    const full = new Set(vacancies.filter((row) => (left.get(row.id) ?? 0) <= 0).map((row) => row.id));
    const removed = await loadRemovedPeople(this.prisma, { jobSeekerIds: [seeker.id] });
    const shown: Array<AppLook & { vacancy: (typeof vacancies)[number]; monthlyMax: number }> = [];
    for (const row of vacancies) {
      if (!names.includes(row.tradeSkill) || full.has(row.id) || removed.get(row.id)?.has(seeker.id)) continue;
      const asStored = row as unknown as VacancyForMatching;
      const vacancy = withRoughPlace(options.freeMatching ? forFreeMatching(asStored) : asStored);
      const tradeSkill = trades.resolve(vacancy.tradeSkill);
      if (!options.otherWorks && !jobSeekerHasTrade(seeker, tradeSkill)) continue;
      // The owner switched "Show my business to job seekers" off in the app.
      if (row.business.appHiddenAt) continue;
      const look = this.appLook('job_seeker', seeker, { ...vacancy, tradeSkill }, policy, now, options);
      if (!look) continue;
      shown.push({ ...look, vacancy: row, monthlyMax: monthlyAmount(vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise ?? 0, vacancy.salaryPeriod, policy.salaryDaysPerMonth) });
    }
    const made = (at: Date | undefined) => at?.getTime() ?? 0;
    // Asked once for each work, not once for each comparison of the sort.
    const closeWorks = new Set(options.otherWorks === true ? names.filter(similar) : []);
    const close = (row: (typeof shown)[number]) => Number(closeWorks.has(row.vacancy.tradeSkill));
    return shown.sort((a, b) => close(b) - close(a)
      || Number(b.fits) - Number(a.fits)
      || nearestFirst(a.km, b.km)
      || (a.fits ? b.monthlyMax - a.monthlyMax : made(b.vacancy.createdAt) - made(a.vacancy.createdAt))
      || a.vacancy.code.localeCompare(b.vacancy.code));
  }

  /**
   * May this pair be shown in the app, and does it fit? Null: never shown (no permission, a live offer or one he declined,
   * the business said no, a language, licence, age or gender the business requires, or the business may not hire now).
   * Distance, pay, shift and start date only mark it. The work itself is the caller's test.
   */
  private appLook(side: 'job_seeker' | 'business', seeker: MatchCandidate, vacancy: VacancyForMatching, policy: PricingPolicy, now: Date, options: AppMatchOptions = {}): AppLook | null {
    const purposes = new Set(seeker.consents.filter((c) => c.granted && c.grantedAt && !c.withdrawnAt).map((c) => c.purpose));
    if (!purposes.has('job_matching') || (!purposes.has('profile_sharing') && !options.lookOnly)) return null;
    if (this.hasLiveOffer(seeker.id, seeker) || seeker.heldVacancyIds?.has(vacancy.id)) return null;
    // The office's own rules, with shift and start date set aside: what is left is what an application could never pass.
    if (!this.passesAfterDistanceRules({ ...seeker, shiftPreference: 'any', availableFrom: null }, vacancy, policy.adultMinimumAge, now)) return null;

    const notes: AppNote[] = [];
    let fits = true;
    const nearest = reachOf(seeker, vacancy);
    const limit = nearest?.limitKm ?? seeker.travelDistanceKm;
    const tooFar = nearest !== null && limit !== null && !nearest.within;
    // Rounded up when too far, so the card never reads as within the limit.
    const distanceKm = nearest === null ? null : tooFar ? Math.ceil(nearest.distanceKm) : Math.round(nearest.distanceKm);
    if (distanceKm === null) fits = false;
    if (tooFar) notes.push({ code: 'distance', distanceKm: distanceKm!, limitKm: limit! });
    if (this.salarySuitability(seeker, vacancy, policy.salaryDaysPerMonth) !== 'suitable') {
      fits = false;
      if (vacancy.salaryMinPaise !== null) {
        notes.push({
          code: 'pay',
          payUpToPaise: monthlyAmount(vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise, vacancy.salaryPeriod, policy.salaryDaysPerMonth),
          wantedPaise: monthlyAmount(seeker.minSalary, seeker.salaryPeriod, policy.salaryDaysPerMonth),
        });
      }
    }
    const category = vacancyShiftCategory(vacancy);
    if (!shiftFits(seeker.shiftPreference, category)) {
      fits = false;
      // The job's shift for the job seeker, the person's for the business.
      const shift = side === 'job_seeker' ? category : seeker.shiftPreference;
      if (shift) notes.push({ code: 'shift', shift });
    }
    // A late start never counts against a job seeker's own list; the business is told the day.
    if (side === 'business' && !canStartInTime(seeker.availableFrom, vacancy.startDate, now)) {
      notes.push({ code: 'start', date: seeker.availableFrom!.toISOString().slice(0, 10) });
    }
    const noted = (code: AppNote['code']) => notes.some((note) => note.code === code);
    const parts: AppMatchParts = {
      // The caller asks only about people who do this work (and "All jobs" says so itself for the others).
      work: true,
      distance: distanceKm === null ? null : !tooFar,
      pay: vacancy.salaryMinPaise === null ? null : this.salarySuitability(seeker, vacancy, policy.salaryDaysPerMonth) === 'suitable',
      shift: noted('shift') ? false : shiftFits(seeker.shiftPreference, category) ? true : null,
      start: seeker.availableFrom === null && vacancy.startDate === null ? null : canStartInTime(seeker.availableFrom, vacancy.startDate, now),
    };
    return { fits: fits && notes.length === 0, notes, distanceKm, km: nearest?.distanceKm ?? null, parts };
  }

  /** Many people at once is the heaviest read of the server: only a few run at the same moment, the app's and the office's together. */
  private readonly poolGate = new BusyGate(2, 200);

  private loadCandidatePool(seekerWhere: Prisma.JobSeekerWhereInput): Promise<MatchCandidate[]> {
    return typeof seekerWhere.id === 'string' ? this.readCandidatePool(seekerWhere) : this.poolGate.run(() => this.readCandidatePool(seekerWhere));
  }

  private async readCandidatePool(seekerWhere: Prisma.JobSeekerWhereInput): Promise<MatchCandidate[]> {
    const seekers = (await this.prisma.jobSeeker.findMany({
      where: seekerWhere,
      omit: SEEKER_UNREAD,
      include: {
        trades: { select: { trade: true, yearsExperience: true, isPrimary: true } },
        languages: { select: { language: true, speaks: true } },
        // Only hits of the current guarantee: paying ₹499 again supersedes earlier ones.
        hits: { where: { supersededAt: null }, select: { reason: true, reversedAt: true } },
        placements: { select: { businessId: true, status: true, paymentDueAt: true, replacementCandidates: { select: { status: true } } } },
        interviews: { select: { status: true, businessId: true, vacancyId: true, result: true, offerSentAt: true } },
        replacementCandidateOffers: { select: { status: true, placement: { select: { businessId: true } } } },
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
      preferredAreaCentres: preferredCentresOf(seeker.preferredLocalities, centres, seeker.preferredAreaKm),
    }));
  }

  private evaluate(
    vacancy: VacancyForMatching,
    pool: MatchCandidate[],
    policy: PricingPolicy,
    weights: Record<FactorName, number>,
    now: Date,
    allowPaidNotFieldChecked = false,
    /** Owner, 28 Dec 2026: both said yes for this one person, so distance and pay only warn (booking only). */
    bothSaidYesId?: string,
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
      // Both said yes: distance and pay, known or not, only warn. Every other rule still applies.
      const bothYes = seeker.id === bothSaidYesId;
      if (!bothYes && (!salarySuitability || vacancy.salaryMinPaise === null)) continue;
      if (!this.passesBeforeDistanceRules(seeker, vacancy)) continue;
      const nearest = reachOf(seeker, vacancy);
      if (nearest === null && !bothYes) {
        leftOut.no_location += 1;
        continue;
      }
      if (!nearest?.within && !bothYes) continue;
      if (!this.passesAfterDistanceRules(seeker, vacancy, policy.adultMinimumAge, now, allowPaidNotFieldChecked)) continue;
      const match = this.score(
        seeker,
        vacancy,
        nearest?.distanceKm ?? null,
        weights,
        policy.jobSeekerGuaranteeDays,
        policy.salaryDaysPerMonth,
        policy.maxHits,
        now,
      );
      const gap = bothYes ? bookingGap(seeker, vacancy, nearest, policy.salaryDaysPerMonth) : null;
      if (gap) {
        matches.push({ ...match, gap });
      } else if (salarySuitability === 'near_miss') {
        nearMisses.push({ ...match, salaryWarning: 'below_minimum_ask_him' });
      } else {
        matches.push(match);
      }
    }
    return { matches, nearMisses, leftOut };
  }

  /**
   * Owner, 28 Dec 2026: the booking of a pair linked by hand ("manual_link"). Fit (trade, distance, pay, shift, language,
   * licence, gender, age range) is NOT checked. What is not about fit still is: registered and active, his consent, no other
   * live interview or selection, an adult, an opening left and a shop that may be booked.
   */
  async manualLinkCandidate(vacancyId: string, jobSeekerId: string, allowConsented: boolean) {
    const vacancy = (await this.prisma.vacancy.findUniqueOrThrow({
      where: { id: vacancyId },
      include: { business: { include: SIGNED_AGREEMENT } },
    })) as unknown as VacancyForMatching;
    const [seeker] = await this.loadCandidatePool({ id: jobSeekerId });
    const policy = await this.pricingService.current();
    const now = this.clock.now();
    const refuse = (message: string): never => { throw new BadRequestException(message); };
    if (!seeker) return refuse('Job seeker not found');
    if (seeker.status !== 'active' && !(allowConsented && ['consented', 'pending_activation'].includes(seeker.status))) {
      refuse('His registration is not complete, so the interview cannot be booked yet. Send the form first.');
    }
    const consents = new Set(seeker.consents.map((c) => c.purpose));
    if (!consents.has('job_matching') || !consents.has('profile_sharing')) refuse('He has not agreed to share his profile yet. Send the form first.');
    if (this.hasLiveOffer(seeker.id, seeker)) refuse('He already has an interview or selection going on. Finish or cancel that first.');
    if (!seeker.dateOfBirth || ageOn(seeker.dateOfBirth, now) < policy.adultMinimumAge) refuse('His date of birth must show he is an adult before an interview is booked');
    if ((await this.fullVacancyIds([vacancy])).has(vacancy.id)) refuse('This vacancy is already filled');
    const nearest = reachOf(seeker, vacancy);
    const distanceKm = nearest ? Math.round(nearest.distanceKm * 10) / 10 : null;
    return {
      jobSeekerId: seeker.id,
      // Not ranked and not scored: a person made this match.
      rank: 0,
      score: 0,
      matchReasons: ['Linked by hand'],
      gap: bookingGap(seeker, vacancy, nearest, policy.salaryDaysPerMonth) ?? undefined,
      card: {
        trade: seeker.trades[0]?.trade ?? '',
        distanceKm,
        matchReasons: ['Linked by hand'],
        expectedSalary: {
          minPaise: monthlyAmount(seeker.minSalary, seeker.salaryPeriod, policy.salaryDaysPerMonth),
          maxPaise: monthlyAmount(seeker.maxSalary, seeker.salaryPeriod, policy.salaryDaysPerMonth),
        },
      },
    };
  }

  /** The least he asked for, in a month's pay. */
  private wantedPay(seeker: MatchCandidate, salaryDaysPerMonth: number): number | null {
    return seeker.minSalary > 0 ? monthlyAmount(seeker.minSalary, seeker.salaryPeriod, salaryDaysPerMonth) : null;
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

    if (!canStartInTime(seeker.availableFrom, vacancy.startDate, now)) return false;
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
    distanceKm: number | null,
    weights: Record<FactorName, number>,
    guaranteeDays: number,
    salaryDaysPerMonth: number,
    maxHits: number,
    now: Date,
  ): CandidateMatch {
    const matchedTrade = seeker.trades.find((trade) => trade.trade.trim().toLowerCase() === vacancy.tradeSkill.trim().toLowerCase());
    const experience = matchedTrade?.yearsExperience ?? 0;
    const travelDistance = seeker.travelDistanceKm ?? DEFAULT_MATCH_KM;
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
      distance: distanceKm === null || travelDistance === 0 ? 0 : clip(1 - distanceKm / travelDistance),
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
      distanceKm === null ? 'Distance not known' : `${Math.round(distanceKm)} km away`,
      vacancy.salaryMinPaise === null ? 'Pay not set' : 'Salary fits',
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
        distanceKm: distanceKm === null ? null : Math.round(distanceKm),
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
    return openingsLeftOf(vacancies, rows, now);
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

type PlacementSeat = { vacancyId: string; status: string; paymentDueAt: Date | null };
type OpenVacancies = { vacancies: Array<Prisma.VacancyGetPayload<{ select: typeof APP_VACANCY_SELECT }>>; placements: PlacementSeat[] };

/** The openings still free, from the placements that may hold one. */
function openingsLeftOf(vacancies: ReadonlyArray<{ id: string; headcount?: number }>, rows: readonly PlacementSeat[], now: Date): Map<string, number> {
  const taken = new Map<string, number>();
  for (const row of rows) {
    if (row.status === 'awaiting_payment' && row.paymentDueAt && row.paymentDueAt <= now) continue;
    taken.set(row.vacancyId, (taken.get(row.vacancyId) ?? 0) + 1);
  }
  return new Map(vacancies.map((v) => [v.id, Math.max(0, Math.max(1, v.headcount ?? 1) - (taken.get(v.id) ?? 0))]));
}

/** Null when distance and pay both fit. Only for a booking where both said yes. */
function bookingGap(seeker: MatchCandidate, vacancy: VacancyForMatching, nearest: ReturnType<typeof reachOf>, salaryDaysPerMonth: number): BookingGap | null {
  const top = vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise;
  const payNotSet = vacancy.salaryMinPaise === null;
  const floorPaise = seeker.guaranteeFloorPaise ?? monthlyAmount(seeker.minSalary, seeker.salaryPeriod, salaryDaysPerMonth);
  const payGapPaise = payNotSet ? 0 : Math.max(0, floorPaise - monthlyAmount(top!, vacancy.salaryPeriod, salaryDaysPerMonth));
  const distanceUnknown = nearest === null ? 'place' : !nearest.within && nearest.limitKm === null ? 'limit' : null;
  const kmOverLimit = nearest && !nearest.within && nearest.limitKm !== null ? Math.round((nearest.distanceKm - nearest.limitKm) * 10) / 10 : 0;
  return kmOverLimit > 0 || payGapPaise > 0 || distanceUnknown || payNotSet ? { kmOverLimit, payGapPaise, distanceUnknown, payNotSet } : null;
}

/** His home pin and his preferred work areas' centres (owner, 21 Dec 2026): where a job's distance is measured from. */
function originsOf(seeker: MatchCandidate): TravelOrigin[] {
  return travelOrigins(seeker, seeker.preferredAreaCentres);
}

/** The vacancy measured from each of his places against that place's own km (20 when he never said, owner, 1 Jan 2027); null without a pin on either side. */
function reachOf(seeker: MatchCandidate, vacancy: { latitude: number | null; longitude: number | null; city?: string }) {
  if (vacancy.latitude === null || vacancy.longitude === null) return null;
  return travelReach(originsOf(seeker), vacancy.latitude, vacancy.longitude, seeker.travelDistanceKm ?? DEFAULT_MATCH_KM, anywhereApplies(seeker, vacancy.city));
}

/** The Trade.nameKey form of a trade name (the same normalisation as the trade list). */
export function tradeKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-IN');
}

/** Free text on a vacancy as a job seeker may see it in the app: nothing when it names the business or carries a phone number. */
function withoutBusinessDetails(value: string | null, businessName: string): string | null {
  const text = value?.trim();
  if (!text) return null;
  const name = businessName.trim().toLowerCase();
  if (name.length > 2 && text.toLowerCase().includes(name)) return null;
  if (/\d{10,}/.test(text.replace(/[\s-]/g, ''))) return null;
  // A mobile number written with dots, slashes or brackets. (Hours such as 9.30-6.30 are not one.)
  return /(?<!\d)(?:\+?91|0)?[6-9]\d{9}(?!\d)/.test(text.replace(/[\s\-.,/()_*|]/g, '')) ? null : text;
}

/**
 * The owner's own few words about the job: longer free text, so also nothing when one telling word of the shop's name is in it, or a
 * web or mail address. A word that is the work or the kind of shop itself ("kitchen") tells nothing.
 */
function aboutJob(text: string | null, vacancy: { tradeSkill: string; roleTitle: string | null; business: { name: string; businessType: string | null } }): string | null {
  if (!text || /@|https?:|www\.|\.(com|in|org)\b/i.test(text)) return null;
  const words = (value: string | null) => (value ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 4);
  const plain = new Set([...words(vacancy.tradeSkill), ...words(vacancy.roleTitle), ...words(vacancy.business.businessType), 'shop', 'store', 'hotel', 'restaurant', 'kitchen', 'bakery', 'company', 'private', 'limited', 'services', 'service']);
  const telling = new Set(words(vacancy.business.name).filter((word) => !plain.has(word)));
  return words(text).some((word) => telling.has(word)) ? null : text;
}

export function monthlyAmount(amount: number, period: string | null, daysPerMonth: number): number {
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
