import { BadRequestException } from '@nestjs/common';
import type { ExtraNumberSubjectType } from '../../common/phone/extra-contact-numbers';

/**
 * Extra numbers (owner, 21 Dec 2026: "some businesses are calling us and they are giving other people's number also,
 * so I want extra numbers to add"; job seekers too, "Both"; "Up to 3").
 */
export const MAX_EXTRA_NUMBERS = 3;

/** Who the number belongs to: short fixed lists (business and job seeker). */
export const EXTRA_NUMBER_RELATIONS: Record<ExtraNumberSubjectType, readonly string[]> = {
  business: ['manager', 'partner', 'staff', 'other'],
  job_seeker: ['family', 'friend', 'other'],
};

export const EXTRA_NUMBER_NAME_MAX = 60;

/** What a "send to another number" can send, per kind of record (the same links as the usual send buttons). */
export const OTHER_NUMBER_PURPOSES: Record<ExtraNumberSubjectType, readonly string[]> = {
  job_seeker: ['registration', 'payment'],
  business: ['agreement', 'payment'],
};

export function isExtraNumberSubjectType(value: unknown): value is ExtraNumberSubjectType {
  return value === 'business' || value === 'job_seeker';
}

/** The person's name for the number: 1-60 characters, never a phone number. */
export function requireExtraNumberName(value: unknown, field = 'name'): string {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!name) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', message: 'Type whose number it is (a name)', field });
  if (name.length > EXTRA_NUMBER_NAME_MAX) {
    throw new BadRequestException({ statusCode: 400, error: 'Bad Request', message: `The name is at most ${EXTRA_NUMBER_NAME_MAX} characters`, field });
  }
  if (/\d{5,}/.test(name.replace(/[\s-]/g, ''))) {
    throw new BadRequestException({ statusCode: 400, error: 'Bad Request', message: 'Type the name only, not a number', field });
  }
  return name;
}

export function requireExtraNumberRelation(subjectType: ExtraNumberSubjectType, value: unknown, field = 'relation'): string {
  const list = EXTRA_NUMBER_RELATIONS[subjectType];
  if (typeof value !== 'string' || !list.includes(value)) {
    throw new BadRequestException({ statusCode: 400, error: 'Bad Request', message: `relation is one of ${list.join(', ')}`, field });
  }
  return value;
}

export function requireOtherNumberPurpose(subjectType: ExtraNumberSubjectType, value: unknown): string {
  const list = OTHER_NUMBER_PURPOSES[subjectType];
  if (typeof value !== 'string' || !list.includes(value)) {
    throw new BadRequestException({ statusCode: 400, error: 'Bad Request', message: `purpose is one of ${list.join(', ')}`, field: 'purpose' });
  }
  return value;
}

/** What an extra number is for (owner, 21 Dec 2026): calls, WhatsApp or both. Empty means not marked yet. */
export const EXTRA_NUMBER_USE_FOR = ['calls', 'whatsapp', 'both'] as const;
export type ExtraNumberUseFor = (typeof EXTRA_NUMBER_USE_FOR)[number];

export type NumberPurpose = 'call' | 'whatsapp';

/** One number a person can be reached on, as the picker lists it. `id` is null for the record's own numbers. */
export interface PickableNumber {
  id: string | null;
  kind: 'main' | 'whatsapp' | 'extra';
  label: string;
  phone: string;
  useFor?: string | null;
}

export interface PickInput {
  mainPhone: string;
  whatsappPhone?: string | null;
  extras: Array<{ id: string; name: string; phone: string; useFor?: string | null }>;
}

export interface PickResult {
  auto: PickableNumber;
  choices: PickableNumber[];
}

/**
 * The number to use for a call or a WhatsApp message (owner, 21 Dec 2026: "the right one is picked automatically").
 * WhatsApp: an extra marked whatsapp/both, else the record's WhatsApp number, else the main number.
 * Call: an extra marked calls/both, else the main number.
 * `choices` lists every different number that could be used for the purpose; the picker shows only when it has 2 or more.
 * Same rules on the web: web/src/screens/shared/pickNumber.ts (keep the two in step).
 */
export function pickNumber(record: PickInput, purpose: NumberPurpose): PickResult {
  const main: PickableNumber = { id: null, kind: 'main', label: 'Main number', phone: record.mainPhone };
  const wa: PickableNumber | null = record.whatsappPhone && record.whatsappPhone !== record.mainPhone
    ? { id: null, kind: 'whatsapp', label: 'WhatsApp number', phone: record.whatsappPhone }
    : null;
  const extras: PickableNumber[] = record.extras.map((e) => ({ id: e.id, kind: 'extra', label: e.name, phone: e.phone, useFor: e.useFor ?? null }));
  const matching = extras.filter((e) => (purpose === 'call' ? e.useFor === 'calls' || e.useFor === 'both' : e.useFor === 'whatsapp' || e.useFor === 'both'));
  const ordered: PickableNumber[] = purpose === 'call' ? [main, ...extras] : [main, ...(wa ? [wa] : []), ...extras];
  const seen = new Set<string>();
  const choices = ordered.filter((n) => (seen.has(n.phone) ? false : (seen.add(n.phone), true)));
  const auto = matching[0] ?? (purpose === 'whatsapp' && wa ? wa : main);
  return { auto, choices };
}

export function optionalUseFor(value: unknown): ExtraNumberUseFor | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !(EXTRA_NUMBER_USE_FOR as readonly string[]).includes(value)) {
    throw new BadRequestException({ statusCode: 400, error: 'Bad Request', message: `useFor is one of ${EXTRA_NUMBER_USE_FOR.join(', ')}`, field: 'useFor' });
  }
  return value as ExtraNumberUseFor;
}
