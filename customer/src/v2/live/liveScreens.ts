import type { ProfileKind } from '@/api/types';
import type { V2Route } from '../artboards';

/**
 * The remade screens that work with Laboura's real server in the connected build. Every other screen
 * shows `NotYet` there: a connected build must never show made-up people, jobs, money or "Paid".
 */
export const LIVE_SCREENS: ReadonlySet<V2Route> = new Set<V2Route>([
  'S1Welcome',
  'S2Login',
  'X4Privacy',
  'J1Register',
  'J2Home',
  'J8Me',
  'B1Register',
  'B2Home',
  'B7Account',
  'R1Register',
  'R2Home',
  'R6Me',
  'J9Verify',
  'J5Requests',
  'J6Interview',
  'J7MyJobs',
  'B5Hiring',
  'B6Staff',
  'B8Setup',
  'Q6Vacancy',
  'R3Refer',
  'R4Payouts',
  'R5Ready',
  'X1Alerts',
  'X2Help',
  'X5Chat',
  'X3Delete',
  'J3Jobs',
  'J4Job',
  'B3People',
  'B4Candidate',
  'Q1Payment',
  'P1Pay',
  'J2fSalaryNudge',
  'Q3InterviewIssues',
  'Q4Appeal',
]);

/** Open to a person who is not signed in. Everything else needs a sign-in. */
export const PUBLIC_SCREENS: ReadonlySet<V2Route> = new Set<V2Route>(['S1Welcome', 'S2Login', 'X4Privacy']);

/** The sign-up form of each kind of profile. */
export const REGISTER_SCREEN: Record<ProfileKind, V2Route> = { job_seeker: 'J1Register', business: 'B1Register', referral_partner: 'R1Register' };

/** The home of each kind of profile. */
export const HOME_SCREEN: Record<ProfileKind, V2Route> = { job_seeker: 'J2Home', business: 'B2Home', referral_partner: 'R2Home' };
