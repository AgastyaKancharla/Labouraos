import type { Area, BusinessContactRole, BusinessForm, BusinessType, EmployeeBand, HeardFrom, Pin, Shift, YearsBand } from '@/api/types';
import type { MessageKey } from '@/i18n';
import { isEmail, isGstin, isPincode } from '@/lib/validate';
import { experienceYears } from '../shared/choices';

/** The job picker's "Other": the job's own name is typed in `otherName`. */
export const OTHER_STAFF_TRADE = '__other__';
/** The longest typed "what kind of business" the server keeps. */
export const BUSINESS_TYPE_OTHER_MAX = 80;

export interface StaffRow {
  trade: string;
  /** Typed when `trade` is OTHER_STAFF_TRADE (an older saved draft has none). */
  otherName?: string;
  count: number | null;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  shift: Shift;
  startDate: string;
  /** Experience needed (24 Nov): '0' fresher OK, '1', '2', '3', '5' years. */
  experience: string;
  /** What the job gives besides the pay; optional. */
  extras?: string[];
}

export interface BusinessDraft {
  contactName: string;
  contactRole: '' | BusinessContactRole;
  boardName: string;
  legalName: string;
  businessType: '' | BusinessType;
  /** Typed when the business type is "other" (an older saved draft has none). */
  businessTypeOther?: string;
  employeeBand: '' | EmployeeBand;
  yearsBand: '' | YearsBand;
  openingTime: string;
  closingTime: string;
  visitDate: string;
  visitTime: string;
  shopNumber: string;
  street: string;
  landmark: string;
  area: string;
  pincode: string;
  pin: Pin | null;
  /** The shop as Google knows it, when it was picked there. */
  googleShop?: { name: string; address: string; mapsLink: string } | null;
  /** The pin is Google's own and the owner has not moved it: it may be drawn on Google's map only. */
  pinIsGoogles?: boolean;
  /** The pin is the shop's exact place: from Google, from the phone at the shop, or put there by the owner. */
  pinSure?: boolean;
  /** The shop is not picked from Google: the owner gives the place himself. */
  placeByHand?: boolean;
  gstin: string;
  fssai: string;
  shopEstablishment: string;
  udyamOrTradeLicence: string;
  pan: string;
  noDocuments: boolean;
  staffNeeded: StaffRow[];
  billingEmail: string;
  heardFrom: HeardFrom;
}

/** The job's name as the server gets it: the typed word for "Other". */
export const staffTradeName = (row: Pick<StaffRow, 'trade' | 'otherName'>): string => (row.trade === OTHER_STAFF_TRADE ? (row.otherName ?? '').trim() : row.trade);

export const emptyStaffRow = (): StaffRow => ({ trade: '', otherName: '', count: 1, salaryMinPaise: null, salaryMaxPaise: null, shift: 'day', startDate: '', experience: '' });

export const emptyBusiness = (): BusinessDraft => ({
  contactName: '',
  contactRole: '',
  boardName: '',
  legalName: '',
  businessType: '',
  businessTypeOther: '',
  employeeBand: '',
  yearsBand: '',
  openingTime: '',
  closingTime: '',
  visitDate: '',
  visitTime: '',
  shopNumber: '',
  street: '',
  landmark: '',
  area: '',
  pincode: '',
  pin: null,
  gstin: '',
  fssai: '',
  shopEstablishment: '',
  udyamOrTradeLicence: '',
  pan: '',
  noDocuments: false,
  staffNeeded: [emptyStaffRow()],
  billingEmail: '',
  heardFrom: 'laboura_app',
});

export type BusinessErrors = Partial<Record<string, MessageKey>>;

/** The guide's business registration form (decided 9 Nov). Documents are optional. */
export function validateBusiness(d: BusinessDraft): BusinessErrors {
  const e: BusinessErrors = {};
  if (d.contactName.trim().length < 2) e.contactName = 'form.required';
  if (!d.contactRole) e.contactRole = 'form.required';
  if (d.boardName.trim().length < 2) e.boardName = 'form.required';
  if (!d.businessType) e.businessType = 'form.required';
  if (d.businessType === 'other' && (d.businessTypeOther ?? '').trim().length < 2) e.businessTypeOther = 'form.required';
  if (!d.employeeBand) e.employeeBand = 'form.required';
  if (d.visitDate && !d.visitTime) e.visitTime = 'form.required';
  if (d.street.trim().length < 2) e.street = 'form.required';
  if (!d.area) e.area = 'form.required';
  if (!isPincode(d.pincode)) e.pincode = 'form.pincodeInvalid';
  if (d.gstin.trim() && !isGstin(d.gstin)) e.gstin = 'business.gstinInvalid';
  if (d.billingEmail.trim() && !isEmail(d.billingEmail)) e.billingEmail = 'business.emailInvalid';
  if (d.staffNeeded.length === 0) e.staff = 'business.staffNeeded';
  d.staffNeeded.forEach((row, i) => {
    if (!row.trade) e[`staffTrade${i}`] = 'form.required';
    else if (row.trade === OTHER_STAFF_TRADE && (row.otherName ?? '').trim().length < 2) e[`staffOther${i}`] = 'form.required';
    if (!row.count || row.count < 1) e[`staffCount${i}`] = 'form.required';
    // The agent form needs the full row: salary range, shift and start date.
    if (!row.salaryMinPaise) e[`staffMin${i}`] = 'form.required';
    if (!row.salaryMaxPaise) e[`staffSalary${i}`] = 'form.required';
    else if (row.salaryMinPaise && row.salaryMaxPaise < row.salaryMinPaise) e[`staffSalary${i}`] = 'jobSeeker.maxBelowMin';
    if (!row.startDate) e[`staffStart${i}`] = 'form.required';
    if (!row.experience) e[`staffExperience${i}`] = 'form.required';
  });
  return e;
}

/** IST date + time → UTC ISO. */
export function istToIso(dateKey: string, hhmm: string): string {
  return new Date(`${dateKey}T${hhmm}:00.000+05:30`).toISOString();
}

export function toBusinessForm(d: BusinessDraft, areas: Area[] = []): BusinessForm {
  const area = areas.find((a) => a.name === d.area);
  const docs = d.noDocuments
    ? {}
    : Object.fromEntries(
        (
          [
            ['gstin', d.gstin.trim().toUpperCase()],
            ['fssai', d.fssai.trim()],
            ['shopEstablishment', d.shopEstablishment.trim()],
            ['udyamOrTradeLicence', d.udyamOrTradeLicence.trim()],
            ['pan', d.pan.trim().toUpperCase()],
          ] as const
        ).filter(([, v]) => v),
      );
  return {
    contactName: d.contactName.trim(),
    contactRole: d.contactRole as BusinessContactRole,
    boardName: d.boardName.trim(),
    legalName: d.legalName.trim() || d.boardName.trim(),
    businessType: d.businessType as BusinessType,
    ...(d.businessType === 'other' ? { businessTypeOther: (d.businessTypeOther ?? '').trim().slice(0, BUSINESS_TYPE_OTHER_MAX) } : {}),
    employeeBand: d.employeeBand as EmployeeBand,
    yearsBand: d.yearsBand || null,
    openingTime: d.openingTime || null,
    closingTime: d.closingTime || null,
    shopNumber: d.shopNumber.trim(),
    street: d.street.trim(),
    landmark: d.landmark.trim(),
    area: d.area,
    pincode: d.pincode.trim(),
    pin: d.pin ?? (area ? { latitude: area.latitude, longitude: area.longitude } : null),
    ...(d.googleShop?.mapsLink ? { mapsLink: d.googleShop.mapsLink } : {}),
    documents: docs,
    noDocuments: d.noDocuments,
    staffNeeded: d.staffNeeded.map((row) => ({
      trade: staffTradeName(row),
      count: row.count ?? 1,
      salaryMinPaise: row.salaryMinPaise ?? 0,
      salaryMaxPaise: row.salaryMaxPaise ?? 0,
      shift: row.shift,
      startDate: row.startDate,
      experienceYears: experienceYears(row.experience ?? ''),
      ...(row.extras?.length ? { extras: row.extras } : {}),
    })),
    billingEmail: d.billingEmail.trim(),
    heardFrom: d.heardFrom,
    visitPreferredAt: d.visitDate && d.visitTime ? istToIso(d.visitDate, d.visitTime) : null,
  };
}
