import type { EarningsAnswer, HiringAnswer, ReferralTrack, StaffMember, TeamMember, VacancyView } from '@/api/v3b';

/** Pretend answers for the v3 business and partner screens' tests. */
export const hiringAnswer = (over: Partial<HiringAnswer> = {}): HiringAnswer => ({
  vacancies: [
    { id: 'v-1', code: 'VC-00018', trade: 'Housekeeping', role: null, openings: 2, filled: 1, salaryMinPaise: 1_700_000, salaryMaxPaise: 1_900_000, salaryPeriod: 'monthly', status: 'open', startDate: '2026-12-04', counts: { shown: 4, interviews: 2, selected: 1, joined: 1 } },
    { id: 'v-2', code: 'VC-00012', trade: 'Cook', role: 'Tandoor', openings: 1, filled: 0, salaryMinPaise: 2_400_000, salaryMaxPaise: null, salaryPeriod: 'monthly', status: 'closed', startDate: null, counts: { shown: 0, interviews: 0, selected: 0, joined: 0 } },
  ],
  interviewsToday: 1,
  staffUnderGuarantee: 2,
  ...over,
});

export const vacancyView = (over: Partial<VacancyView> = {}): VacancyView => ({
  id: 'v-1',
  code: 'VC-00018',
  trade: 'Housekeeping',
  role: null,
  openings: 2,
  filled: 1,
  experienceYears: 1,
  salaryMinPaise: 2_400_000,
  salaryMaxPaise: 2_600_000,
  salaryPeriod: 'monthly',
  shiftId: 'sh-1',
  shiftName: 'General',
  shiftStart: '09:00',
  shiftEnd: '18:00',
  startDate: '2099-12-04',
  description: null,
  status: 'open',
  legalMinimumPaise: 2_337_600,
  canEdit: true,
  canConfirm: true,
  canClose: true,
  pipeline: [
    { key: 'p-1', candidate: { firstName: 'Ravi', age: 27, trade: 'Housekeeping', years: 3, languages: ['Kannada'], photoUrl: null }, shownAt: '2026-12-01T05:00:00Z', stage: 'joined', interview: { id: 'iv-1', startsAt: '2026-12-02T06:30:00Z', state: 'result_sent', result: 'selected', reason: null }, placement: { joinedOn: '2026-12-04', salaryPaise: 1_800_000 } },
    { key: 'p-2', candidate: { firstName: 'Anil', age: 24, trade: 'Housekeeping', years: 1, languages: [], photoUrl: null }, shownAt: '2026-12-01T05:00:00Z', stage: 'not_selected', interview: { id: 'iv-2', startsAt: '2026-12-03T06:30:00Z', state: 'result_sent', result: 'not_selected', reason: 'experience' }, placement: null },
  ],
  upcoming: [],
  past: [
    {
      id: 'iv-2', vacancyCode: 'VC-00018', trade: 'Housekeeping', startsAt: '2026-12-03T06:30:00Z', endsAt: '2026-12-03T07:30:00Z', resultOpensAt: '2026-12-03T07:30:00Z',
      state: 'result_sent', result: 'not_selected', resultReason: 'experience', candidate: { firstName: 'Anil', age: 24, trade: 'Housekeeping', yearsExperience: 1, languages: [], photoUrl: null },
    },
  ],
  ...over,
});

export const staffMembers = (): StaffMember[] => [
  { placementId: 'pl-1', placementCode: 'PL-00001', joiningOn: null, guaranteeEnded: false, claim: null, firstName: 'Ravi', trade: 'Housekeeping', vacancyCode: 'VC-00018', joinedOn: '2026-12-04', salaryPaise: 1_800_000, state: 'working', guarantee: { plan: 'guarantee', day: 18, of: 60, endsOn: '2027-02-02', replacementsLeft: 2 }, canReportLeft: true },
  { placementId: 'pl-2', placementCode: 'PL-00002', joiningOn: null, guaranteeEnded: false, claim: null, firstName: 'Meena', trade: 'Cleaner', vacancyCode: 'VC-00009', joinedOn: '2026-11-20', salaryPaise: 1_500_000, state: 'working', guarantee: { plan: 'starter', day: null, of: 60, endsOn: null, replacementsLeft: null }, canReportLeft: false },
];

export const teamMembers = (): TeamMember[] => [
  { profileId: 'p-biz', firstName: 'Murugan', role: 'owner', branchName: null, since: '2026-11-01T05:00:00Z', isMe: true, canRemove: false },
  { profileId: 'p-m2', firstName: 'Prakash', role: 'manager', branchName: null, since: '2026-11-20T05:00:00Z', isMe: false, canRemove: true },
];

export const referralTracks = (): ReferralTrack[] => [
  { id: 'r-1', firstName: 'Suma', kind: 'job_seeker', referredAt: '2026-11-01T05:00:00Z', stage: 'joined', next: null, earning: { amountPaise: 15_000, status: 'paid', paidAt: '2026-12-02T05:00:00Z', referenceLast4: '4821' } },
  { id: 'r-2', firstName: 'Mohan', kind: 'job_seeker', referredAt: '2026-11-10T05:00:00Z', stage: 'registered', next: 'waiting_for_payment', earning: null },
  { id: 'r-3', firstName: 'Kiran', kind: 'lead', referredAt: '2026-12-05T05:00:00Z', stage: 'lead_sent', next: null, earning: null },
  { id: 'r-4', firstName: 'Ajay', kind: 'job_seeker', referredAt: '2026-10-01T05:00:00Z', stage: 'not_joined', next: null, earning: null },
];

export const earningsAnswer = (over: Partial<EarningsAnswer> = {}): EarningsAnswer => ({
  duePaise: 15_000,
  approvedPaise: 0,
  failedPaise: 0,
  paidThisYearPaise: 30_000,
  lines: [
    { firstName: 'Suma', joinedOn: '2026-11-20', amountPaise: 15_000, status: 'paid', paidAt: '2026-12-02T05:00:00Z', referenceLast4: '4821' },
    { firstName: 'Ravi', joinedOn: '2026-12-04', amountPaise: 15_000, status: 'due', paidAt: null, referenceLast4: null },
  ],
  payoutDetails: { type: 'upi', masked: 'te••@okaxis' },
  changePendingUntil: null,
  ...over,
});
