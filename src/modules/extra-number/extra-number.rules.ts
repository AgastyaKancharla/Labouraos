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
