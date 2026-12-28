import { BadRequestException } from '@nestjs/common';
import { VACANCY_EXTRAS } from '../vacancy/vacancy.constants';

/** Owner, 28 Dec 2026: what a job seeker needs from the job, in the same words as `Vacancy.extras`. Shown only. */
// One list with the Laboura app (its `wantedExtras`): every extra a vacancy can give, and a weekly day off.
export const JOB_NEEDS = [...VACANCY_EXTRAS, 'weekly_off'] as const;

/** What the app shows and sends back as `wantedExtras`: the needs a vacancy can answer. */
export function wantedExtrasOf(jobNeeds: readonly string[]): string[] {
  return jobNeeds.filter((need) => (VACANCY_EXTRAS as readonly string[]).includes(need));
}

/** The app's choice, with what only the office form asks (a weekly day off) kept as it was. */
export function jobNeedsWith(wantedExtras: readonly string[], before: readonly string[]): string[] {
  return JOB_NEEDS.filter((need) => wantedExtras.includes(need) || (need === 'weekly_off' && before.includes(need)));
}

export function normaliseJobNeeds(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => !(JOB_NEEDS as readonly unknown[]).includes(item))) {
    throw new BadRequestException(`jobNeeds must be a list of: ${JOB_NEEDS.join(', ')}`);
  }
  return JOB_NEEDS.filter((need) => value.includes(need));
}
