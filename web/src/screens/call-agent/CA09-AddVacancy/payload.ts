import type { BusinessHit } from '../_registration/api';
import { hhmmTo12h } from '../../../lib/format/date';
import { dateKeyToIso } from '../_registration/api';
import { EXPERIENCE_NEEDED } from '../_registration/options';

/** The vacancy form (CA09) and its mapping onto CreateVacancyDto. */
export interface VacancyForm {
  business: BusinessHit | null;
  branchId: string;
  trade: string;
  otherTrade: string;
  roleTitle: string;
  headcount: string;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  period: 'monthly' | 'daily';
  ownerTold: boolean;
  /** Older drafts only: the shift word written before (shown, not sent). */
  shift: string;
  /** One of the business's own shifts (17 Nov). */
  businessShiftId: string;
  startsAt: string;
  endsAt: string;
  weeklyOff: string;
  experience: string;
  startDate: string;
  extras: string[];
  interviewType: 'walk_in' | 'scheduled';
  interviewDate: string;
  slotStart: string;
  slotEnd: string;
  contactName: string;
  gender: string;
  genderReason: string;
  description: string;
}

export const EMPTY_VACANCY: VacancyForm = {
  business: null,
  branchId: '',
  trade: '',
  otherTrade: '',
  roleTitle: '',
  headcount: '1',
  salaryMinPaise: null,
  salaryMaxPaise: null,
  period: 'monthly',
  ownerTold: false,
  shift: '',
  businessShiftId: '',
  startsAt: '',
  endsAt: '',
  weeklyOff: '',
  experience: '',
  startDate: '',
  extras: [],
  interviewType: 'walk_in',
  interviewDate: '',
  slotStart: '',
  slotEnd: '',
  contactName: '',
  gender: '',
  genderReason: '',
  description: '',
};

/** Fields still missing; `belowLegal` makes the owner-told tick required. */
export function vacancyErrors(form: VacancyForm, tradeName: string, belowLegal: boolean): string[] {
  const e: string[] = [];
  if (!form.business) e.push('business');
  if (!tradeName) e.push('trade');
  if (!form.salaryMinPaise) e.push('salaryMin');
  // Owner, 28 Dec 2026: business, branch, trade, how many, pay from / to and per are all that is required.
  if (!form.salaryMaxPaise) e.push('salaryMax');
  if (form.salaryMinPaise && form.salaryMaxPaise && form.salaryMaxPaise < form.salaryMinPaise) e.push('salaryOrder');
  if (belowLegal && !form.ownerTold) e.push('ownerTold');
  if (form.gender && !form.genderReason.trim()) e.push('genderReason');
  return e;
}

/** Owner, 28 Dec 2026: left alone, the weekly off is "1 day, any" (stored as rotational). */
export const DEFAULT_WEEKLY_OFF = 'rotational';

/** A business shift needs both times and they must differ. */
export function hasShift(form: VacancyForm): boolean {
  return Boolean(form.startsAt && form.endsAt && form.startsAt !== form.endsAt);
}

/** Times are optional: both make the shift; one alone is kept in words. */
function shiftFields(form: VacancyForm) {
  if (hasShift(form)) return { businessShiftId: form.businessShiftId, workingHours: `${form.startsAt}–${form.endsAt}` };
  if (form.startsAt) return { workingHours: `From ${hhmmTo12h(form.startsAt)}` };
  return form.endsAt ? { workingHours: `Till ${hhmmTo12h(form.endsAt)}` } : {};
}

/** A fixed time needs its day and both times; without them the job is saved as walk-in, never held back. */
function interviewFields(form: VacancyForm) {
  if (form.interviewType === 'scheduled') {
    if (form.interviewDate && form.slotStart && form.slotEnd > form.slotStart) {
      return { interviewType: 'scheduled' as const, interviewSlots: [{ startsAt: istInstant(form.interviewDate, form.slotStart), endsAt: istInstant(form.interviewDate, form.slotEnd) }] };
    }
    return { interviewType: 'walk_in' as const };
  }
  return { interviewType: 'walk_in' as const, ...(form.interviewDate ? { walkInDate: form.interviewDate } : {}) };
}

function istInstant(day: string, time: string): string {
  return new Date(`${day}T${time}:00+05:30`).toISOString();
}

/** Body for POST /vacancies. `todayKey` (IST date) is the start date when none was picked. */
export function vacancyBody(form: VacancyForm, tradeName: string, todayKey?: string) {
  return {
    businessId: form.business!.id,
    ...(form.branchId ? { branchId: form.branchId } : {}),
    tradeSkill: tradeName,
    ...(form.roleTitle.trim() ? { roleTitle: form.roleTitle.trim() } : {}),
    headcount: Number(form.headcount),
    salaryMinPaise: form.salaryMinPaise!,
    ...(form.salaryMaxPaise ? { salaryMaxPaise: form.salaryMaxPaise } : {}),
    salaryPeriod: form.period,
    ownerToldMinimumWage: form.ownerTold,
    ...shiftFields(form),
    weeklyOff: form.weeklyOff || DEFAULT_WEEKLY_OFF,
    experienceRequiredYears: EXPERIENCE_NEEDED.find((x) => x.value === form.experience)?.years ?? 0,
    startDate: form.startDate || todayKey || undefined,
    extras: form.extras,
    ...interviewFields(form),
    ...(form.contactName.trim() ? { interviewContactName: form.contactName.trim() } : {}),
    ...(form.gender ? { genderRequirement: form.gender, genderReason: form.genderReason.trim() } : {}),
    ...(form.description.trim() ? { description: form.description.trim() } : {}),
  };
}

/** Columns PATCH /vacancies/:id writes when a staff-needed draft is finished. */
export function draftPatchBody(form: VacancyForm, tradeName: string, todayKey?: string) {
  return {
    tradeSkill: tradeName,
    ...(form.roleTitle.trim() ? { roleTitle: form.roleTitle.trim() } : {}),
    headcount: Number(form.headcount),
    salaryMinPaise: form.salaryMinPaise!,
    salaryMaxPaise: form.salaryMaxPaise ?? form.salaryMinPaise!,
    salaryPeriod: form.period,
    ...shiftFields(form),
    weeklyOff: form.weeklyOff || DEFAULT_WEEKLY_OFF,
    experienceRequiredYears: EXPERIENCE_NEEDED.find((x) => x.value === form.experience)?.years ?? 0,
    startDate: dateKeyToIso(form.startDate || todayKey || ''),
    extras: form.extras,
    ...(form.gender ? { genderRequirement: form.gender, genderReason: form.genderReason.trim() } : {}),
    ...(form.description.trim() ? { description: form.description.trim() } : {}),
    reason: 'Finished from the business’s staff-needed draft',
  };
}

/**
 * Owner, 21 Dec 2026: with BUSINESS_QUICK_ONBOARDING on the server opens a vacancy staff add at once ('open', or
 * 'pending_tl_check' when unusual). The "Owner confirms the vacancy" step is shown only while it waits for the owner
 * (and for an older server that sends no status).
 */
export function needsOwnerConfirmation(saved: { status?: string }): boolean {
  return !saved.status || saved.status === 'awaiting_confirmation';
}
