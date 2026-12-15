import { BadRequestException } from '@nestjs/common';
import { decryptHrValue, encryptHrValue } from './hr-pii';

/**
 * The pre-joining details on the HR profile (owner decision 15 Dec 2026, plan A2). Everything here is optional.
 * Never collected: the Aadhaar number or copy, religion, caste, marital status as its own field, or health.
 * The personal values are encrypted like the PAN; the screens get "set or not" and open one value at a time
 * through the audited, limited "Show" button.
 */
export const GENDERS = ['male', 'female', 'other', 'prefer_not_to_say'] as const;
export const EDUCATION_LEVELS = ['below_10th', 'tenth', 'twelfth', 'diploma', 'graduate', 'post_graduate', 'other'] as const;
export const TAX_REGIMES = ['new', 'old'] as const;
export const RELATIONS = ['spouse', 'son', 'daughter', 'father', 'mother', 'brother', 'sister', 'other'] as const;
export const MAX_NOMINEES = 3;
export const MAX_ESI_FAMILY = 8;
export const MAX_PREVIOUS_JOBS = 6;

/** The new keys the profile edit accepts. */
export const EXTRA_PROFILE_KEYS = [
  'gender',
  'fatherSpouseName',
  'personalEmail',
  'permanentAddress',
  'permanentSameAsCurrent',
  'educationLevel',
  'educationYear',
  'previousJobs',
  'previousUan',
  'pfNominees',
  'gratuityNominees',
  'esiFamily',
  'taxRegime',
] as const;

/** The values opened one at a time with "Show" (each opening is an audit row and counts against the hourly limit). */
export const EXTRA_REVEAL_FIELDS = ['fatherSpouse', 'personalEmail', 'permanentAddress', 'pfNominees', 'gratuityNominees', 'esiFamily'] as const;

const AADHAAR_SHAPE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== 'string') throw new BadRequestException(`${label} must be text`);
  const t = value.trim();
  if (t.length < min || t.length > max) throw new BadRequestException(`${label} must be ${min} to ${max} characters`);
  if (AADHAAR_SHAPE.test(t)) throw new BadRequestException(`${label} looks like an Aadhaar number. Never type an Aadhaar number here`);
  return t;
}

function oneOf<T extends string>(value: unknown, list: readonly T[], label: string): T {
  if (typeof value !== 'string' || !(list as readonly string[]).includes(value)) throw new BadRequestException(`${label} must be one of ${list.join(', ')}`);
  return value as T;
}

function day(value: unknown, label: string, now: Date): string {
  if (typeof value !== 'string' || !DAY.test(value)) throw new BadRequestException(`${label} must be a date like 2026-12-31`);
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new BadRequestException(`${label} is not a real date`);
  if (d.getTime() > now.getTime()) throw new BadRequestException(`${label} cannot be in the future`);
  return value;
}

function asList(value: unknown, label: string, max: number): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new BadRequestException(`${label} must be a list`);
  if (value.length > max) throw new BadRequestException(`${label}: at most ${max}`);
  return value.map((row) => {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) throw new BadRequestException(`${label}: each line must have details`);
    return row as Record<string, unknown>;
  });
}

function onlyKeys(row: Record<string, unknown>, allowed: readonly string[], label: string) {
  const unknown = Object.keys(row).filter((k) => !allowed.includes(k));
  if (unknown.length) throw new BadRequestException(`${label}: cannot set ${unknown.join(', ')}`);
}

export interface Nominee {
  name: string;
  relation: string;
  dateOfBirth: string;
  sharePercent: number;
}
export interface FamilyMember {
  name: string;
  relation: string;
  dateOfBirth: string;
}
export interface PreviousJob {
  company: string;
  role: string;
  from: string;
  to: string;
  /** Rupees in paise. Only the CEO enters or sees it. */
  lastMonthlyPayPaise: number | null;
}

/** Up to 3 nominees whose shares add up to exactly 100. An empty list clears it. */
export function parseNominees(value: unknown, label: string, now: Date): Nominee[] {
  const rows = asList(value, label, MAX_NOMINEES).map((row, i): Nominee => {
    const at = `${label} ${i + 1}`;
    onlyKeys(row, ['name', 'relation', 'dateOfBirth', 'sharePercent'], at);
    const share = row.sharePercent;
    if (typeof share !== 'number' || !Number.isInteger(share) || share < 1 || share > 100) throw new BadRequestException(`${at}: share must be a whole number from 1 to 100`);
    return { name: text(row.name, `${at} name`, 2, 80), relation: oneOf(row.relation, RELATIONS, `${at} relation`), dateOfBirth: day(row.dateOfBirth, `${at} date of birth`, now), sharePercent: share };
  });
  if (rows.length && rows.reduce((sum, n) => sum + n.sharePercent, 0) !== 100) throw new BadRequestException(`${label}: the shares must add up to 100`);
  return rows;
}

export function parseFamily(value: unknown, label: string, now: Date): FamilyMember[] {
  return asList(value, label, MAX_ESI_FAMILY).map((row, i) => {
    const at = `${label} ${i + 1}`;
    onlyKeys(row, ['name', 'relation', 'dateOfBirth'], at);
    return { name: text(row.name, `${at} name`, 2, 80), relation: oneOf(row.relation, RELATIONS, `${at} relation`), dateOfBirth: day(row.dateOfBirth, `${at} date of birth`, now) };
  });
}

/**
 * The earlier jobs. The last monthly pay is the CEO's to enter: when HR saves the list, a pay already stored for the
 * same line (same place in the list and same company) is kept and HR cannot send one. `keepPayFrom` is the stored list.
 */
export function parsePreviousJobs(value: unknown, now: Date, canSetPay: boolean, keepPayFrom: PreviousJob[]): PreviousJob[] {
  return asList(value, 'Previous jobs', MAX_PREVIOUS_JOBS).map((row, i) => {
    const at = `Previous job ${i + 1}`;
    onlyKeys(row, ['company', 'role', 'from', 'to', 'lastMonthlyPayPaise'], at);
    const company = text(row.company, `${at} company`, 2, 100);
    const from = day(row.from, `${at} from`, now);
    const to = day(row.to, `${at} to`, now);
    if (to < from) throw new BadRequestException(`${at}: the end date is before the start date`);
    let pay: number | null = null;
    if (canSetPay) {
      const p = row.lastMonthlyPayPaise;
      if (p !== undefined && p !== null) {
        if (typeof p !== 'number' || !Number.isInteger(p) || p <= 0 || p > 100_000_000 || p % 100 !== 0) throw new BadRequestException(`${at}: last monthly pay must be whole rupees`);
        pay = p;
      }
    } else {
      if (row.lastMonthlyPayPaise !== undefined && row.lastMonthlyPayPaise !== null) throw new BadRequestException('Only the CEO can enter the last monthly pay of an earlier job');
      const kept = keepPayFrom[i];
      pay = kept && kept.company.toLowerCase() === company.toLowerCase() ? kept.lastMonthlyPayPaise : null;
    }
    return { company, role: text(row.role, `${at} role`, 2, 80), from, to, lastMonthlyPayPaise: pay };
  });
}

export function parseEmail(value: unknown): string {
  const t = text(value, 'Personal email', 5, 120).toLowerCase();
  if (!EMAIL.test(t)) throw new BadRequestException('Personal email must look like name@example.com');
  return t;
}

/** "a***@gmail.com": enough to recognise it, never enough to use it. */
export function maskEmail(email: string): string {
  const [name, domain] = email.split('@');
  return `${name.slice(0, 1)}***@${domain}`;
}

export function parseEducationYear(value: unknown, now: Date): number {
  const thisYear = now.getUTCFullYear();
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1970 || value > thisYear) throw new BadRequestException(`Year passed must be a year from 1970 to ${thisYear}`);
  return value;
}

export function sealJson(value: unknown): string | null {
  const list = value as unknown[];
  return list.length ? encryptHrValue(JSON.stringify(value)) : null;
}

export function openJson<T>(stored: string | null | undefined): T[] {
  if (!stored) return [];
  try {
    return JSON.parse(decryptHrValue(stored)) as T[];
  } catch {
    return [];
  }
}

/** The previous jobs for a viewer: the last monthly pay only for the CEO. */
export function previousJobsView(stored: string | null | undefined, viewerRole: string) {
  const jobs = openJson<PreviousJob>(stored);
  return jobs.map((j) => (viewerRole === 'ceo' ? j : { company: j.company, role: j.role, from: j.from, to: j.to }));
}
