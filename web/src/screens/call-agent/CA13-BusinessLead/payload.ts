import { OTHER_TRADE } from '../_registration/options';
import type { PlaceState } from '../_registration/kit';

/** The business form (CA13) and its mapping onto CreateBusinessDto (business.service.ts). */
export interface StaffRow {
  trade: string;
  other: string;
  headcount: string;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  period: 'monthly' | 'daily';
  shift: string;
  startDate: string;
  ownerTold: boolean;
  /** Owner, 21 Dec 2026: what the business gives with the job (food, accommodation, …). Older drafts have none. */
  extras?: string[];
}

export interface BranchRow {
  name: string;
  shopNumber: string;
  street: string;
  landmark: string;
  place: PlaceState;
  contactName: string;
  contactRole: string;
  mobile: string;
}

export interface BusinessForm {
  contactName: string;
  contactRole: string;
  mobile: string;
  whatsappSame: boolean;
  whatsapp: string;
  billingEmail: string;
  heardFrom: string;
  boardName: string;
  legalName: string;
  /** 22 Nov (rev 207): "Same as the shop name": the legal name follows the board name. Older drafts have none. */
  legalSameAsShop?: boolean;
  familyName: string;
  businessType: string;
  /** 22 Nov (rev 208): "Other (type it)", required when the type is other. Older drafts have none. */
  businessTypeOther?: string;
  employees: string;
  running: string;
  hiring: string;
  opensAt: string;
  closesAt: string;
  workingDays: string[];
  shopNumber: string;
  street: string;
  landmark: string;
  place: PlaceState;
  branches: BranchRow[];
  gstin: string;
  fssai: string;
  licenceKind: 'shopEstablishmentNumber' | 'udyamNumber' | 'licenceNumber';
  licenceNumber: string;
  pan: string;
  noDocuments: boolean;
  /** 25 Nov (rev 211, B2): a Google Maps link to the shop, one of the proofs. */
  mapsLink?: string;
  /** 25 Nov (rev 211, B1): the business runs from the owner's home (not a household hiring help). */
  runsFromHome?: boolean;
  staff: StaffRow[];
  /**
   * Owner, 19 Dec 2026: the agent picks the fee plan on the call; the owner's link only asks him to pay.
   * 'starter' = ₹499, the first person, no replacement (company default); 'guarantee' = the percentage with the guarantee.
   */
  firstHirePlan?: 'starter' | 'guarantee' | 'full_at_selection';
  /** 20 Dec 2026: the business was picked in "Find on Google": its pin (not the area's centre) goes with the save. */
  googlePinned?: boolean;
  googlePin?: { latitude: number; longitude: number } | null;
}

export const EMPTY_PLACE: PlaceState = { area: '', pincode: '', latitude: null, longitude: null };
export const EMPTY_STAFF_ROW: StaffRow = {
  trade: '',
  other: '',
  headcount: '1',
  salaryMinPaise: null,
  salaryMaxPaise: null,
  period: 'monthly',
  shift: '',
  startDate: '',
  ownerTold: false,
  extras: [],
};
export const EMPTY_BRANCH: BranchRow = {
  name: '',
  shopNumber: '',
  street: '',
  landmark: '',
  place: EMPTY_PLACE,
  contactName: '',
  contactRole: '',
  mobile: '',
};

export const EMPTY_BUSINESS: BusinessForm = {
  contactName: '',
  contactRole: '',
  mobile: '',
  whatsappSame: true,
  whatsapp: '',
  billingEmail: '',
  heardFrom: '',
  boardName: '',
  legalName: '',
  familyName: '',
  businessType: '',
  employees: '',
  running: '',
  hiring: '',
  opensAt: '',
  closesAt: '',
  workingDays: [],
  shopNumber: '',
  street: '',
  landmark: '',
  place: EMPTY_PLACE,
  branches: [],
  gstin: '',
  fssai: '',
  licenceKind: 'shopEstablishmentNumber',
  licenceNumber: '',
  pan: '',
  noDocuments: false,
  mapsLink: '',
  runsFromHome: false,
  staff: [],
  firstHirePlan: 'starter',
};

/** 25 Nov (rev 211, B2): how many of the 3 proofs the form has (GST, a licence number, a Maps link). Fewer than 2 → small-business checks. */
export function proofCount(form: BusinessForm): number {
  const gst = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(form.gstin.trim().toUpperCase()) ? 1 : 0;
  const licence = form.fssai.trim().length === 14 || form.licenceNumber.trim().length >= 5 ? 1 : 0;
  const maps = /^https?:\/\/(www\.)?(google\.(com|co\.in)\/maps|maps\.google\.(com|co\.in)|maps\.app\.goo\.gl|goo\.gl\/maps)/i.test((form.mapsLink ?? '').trim()) ? 1 : 0;
  return gst + licence + maps;
}

/** A row or branch that was added and never filled is left out, not a reason to stop the save. */
export function isBlankStaffRow(row: StaffRow): boolean {
  return !staffTrade(row) && !row.salaryMinPaise && !row.salaryMaxPaise && !row.shift && !row.startDate;
}
export function isBlankBranch(b: BranchRow): boolean {
  return !b.name.trim() && !b.contactName.trim() && !b.mobile && !b.street.trim();
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function staffTrade(row: StaffRow): string {
  return (row.trade === OTHER_TRADE ? row.other : row.trade).trim();
}

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN = /^[A-Z]{5}\d{4}[A-Z]$/;

/**
 * Missing or wrong fields. `belowLegal(row)` says whether a staff row's
 * salary is under the trade's legal minimum (then the owner-told tick is required).
 */
export function businessErrors(
  form: BusinessForm,
  branchVerified: boolean[],
  belowLegal: (row: StaffRow) => boolean,
): string[] {
  const e: string[] = [];
  if (!form.contactName.trim()) e.push('contactName');
  if (!form.boardName.trim()) e.push('boardName');
  if (!form.businessType) e.push('businessType');
  if (form.businessType === 'other' && !(form.businessTypeOther ?? '').trim()) e.push('businessTypeOther');
  if (!form.place.area) e.push('area');
  // Owner, 19 Dec 2026: "remove the set pin completely" — no map pin is asked.
  form.branches.forEach((b, i) => {
    if (isBlankBranch(b)) return;
    if (!b.name.trim() || !b.contactName.trim() || !b.contactRole || !branchVerified[i]) e.push(`branch${i}`);
  });
  form.staff.forEach((row, i) => {
    if (isBlankStaffRow(row)) return;
    if (!staffTrade(row) || !row.salaryMinPaise || !row.shift || !row.startDate) e.push(`staff${i}`);
    if (row.salaryMinPaise && row.salaryMaxPaise && row.salaryMaxPaise < row.salaryMinPaise) e.push(`staff${i}`);
    if (belowLegal(row) && !row.ownerTold) e.push(`staffLegal${i}`);
  });
  return e;
}

/**
 * Owner, 28 Dec 2026: nothing blocks a registration except what the server cannot save without. These are only
 * pointed out. A GSTIN or PAN in the wrong shape is left out of what is saved.
 */
export function businessWarnings(form: BusinessForm): ('contactRole' | 'heardFrom' | 'employees' | 'shopNumber' | 'street' | 'landmark' | 'pincode' | 'whatsapp' | 'billingEmail' | 'gstin' | 'pan')[] {
  const w: ReturnType<typeof businessWarnings> = [];
  if (!form.contactRole) w.push('contactRole');
  if (!form.heardFrom) w.push('heardFrom');
  if (!form.employees) w.push('employees');
  if (!form.shopNumber.trim()) w.push('shopNumber');
  if (!form.street.trim()) w.push('street');
  if (!form.landmark.trim()) w.push('landmark');
  if (!/^\d{6}$/.test(form.place.pincode)) w.push('pincode');
  if (!form.whatsappSame && !/^[6-9]\d{9}$/.test(form.whatsapp)) w.push('whatsapp');
  if (form.billingEmail.trim() && !EMAIL.test(form.billingEmail.trim())) w.push('billingEmail');
  if (form.businessType !== 'household' && !form.noDocuments) {
    if (form.gstin.trim() && !GSTIN.test(form.gstin.trim().toUpperCase())) w.push('gstin');
    if (form.pan.trim() && !PAN.test(form.pan.trim().toUpperCase())) w.push('pan');
  }
  return w;
}

/** Body for POST /businesses. */
export function businessBody(
  form: BusinessForm,
  otpRequestId: string,
  branchOtps: string[],
  /** NO_CODE_PROOF: the proof method seen for the main contact and each branch contact; a proved number sends it (the server checks again), never a code. */
  proofs?: { main: string | null; branches: (string | null)[] },
) {
  const household = form.businessType === 'household';
  const docs = household || form.noDocuments;
  const pincode = /^\d{6}$/.test(form.place.pincode) ? form.place.pincode : '';
  const whatsapp = form.whatsappSame ? form.mobile : /^[6-9]\d{9}$/.test(form.whatsapp) ? form.whatsapp : '';
  const branches = form.branches.map((b, i) => ({ b, i })).filter(({ b }) => !isBlankBranch(b));
  const staff = form.staff.filter((row) => !isBlankStaffRow(row));
  const address = [form.shopNumber, form.street, form.landmark, form.place.area, pincode].map((s) => s.trim()).filter(Boolean).join(', ');
  return {
    firstHirePlan: form.firstHirePlan ?? 'starter',
    ...(!household && form.googlePinned && form.googlePin ? { businessLatitude: form.googlePin.latitude, businessLongitude: form.googlePin.longitude } : {}),
    name: form.boardName.trim(),
    ...(household
      ? { familyName: form.familyName.trim() || form.boardName.trim() }
      : form.legalSameAsShop && form.boardName.trim()
        ? { legalName: form.boardName.trim() }
        : form.legalName.trim()
          ? { legalName: form.legalName.trim() }
          : {}),
    contactPersonName: form.contactName.trim(),
    contactPersonRole: form.contactRole || 'other',
    phone: form.mobile,
    ...(proofs?.main ? { proofMethod: proofs.main } : { otpRequestId }),
    ...(whatsapp ? { contactWhatsAppPhone: whatsapp } : {}),
    ...(EMAIL.test(form.billingEmail.trim()) ? { billingEmail: form.billingEmail.trim() } : {}),
    heardFrom: form.heardFrom || 'other',
    businessType: form.businessType,
    ...(form.businessType === 'other' ? { businessTypeOther: (form.businessTypeOther ?? '').trim() } : {}),
    employeeCountBand: form.employees,
    ...(form.running ? { yearsInOperationBand: form.running } : {}),
    ...(form.hiring ? { hiringFrequency: form.hiring } : {}),
    ...(form.opensAt ? { openingTime: form.opensAt } : {}),
    ...(form.closesAt ? { closingTime: form.closesAt } : {}),
    ...(form.workingDays.length ? { workingDays: form.workingDays } : {}),
    shopNumber: form.shopNumber.trim(),
    street: form.street.trim(),
    landmark: form.landmark.trim(),
    locality: form.place.area,
    pincode,
    address,
    // Owner, 19 Dec 2026: no map pin and no fixed city. The server keeps the business without a guessed pin (a field
    // visit's GPS sets the real one), places its vacancies at the area's or PIN code's centre and works the city out
    // from the PIN code.
    ...(docs
      ? { noDocuments: !household }
      : {
          ...(GSTIN.test(form.gstin.trim().toUpperCase()) ? { gstNumber: form.gstin.trim().toUpperCase() } : {}),
          ...(form.fssai.trim() ? { fssaiNumber: form.fssai.trim() } : {}),
          ...(form.licenceNumber.trim() ? { [form.licenceKind]: form.licenceNumber.trim() } : {}),
          ...(PAN.test(form.pan.trim().toUpperCase()) ? { pan: form.pan.trim().toUpperCase() } : {}),
        }),
    ...(!household && (form.mapsLink ?? '').trim() ? { mapsLink: (form.mapsLink ?? '').trim() } : {}),
    ...(!household && form.runsFromHome ? { runsFromHome: true } : {}),
    ...(branches.length
      ? {
          branches: branches.map(({ b, i }) => ({
            name: b.name.trim(),
            shopNumber: b.shopNumber.trim() || undefined,
            street: b.street.trim() || undefined,
            landmark: b.landmark.trim() || undefined,
            locality: b.place.area || undefined,
            pincode: b.place.pincode || undefined,
            contactPersonName: b.contactName.trim(),
            contactPersonRole: b.contactRole,
            contactPersonPhone: b.mobile,
            ...(proofs?.branches[i] ? { proofMethod: proofs.branches[i] } : { otpRequestId: branchOtps[i] }),
          })),
        }
      : {}),
    ...(staff.length
      ? {
          staffNeededRows: staff.map((row) => ({
            trade: staffTrade(row),
            headcount: Number(row.headcount),
            salaryMinPaise: row.salaryMinPaise!,
            salaryMaxPaise: row.salaryMaxPaise ?? row.salaryMinPaise!,
            salaryPeriod: row.period,
            shift: row.shift,
            startDate: row.startDate,
            ...(row.extras?.length ? { extras: row.extras } : {}),
          })),
        }
      : {}),
  };
}
