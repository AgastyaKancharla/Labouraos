import { OTHER_TRADE, YEARS } from '../_registration/options';
import type { PlaceState } from '../_registration/kit';

/**
 * The job seeker form (CA08 / CA08v) and how it maps onto the API:
 * POST /job-seekers takes every field the validator requires
 * (job-seeker.validator.ts); the optional extras go in one
 * PATCH /job-seekers/:id/profile straight after.
 */
export interface TradeRow {
  trade: string;
  other: string;
  years: string;
}

/** Owner, 21 Dec 2026: up to 3 preferred work areas (the server refuses a 4th). */
export const MAX_PREFERRED_AREAS = 3;

export interface JobSeekerForm {
  name: string;
  mobile: string;
  whatsappSame: boolean;
  whatsapp: string;
  dateOfBirth: string;
  gender: string;
  heardFrom: string;
  place: PlaceState;
  travelKm: string;
  preferredAreas: string[];
  /** Owner, 28 Dec 2026: each work place's own km (none = the home km), "anywhere in the city", and what he needs. */
  preferredAreaKm: Record<string, number>;
  anywhere: boolean;
  jobNeeds: string[];
  relocate: boolean;
  accommodation: boolean;
  trades: TradeRow[];
  workingNow: '' | 'no' | 'yes';
  lastEmployer: string;
  lastRole: string;
  lastSalaryPaise: number | null;
  minSalaryPaise: number | null;
  maxSalaryPaise: number | null;
  period: 'monthly' | 'daily';
  availableFrom: string;
  shift: string;
  jobType: string;
  spoken: string[];
  licence: string;
  ownVehicle: boolean;
  police: boolean;
  smartphone: boolean;
  referredByQuery: string;
  referredBy: { id: string; code: string; name: string } | null;
  keepHighSalary: boolean;
}

export const EMPTY_FORM: JobSeekerForm = {
  name: '',
  mobile: '',
  whatsappSame: true,
  whatsapp: '',
  dateOfBirth: '',
  gender: '',
  heardFrom: '',
  place: { area: '', pincode: '', latitude: null, longitude: null },
  travelKm: '',
  preferredAreas: [],
  preferredAreaKm: {},
  anywhere: false,
  jobNeeds: [],
  relocate: false,
  accommodation: false,
  trades: [{ trade: '', other: '', years: '' }],
  workingNow: '',
  lastEmployer: '',
  lastRole: '',
  lastSalaryPaise: null,
  minSalaryPaise: null,
  maxSalaryPaise: null,
  period: 'monthly',
  availableFrom: '',
  shift: '',
  jobType: '',
  spoken: [],
  licence: '',
  ownVehicle: false,
  police: false,
  smartphone: false,
  referredByQuery: '',
  referredBy: null,
  keepHighSalary: false,
};

export function tradeName(row: TradeRow): string {
  return (row.trade === OTHER_TRADE ? row.other : row.trade).trim();
}

/**
 * 22 Nov (owner testing): the driving licence is asked only when one of the chosen trades is a
 * driver ("Driver", or a typed trade such as "Delivery driver").
 */
export function hasDriverTrade(form: Pick<JobSeekerForm, 'trades'>): boolean {
  return form.trades.some((row) => /\bdriver\b/i.test(tradeName(row)));
}

export type FieldError =
  | 'name' | 'dateOfBirth' | 'gender' | 'heardFrom' | 'area' | 'pincode'
  | 'travelKm' | 'trade' | 'years' | 'minSalary' | 'maxSalary' | 'salaryOrder' | 'availableFrom'
  | 'shift' | 'jobType' | 'spoken' | 'duplicateTrade' | 'whatsapp';

/** Required on the first call (guide: What is recorded). Returns the fields still missing or wrong. */
export function validate(form: JobSeekerForm): FieldError[] {
  const errors: FieldError[] = [];
  if (!form.name.trim()) errors.push('name');
  if (!form.dateOfBirth) errors.push('dateOfBirth');
  if (!form.gender) errors.push('gender');
  if (!form.heardFrom) errors.push('heardFrom');
  if (!form.place.area) errors.push('area');
  if (!/^\d{6}$/.test(form.place.pincode)) errors.push('pincode');
  // Owner, 19 Dec 2026: "remove the set pin completely" — the server places him at his area's or PIN code's centre.
  if (!form.travelKm) errors.push('travelKm');
  if (!form.whatsappSame && !/^[6-9]\d{9}$/.test(form.whatsapp)) errors.push('whatsapp');
  const first = form.trades[0];
  if (!first || !tradeName(first)) errors.push('trade');
  if (form.trades.some((row) => tradeName(row) && !row.years)) errors.push('years');
  const names = form.trades.map(tradeName).filter(Boolean).map((n) => n.toLowerCase());
  if (new Set(names).size !== names.length) errors.push('duplicateTrade');
  if (!form.minSalaryPaise) errors.push('minSalary');
  if (!form.maxSalaryPaise) errors.push('maxSalary');
  if (form.minSalaryPaise && form.maxSalaryPaise && form.minSalaryPaise > form.maxSalaryPaise) errors.push('salaryOrder');
  if (!form.availableFrom) errors.push('availableFrom');
  if (!form.shift) errors.push('shift');
  if (!form.jobType) errors.push('jobType');
  if (form.spoken.length === 0) errors.push('spoken');
  return errors;
}

/** Body for POST /job-seekers (CreateJobSeekerDto). Call only after validate() is empty. */
export function createBody(form: JobSeekerForm, otpRequestId: string) {
  return {
    name: form.name.trim(),
    phone: form.mobile,
    otpRequestId,
    // 29 Nov (owner, as in Laboura Field on 26 Nov): no longer asked; he can be called any time 9 am to 9 pm.
    bestTimeToCall: '09-21',
    dateOfBirth: form.dateOfBirth,
    gender: form.gender,
    heardFrom: form.referredBy ? 'referral_partner' : form.heardFrom,
    locality: form.place.area,
    pincode: form.place.pincode,
    // Owner, 19 Dec 2026: no map pin on the form; the area's centre when we have it, else the server uses the PIN code.
    ...(form.place.latitude !== null && form.place.longitude !== null ? { latitude: form.place.latitude, longitude: form.place.longitude } : {}),
    travelDistanceKm: Number(form.travelKm),
    trades: form.trades
      .filter((row) => tradeName(row))
      .map((row) => ({ trade: tradeName(row), yearsExperience: YEARS.find((y) => y.value === row.years)?.years ?? 0 })),
    availableFrom: form.availableFrom,
    minSalary: form.minSalaryPaise,
    maxSalary: form.maxSalaryPaise,
    salaryPeriod: form.period,
    shiftPreference: form.shift,
    jobType: form.jobType,
    spokenLanguages: form.spoken,
    ...(form.referredBy ? { referredById: form.referredBy.id } : {}),
    // Owner, 19 Dec 2026 (whole Karnataka): the server works the city out from the PIN code (Mysuru, Bengaluru…).
  };
}

/** The optional extras for PATCH /job-seekers/:id/profile, or null when nothing optional was filled. */
export function profileBody(form: JobSeekerForm): Record<string, unknown> | null {
  const body: Record<string, unknown> = {};
  if (!form.whatsappSame && form.whatsapp) body.whatsappPhone = form.whatsapp;
  else if (form.whatsappSame) body.whatsappPhone = form.mobile;
  if (form.preferredAreas.length) body.preferredLocalities = form.preferredAreas.slice(0, MAX_PREFERRED_AREAS);
  const places = form.preferredAreas.slice(0, MAX_PREFERRED_AREAS);
  const areaKm = Object.fromEntries(Object.entries(form.preferredAreaKm ?? {}).filter(([name]) => places.includes(name)));
  if (Object.keys(areaKm).length) body.preferredAreaKm = areaKm;
  if (form.anywhere) body.anywhereInCity = true;
  // "Stay / bed" is the existing needsAccommodation tick; it is listed with the other needs too.
  const needs = [...(form.accommodation ? ['accommodation'] : []), ...(form.jobNeeds ?? [])];
  if (needs.length) body.jobNeeds = needs;
  if (form.ownVehicle) body.ownVehicle = true;
  if (form.smartphone) body.hasSmartphone = true;
  if (form.relocate) body.willingToRelocate = true;
  if (form.accommodation) body.needsAccommodation = true;
  if (form.workingNow) body.currentlyWorking = form.workingNow === 'yes';
  if (form.lastEmployer.trim()) body.lastEmployer = form.lastEmployer.trim();
  if (form.lastRole) body.lastRole = form.lastRole;
  if (form.lastSalaryPaise) body[form.workingNow === 'yes' ? 'currentSalaryPaise' : 'lastSalaryPaise'] = form.lastSalaryPaise;
  // 29 Nov (owner): the highest qualification is no longer asked.
  // 28 Dec 2026 (owner): "He has" asks the licence of anyone, not only drivers.
  if (form.licence) body.drivingLicenceType = form.licence;
if (Object.keys(body).length === 0) return null;
  return { ...body, reason: 'Filled on the registration form' };
}
