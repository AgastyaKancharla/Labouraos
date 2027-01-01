import type { SuitableJob, SuitableJobsPage, SuitablePeoplePage, SuitablePerson } from '@/api/interest';
import type { AppConfig } from '@/api/types';

/** Pretend answers for the Jobs, Job, People and Person screens' tests. Made up: no real job or person. */
export const configWith = (jobsAndPeople: boolean | undefined) => async (): Promise<AppConfig> => ({
  googleSignIn: false,
  googleWebClientId: null,
  googleIosClientId: null,
  appleSignIn: false,
  otpTestMode: false,
  signInMode: 'pin',
  ...(jobsAndPeople === undefined ? {} : { jobsAndPeople }),
});

export const suitableJob = (over: Partial<SuitableJob> = {}): SuitableJob => ({
  id: 'job-1',
  trade: 'Housekeeping',
  roleTitle: null,
  businessKind: 'hospital_clinic',
  area: 'Test Nagar',
  salaryMinPaise: 1_710_000,
  salaryMaxPaise: 1_930_000,
  shift: 'day',
  workingHours: '09:00-18:00',
  weeklyOff: 'Monday',
  extras: ['uniform', 'pf_esi'],
  distanceKm: 1.7,
  interest: 'none',
  ...over,
});

export const jobsPage = (jobs: SuitableJob[] = [suitableJob()], over: Partial<SuitableJobsPage> = {}): SuitableJobsPage => ({
  page: 1,
  pageSize: 20,
  total: jobs.length,
  waiting: null,
  canSayInterested: true,
  jobs,
  ...over,
});

export const suitablePerson = (over: Partial<SuitablePerson> = {}): SuitablePerson => ({
  ref: 'ref-1',
  firstName: 'Deepa',
  age: 33,
  trade: 'Housekeeping',
  yearsExperience: 5,
  languages: ['Kannada', 'Tamil'],
  distanceKm: 2.3,
  shift: 'night',
  interest: 'none',
  ...over,
});

export const peoplePage = (people: SuitablePerson[] = [suitablePerson()], over: Partial<SuitablePeoplePage> = {}): SuitablePeoplePage => ({
  page: 1,
  pageSize: 20,
  total: people.length,
  waiting: null,
  people,
  ...over,
});
