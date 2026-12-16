/**
 * One-link business onboarding (owner decision, 16 Dec 2026). The agreement link is the whole journey:
 * sign, owner ID and proofs (only a small business), confirm vacancies (only when some wait for the owner),
 * pay the first hire (only when it is asked and not paid). Which step an owner is on is never stored: it is
 * worked out from the business's own records every time, so a reopened link resumes where he stopped and
 * nothing already done is asked again.
 */
export const JOURNEY_STEP_KEYS = ['sign', 'proofs', 'vacancies', 'pay'] as const;
export type JourneyStepKey = (typeof JOURNEY_STEP_KEYS)[number];
export type JourneyCurrent = JourneyStepKey | 'done';

/** What the business's records say. Pure input: the rules never read the database. */
export interface JourneyFacts {
  signed: boolean;
  proofsRequired: boolean;
  proofsDone: boolean;
  /** Vacancies waiting for the owner now. */
  vacanciesPending: number;
  /** Vacancies the owner confirmed after the journey began (keeps the step counted once it is done). */
  vacanciesConfirmedInJourney: number;
  payRequired: boolean;
  paid: boolean;
  /** The ₹499 was paid after the journey began (keeps the step counted once it is done). */
  paidInJourney: boolean;
  /** The owner has finished every step once: stays finished. */
  doneBefore: boolean;
}

export interface JourneyStep {
  key: JourneyStepKey;
  done: boolean;
}

export interface JourneyPlan {
  steps: JourneyStep[];
  current: JourneyCurrent;
  /** 1-based position of the current step among the steps shown; the last step's number once done. */
  index: number;
  total: number;
}

export function journeyPlan(f: JourneyFacts): JourneyPlan {
  const steps: JourneyStep[] = [{ key: 'sign', done: f.signed }];
  if (f.proofsRequired) steps.push({ key: 'proofs', done: f.proofsDone });
  if (f.vacanciesPending > 0 || f.vacanciesConfirmedInJourney > 0) steps.push({ key: 'vacancies', done: f.vacanciesPending === 0 });
  if ((f.payRequired && !f.paid) || (f.paid && f.paidInJourney)) steps.push({ key: 'pay', done: f.paid });
  const total = steps.length;
  if (f.doneBefore) return { steps: steps.map((s) => ({ ...s, done: true })), current: 'done', index: total, total };
  const firstOpen = steps.findIndex((s) => !s.done);
  if (firstOpen === -1) return { steps, current: 'done', index: total, total };
  return { steps, current: steps[firstOpen].key, index: firstOpen + 1, total };
}

/** The words an agent reads: "Owner is on: Pay ₹499". */
export function journeyStepLabel(step: JourneyCurrent, feeText: string): string {
  switch (step) {
    case 'sign': return 'Agree and sign';
    case 'proofs': return 'Owner ID and proofs';
    case 'vacancies': return 'Confirm vacancies';
    case 'pay': return `Pay ${feeText}`;
    default: return 'All done';
  }
}
