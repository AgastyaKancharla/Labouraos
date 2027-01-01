import { TradeResolver, tradeTier } from '../trade/related-trades';
import { businessCheckRequired } from '../business/business-check-switch';
import { DEFAULT_MATCH_KM, anywhereApplies, distanceLabel, mayMove, originsInMatchRange, travelReach, PreferredAreaCentre, travelOrigins } from '../vacancy/travel-distance';
import { shiftFits, vacancyShiftCategory } from '../business/business-shift';
import { businessCandidateAccess, BusinessCandidateAccessInput } from '../business/business-candidate-access';

/**
 * Matches tab (owner, 19 Dec 2026): "the job profiles we have and the vacancies businesses have, in one place, so
 * everyone sees which job seeker can connect with which business". Every saved job seeker and every saved vacancy is in
 * the pool; each side gets a readiness label and one next step.
 *
 * This is a PREVIEW of fit for staff only. It never books, offers or shares anything: a real offer still goes through
 * MatchingService (the only gate for offers, AGENTS.md §6) and the existing booking routes. The filters are the engine's
 * (trade, salary, travel distance, shift, age, gender, languages, licences); a missing detail is shown as "Missing: …"
 * instead of hiding the person, so an agent can fill it in. No score (AGENTS.md §1).
 *
 * Owner, 22 Dec 2026: related work (`related-trades.ts`) and a few close misses are shown too, each with a short
 * question to ask (`ask`). Such a pair is never "ready" and never bookable from here; the engine stays strict.
 */

export type SeekerReadiness = 'ready' | 'id_left' | 'pay_and_id_left' | 'consent_left' | 'has_offer' | 'past';
export type VacancyReadiness = 'ready' | 'business_499_left' | 'business_check_left' | 'owner_not_confirmed' | 'team_lead_check' | 'business_paused';

export const SEEKER_LABEL: Record<SeekerReadiness, { label: string; next: string }> = {
  ready: { label: 'Ready', next: 'Book interview' },
  id_left: { label: 'Paid · ID check left', next: 'Resend ID check link' },
  pay_and_id_left: { label: 'Pay ₹99 left', next: 'Send payment link' },
  consent_left: { label: 'Consent and ₹99 left', next: 'Send registration link' },
  has_offer: { label: 'Already has an offer', next: 'Wait for his answer' },
  past: { label: 'Can come back: pay again', next: 'Ask him to pay again' },
};

export const VACANCY_LABEL: Record<VacancyReadiness, { label: string; next: string }> = {
  ready: { label: 'Ready', next: 'Show candidates' },
  business_499_left: { label: 'Business: ₹499 left', next: "Resend owner's link" },
  business_check_left: { label: 'Business check left', next: 'Field visit' },
  owner_not_confirmed: { label: 'Owner has not confirmed', next: "Resend owner's link" },
  team_lead_check: { label: 'Waiting for Team Lead', next: 'Team Lead checks it' },
  business_paused: { label: 'Business paused', next: 'None' },
};

/** Job seekers in the pool by default (owner: "the moment the profile is saved"). */
export const POOL_SEEKER_STATUSES = ['lead', 'consented', 'pending_activation', 'paid_waiting_id', 'active'] as const;
/** Ended people, only with "Show past". */
export const PAST_SEEKER_STATUSES = ['deactivated', 'closed', 'refunded'] as const;
/** Vacancies in the pool: saved and not closed or filled. */
export const POOL_VACANCY_STATUSES = ['open', 'draft', 'awaiting_confirmation', 'pending_tl_check'] as const;

export interface PreviewSeeker {
  id: string;
  status: string;
  minSalary: number;
  salaryPeriod: string | null;
  guaranteeFloorPaise: number | null;
  latitude: number | null;
  longitude: number | null;
  travelDistanceKm: number | null;
  /** Owner, 21 Dec 2026: centres of his preferred work areas (an area without a centre is left out). */
  preferredAreas?: PreferredAreaCentre[];
  /** Owner, 28 Dec 2026: his city and "anywhere in the city". */
  city?: string;
  anywhereInCity?: boolean;
  pincode: string | null;
  locality: string | null;
  dateOfBirth: Date | null;
  gender: string | null;
  shiftPreference: string | null;
  drivingLicenceType: string | null;
  certificates: string[];
  trades: Array<{ trade: string; yearsExperience?: number | null }>;
  willingToRelocate?: boolean | null;
  needsAccommodation?: boolean | null;
  languages: Array<{ language: string; speaks: boolean }>;
  /** Offered or confirmed interviews right now. */
  liveOffers: number;
  /** Businesses that already said no to him (never shown to them again). */
  rejectedByBusinessIds: string[];
}

export interface PreviewVacancy {
  city?: string;
  id: string;
  status: string;
  businessId: string;
  tradeSkill: string;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  latitude: number | null;
  longitude: number | null;
  locality: string | null;
  ageMin: number | null;
  ageMax: number | null;
  genderRequirement: string | null;
  languagesRequired: string[];
  licencesRequired: string[];
  shift: string | null;
  shiftStartTime?: string | null;
  shiftEndTime?: string | null;
  /** The vacancy's extras ('accommodation' = stay is given). */
  extras?: string[];
  business: BusinessCandidateAccessInput & { pincode: string | null; locality: string | null };
}

export interface Fit {
  /** "Same trade", "Salary fits", "3 km", "Day shift". */
  why: string[];
  /** Details we do not have, so that rule was not checked. */
  missing: string[];
  /** Salary a little below his ask (within 10%): "ask him". */
  salaryNearMiss: boolean;
  distanceKm: number | null;
  /** Set when a preferred work area is the nearest place (home otherwise). */
  distanceFromArea?: string | null;
  /** 'related' = close work, not the same trade: ask first. */
  tier: 'same' | 'related';
  /** Short plain questions and gaps to ask about. Empty = nothing is in the way. */
  ask: string[];
  /** Flags for the screen's chips. */
  farAway: boolean;
  salaryGap: boolean;
  salaryGapPaise: number | null;
  /** Related work whose experience is not recorded: listed last. */
  rankLast: boolean;
}

/** Why a person with the same or related work does not fit (counted for "Nobody yet"). */
export type NoFitReason =
  | 'turned_down' | 'no_salary_on_job' | 'salary' | 'distance' | 'shift' | 'age' | 'gender' | 'language' | 'licence';
export const NO_FIT_LABEL: Record<NoFitReason, string> = {
  turned_down: 'Already turned down by this business',
  no_salary_on_job: 'Salary is not set on this vacancy',
  salary: 'Want much more salary',
  distance: 'Live too far',
  shift: 'Want another shift',
  age: 'Outside the age asked',
  gender: 'Not the gender asked',
  language: 'Missing a language needed',
  licence: 'Missing a licence needed',
};

/** How far over his travel distance is still worth asking about: 1.5 times the limit, or 3 km more. */
const FAR_TIMES = 1.5;
const FAR_EXTRA_KM = 3;
/** How far below his ask is still worth asking about (10% is the near miss; up to this, ask the business to raise). */
const RAISE_FLOOR = 0.7;

const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;

/** The vacancy readiness words. 27 Dec 2026: with the business check off, what is left of it is the owner's signature. */
export function vacancyLabels(): typeof VACANCY_LABEL {
  return businessCheckRequired() ? VACANCY_LABEL : { ...VACANCY_LABEL, business_check_left: { label: 'Agreement not signed', next: 'Owner signs' } };
}

export function seekerReadiness(s: Pick<PreviewSeeker, 'status' | 'liveOffers'>): SeekerReadiness {
  if ((PAST_SEEKER_STATUSES as readonly string[]).includes(s.status)) return 'past';
  if (s.status === 'active') return s.liveOffers > 0 ? 'has_offer' : 'ready';
  if (s.status === 'paid_waiting_id') return 'id_left';
  if (s.status === 'lead') return 'consent_left';
  return 'pay_and_id_left';
}

export function vacancyReadiness(v: Pick<PreviewVacancy, 'status' | 'business'>, now: Date): VacancyReadiness {
  if (v.status === 'draft' || v.status === 'awaiting_confirmation') return 'owner_not_confirmed';
  if (v.status === 'pending_tl_check') return 'team_lead_check';
  // Owner, 21 Dec 2026 (decision 8): a shop that paid but is not field-checked is Ready, with a warning (vacancyNotFieldChecked).
  const access = businessCandidateAccess(v.business, now, { allowPaidNotFieldChecked: true });
  if (access.allowed) return 'ready';
  if (access.reason === 'first_hire_unpaid') return 'business_499_left';
  if (access.reason === 'paused' || access.reason === 'suspended') return 'business_paused';
  return 'business_check_left';
}

/** True when the vacancy is Ready only because the shop paid; its field visit is not done. The booking box warns about it. */
export function vacancyNotFieldChecked(v: Pick<PreviewVacancy, 'business'>, now: Date): boolean {
  const access = businessCandidateAccess(v.business, now, { allowPaidNotFieldChecked: true });
  return access.allowed && access.basis === 'paid_not_field_checked';
}

function monthly(amount: number, period: string | null, daysPerMonth: number): number {
  return period === 'daily' ? amount * daysPerMonth : amount;
}

function age(dob: Date, now: Date): number {
  let years = now.getUTCFullYear() - dob.getUTCFullYear();
  const m = now.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) years -= 1;
  return years;
}

type Policy = { salaryDaysPerMonth: number; adultMinimumAge: number };

/**
 * Does this person fit this vacancy? Null = their work is neither the same nor related. Otherwise the fit, or the
 * first reason it fails.
 */
export function assessFit(
  s: PreviewSeeker,
  v: PreviewVacancy,
  policy: Policy,
  now: Date,
  resolver: TradeResolver,
): { fit: Fit } | { reason: NoFitReason } | null {
  const trade = tradeTier(s.trades, v.tradeSkill, resolver);
  if (!trade) return null;
  if (s.rejectedByBusinessIds.includes(v.businessId)) return { reason: 'turned_down' };
  const why: string[] = [trade.tier === 'same' ? 'Same work' : 'Related work, ask first'];
  const missing: string[] = [];
  const ask: string[] = trade.tier === 'related' ? [trade.ask] : [];

  // Salary: as the engine (the vacancy's top against his floor; within 10% is a near miss, "ask him").
  if (v.salaryMinPaise === null) return { reason: 'no_salary_on_job' };
  const top = monthly(v.salaryMaxPaise ?? v.salaryMinPaise, v.salaryPeriod, policy.salaryDaysPerMonth);
  const floor = s.guaranteeFloorPaise ?? monthly(s.minSalary, s.salaryPeriod, policy.salaryDaysPerMonth);
  let salaryNearMiss = false;
  let salaryGapPaise: number | null = null;
  if (top >= floor) why.push('Salary fits');
  else if (top >= Math.ceil(floor * 0.9)) {
    salaryNearMiss = true;
    why.push('Salary a little low: ask him');
  } else if (top >= Math.ceil(floor * RAISE_FLOOR)) {
    salaryGapPaise = floor - top;
    ask.push(`Salary gap ${rupees(salaryGapPaise)}`);
  } else return { reason: 'salary' };

  // Distance: within his travel distance when both places are known; else the same PIN or area; else "Missing".
  let distanceKm: number | null = null;
  let distanceFromArea: string | null = null;
  let farAway = false;
  const pinned = v.latitude !== null && v.longitude !== null;
  const anywhere = anywhereApplies(s, v.city);
  // Owner, 1 Jan 2027: 20 km, or further when he said he can travel more or will move (travel-distance.ts).
  const travelKm = s.travelDistanceKm ?? DEFAULT_MATCH_KM;
  const places = travelOrigins(s, s.preferredAreas);
  const range = originsInMatchRange(places, v.latitude ?? 0, v.longitude ?? 0, travelKm, anywhere);
  const moves = pinned && range.tooFar && mayMove(s, v);
  if (pinned && range.tooFar && !moves) return { reason: 'distance' };
  const nearest = pinned ? travelReach(moves ? places : range.near, v.latitude!, v.longitude!, travelKm, anywhere) : null;
  if (nearest) {
    distanceKm = Math.round(nearest.distanceKm * 10) / 10;
    if (moves) ask.push(v.extras?.includes('accommodation') ? 'Outstation with stay, will you move?' : 'Outstation, will you move?');
    else if (!nearest.within) {
      // He said less: a little over it is still asked, as before. (The desk lists everybody up to 20 km.)
      const limit = nearest.limitKm!;
      if (distanceKm > Math.max(limit * FAR_TIMES, limit + FAR_EXTRA_KM)) return { reason: 'distance' };
      farAway = true;
      ask.push(`A bit far: ${distanceKm} km, limit ${nearest.limitKm} km`);
    }
    distanceFromArea = nearest.origin.kind === 'preferred' ? nearest.origin.area : null;
    why.push(distanceLabel(distanceKm, nearest.origin));
  } else if (s.pincode && v.business.pincode && s.pincode === v.business.pincode) {
    why.push('Same PIN code');
  } else if (s.locality && (v.locality ?? v.business.locality) && s.locality.trim().toLowerCase() === (v.locality ?? v.business.locality)!.trim().toLowerCase()) {
    why.push('Same area');
  } else missing.push('location');

  // Shift. A day-shift person may still take a rotational job: ask.
  const category = vacancyShiftCategory(v);
  const preference = s.shiftPreference?.toLowerCase();
  if (!preference) missing.push('shift');
  else if (category && !shiftFits(preference, category)) {
    if (category === 'rotational' && preference === 'day') ask.push('Rotational shift, is that OK?');
    else return { reason: 'shift' };
  } else if (category) why.push(`${category[0].toUpperCase()}${category.slice(1)} shift`);

  // Age (18+ always) and the vacancy's age range.
  if (!s.dateOfBirth) missing.push('date of birth');
  else {
    const years = age(s.dateOfBirth, now);
    if (years < policy.adultMinimumAge) return { reason: 'age' };
    if ((v.ageMin !== null && years < v.ageMin) || (v.ageMax !== null && years > v.ageMax)) return { reason: 'age' };
  }

  // Gender, when the vacancy asks for one.
  if (v.genderRequirement && !['none', 'any'].includes(v.genderRequirement.toLowerCase())) {
    if (!s.gender) missing.push('gender');
    else if (s.gender.toLowerCase() !== v.genderRequirement.toLowerCase()) return { reason: 'gender' };
  }

  // Languages and licences the vacancy needs.
  if (v.languagesRequired.length > 0) {
    const spoken = s.languages.filter((l) => l.speaks).map((l) => l.language.toLowerCase());
    if (spoken.length === 0) missing.push('languages');
    else if (v.languagesRequired.some((l) => !spoken.includes(l.toLowerCase()))) return { reason: 'language' };
  }
  if (v.licencesRequired.length > 0) {
    const held = [s.drivingLicenceType, ...s.certificates].filter((x): x is string => !!x).map((x) => x.toLowerCase());
    if (v.licencesRequired.some((l) => !held.includes(l.toLowerCase()))) return { reason: 'licence' };
  }
  return {
    fit: {
      why, missing, salaryNearMiss, distanceKm, distanceFromArea, tier: trade.tier, ask, farAway,
      salaryGap: salaryGapPaise !== null, salaryGapPaise, rankLast: trade.tier === 'related' && trade.needsExperience,
    },
  };
}

/** `assessFit` without the reason: the fit, or null. */
export function previewFit(s: PreviewSeeker, v: PreviewVacancy, policy: Policy, now: Date, resolver: TradeResolver): Fit | null {
  const result = assessFit(s, v, policy, now, resolver);
  return result && 'fit' in result ? result.fit : null;
}

/** The group a person is listed under for one vacancy, in the order shown. */
/** `hard_to_reach` (owner, 26 Dec 2026): 3 tries on 3 different days with no answer; shown last, whoever else fits. */
export type MatchGroup = 'ready' | 'not_paid' | 'related' | 'short' | 'hard_to_reach';
export const GROUP_ORDER: readonly MatchGroup[] = ['ready', 'not_paid', 'related', 'short', 'hard_to_reach'];

export function matchGroup(seeker: SeekerReadiness, fit: Pick<Fit, 'tier' | 'ask'>): MatchGroup {
  if (fit.tier === 'related') return 'related';
  if (fit.ask.length > 0) return 'short';
  if (seeker === 'ready') return 'ready';
  return seeker === 'pay_and_id_left' || seeker === 'consent_left' ? 'not_paid' : 'short';
}

/** Both sides ready, same work and nothing to ask: the only pair an agent can book from the tab (existing booking). */
export function bookable(seeker: SeekerReadiness, vacancy: VacancyReadiness, fit: Pick<Fit, 'tier' | 'ask'>): boolean {
  return seeker === 'ready' && vacancy === 'ready' && fit.tier === 'same' && fit.ask.length === 0;
}
