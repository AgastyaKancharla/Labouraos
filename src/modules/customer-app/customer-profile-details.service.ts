import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { CustomerScopeService, ScopedProfile } from '../../common/customer-auth/customer-scope.service';
import { productLanguage } from '../../common/language/english-only';
import { PricingService } from '../pricing/pricing.service';
import { JobSeekerService } from '../job-seeker/job-seeker.service';
import { calculateAge, JOB_TYPES, SHIFT_PREFERENCES } from '../job-seeker/job-seeker.validator';
import { normalizeTradeName, TradeService } from '../trade/trade.service';
import { BUSINESS_TYPES, EMPLOYEE_COUNT_BANDS } from '../business/business.constants';
import { OTHER_BUSINESS_TYPE } from '../business/business-types';
import { isHouseholdBusiness } from '../business/business-paths';
import { ZONE_ADDRESS_FIELDS, zoneForBusiness } from '../trade/minimum-wage';
import { INDIVIDUAL_ROLES } from '../referral/referral.service';
import { CustomerDetailChangeService, IdentityField, matchesIdCheck } from './customer-detail-change.service';
import { normalisePreferredAreas } from '../job-seeker/preferred-areas';
import { wantedExtrasFrom } from '../vacancy/vacancy.constants';
import { jobNeedsWith, wantedExtrasOf } from '../job-seeker/job-needs';
import { shopAddressFrom } from '../business/shop-address';

/**
 * Why a field cannot be changed in the app (owner, 6 Dec 2026; 7 Dec 2026 for the job seeker and partner):
 * - paid: the ₹499 is paid, so his salary range and period and "available from" are fixed for his 30 days
 * - agreement_signed: the business agreement names it (or the business is past `lead`)
 * - owner_only: only the business owner changes the business's details
 * - id_verified / id_checking: no longer given (7 Dec 2026: name, date of birth and gender stay editable;
 *   a change that does not match the ID check waits for the Laboura team, see `pending`)
 */
export type DetailsLockReason = 'id_verified' | 'id_checking' | 'paid' | 'agreement_signed' | 'owner_only';
export type DetailsKind = 'job_seeker' | 'business' | 'referral';

export interface ProfileDetails {
  profileId: string;
  kind: DetailsKind;
  code: string;
  canEdit: boolean;
  values: Record<string, unknown>;
  locked: Record<string, DetailsLockReason>;
  /** 7 Dec 2026: changes waiting for the Laboura team (they did not match the ID check): field → when asked. */
  pending: Record<string, { requestedAt: Date }>;
  /** 7 Dec 2026: fields whose change is applied only if it matches the ID check (one passed or is waiting). */
  checkedAgainstId: string[];
}

type Body = Record<string, unknown>;
type Trade = { trade: string; yearsExperience: number };

export const JOB_SEEKER_DETAIL_FIELDS = [
  'name', 'dateOfBirth', 'gender', 'messageLanguage', 'locality', 'pincode', 'latitude', 'longitude', 'travelDistanceKm',
  'preferredLocalities', 'trades', 'availableFrom', 'minSalary', 'maxSalary', 'salaryPeriod', 'shiftPreference', 'jobType', 'spokenLanguages', 'wantedExtras',
] as const;
const JOB_SEEKER_IDENTITY_FIELDS: IdentityField[] = ['name', 'dateOfBirth', 'gender'];
const REFERRAL_IDENTITY_FIELDS: IdentityField[] = ['name'];
/**
 * Owner, 7 Dec 2026: still locked once the ₹499 is paid ("fixed for your 30 days"). His trades, travel
 * distance, shift, job type, area, pin code and map pin change after payment too (new offers use them).
 */
const JOB_SEEKER_PAID_LOCKED_FIELDS = ['minSalary', 'maxSalary', 'salaryPeriod', 'availableFrom'];

/** Never a GST, licence, PAN, FSSAI, Udyam or shop-establishment number (team only; AC-6), nor the Maps proof. */
export const BUSINESS_DETAIL_FIELDS = [
  'name', 'legalName', 'ownerName', 'contactPersonName', 'businessType', 'shopNumber', 'street', 'landmark', 'locality',
  'pincode', 'latitude', 'longitude', 'address', 'openingTime', 'closingTime', 'workingDays', 'employeeCountBand',
  'billingName', 'billingAddress', 'billingEmail',
] as const;
/** What the signed agreement and the business check rest on. */
const BUSINESS_AGREEMENT_FIELDS = [
  'name', 'legalName', 'ownerName', 'businessType', 'shopNumber', 'street', 'landmark', 'locality', 'pincode', 'latitude',
  'longitude', 'address',
];

export const REFERRAL_DETAIL_FIELDS = [
  'name', 'language', 'individualRole', 'partnerBusinessType', 'partnerBusinessName', 'locality', 'pincode', 'latitude', 'longitude',
] as const;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** No ID check passed or waiting, checked in the write itself (Codex #291: a check landing meanwhile wins). */
const NO_ID_CHECK = { none: { status: { in: ['verified', 'pending'] } } };

/** The row changed under us (a payment or an ID check landed between the read and the write). */
class LockedMeanwhile extends Error {}

/** What an update did: written now, or kept for the Laboura team. */
interface UpdateOutcome {
  applied: string[];
  pending: string[];
}
const YMD = /^\d{4}-\d{2}-\d{2}$/;

function invalid(field: string, message: string): CustomerApiError {
  return new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, message, { field });
}

function dateKey(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function text(field: string, value: unknown, { required, max }: { required: boolean; max: number }): string | null {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) {
    if (required) throw invalid(field, `${field} is required`);
    return null;
  }
  if (typeof value !== 'string') throw invalid(field, `${field} must be text`);
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (trimmed.length > max) throw invalid(field, `${field} is too long (${max} characters at most)`);
  return trimmed;
}

function personName(field: string, value: unknown): string {
  const name = text(field, value, { required: true, max: 120 }) as string;
  if (name.length < 2) throw invalid(field, 'Enter the full name');
  if (/\d/.test(name)) throw invalid(field, 'A name has no numbers');
  return name;
}

function pincode(field: string, value: unknown, required: boolean): string | null {
  const pin = text(field, value, { required, max: 6 });
  if (pin !== null && !/^\d{6}$/.test(pin)) throw invalid(field, 'The pin code has 6 digits');
  return pin;
}

function coordinate(field: string, value: unknown, limit: number, required: boolean): number | null {
  if (value === null || value === undefined) {
    if (required) throw invalid(field, `${field} is required`);
    return null;
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > limit) throw invalid(field, `${field} is out of range`);
  return value;
}

function ymd(field: string, value: unknown): string {
  if (typeof value !== 'string' || !YMD.test(value) || Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime())
    || new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) !== value) {
    throw invalid(field, `${field} must be a date (YYYY-MM-DD)`);
  }
  return value;
}

function oneOf(field: string, value: unknown, allowed: readonly string[], required: boolean): string | null {
  if (value === null || value === undefined || value === '') {
    if (required) throw invalid(field, `${field} is required`);
    return null;
  }
  if (typeof value !== 'string' || !allowed.includes(value)) throw invalid(field, `${field} is not one of the choices`);
  return value;
}

function time(field: string, value: unknown): string | null {
  const t = text(field, value, { required: false, max: 5 });
  if (t !== null && !HHMM.test(t)) throw invalid(field, `${field} must be a time of day, like 9:00 AM`);
  return t;
}

function textList(field: string, value: unknown, { min, max }: { min: number; max: number }): string[] {
  if (!Array.isArray(value)) throw invalid(field, `${field} must be a list`);
  const items = value.map((item) => (typeof item === 'string' ? item.trim() : ''));
  if (items.some((item) => !item || item.length > 40)) throw invalid(field, `${field} has an empty or too long item`);
  if (items.length < min || items.length > max) throw invalid(field, `${field} needs ${min} to ${max} items`);
  if (new Set(items.map((i) => i.toLocaleLowerCase('en-IN'))).size !== items.length) throw invalid(field, `${field} lists something twice`);
  return items;
}

function trades(value: unknown): Trade[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 3) throw invalid('trades', 'One to three trades are required');
  const rows = value.map((entry, index) => {
    const row = (entry ?? {}) as { trade?: unknown; yearsExperience?: unknown };
    const trade = typeof row.trade === 'string' ? normalizeTradeName(row.trade.trim().replace(/\s+/g, ' ')) : '';
    if (!trade || trade.length > 60) throw invalid('trades', `trades[${index}].trade is required`);
    const years = row.yearsExperience;
    if (typeof years !== 'number' || !Number.isSafeInteger(years) || years < 0 || years > 50) {
      throw invalid('trades', `trades[${index}].yearsExperience must be 0 to 50`);
    }
    return { trade, yearsExperience: years };
  });
  if (new Set(rows.map((r) => r.trade.toLocaleLowerCase('en-IN'))).size !== rows.length) throw invalid('trades', 'A trade cannot be listed more than once');
  return rows;
}

function paise(field: string, value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw invalid(field, `${field} must be a positive amount in paise`);
  return value;
}

/** A loose, never-throwing form of a value, to see whether a sent value is the saved one. */
function canon(value: unknown): string {
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) return 'null';
  if (typeof value === 'string') return JSON.stringify(value.trim().replace(/\s+/g, ' '));
  if (Array.isArray(value)) {
    return JSON.stringify(value.map((item) => {
      if (item && typeof item === 'object') {
        const row = item as { trade?: unknown; yearsExperience?: unknown };
        return { trade: typeof row.trade === 'string' ? row.trade.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-IN') : row.trade, yearsExperience: row.yearsExperience };
      }
      return typeof item === 'string' ? item.trim() : item;
    }));
  }
  return JSON.stringify(value);
}

/**
 * "Edit my details" in the Laboura app (owner, 6 Dec 2026). A person sees and changes
 * their own profile's details; what was checked (the ID, the ₹499 terms, the signed
 * agreement) is locked and changed through the team ("Ask us to change", a callback).
 * Same validation as the registration forms. Audited with the field names only.
 */
@Injectable()
export class CustomerProfileDetailsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly clock: CustomerAuthClock,
    private readonly pricing: PricingService,
    private readonly audit: AuditService,
    private readonly detailChanges: CustomerDetailChangeService,
    @Optional() private readonly jobSeekers?: JobSeekerService,
    @Optional() private readonly tradeService?: TradeService,
  ) {}

  async details(accountId: string, profileId: string): Promise<ProfileDetails> {
    const profile = await this.scope.profile(accountId, profileId);
    return this.load(profile);
  }

  private async load(profile: ScopedProfile): Promise<ProfileDetails> {
    if (profile.jobSeekerId) return this.loadJobSeeker(profile, profile.jobSeekerId);
    if (profile.referralId) return this.loadReferral(profile, profile.referralId);
    if (profile.businessId) return this.loadBusiness(profile, profile.businessId);
    throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.PROFILE_NOT_FOUND, 'Profile not found');
  }

  private notFound(): CustomerApiError {
    return new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.PROFILE_NOT_FOUND, 'Profile not found');
  }

  /** An ID check passed or is waiting: name, date of birth and gender are checked against it. */
  private hasIdCheck(statuses: string[]): boolean {
    return statuses.includes('verified') || statuses.includes('pending');
  }

  private async loadJobSeeker(profile: ScopedProfile, id: string): Promise<ProfileDetails> {
    const row = await this.prisma.jobSeeker.findUnique({
      where: { id },
      select: {
        code: true, name: true, dateOfBirth: true, gender: true, messageLanguage: true, locality: true, pincode: true,
        latitude: true, longitude: true, travelDistanceKm: true, preferredLocalities: true, availableFrom: true, minSalary: true, maxSalary: true,
        salaryPeriod: true, shiftPreference: true, jobType: true, jobNeeds: true, paymentReceivedAt: true,
        trades: { select: { trade: true, yearsExperience: true, isPrimary: true, createdAt: true } },
        languages: { where: { speaks: true }, select: { language: true, createdAt: true } },
        identityVerifications: { select: { status: true } },
      },
    });
    if (!row) throw this.notFound();
    const locked: Record<string, DetailsLockReason> = {};
    if (row.paymentReceivedAt) for (const field of JOB_SEEKER_PAID_LOCKED_FIELDS) locked[field] = 'paid';
    const checked = this.hasIdCheck(row.identityVerifications.map((v) => v.status));
    const sortedTrades = [...row.trades].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.createdAt.getTime() - b.createdAt.getTime());
    return {
      profileId: profile.id,
      kind: 'job_seeker',
      code: row.code,
      canEdit: true,
      values: {
        name: row.name,
        dateOfBirth: dateKey(row.dateOfBirth),
        gender: row.gender,
        messageLanguage: row.messageLanguage,
        locality: row.locality,
        pincode: row.pincode,
        latitude: row.latitude,
        longitude: row.longitude,
        travelDistanceKm: row.travelDistanceKm,
        preferredLocalities: row.preferredLocalities,
        trades: sortedTrades.map((t) => ({ trade: t.trade, yearsExperience: t.yearsExperience })),
        availableFrom: dateKey(row.availableFrom),
        minSalary: row.minSalary,
        maxSalary: row.maxSalary,
        salaryPeriod: row.salaryPeriod,
        shiftPreference: row.shiftPreference,
        jobType: row.jobType,
        wantedExtras: wantedExtrasOf(row.jobNeeds ?? []),
        spokenLanguages: [...row.languages].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((l) => l.language),
      },
      locked,
      pending: await this.detailChanges.pendingFor('job_seeker', id),
      checkedAgainstId: checked ? [...JOB_SEEKER_IDENTITY_FIELDS] : [],
    };
  }

  private async loadReferral(profile: ScopedProfile, id: string): Promise<ProfileDetails> {
    const row = await this.prisma.referral.findUnique({
      where: { id },
      select: {
        code: true, name: true, type: true, language: true, individualRole: true, partnerBusinessType: true, partnerBusinessName: true,
        locality: true, pincode: true, latitude: true, longitude: true, identityVerifications: { select: { status: true } },
      },
    });
    if (!row) throw this.notFound();
    const locked: Record<string, DetailsLockReason> = {};
    const checked = this.hasIdCheck(row.identityVerifications.map((v) => v.status));
    return {
      profileId: profile.id,
      kind: 'referral',
      code: row.code,
      canEdit: true,
      values: {
        name: row.name,
        type: row.type,
        language: row.language,
        individualRole: row.individualRole,
        partnerBusinessType: row.partnerBusinessType,
        partnerBusinessName: row.partnerBusinessName,
        locality: row.locality,
        pincode: row.pincode,
        latitude: row.latitude,
        longitude: row.longitude,
      },
      locked,
      pending: await this.detailChanges.pendingFor('referral', id),
      checkedAgainstId: checked ? [...REFERRAL_IDENTITY_FIELDS] : [],
    };
  }

  private async loadBusiness(profile: ScopedProfile, id: string): Promise<ProfileDetails> {
    const [row, agreement] = await Promise.all([
      this.prisma.business.findUnique({
        where: { id },
        select: {
          code: true, name: true, legalName: true, ownerName: true, additionalContactName: true, businessType: true, shopNumber: true,
          street: true, landmark: true, locality: true, pincode: true, latitude: true, longitude: true, address: true,
          openingTime: true, closingTime: true, workingDays: true, employeeCountBand: true, billingName: true,
          billingAddress: true, billingEmail: true, verificationStatus: true,
        },
      }),
      this.prisma.businessAgreement.findFirst({ where: { businessId: id }, select: { id: true } }),
    ]);
    if (!row) throw this.notFound();
    const canEdit = profile.role === 'owner' && !profile.branchId;
    const locked: Record<string, DetailsLockReason> = {};
    if (!canEdit) {
      for (const field of BUSINESS_DETAIL_FIELDS) locked[field] = 'owner_only';
    } else if (agreement || (row.verificationStatus && row.verificationStatus !== 'lead')) {
      for (const field of BUSINESS_AGREEMENT_FIELDS) locked[field] = 'agreement_signed';
    }
    return {
      profileId: profile.id,
      kind: 'business',
      code: row.code,
      canEdit,
      values: {
        name: row.name,
        legalName: row.legalName,
        ownerName: row.ownerName,
        contactPersonName: row.additionalContactName,
        businessType: row.businessType,
        shopNumber: row.shopNumber,
        street: row.street,
        landmark: row.landmark,
        locality: row.locality,
        pincode: row.pincode,
        latitude: row.latitude,
        longitude: row.longitude,
        address: row.address,
        openingTime: row.openingTime,
        closingTime: row.closingTime,
        workingDays: row.workingDays,
        employeeCountBand: row.employeeCountBand,
        billingName: row.billingName,
        billingAddress: row.billingAddress,
        billingEmail: row.billingEmail,
      },
      locked,
      pending: {},
      checkedAgainstId: [],
    };
  }

  /**
   * The keys that really change: unknown key → 400; same as saved → skipped (the app may
   * send the whole form); a locked key with another value → 409 FIELD_LOCKED.
   */
  private changedKeys(current: ProfileDetails, body: Body, allowed: readonly string[]): string[] {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid('body', 'Send the details to change');
    const changed: string[] = [];
    for (const key of Object.keys(body)) {
      // A read-only value sent back unchanged (the whole form) is fine.
      if (key in current.values && canon(body[key]) === canon(current.values[key])) continue;
      if (!allowed.includes(key)) throw invalid(key, `${key} cannot be changed here`);
      const reason = current.locked[key];
      if (reason) {
        throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.FIELD_LOCKED, 'This detail cannot be changed in the app. Ask us to change it.', { field: key, reason });
      }
      changed.push(key);
    }
    return changed;
  }

  async update(accountId: string, profileId: string, body: Body): Promise<ProfileDetails> {
    const profile = await this.scope.profile(accountId, profileId);
    let current = await this.load(profile);
    const actorId = `customer:${accountId}`;
    const who = { accountId, profileId: profile.id };
    let outcome: UpdateOutcome = { applied: [], pending: [] };
    // A second try when an ID check or a payment landed between the read and the write: read again
    // and decide again (a name then goes through the ID-check comparison; a salary is then locked).
    for (let attempt = 0; ; attempt += 1) {
      try {
        if (current.kind === 'job_seeker') outcome = await this.updateJobSeeker(profile.jobSeekerId as string, current, body, actorId, who);
        else if (current.kind === 'referral') outcome = await this.updateReferral(profile.referralId as string, current, body, who);
        else outcome = { applied: await this.updateBusiness(profile.businessId as string, current, body), pending: [] };
        break;
      } catch (error) {
        if (!(error instanceof LockedMeanwhile)) throw error;
        const fresh = await this.load(profile);
        if (attempt === 0) {
          current = fresh;
          continue;
        }
        // Name the field that is locked now.
        const field = Object.keys(body ?? {}).find((key) => fresh.locked[key] && canon(body[key]) !== canon(fresh.values[key])) ?? Object.keys(body ?? {})[0];
        throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.FIELD_LOCKED, 'This detail cannot be changed in the app. Ask us to change it.', { field, reason: fresh.locked[field] ?? 'paid' });
      }
    }
    if (!outcome.applied.length && !outcome.pending.length) return current;
    if (outcome.applied.length) {
      await this.audit.log({
        actorId,
        action: 'customer.profile_updated',
        entityType: current.kind,
        entityCode: current.code,
        // Names only: personal data never goes into the audit log (§6).
        changedFields: outcome.applied,
        after: { fields: outcome.applied, via: 'laboura_app' },
        reason: 'Changed by the person in the Laboura app (Edit my details)',
      });
    }
    return this.load(profile);
  }

  /**
   * Owner, 7 Dec 2026: name, date of birth and gender after an ID check passed or is waiting. A value
   * that matches what the ID check recorded is applied; any other (or nothing to compare) waits for the
   * Laboura team. Before any ID check they are applied as before. Returns the keys kept for the team.
   */
  private async identityToTeam(
    kind: 'job_seeker' | 'referral',
    id: string,
    current: ProfileDetails,
    values: Record<string, unknown>,
    keys: string[],
  ): Promise<IdentityField[]> {
    const identity = keys.filter((key) => current.checkedAgainstId.includes(key)) as IdentityField[];
    if (!identity.length) return [];
    const recorded = await this.detailChanges.idCheckValues(kind, id);
    return identity.filter((field) => !matchesIdCheck(field, String(values[field]), recorded));
  }

  // ─── Job seeker ───────────────────────────────────────────────────────

  private async updateJobSeeker(
    id: string, current: ProfileDetails, body: Body, actorId: string, who: { accountId: string; profileId: string },
  ): Promise<UpdateOutcome> {
    const none: UpdateOutcome = { applied: [], pending: [] };
    const changed = this.changedKeys(current, body, JOB_SEEKER_DETAIL_FIELDS);
    if (!changed.length) return none;
    const has = (key: string) => changed.includes(key);
    const v: Record<string, unknown> = {};
    if (has('dateOfBirth')) {
      const dob = ymd('dateOfBirth', body.dateOfBirth);
      const policy = await this.pricing.current();
      if (calculateAge(new Date(`${dob}T00:00:00.000Z`), this.clock.now()) < policy.adultMinimumAge) {
        throw new CustomerApiError(HttpStatus.UNPROCESSABLE_ENTITY, CUSTOMER_ERROR_CODES.UNDER_18, `You must be ${policy.adultMinimumAge} or older to register`, { field: 'dateOfBirth' });
      }
      v.dateOfBirth = dob;
    }
    if (has('name')) v.name = personName('name', body.name);
    if (has('gender')) v.gender = text('gender', body.gender, { required: true, max: 30 });
    if (has('messageLanguage')) v.messageLanguage = productLanguage(body.messageLanguage);
    if (has('locality')) v.locality = text('locality', body.locality, { required: true, max: 120 });
    if (has('pincode')) v.pincode = pincode('pincode', body.pincode, true);
    if (has('latitude')) v.latitude = coordinate('latitude', body.latitude, 90, true);
    if (has('longitude')) v.longitude = coordinate('longitude', body.longitude, 180, true);
    if (has('travelDistanceKm')) {
      const km = body.travelDistanceKm;
      if (typeof km !== 'number' || !Number.isSafeInteger(km) || km <= 0 || km > 500) throw invalid('travelDistanceKm', 'travelDistanceKm must be 1 to 500');
      v.travelDistanceKm = km;
    }
    // Owner, 21 Dec 2026: up to 3 preferred work areas, editable after paying like the area and PIN code.
    if (has('preferredLocalities')) v.preferredLocalities = await normalisePreferredAreas(this.prisma, body.preferredLocalities);
    if (has('trades')) v.trades = trades(body.trades);
    if (has('availableFrom')) v.availableFrom = ymd('availableFrom', body.availableFrom);
    const minSalary = has('minSalary') ? paise('minSalary', body.minSalary) : (current.values.minSalary as number);
    const maxSalary = has('maxSalary') ? paise('maxSalary', body.maxSalary) : (current.values.maxSalary as number);
    if ((has('minSalary') || has('maxSalary')) && minSalary > maxSalary) throw invalid('maxSalary', 'The highest salary cannot be below the lowest');
    if (has('salaryPeriod')) v.salaryPeriod = oneOf('salaryPeriod', body.salaryPeriod, ['monthly', 'daily'], true);
    if (has('shiftPreference')) v.shiftPreference = oneOf('shiftPreference', body.shiftPreference, SHIFT_PREFERENCES, true);
    if (has('jobType')) v.jobType = oneOf('jobType', body.jobType, JOB_TYPES, true);
    if (has('wantedExtras')) {
      const wants = wantedExtrasFrom(body.wantedExtras);
      if (!wants) throw invalid('wantedExtras', 'wantedExtras has something that is not one of the choices');
      v.wantedExtras = wants;
    }
    if (has('spokenLanguages')) v.spokenLanguages = textList('spokenLanguages', body.spokenLanguages, { min: 1, max: 10 });
    // English only (rev 193): the language is stored as English, so asking for another is no change.
    const wanted = changed.filter((key) => key !== 'messageLanguage' || v.messageLanguage !== current.values.messageLanguage);
    if (!wanted.length) return none;
    // 7 Dec 2026: a name, date of birth or gender that does not match the ID check waits for the team.
    const toTeam = await this.identityToTeam('job_seeker', id, current, v, wanted);
    const real = wanted.filter((key) => !toTeam.includes(key as IdentityField));
    const pick = <T>(key: string, fallback: T): T => (real.includes(key) ? (v[key] as T) : fallback);
    const cur = current.values;

    if (real.length) await this.prisma.$transaction(async (tx) => {
      // Locked against a payment landing meanwhile: the salary range and period and "available from" change only while unpaid.
      const paidLockedChange = real.some((key) => JOB_SEEKER_PAID_LOCKED_FIELDS.includes(key));
      // Before any ID check the identity fields are written only while there is still none (Codex #291: a
      // check landing meanwhile wins, and the update is decided again); after one, only matching values get here.
      const identityChange = real.some((key) => (JOB_SEEKER_IDENTITY_FIELDS as string[]).includes(key));
      const uncheckedIdentity = identityChange && !current.checkedAgainstId.length;
      // The office's form also asks for a weekly day off, which the app does not show: it stays.
      const needsBefore = real.includes('wantedExtras') ? (await tx.jobSeeker.findUnique({ where: { id }, select: { jobNeeds: true } }))?.jobNeeds ?? [] : [];
      const updated = await tx.jobSeeker.updateMany({
        where: {
          id,
          ...(paidLockedChange ? { paymentReceivedAt: null } : {}),
          ...(uncheckedIdentity ? { identityVerifications: NO_ID_CHECK } : {}),
        },
        data: {
          name: pick('name', cur.name as string),
          dateOfBirth: real.includes('dateOfBirth') ? new Date(`${v.dateOfBirth as string}T00:00:00.000Z`) : undefined,
          gender: pick('gender', cur.gender as string | null),
          locality: pick('locality', cur.locality as string | null),
          pincode: pick('pincode', cur.pincode as string | null),
          latitude: pick('latitude', cur.latitude as number | null),
          longitude: pick('longitude', cur.longitude as number | null),
          travelDistanceKm: pick('travelDistanceKm', cur.travelDistanceKm as number | null),
          preferredLocalities: real.includes('preferredLocalities') ? (v.preferredLocalities as string[]) : undefined,
          availableFrom: real.includes('availableFrom') ? new Date(`${v.availableFrom as string}T00:00:00.000Z`) : undefined,
          minSalary,
          maxSalary,
          salaryPeriod: pick('salaryPeriod', cur.salaryPeriod as string | null),
          shiftPreference: pick('shiftPreference', cur.shiftPreference as string | null),
          jobType: pick('jobType', cur.jobType as string | null),
          jobNeeds: real.includes('wantedExtras') ? jobNeedsWith(v.wantedExtras as string[], needsBefore) : undefined,
          needsAccommodation: real.includes('wantedExtras') ? (v.wantedExtras as string[]).includes('accommodation') : undefined,
        },
      });
      if (updated.count !== 1) throw new LockedMeanwhile();
      // A value written now replaces one that was waiting for the team.
      if (identityChange) await this.detailChanges.closeFor(tx, 'job_seeker', id, real.filter((key) => (JOB_SEEKER_IDENTITY_FIELDS as string[]).includes(key)));
      if (real.includes('trades')) {
        const rows = v.trades as Trade[];
        await tx.jobSeekerTrade.deleteMany({ where: { jobSeekerId: id } });
        for (const [index, row] of rows.entries()) {
          await tx.jobSeekerTrade.create({ data: { jobSeekerId: id, trade: row.trade, yearsExperience: row.yearsExperience, isPrimary: index === 0 } });
          if (this.tradeService) await this.tradeService.recordSuggestion(tx, row.trade, null, 'job_seeker', id);
        }
      }
      if (real.includes('spokenLanguages')) {
        const languages = v.spokenLanguages as string[];
        await tx.jobSeekerLanguage.deleteMany({ where: { jobSeekerId: id } });
        for (const language of languages) {
          await tx.jobSeekerLanguage.create({ data: { jobSeekerId: id, language, speaks: true, reads: false, writes: false } });
        }
      }
    });
    // The guarantee floor follows the salary and trade while he has not paid (frozen once paid).
    if (this.jobSeekers && real.some((key) => ['minSalary', 'salaryPeriod', 'trades'].includes(key))) {
      await this.jobSeekers.recalculateGuaranteeFloor(id, actorId);
    }
    const pending = await this.detailChanges.request(
      { type: 'job_seeker', id, code: current.code },
      who,
      toTeam.map((field) => ({ field, value: String(v[field]) })),
    );
    return { applied: real, pending };
  }

  // ─── Referral partner ─────────────────────────────────────────────────

  private async updateReferral(id: string, current: ProfileDetails, body: Body, who: { accountId: string; profileId: string }): Promise<UpdateOutcome> {
    const none: UpdateOutcome = { applied: [], pending: [] };
    const changed = this.changedKeys(current, body, REFERRAL_DETAIL_FIELDS);
    if (!changed.length) return none;
    const has = (key: string) => changed.includes(key);
    const type = current.values.type as string;
    const cur = current.values;
    const v: Record<string, unknown> = {};
    if (has('name')) v.name = personName('name', body.name);
    if (has('language')) v.language = productLanguage(body.language);
    if (has('individualRole')) {
      if (type !== 'individual') throw invalid('individualRole', 'Only an individual partner has a role');
      v.individualRole = oneOf('individualRole', body.individualRole, INDIVIDUAL_ROLES, true);
    }
    if (has('partnerBusinessType')) {
      if (type !== 'business') throw invalid('partnerBusinessType', 'Only a business partner has a business type');
      v.partnerBusinessType = text('partnerBusinessType', body.partnerBusinessType, { required: true, max: 80 });
    }
    if (has('partnerBusinessName')) {
      if (type !== 'business') throw invalid('partnerBusinessName', 'Only a business partner has a business name');
      v.partnerBusinessName = text('partnerBusinessName', body.partnerBusinessName, { required: true, max: 120 });
    }
    if (has('locality')) v.locality = text('locality', body.locality, { required: false, max: 120 });
    if (has('pincode')) v.pincode = pincode('pincode', body.pincode, false);
    if (has('latitude')) v.latitude = coordinate('latitude', body.latitude, 90, false);
    if (has('longitude')) v.longitude = coordinate('longitude', body.longitude, 180, false);
    const wanted = changed.filter((key) => key !== 'language' || v.language !== cur.language);
    if (!wanted.length) return none;
    // 7 Dec 2026: a name that does not match the ID check waits for the team.
    const toTeam = await this.identityToTeam('referral', id, current, v, wanted);
    const real = wanted.filter((key) => !toTeam.includes(key as IdentityField));
    const pick = <T>(key: string, fallback: T): T => (real.includes(key) ? (v[key] as T) : fallback);
    if (real.length) await this.writeReferral(id, current, real, pick);
    const pending = await this.detailChanges.request(
      { type: 'referral', id, code: current.code },
      who,
      toTeam.map((field) => ({ field, value: String(v[field]) })),
    );
    return { applied: real, pending };
  }

  private async writeReferral(id: string, current: ProfileDetails, real: string[], pick: <T>(key: string, fallback: T) => T): Promise<void> {
    const cur = current.values;
    // Before any ID check the name is written only while there is still none (a check landing meanwhile wins).
    const uncheckedName = real.includes('name') && !current.checkedAgainstId.length;
    const updated = await this.prisma.referral.updateMany({
      where: uncheckedName ? { id, identityVerifications: NO_ID_CHECK } : { id },
      data: {
        name: pick('name', cur.name as string),
        language: pick('language', cur.language as string | null),
        individualRole: pick('individualRole', cur.individualRole as string | null),
        partnerBusinessType: pick('partnerBusinessType', cur.partnerBusinessType as string | null),
        partnerBusinessName: pick('partnerBusinessName', cur.partnerBusinessName as string | null),
        locality: pick('locality', cur.locality as string | null),
        pincode: pick('pincode', cur.pincode as string | null),
        latitude: pick('latitude', cur.latitude as number | null),
        longitude: pick('longitude', cur.longitude as number | null),
      },
    });
    if (updated.count !== 1) throw new LockedMeanwhile();
    if (real.includes('name')) await this.detailChanges.closeFor(this.prisma, 'referral', id, ['name']);
  }

  // ─── Business (owner only) ────────────────────────────────────────────

  private async updateBusiness(id: string, current: ProfileDetails, body: Body): Promise<string[]> {
    const changed = this.changedKeys(current, body, BUSINESS_DETAIL_FIELDS);
    if (!changed.length) return [];
    if (!current.canEdit) {
      throw new CustomerApiError(HttpStatus.FORBIDDEN, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'Only the business owner can change these details');
    }
    const has = (key: string) => changed.includes(key);
    const cur = current.values;
    const v: Record<string, unknown> = {};
    if (has('name')) v.name = text('name', body.name, { required: true, max: 120 });
    if (has('legalName')) v.legalName = text('legalName', body.legalName, { required: false, max: 160 });
    if (has('ownerName')) v.ownerName = body.ownerName === null || body.ownerName === '' ? null : personName('ownerName', body.ownerName);
    if (has('contactPersonName')) v.contactPersonName = personName('contactPersonName', body.contactPersonName);
    if (has('businessType')) {
      const businessType = oneOf('businessType', body.businessType, BUSINESS_TYPES, true) as string;
      // Households keep the verification visit and cannot register in the app (C24).
      if (isHouseholdBusiness(businessType)) throw invalid('businessType', 'This business type cannot be chosen in the app');
      v.businessType = businessType;
    }
    for (const field of ['shopNumber', 'street', 'landmark'] as const) {
      if (has(field)) v[field] = text(field, body[field], { required: false, max: 120 });
    }
    if (has('locality')) v.locality = text('locality', body.locality, { required: false, max: 120 });
    if (has('address')) v.address = text('address', body.address, { required: false, max: 300 });
    if (has('pincode')) v.pincode = pincode('pincode', body.pincode, false);
    if (has('latitude')) v.latitude = coordinate('latitude', body.latitude, 90, false);
    if (has('longitude')) v.longitude = coordinate('longitude', body.longitude, 180, false);
    if (has('openingTime')) v.openingTime = time('openingTime', body.openingTime);
    if (has('closingTime')) v.closingTime = time('closingTime', body.closingTime);
    if (has('workingDays')) v.workingDays = body.workingDays === null ? [] : textList('workingDays', body.workingDays, { min: 0, max: 7 });
    if (has('employeeCountBand')) v.employeeCountBand = oneOf('employeeCountBand', body.employeeCountBand, EMPLOYEE_COUNT_BANDS, false);
    if (has('billingName')) v.billingName = text('billingName', body.billingName, { required: false, max: 160 });
    if (has('billingAddress')) v.billingAddress = text('billingAddress', body.billingAddress, { required: false, max: 300 });
    if (has('billingEmail')) {
      const email = text('billingEmail', body.billingEmail, { required: false, max: 160 });
      if (email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw invalid('billingEmail', 'Enter a valid email');
      v.billingEmail = email;
    }
    const pick = <T>(key: string, fallback: T): T => (changed.includes(key) ? (v[key] as T) : fallback);

    const row = await this.prisma.business.findUniqueOrThrow({
      where: { id },
      select: { city: true, minimumWageZone: true, minimumWageZoneSource: true, businessTypeOther: true },
    });
    // Rev 193: a zone worked out from the address follows an address edit; a zone office staff set is kept.
    let minimumWageZone = row.minimumWageZone;
    if (row.minimumWageZoneSource !== 'staff' && changed.some((field) => ZONE_ADDRESS_FIELDS.includes(field))) {
      minimumWageZone = zoneForBusiness({
        pincode: pick('pincode', cur.pincode as string | null),
        city: row.city,
        address: pick('address', cur.address as string | null),
        street: pick('street', cur.street as string | null),
        locality: pick('locality', cur.locality as string | null),
        landmark: pick('landmark', cur.landmark as string | null),
      }).zone;
    }
    // The one-line address made from the parts follows them; one that somebody wrote by hand stays.
    const oldParts = { shopNumber: cur.shopNumber as string | null, street: cur.street as string | null, landmark: cur.landmark as string | null, locality: cur.locality as string | null, pincode: cur.pincode as string | null };
    const madeFromParts = !cur.address || cur.address === shopAddressFrom(oldParts);
    const lineAddress = has('address') || !madeFromParts ? pick('address', cur.address as string | null) : shopAddressFrom({
      shopNumber: pick('shopNumber', oldParts.shopNumber),
      street: pick('street', oldParts.street),
      landmark: pick('landmark', oldParts.landmark),
      locality: pick('locality', oldParts.locality),
      pincode: pick('pincode', oldParts.pincode),
    });
    const businessType = pick('businessType', cur.businessType as string | null);
    await this.prisma.business.update({
      where: { id },
      data: {
        name: pick('name', cur.name as string),
        legalName: pick('legalName', cur.legalName as string | null),
        ownerName: pick('ownerName', cur.ownerName as string | null),
        additionalContactName: pick('contactPersonName', cur.contactPersonName as string | null),
        businessType,
        businessTypeOther: businessType === OTHER_BUSINESS_TYPE ? row.businessTypeOther : null,
        shopNumber: pick('shopNumber', cur.shopNumber as string | null),
        street: pick('street', cur.street as string | null),
        landmark: pick('landmark', cur.landmark as string | null),
        locality: pick('locality', cur.locality as string | null),
        pincode: pick('pincode', cur.pincode as string | null),
        latitude: pick('latitude', cur.latitude as number | null),
        longitude: pick('longitude', cur.longitude as number | null),
        address: lineAddress,
        openingTime: pick('openingTime', cur.openingTime as string | null),
        closingTime: pick('closingTime', cur.closingTime as string | null),
        workingDays: pick('workingDays', cur.workingDays as string[]),
        employeeCountBand: pick('employeeCountBand', cur.employeeCountBand as string | null),
        billingName: pick('billingName', cur.billingName as string | null),
        billingAddress: pick('billingAddress', cur.billingAddress as string | null),
        billingEmail: pick('billingEmail', cur.billingEmail as string | null),
        minimumWageZone,
      },
    });
    return changed;
  }
}
