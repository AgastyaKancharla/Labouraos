/** Shapes and words of the "Laboura app" page. Data: GET /signup-tracker/app-numbers and /not-in-app (app-numbers.service.ts). */
export type AppPlace = 'opened' | 'number' | 'code' | 'details' | 'permission' | 'selfie' | 'id' | 'id_ours' | 'agreement' | 'check_ours' | 'terms' | 'done';

/** In the order people meet them. `next` says whose turn it is. */
export const PLACES: readonly { key: AppPlace; label: string; next: string }[] = [
  { key: 'opened', label: 'Opened the app only', next: 'No number given, so nobody to call' },
  { key: 'number', label: 'Typed the number', next: 'Did not ask for the code' },
  { key: 'code', label: 'Got the code', next: 'Did not finish the code and PIN' },
  { key: 'details', label: 'Joined, no details', next: 'Has to fill the details' },
  { key: 'permission', label: 'Permission left', next: 'Job seeker has to say yes to the terms' },
  { key: 'selfie', label: 'Selfie left', next: 'Has to take a selfie' },
  { key: 'id', label: 'ID left', next: 'Has to show an ID' },
  { key: 'id_ours', label: 'ID waits for us', next: 'Our team has to check it' },
  { key: 'agreement', label: 'Agreement left', next: 'Business has to sign' },
  { key: 'check_ours', label: 'Business waits for us', next: 'Our team has to check it' },
  { key: 'terms', label: 'Partner terms left', next: 'Partner has to accept' },
  { key: 'done', label: 'All done', next: 'Can use everything' },
];

/** Laboura's turn, not the person's. */
export const WAITS_FOR_US: ReadonlySet<AppPlace> = new Set(['id_ours', 'check_ours']);

export interface AppPerson {
  key: string;
  kind: 'job_seeker' | 'business' | 'referral' | null;
  code: string | null;
  name: string | null;
  phone: string | null;
  area: string | null;
  work: string | null;
  place: AppPlace;
  lastSeenAt: string;
  joinedAt: string;
  fromTeam: boolean;
  alertsOn: boolean;
}

export interface AppNumbers {
  now: string;
  days: number;
  totals: { phones: number; accounts: number; usedToday: number; usedWeek: number; alertsOn: number; notInApp: { jobSeekers: number; businesses: number } };
  byDay: { day: string; opened: number; joined: number; jobSeekers: number; businesses: number; partners: number; interested: number }[];
  people: AppPerson[];
  funnel: Record<AppPlace, number>;
  activity: { seekersInterested: number; businessesInterested: number; bothInterested: number; interviewsBooked: number; selected: number; businessPayments: number; businessPaidPaise: number };
}

export interface OutsidePerson {
  key: string;
  kind: 'job_seeker' | 'business';
  code: string;
  name: string;
  phone: string;
  area: string | null;
  work: string | null;
  since: string;
}
export interface NotInApp { rows: OutsidePerson[] }

/** A business kind is stored as a key ("restaurant_hotel"); a trade is stored as words. */
export function workText(work: string | null): string | null {
  if (!work) return null;
  const words = work.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}
