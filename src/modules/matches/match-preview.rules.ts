import { tradeKey } from '../vacancy/matching.service';
import { distanceLabel, nearestTravelOrigin, PreferredAreaCentre, travelOrigins } from '../vacancy/travel-distance';
import { vacancyShiftCategory } from '../business/business-shift';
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
 */

export type SeekerReadiness = 'ready' | 'id_left' | 'pay_and_id_left' | 'consent_left' | 'has_offer' | 'past';
export type VacancyReadiness = 'ready' | 'business_499_left' | 'business_check_left' | 'owner_not_confirmed' | 'team_lead_check' | 'business_paused';

export const SEEKER_LABEL: Record<SeekerReadiness, { label: string; next: string }> = {
  ready: { label: 'Ready', next: 'Book interview' },
  id_left: { label: 'Paid · ID check left', next: 'Resend ID check link' },
  pay_and_id_left: { label: 'Pay ₹499 + ID check left', next: 'Send payment link' },
  consent_left: { label: 'Consent, ₹499 and ID left', next: 'Send registration link' },
  has_offer: { label: 'Already has an offer', next: 'Wait for his answer' },
  past: { label: 'Can come back: pay ₹499 again', next: 'Ask him to pay again' },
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
  pincode: string | null;
  locality: string | null;
  dateOfBirth: Date | null;
  gender: string | null;
  shiftPreference: string | null;
  drivingLicenceType: string | null;
  certificates: string[];
  trades: Array<{ trade: string }>;
  languages: Array<{ language: string; speaks: boolean }>;
  /** Offered or confirmed interviews right now. */
  liveOffers: number;
  /** Businesses that already said no to him (never shown to them again). */
  rejectedByBusinessIds: string[];
}

export interface PreviewVacancy {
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

/** Does this person fit this vacancy? Null = no. Trade and salary are always required. */
export function previewFit(
  s: PreviewSeeker,
  v: PreviewVacancy,
  policy: { salaryDaysPerMonth: number; adultMinimumAge: number },
  now: Date,
): Fit | null {
  const key = tradeKey(v.tradeSkill);
  if (!s.trades.some((t) => tradeKey(t.trade) === key)) return null;
  if (s.rejectedByBusinessIds.includes(v.businessId)) return null;
  const why: string[] = ['Same trade'];
  const missing: string[] = [];

  // Salary: as the engine (the vacancy's top against his floor; within 10% is a near miss, "ask him").
  if (v.salaryMinPaise === null) return null;
  const top = monthly(v.salaryMaxPaise ?? v.salaryMinPaise, v.salaryPeriod, policy.salaryDaysPerMonth);
  const floor = s.guaranteeFloorPaise ?? monthly(s.minSalary, s.salaryPeriod, policy.salaryDaysPerMonth);
  let salaryNearMiss = false;
  if (top >= floor) why.push('Salary fits');
  else if (top >= Math.ceil(floor * 0.9)) {
    salaryNearMiss = true;
    why.push('Salary a little low: ask him');
  } else return null;

  // Distance: within his travel distance when both places are known; else the same PIN or area; else "Missing".
  let distanceKm: number | null = null;
  let distanceFromArea: string | null = null;
  const origins = travelOrigins(s, s.preferredAreas);
  const nearest = v.latitude !== null && v.longitude !== null ? nearestTravelOrigin(origins, v.latitude, v.longitude) : null;
  if (nearest) {
    distanceKm = Math.round(nearest.distanceKm * 10) / 10;
    if (s.travelDistanceKm !== null) {
      if (distanceKm > s.travelDistanceKm) return null;
    } else missing.push('travel distance');
    distanceFromArea = nearest.origin.kind === 'preferred' ? nearest.origin.area : null;
    why.push(distanceLabel(distanceKm, nearest.origin));
  } else if (s.pincode && v.business.pincode && s.pincode === v.business.pincode) {
    why.push('Same PIN code');
  } else if (s.locality && (v.locality ?? v.business.locality) && s.locality.trim().toLowerCase() === (v.locality ?? v.business.locality)!.trim().toLowerCase()) {
    why.push('Same area');
  } else missing.push('location');

  // Shift.
  const category = vacancyShiftCategory(v);
  if (!s.shiftPreference) missing.push('shift');
  else if (s.shiftPreference !== 'any' && category && s.shiftPreference.toLowerCase() !== category) return null;
  else if (category) why.push(`${category[0].toUpperCase()}${category.slice(1)} shift`);

  // Age (18+ always) and the vacancy's age range.
  if (!s.dateOfBirth) missing.push('date of birth');
  else {
    const years = age(s.dateOfBirth, now);
    if (years < policy.adultMinimumAge) return null;
    if ((v.ageMin !== null && years < v.ageMin) || (v.ageMax !== null && years > v.ageMax)) return null;
  }

  // Gender, when the vacancy asks for one.
  if (v.genderRequirement && !['none', 'any'].includes(v.genderRequirement.toLowerCase())) {
    if (!s.gender) missing.push('gender');
    else if (s.gender.toLowerCase() !== v.genderRequirement.toLowerCase()) return null;
  }

  // Languages and licences the vacancy needs.
  if (v.languagesRequired.length > 0) {
    const spoken = s.languages.filter((l) => l.speaks).map((l) => l.language.toLowerCase());
    if (spoken.length === 0) missing.push('languages');
    else if (v.languagesRequired.some((l) => !spoken.includes(l.toLowerCase()))) return null;
  }
  if (v.licencesRequired.length > 0) {
    const held = [s.drivingLicenceType, ...s.certificates].filter((x): x is string => !!x).map((x) => x.toLowerCase());
    if (v.licencesRequired.some((l) => !held.includes(l.toLowerCase()))) return null;
  }
  return { why, missing, salaryNearMiss, distanceKm, distanceFromArea };
}

/** Both sides ready: the only pair an agent can book from the tab (through the existing booking). */
export function bookable(seeker: SeekerReadiness, vacancy: VacancyReadiness): boolean {
  return seeker === 'ready' && vacancy === 'ready';
}
