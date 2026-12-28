import type { DetailsLockReason, DetailsValue, FormOptions, ProfileDetails, ProfileKind, TradeYears } from '@/api/types';
import type { MessageKey } from '@/i18n';
import { ageOn, isEmail, isPincode } from '@/lib/validate';

/**
 * My details (owner, 6 Dec 2026): which details each kind of profile shows,
 * in which section, with which control. Keys are the server's names (the
 * registration body's, docs/customer-app-api.md); a detail shows only when the
 * server sends it. `labelEn` is the English name written into "Ask us to
 * change" notes for the agent (agents read English), whatever the app language.
 * "pin" stands for latitude + longitude together.
 */
export type FieldType =
  | 'text' | 'pincode' | 'email' | 'date' | 'gender' | 'select' | 'chips' | 'money' | 'period' | 'time' | 'checkbox' | 'pin' | 'trades';

export type ChoiceSet = 'area' | 'travel' | 'shift' | 'jobType' | 'businessType' | 'employeeBand' | 'refKind' | 'spoken' | 'days' | 'extras';

export interface FieldSpec {
  key: string;
  label: MessageKey;
  labelEn: string;
  type: FieldType;
  section: MessageKey;
  required?: boolean;
  hint?: MessageKey;
  choices?: ChoiceSet;
  /** Times: the first and last choice. */
  from?: string;
  to?: string;
}

const JS_YOU: MessageKey = 'jobSeeker.sectionYou';
const JS_WHERE: MessageKey = 'jobSeeker.sectionWhere';
const JS_WORK: MessageKey = 'jobSeeker.sectionWork';
const JS_PAY: MessageKey = 'jobSeeker.sectionPay';
const BIZ: MessageKey = 'business.sectionBusiness';
const BIZ_ADDRESS: MessageKey = 'business.sectionAddress';
const BIZ_BILLING: MessageKey = 'business.sectionBilling';
const PARTNER: MessageKey = 'details.sectionPartner';

export const FIELDS: Record<ProfileKind, FieldSpec[]> = {
  job_seeker: [
    { key: 'name', label: 'jobSeeker.fullName', labelEn: 'Full name', type: 'text', section: JS_YOU, required: true, hint: 'jobSeeker.fullNameHint' },
    { key: 'dateOfBirth', label: 'jobSeeker.dob', labelEn: 'Date of birth', type: 'date', section: JS_YOU, required: true },
    { key: 'gender', label: 'jobSeeker.gender', labelEn: 'Gender', type: 'gender', section: JS_YOU, required: true },
    { key: 'spokenLanguages', label: 'jobSeeker.languagesSpoken', labelEn: 'Languages spoken', type: 'chips', choices: 'spoken', section: JS_YOU, required: true },
    { key: 'locality', label: 'form.area', labelEn: 'Area', type: 'select', choices: 'area', section: JS_WHERE, required: true },
    { key: 'pincode', label: 'form.pincode', labelEn: 'Pin code', type: 'pincode', section: JS_WHERE, required: true },
    { key: 'pin', label: 'jobSeeker.homePin', labelEn: 'Home location on the map', type: 'pin', section: JS_WHERE },
    { key: 'travelDistanceKm', label: 'jobSeeker.travel', labelEn: 'How far he can travel', type: 'select', choices: 'travel', section: JS_WHERE, required: true },
    { key: 'trades', label: 'jobSeeker.trade', labelEn: 'Work and experience', type: 'trades', section: JS_WORK, required: true },
    { key: 'availableFrom', label: 'jobSeeker.availableFrom', labelEn: 'Available from', type: 'date', section: JS_WORK, required: true },
    { key: 'shiftPreference', label: 'form.shift', labelEn: 'Shift', type: 'select', choices: 'shift', section: JS_WORK, required: true },
    { key: 'jobType', label: 'jobSeeker.jobType', labelEn: 'Job type', type: 'select', choices: 'jobType', section: JS_WORK, required: true },
    { key: 'salaryPeriod', label: 'details.salaryPeriod', labelEn: 'Salary per month or per day', type: 'period', section: JS_PAY },
    { key: 'minSalary', label: 'jobSeeker.salaryMin', labelEn: 'Lowest salary', type: 'money', section: JS_PAY, required: true },
    { key: 'maxSalary', label: 'jobSeeker.salaryMax', labelEn: 'Highest salary', type: 'money', section: JS_PAY, required: true },
    { key: 'wantedExtras', label: 'jobSeeker.sectionPay', labelEn: 'What else he wants', type: 'chips', choices: 'extras', section: JS_PAY },
  ],
  business: [
    { key: 'name', label: 'business.boardName', labelEn: 'Business name (board)', type: 'text', section: BIZ, required: true },
    { key: 'legalName', label: 'business.legalName', labelEn: 'Registered name', type: 'text', section: BIZ, hint: 'business.legalNameHint' },
    { key: 'ownerName', label: 'details.ownerName', labelEn: "Owner's name", type: 'text', section: BIZ },
    { key: 'contactPersonName', label: 'business.contactName', labelEn: 'Contact person', type: 'text', section: BIZ },
    { key: 'businessType', label: 'business.type', labelEn: 'Type of business', type: 'select', choices: 'businessType', section: BIZ, required: true },
    { key: 'employeeCountBand', label: 'business.employeesNow', labelEn: 'People working now', type: 'select', choices: 'employeeBand', section: BIZ },
    { key: 'openingTime', label: 'business.openingTime', labelEn: 'Opening time', type: 'time', from: '05:00', to: '12:00', section: BIZ },
    { key: 'closingTime', label: 'business.closingTime', labelEn: 'Closing time', type: 'time', from: '12:00', to: '23:30', section: BIZ },
    { key: 'workingDays', label: 'details.workingDays', labelEn: 'Working days', type: 'chips', choices: 'days', section: BIZ },
    { key: 'shopNumber', label: 'business.shopNumber', labelEn: 'Shop number', type: 'text', section: BIZ_ADDRESS },
    { key: 'street', label: 'business.street', labelEn: 'Street', type: 'text', section: BIZ_ADDRESS },
    { key: 'landmark', label: 'business.landmark', labelEn: 'Landmark', type: 'text', section: BIZ_ADDRESS },
    { key: 'locality', label: 'form.area', labelEn: 'Area', type: 'select', choices: 'area', section: BIZ_ADDRESS, required: true },
    { key: 'pincode', label: 'form.pincode', labelEn: 'Pin code', type: 'pincode', section: BIZ_ADDRESS, required: true },
    { key: 'address', label: 'details.address', labelEn: 'Full address', type: 'text', section: BIZ_ADDRESS },
    { key: 'pin', label: 'business.shopPin', labelEn: 'Shop location on the map', type: 'pin', section: BIZ_ADDRESS },
    { key: 'runsFromHome', label: 'details.runsFromHome', labelEn: 'Runs from home', type: 'checkbox', section: BIZ_ADDRESS },
    { key: 'mapsLink', label: 'details.mapsLink', labelEn: 'Google Maps link', type: 'text', section: BIZ_ADDRESS },
    { key: 'billingName', label: 'details.billingName', labelEn: 'Name on bills', type: 'text', section: BIZ_BILLING },
    { key: 'billingAddress', label: 'details.billingAddress', labelEn: 'Address on bills', type: 'text', section: BIZ_BILLING },
    { key: 'billingEmail', label: 'business.billingEmail', labelEn: 'Email for bills', type: 'email', section: BIZ_BILLING },
  ],
  referral_partner: [
    { key: 'name', label: 'referral.name', labelEn: 'Name', type: 'text', section: PARTNER, required: true },
    { key: 'individualRole', label: 'referral.whatYouDo', labelEn: 'What he does', type: 'select', choices: 'refKind', section: PARTNER },
    { key: 'partnerBusinessType', label: 'business.type', labelEn: 'Type of business', type: 'select', choices: 'businessType', section: PARTNER },
    { key: 'partnerBusinessName', label: 'business.boardName', labelEn: 'Business name', type: 'text', section: PARTNER },
    { key: 'locality', label: 'form.area', labelEn: 'Area', type: 'select', choices: 'area', section: PARTNER, required: true },
    { key: 'pincode', label: 'form.pincode', labelEn: 'Pin code', type: 'pincode', section: PARTNER, required: true },
    { key: 'pin', label: 'referral.pin', labelEn: 'Location on the map', type: 'pin', section: PARTNER },
  ],
};

export const OTHER_TRADE = '__other__';

/** A trade row while editing: a listed trade, or "other" with its typed name. */
export interface TradeRow {
  trade: string;
  otherName: string;
  years: number | null;
}

export type Draft = Record<string, DetailsValue | TradeRow[] | { latitude: number; longitude: number } | null>;

const hasValue = (values: Record<string, DetailsValue>, key: string) => Object.prototype.hasOwnProperty.call(values, key);

/** The fields this profile shows: the server's keys, in the form's order (a partner sees his own kind's). */
export function visibleFields(details: ProfileDetails): FieldSpec[] {
  const v = details.values;
  const businessPartner = Boolean(v.partnerBusinessType || v.partnerBusinessName);
  return FIELDS[details.kind].filter((f) => {
    if (f.key === 'pin') return hasValue(v, 'latitude') && hasValue(v, 'longitude');
    if (!hasValue(v, f.key)) return false;
    if (details.kind === 'referral_partner') {
      if (f.key === 'individualRole') return !businessPartner;
      if (f.key === 'partnerBusinessType' || f.key === 'partnerBusinessName') return businessPartner;
    }
    return true;
  });
}

/** Why a field is locked ("pin" follows latitude). */
export function lockOf(details: ProfileDetails, key: string): DetailsLockReason | null {
  if (key === 'pin') return details.locked.latitude ?? details.locked.longitude ?? null;
  return details.locked[key] ?? null;
}

const tradeRows = (trades: TradeYears[], options: FormOptions | undefined): TradeRow[] => {
  const known = new Set((options?.trades ?? []).map((t) => t.name));
  const rows = trades.map((t) => (known.has(t.trade) || !options ? { trade: t.trade, otherName: '', years: t.years } : { trade: OTHER_TRADE, otherName: t.trade, years: t.years }));
  return rows.length ? rows : [{ trade: '', otherName: '', years: null }];
};

/** The form's starting point from the server's values. */
export function draftFrom(details: ProfileDetails, options?: FormOptions): Draft {
  const draft: Draft = {};
  for (const [key, value] of Object.entries(details.values)) {
    if (key === 'trades') draft.trades = tradeRows((value as TradeYears[] | null) ?? [], options);
    else draft[key] = value;
  }
  const lat = details.values.latitude;
  const lng = details.values.longitude;
  draft.pin = typeof lat === 'number' && typeof lng === 'number' ? { latitude: lat, longitude: lng } : null;
  return draft;
}

const tradesOut = (rows: TradeRow[]): TradeYears[] =>
  rows.map((r) => ({ trade: r.trade === OTHER_TRADE ? r.otherName.trim() : r.trade, years: r.years ?? 0 }));

const norm = (value: unknown): string => {
  if (typeof value === 'string') return JSON.stringify(value.trim());
  return JSON.stringify(value ?? null);
};

/** Only what changed, in the server's names (a pin becomes latitude + longitude; never a locked field). */
export function changesOf(details: ProfileDetails, draft: Draft): Record<string, DetailsValue> {
  const out: Record<string, DetailsValue> = {};
  for (const field of visibleFields(details)) {
    if (lockOf(details, field.key) || !details.canEdit) continue;
    if (field.key === 'pin') {
      const pin = draft.pin as { latitude: number; longitude: number } | null;
      const lat = pin?.latitude ?? null;
      const lng = pin?.longitude ?? null;
      if (lat !== details.values.latitude || lng !== details.values.longitude) {
        out.latitude = lat;
        out.longitude = lng;
      }
      continue;
    }
    if (field.key === 'trades') {
      const next = tradesOut((draft.trades as TradeRow[]) ?? []);
      if (norm(next) !== norm(details.values.trades ?? [])) out.trades = next;
      continue;
    }
    const value = draft[field.key] as DetailsValue;
    if (norm(value) !== norm(details.values[field.key])) out[field.key] = typeof value === 'string' ? value.trim() : value;
  }
  return out;
}

export type DetailsErrors = Partial<Record<string, MessageKey>>;

/** The registration's checks, for the details that can still be changed. */
export function validateDraft(details: ProfileDetails, draft: Draft, todayKey: string): DetailsErrors {
  const e: DetailsErrors = {};
  const editable = visibleFields(details).filter((f) => !lockOf(details, f.key) && details.canEdit);
  for (const f of editable) {
    const value = draft[f.key];
    if (f.type === 'trades') {
      const rows = (value as TradeRow[]) ?? [];
      rows.forEach((row, i) => {
        if (!row.trade) e[`trade${i}`] = 'form.required';
        else if (row.trade === OTHER_TRADE && row.otherName.trim().length < 2) e[`tradeOther${i}`] = 'form.required';
        if (row.years === null) e[`years${i}`] = 'form.required';
        else if (row.years > 50) e[`years${i}`] = 'jobSeeker.yearsTooMany';
      });
      continue;
    }
    if (f.type === 'pin' || f.type === 'checkbox' || f.type === 'period') continue;
    const empty = value === null || value === undefined || (typeof value === 'string' && value.trim() === '') || (Array.isArray(value) && value.length === 0);
    if (empty) {
      if (f.required) e[f.key] = 'form.required';
      continue;
    }
    if (f.key === 'name' && typeof value === 'string' && value.trim().length < 2) e.name = 'form.required';
    if (f.type === 'pincode' && !isPincode(String(value))) e[f.key] = 'form.pincodeInvalid';
    if (f.type === 'email' && !isEmail(String(value))) e[f.key] = 'details.emailInvalid';
    if (f.key === 'dateOfBirth' && ageOn(String(value), todayKey) < 18) e.dateOfBirth = 'details.under18';
  }
  const min = draft.minSalary as number | null | undefined;
  const max = draft.maxSalary as number | null | undefined;
  if (!lockOf(details, 'maxSalary') && typeof min === 'number' && typeof max === 'number' && max < min) e.maxSalary = 'jobSeeker.maxBelowMin';
  return e;
}

/** "Wants to change: Full name, Date of birth" — English names for the agent, no values or numbers. */
export function askNote(details: ProfileDetails, keys: string[]): string {
  const labels = FIELDS[details.kind].filter((f) => keys.includes(f.key)).map((f) => f.labelEn);
  return `Wants to change: ${labels.join(', ')}`.slice(0, 200);
}
