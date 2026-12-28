import { BadRequestException, Injectable } from '@nestjs/common';
import { cleanPreferredAreaKm } from '../vacancy/travel-distance';
import { Prisma } from '@prisma/client';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { areaNameKey } from '../area/area.service';
import { normalisePreferredAreas } from '../job-seeker/preferred-areas';
import { JobSeekerService } from '../job-seeker/job-seeker.service';
import { assertNoRawAadhaar, calculateAge, JOB_TYPES, SHIFT_PREFERENCES } from '../job-seeker/job-seeker.validator';
import { PricingService } from '../pricing/pricing.service';
import { normalizeTradeName, TradeService } from '../trade/trade.service';
import type { JobSeekerDetailsPatch } from './profile.types';

const FIELDS: ReadonlySet<string> = new Set<keyof JobSeekerDetailsPatch>([
  'name', 'dateOfBirth', 'gender', 'languages', 'trades', 'minSalary', 'maxSalary', 'salaryPeriod', 'shiftPreference', 'jobType',
  'locality', 'pincode', 'latitude', 'longitude', 'travelDistanceKm', 'preferredLocalities', 'preferredAreaKm', 'anywhereInCity', 'availableFrom', 'lastEmployer',
  'lastRole', 'lastSalaryPaise', 'currentlyWorking', 'educationLevel', 'keySkills', 'preferredCallWindowStart',
  'preferredCallWindowEnd', 'note',
]);

type Current = {
  id: string; code: string; city: string; name: string; dateOfBirth: Date | null; gender: string | null; minSalary: number; maxSalary: number;
  salaryPeriod: string | null; shiftPreference: string | null; jobType: string | null; locality: string | null; pincode: string | null;
  latitude: number | null; longitude: number | null; travelDistanceKm: number | null; preferredLocalities: string[]; preferredAreaKm: unknown; anywhereInCity: boolean; availableFrom: Date | null;
  lastEmployer: string | null; lastRole: string | null; lastSalaryPaise: number | null; currentlyWorking: boolean | null;
  educationLevel: string | null; keySkills: string[]; preferredCallWindowStart: string; preferredCallWindowEnd: string;
  trades: Array<{ trade: string; typedAs: string | null; yearsExperience: number }>;
  languages: Array<{ language: string; speaks: boolean; reads: boolean; writes: boolean }>;
};

const bad = (message: string): never => {
  throw new BadRequestException(message);
};

function text(field: string, value: unknown, max: number): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return bad(`${field} must be text`);
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (trimmed.length > max) return bad(`${field} is too long (${max} characters at most)`);
  return trimmed || null;
}
const required = (field: string, value: unknown, max: number): string => text(field, value, max) ?? bad(`${field} is required`);
function whole(field: string, value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) return bad(`${field} must be a whole number from ${min} to ${max}`);
  return value;
}
const paise = (field: string, value: unknown) => whole(field, value, 1, 2_000_000_000);
function choice(field: string, value: unknown, allowed: readonly string[]): string {
  if (typeof value !== 'string' || !allowed.includes(value)) return bad(`${field} is one of ${allowed.join(', ')}`);
  return value;
}
function date(field: string, value: unknown): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return bad(`${field} must be a date (YYYY-MM-DD)`);
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return bad(`${field} is not a real date`);
  return d;
}
const clockTime = (field: string, value: unknown): string =>
  typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : bad(`${field} must be a time of day`);
function textList(field: string, value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return bad(`${field} must be a list`);
  const items = value.map((item) => (typeof item === 'string' ? item.trim().replace(/\s+/g, ' ') : ''));
  if (items.some((item) => !item || item.length > 40)) return bad(`${field} has an empty or too long item`);
  if (items.length > max) return bad(`${field} takes at most ${max}`);
  if (new Set(items.map((i) => i.toLowerCase())).size !== items.length) return bad(`${field} lists something twice`);
  return items;
}
const day = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Owner, 28 Dec 2026: "agents can edit his current details… just change them and save". One save writes the details, the
 * trades and the languages in one transaction and one audit row (`job_seeker.details_changed`), which the timeline shows.
 * No approval, and a paid record does not lock anything here (the guarantee floor stays frozen once paid). The mobile
 * number is not changed here: it keeps its own OTP route. The caller has already checked who may open this person.
 */
@Injectable()
export class JobSeekerDetailsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
    private readonly trades: TradeService,
    private readonly jobSeekers: JobSeekerService,
  ) {}

  async save(actor: JwtPayload, record: { id: string }, body: unknown): Promise<void> {
    if (!body || typeof body !== 'object' || Array.isArray(body)) bad('The request body must be an object of fields to change');
    const input = body as Record<string, unknown>;
    assertNoRawAadhaar(input);
    const refused = Object.keys(input).filter((key) => !FIELDS.has(key));
    if (refused.length) bad(`These fields cannot be changed here: ${refused.sort().join(', ')}`);
    const has = (key: keyof JobSeekerDetailsPatch) => input[key] !== undefined;
    const current: Current = await this.prisma.jobSeeker.findUniqueOrThrow({
      where: { id: record.id },
      include: {
        trades: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
        languages: { orderBy: { createdAt: 'asc' } },
      },
    });

    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const changes: Prisma.JobSeekerUpdateInput = {};
    /** Keeps a value only when it differs from the saved one. */
    const set = (key: keyof Prisma.JobSeekerUpdateInput & keyof Current, value: unknown) => {
      const old = current[key];
      const shown = (v: unknown) => (v instanceof Date ? day(v) : v ?? null);
      if (JSON.stringify(shown(old)) === JSON.stringify(shown(value))) return;
      before[key] = shown(old);
      after[key] = shown(value);
      Object.assign(changes, { [key]: value });
    };

    if (has('name')) {
      const name = required('name', input.name, 120);
      if (name.length < 2 || /\d/.test(name)) bad('Enter the full name (no numbers)');
      set('name', name);
    }
    if (has('dateOfBirth')) {
      const dob = date('dateOfBirth', input.dateOfBirth);
      const policy = await this.pricing.current();
      if (calculateAge(dob, new Date()) < policy.adultMinimumAge) bad(`A job seeker must be ${policy.adultMinimumAge} or older`);
      set('dateOfBirth', dob);
    }
    if (has('gender')) set('gender', required('gender', input.gender, 30));
    const min = has('minSalary') ? paise('minSalary', input.minSalary) : current.minSalary;
    const max = has('maxSalary') ? paise('maxSalary', input.maxSalary) : current.maxSalary;
    if ((has('minSalary') || has('maxSalary')) && min > max) bad('The highest salary cannot be below the lowest');
    if (has('minSalary')) set('minSalary', min);
    if (has('maxSalary')) set('maxSalary', max);
    if (has('salaryPeriod')) set('salaryPeriod', choice('salaryPeriod', input.salaryPeriod, ['monthly', 'daily']));
    if (has('shiftPreference')) set('shiftPreference', choice('shiftPreference', input.shiftPreference, SHIFT_PREFERENCES));
    if (has('jobType')) set('jobType', choice('jobType', input.jobType, JOB_TYPES));
    if (has('locality')) set('locality', required('locality', input.locality, 120));
    if (has('pincode')) {
      const pin = required('pincode', input.pincode, 6);
      if (!/^\d{6}$/.test(pin)) bad('The pin code has 6 digits');
      set('pincode', pin);
    }
    if (has('travelDistanceKm')) set('travelDistanceKm', whole('travelDistanceKm', input.travelDistanceKm, 1, 500));
    if (has('latitude') !== has('longitude')) bad('latitude and longitude go together');
    if (has('latitude')) {
      const coordinate = (field: string, value: unknown, limit: number): number =>
        typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit ? value : bad(`${field} is out of range`);
      set('latitude', coordinate('latitude', input.latitude, 90));
      set('longitude', coordinate('longitude', input.longitude, 180));
    } else if ('locality' in after && areaNameKey(String(after.locality)) !== areaNameKey(current.locality ?? '')) {
      // A new home area with no map pin: the old pin would measure distances from the old home. The area's centre, else none.
      const area = await this.prisma.area.findUnique({ where: { nameKey: areaNameKey(String(after.locality)) }, select: { latitude: true, longitude: true } });
      const centre = area && area.latitude !== null && area.longitude !== null ? area : null;
      set('latitude', centre?.latitude ?? null);
      set('longitude', centre?.longitude ?? null);
    }
    if (has('preferredLocalities')) set('preferredLocalities', await normalisePreferredAreas(this.prisma, input.preferredLocalities));
    if (has('anywhereInCity')) {
      const value = input.anywhereInCity;
      set('anywhereInCity', typeof value === 'boolean' ? value : bad('anywhereInCity is yes or no'));
    }
    if (has('preferredAreaKm')) {
      const places = (after.preferredLocalities as string[] | undefined) ?? current.preferredLocalities;
      set('preferredAreaKm', cleanPreferredAreaKm(input.preferredAreaKm, places));
    }
    if (has('availableFrom')) set('availableFrom', input.availableFrom === null || input.availableFrom === '' ? null : date('availableFrom', input.availableFrom));
    if (has('lastEmployer')) set('lastEmployer', text('lastEmployer', input.lastEmployer, 120));
    if (has('lastRole')) set('lastRole', text('lastRole', input.lastRole, 80));
    if (has('lastSalaryPaise')) set('lastSalaryPaise', input.lastSalaryPaise === null ? null : paise('lastSalaryPaise', input.lastSalaryPaise));
    if (has('currentlyWorking')) {
      const value = input.currentlyWorking;
      set('currentlyWorking', value === null || typeof value === 'boolean' ? value : bad('currentlyWorking is yes or no'));
    }
    if (has('educationLevel')) set('educationLevel', text('educationLevel', input.educationLevel, 60));
    if (has('keySkills')) set('keySkills', textList('keySkills', input.keySkills, 20));
    if (has('preferredCallWindowStart')) set('preferredCallWindowStart', clockTime('preferredCallWindowStart', input.preferredCallWindowStart));
    if (has('preferredCallWindowEnd')) set('preferredCallWindowEnd', clockTime('preferredCallWindowEnd', input.preferredCallWindowEnd));

    const trades = has('trades') ? this.tradeRows(input.trades) : null;
    const tradeWords = (rows: Array<{ trade: string; yearsExperience: number }>) => rows.map((t) => `${t.trade} (${t.yearsExperience} y)`);
    const tradesChanged = trades !== null && JSON.stringify(tradeWords(trades)) !== JSON.stringify(tradeWords(current.trades));
    if (tradesChanged) {
      before.trades = tradeWords(current.trades);
      after.trades = tradeWords(trades);
    }
    const languages = has('languages') ? textList('languages', input.languages, 10) : null;
    const spoken = current.languages.filter((l) => l.speaks).map((l) => l.language);
    const languagesChanged = languages !== null && JSON.stringify([...languages].sort()) !== JSON.stringify([...spoken].sort());
    if (languagesChanged) {
      before.languages = spoken;
      after.languages = languages;
    }
    const note = text('note', input.note, 300);
    const changedFields = Object.keys(after);
    if (!changedFields.length) return;

    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(changes).length) {
        // Every field is named in place; one left undefined is not written.
        await tx.jobSeeker.update({
          where: { id: current.id },
          data: {
            name: changes.name,
            dateOfBirth: changes.dateOfBirth,
            gender: changes.gender,
            minSalary: changes.minSalary,
            maxSalary: changes.maxSalary,
            salaryPeriod: changes.salaryPeriod,
            shiftPreference: changes.shiftPreference,
            jobType: changes.jobType,
            locality: changes.locality,
            pincode: changes.pincode,
            travelDistanceKm: changes.travelDistanceKm,
            latitude: changes.latitude,
            longitude: changes.longitude,
            preferredLocalities: changes.preferredLocalities,
            preferredAreaKm: changes.preferredAreaKm,
            anywhereInCity: changes.anywhereInCity,
            availableFrom: changes.availableFrom,
            lastEmployer: changes.lastEmployer,
            lastRole: changes.lastRole,
            lastSalaryPaise: changes.lastSalaryPaise,
            currentlyWorking: changes.currentlyWorking,
            educationLevel: changes.educationLevel,
            keySkills: changes.keySkills,
            preferredCallWindowStart: changes.preferredCallWindowStart,
            preferredCallWindowEnd: changes.preferredCallWindowEnd,
          },
        });
      }
      if (tradesChanged) {
        await tx.jobSeekerTrade.deleteMany({ where: { jobSeekerId: current.id } });
        for (const [index, row] of trades.entries()) {
          const typedAs = current.trades.find((t) => t.trade.toLowerCase() === row.trade.toLowerCase())?.typedAs ?? null;
          await tx.jobSeekerTrade.create({ data: { jobSeekerId: current.id, trade: row.trade, typedAs, yearsExperience: row.yearsExperience, isPrimary: index === 0 } });
          await this.trades.recordSuggestion(tx, row.trade, actor.sub, 'job_seeker', current.id);
        }
      }
      if (languagesChanged) {
        await tx.jobSeekerLanguage.deleteMany({ where: { jobSeekerId: current.id } });
        for (const language of languages) {
          const old = current.languages.find((l) => l.language.toLowerCase() === language.toLowerCase());
          await tx.jobSeekerLanguage.create({ data: { jobSeekerId: current.id, language, speaks: true, reads: old?.reads ?? false, writes: old?.writes ?? false } });
        }
      }
    });

    // Follows the salary and main trade while unpaid; frozen once paid (the service checks).
    if (tradesChanged || 'minSalary' in after || 'salaryPeriod' in after) await this.jobSeekers.recalculateGuaranteeFloor(current.id, actor.sub);

    await this.audit.log({
      actorId: actor.sub,
      action: 'job_seeker.details_changed',
      entityType: 'job_seeker',
      entityCode: current.code,
      before,
      after,
      changedFields,
      reason: note ?? undefined,
      city: current.city,
    });
  }

  private tradeRows(value: unknown): Array<{ trade: string; yearsExperience: number }> {
    if (!Array.isArray(value) || value.length < 1 || value.length > 3) return bad('Give one to three trades');
    const rows = value.map((entry) => {
      const row = (entry ?? {}) as { trade?: unknown; yearsExperience?: unknown };
      const trade = normalizeTradeName(required('trade', row.trade, 60));
      if (!trade) return bad('trade is required');
      return { trade, yearsExperience: whole('yearsExperience', row.yearsExperience ?? 0, 0, 50) };
    });
    if (new Set(rows.map((r) => r.trade.toLowerCase())).size !== rows.length) return bad('A trade cannot be listed more than once');
    return rows;
  }
}
