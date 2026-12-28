import { BadRequestException } from '@nestjs/common';

/** Owner, 28 Dec 2026: what a job seeker needs from the job, in the same words as `Vacancy.extras`. Shown only. */
export const JOB_NEEDS = ['food', 'accommodation', 'pf_esi', 'transport', 'weekly_off', 'overtime'] as const;

export function normaliseJobNeeds(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => !(JOB_NEEDS as readonly unknown[]).includes(item))) {
    throw new BadRequestException(`jobNeeds must be a list of: ${JOB_NEEDS.join(', ')}`);
  }
  return JOB_NEEDS.filter((need) => value.includes(need));
}
