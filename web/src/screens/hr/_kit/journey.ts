import { staffRoleLabel } from '../../../lib/format/staffRole';
import type { HrPersonResponse } from './people';

/**
 * The onboarding journey on HR-Person (owner decision, 15 Dec 2026: "Yes, steps with progress").
 * Whether a step is done is worked out from what is saved (required details filled, required papers in).
 * Nothing here is stored as a "step" flag, so opening the page again always shows where HR stopped.
 */
export type StepNumber = 1 | 2 | 3 | 4 | 5 | 6;
export type StepKey = StepNumber | 'other';

export const STEP_TITLE: Record<StepNumber, string> = {
  1: 'Basic details',
  2: 'Personal and family',
  3: 'Bank, PF and ESI',
  4: 'Documents',
  5: 'Letters',
  6: 'Login on joining day',
};
export const STEP_NUMBERS: StepNumber[] = [1, 2, 3, 4, 5, 6];

export interface StepState {
  step: StepNumber;
  title: string;
  done: boolean;
  /** Plain words for each thing still missing. Empty when the step is done. */
  missing: string[];
}

/** The job title a person gets when HR has not typed one: the role's label, each word capitalised ("Call Agent"). */
export function designationForRole(role: string): string {
  return staffRoleLabel(role)
    .split(' ')
    .map((w) => (w === 'HR' || w === 'CEO' ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

const blank = (v: string | null | undefined) => v === null || v === undefined || v.trim() === '';

/** What is still missing in each step. The bank account is Finance's to set, so it is shown on step 3 but never blocks HR. */
export function journeySteps(d: HrPersonResponse): StepState[] {
  const p = d.profile;
  const s = d.staff;
  const basic: string[] = [];
  if (blank(p.legalName)) basic.push('Full name (as on Aadhaar / PAN)');
  if (blank(p.designation)) basic.push('Designation');
  if (blank(p.dateOfBirth)) basic.push('Date of birth');
  if (blank(p.gender)) basic.push('Gender');
  if (blank(p.employmentType)) basic.push('Employment type');
  if (!s.joinedOn) basic.push('Joining date (set it on New joiners)');
  if (blank(p.probationEndsOn)) basic.push('Probation end date');
  if (p.noticeDays === null || p.noticeDays === undefined) basic.push('Notice days');

  const family: string[] = [];
  if (!p.address.set) family.push('Current address');
  if (!(p.permanentAddress?.set || p.permanentAddress?.sameAsCurrent)) family.push('Permanent address');
  if (!p.fatherSpouseName?.set) family.push("Father's or spouse's name");
  if (!p.personalEmail?.set) family.push('Personal email');
  if (!p.emergencyContact.set) family.push('Emergency contact');
  if (blank(p.educationLevel)) family.push('Highest education');

  // PF and ESI are compulsory only from 20 staff, and nominees and ESI details are "if it applies": they are shown but never block.
  const pf: string[] = [];
  if (blank(p.uan)) pf.push('Laboura UAN');
  else if (!p.uanKycDone) pf.push('UAN KYC (the employee does it on UMANG)');
  if (blank(p.taxRegime)) pf.push('Tax regime');

  // Papers HR collects before the joining day. The agreements are signed at joining and belong to the Letters step.
  const papers = d.joiningFile.items.filter((i) => i.source === 'document' && i.required && i.group !== 'agreements' && i.state !== 'done' && i.state !== 'not_needed').map((i) => (i.state === 'rejected' ? `${i.label} (rejected, ask again)` : i.label));
  const letters = d.joiningFile.items.filter((i) => i.source === 'document' && i.required && i.group === 'agreements' && i.state !== 'done' && i.state !== 'not_needed').map((i) => (i.state === 'rejected' ? `${i.label} (rejected, ask again)` : i.label));
  const login = s.status === 'pending_invite' ? ['Has not signed in yet'] : [];

  const lists: [StepNumber, string[]][] = [
    [1, basic],
    [2, family],
    [3, pf],
    [4, papers],
    [5, letters],
    [6, login],
  ];
  return lists.map(([step, missing]) => ({ step, title: STEP_TITLE[step], done: missing.length === 0, missing }));
}

export const firstUnfinished = (steps: StepState[]): StepNumber | null => steps.find((s) => !s.done)?.step ?? null;

/** The step in the address (`?step=`): 1 to 6 or "other". Anything else is no choice. */
export function parseStep(raw: string | null): StepKey | null {
  if (raw === 'other') return 'other';
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 6 ? (n as StepNumber) : null;
}
