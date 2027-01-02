import type { LegalCompanyDetails, LegalNumbers } from '../legal/legal-documents';
import { dayPartHours, insideFreeTimes, readFreeTimes } from '../app-meeting/app-meeting.rules';
import type { AppOpenJob } from '../vacancy/matching.service';
import { renderAppLegal } from './app-legal';
import { APP_LEGAL_KEYS } from './app-legal.keys';
import { APP_PERMISSIONS, PERMISSION_RULES, permissionText, permissionTextByHash } from './app-permissions';
import { countBy, filterJobs, readOpenJobQuery, sortJobs, type OpenJobQuery } from './open-jobs.rules';
import { stageOf } from './app-applications.service';

const numbers: LegalNumbers = {
  activationFeePaise: 49900, jobSeekerGuaranteeDays: 30, offerReplyHours: 48, maxHits: 3, firstHireFeePaise: 49900, firstHireRefundDays: 15, firstHireRefundTurnDowns: 2,
  registrationLinkValidHours: 24, paymentOnlyLinkMinutes: 30, placementFeePercent: 15, gstPercent: 0, placementPaymentDueHours: 24, interviewResultEscalateHours: 24,
  replacementWindowDays: 60, maxFreeReplacements: 2, maxReplacementRejections: 2, replacementSearchDays: 15, claimReportDays: 7, claimDecisionHours: 48, noBypassMonths: 12,
  noBypassPenaltyPercent: 50, referralPayoutPaise: 15000, payoutDetailsCoolingHours: 48,
};
const company: LegalCompanyDetails = { legalName: 'LABOURA PRIVATE LIMITED', cin: 'U78100KA2026PTC232414', registeredOffice: 'Jayanagar, Bengaluru', gstin: null, grievanceOfficerName: null, grievanceOfficerPhone: null, grievanceOfficerEmail: null };
const all = (key: (typeof APP_LEGAL_KEYS)[number], over: Partial<LegalNumbers> = {}, who: Partial<LegalCompanyDetails> = {}) => renderAppLegal(key, { ...numbers, ...over }, { ...company, ...who });

describe('The app\'s own legal texts (draft 2.0)', () => {
  it('fills every number and name, and says which places the draft leaves open', () => {
    for (const key of APP_LEGAL_KEYS) {
      const text = all(key);
      expect(text.html).not.toContain('{{');
      expect(text.html).toContain('LABOURA PRIVATE LIMITED');
      expect(text.hash).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(all('app_data_notice').sections.map((s) => s.number)).toEqual(Array.from({ length: 13 }, (_, i) => `A${i + 1}`));
    expect(all('app_job_seeker_terms').sections).toHaveLength(13);
    expect(all('app_business_agreement').sections.map((s) => s.number).slice(-2)).toEqual(['18', 'Schedule 1']);
    expect(all('app_data_notice').openPlaces).toEqual(['[name to be added]', '[phone to be added]', '[company to be added]', '[payment gateway to be added]']);
    expect(all('app_job_seeker_terms', {}, { grievanceOfficerName: 'Asha', grievanceOfficerPhone: '080 1234' }).openPlaces).toEqual([]);
  });

  it('follows Settings, and names GST only while some is charged', () => {
    const now = all('app_business_agreement');
    expect(now.html).toContain('15% is ₹2,250, paid one time.');
    expect(now.html).toContain('a further half of that fee. In total this is <strong>22.5% of one month');
    const later = all('app_business_agreement', { gstPercent: 18, firstHireFeePaise: 59900 });
    expect(later.html).toContain('With 18% GST the total is ₹2,655, paid one time.');
    expect(later.html).toContain('₹599 plan');
    expect(later.html).not.toContain('₹499');
    expect(later.hash).not.toBe(now.hash);
  });
});

describe('The app\'s permissions', () => {
  it('has the words in six languages, and English where a translation is missing', () => {
    for (const subject of ['job_seeker', 'business'] as const) {
      for (const rule of PERMISSION_RULES[subject]) {
        const kannada = permissionText(subject, rule.permission, 'kn')!;
        expect(kannada.title.length).toBeGreaterThan(3);
        expect(permissionTextByHash(subject, rule.permission, kannada.textHash)).toEqual(kannada);
      }
    }
    expect(permissionText('job_seeker', 'profile', 'kn')!.language).toBe('kn');
    expect(permissionText('business', 'profile', 'kn')!.language).toBe('en');
    expect(permissionText('job_seeker', 'profile', 'fr')!.language).toBe('en');
    expect(permissionTextByHash('job_seeker', 'profile', permissionText('job_seeker', 'calls', 'en')!.textHash)).toBeNull();
  });

  it('"Record calls" never writes the purpose that staff calls, refunds and pauses read', () => {
    for (const rules of Object.values(PERMISSION_RULES)) for (const rule of rules) expect(rule.purposes).not.toContain('call_recording');
    expect(PERMISSION_RULES.job_seeker.map((rule) => rule.permission)).toEqual([...APP_PERMISSIONS]);
    expect(PERMISSION_RULES.job_seeker.filter((rule) => rule.freeChoice).map((rule) => rule.permission)).toEqual(['calls', 'offers']);
  });
});

describe('Free times of a job seeker', () => {
  const hours = dayPartHours({ from: '10:30', to: '17:00' });
  const earliest = new Date('2027-01-04T09:00:00.000Z'); // 2:30 PM in India
  it('keeps to the hours interviews may start, and to the days ahead', () => {
    expect(hours).toEqual({ morning: { from: '10:30', to: '11:59' }, afternoon: { from: '12:00', to: '15:59' }, evening: { from: '16:00', to: '17:00' } });
    expect(readFreeTimes([{ date: '2027-01-05', part: 'evening' }, { date: '2027-01-04', part: 'evening' }, { date: '2027-01-05', part: 'evening' }], hours, earliest))
      .toEqual([{ date: '2027-01-04', part: 'evening' }, { date: '2027-01-05', part: 'evening' }]);
    for (const bad of [[], 'x', [{ date: '2027-01-04', part: 'morning' }], [{ date: '2027-02-04', part: 'morning' }], [{ date: '2027-01-05', part: 'night' }], [{ date: 'soon', part: 'morning' }]]) {
      expect(readFreeTimes(bad, hours, earliest)).toBeNull();
    }
  });
  it('a time he is free at is one inside a ticked part', () => {
    const free = [{ date: '2027-01-05', part: 'morning' as const }];
    expect(insideFreeTimes(new Date('2027-01-05T05:30:00.000Z'), free, hours)).toBe(true); // 11:00 AM
    expect(insideFreeTimes(new Date('2027-01-05T07:00:00.000Z'), free, hours)).toBe(false); // 12:30 PM
    expect(insideFreeTimes(new Date('2027-01-06T05:30:00.000Z'), free, hours)).toBe(false);
  });
});

describe('All jobs: search, filters, counts', () => {
  const job = (id: string, over: Partial<AppOpenJob>): AppOpenJob => ({
    vacancyId: id, trade: 'Cook', roleTitle: null, businessKind: 'small_restaurant', area: 'Jayanagar', salaryMinPaise: 1500000, salaryMaxPaise: 2000000, shift: null, shiftKind: 'day',
    workingHours: null, weeklyOff: null, extras: [], distanceKm: 2, fits: true, notes: [], parts: { work: true, distance: true, pay: true, shift: true, start: null },
    experienceYears: null, openings: 1, startDate: null, postedAt: '2027-01-01T00:00:00.000Z', about: null, mine: true, category: 'Hotel and kitchen', ...over,
  });
  const jobs = [
    job('a', {}), job('b', { trade: 'Driver', area: 'Hebbal', distanceKm: 9, salaryMaxPaise: 2500000, shiftKind: 'night', postedAt: '2027-01-02T00:00:00.000Z', parts: { work: false, distance: true, pay: true, shift: true, start: null } }),
    job('c', { distanceKm: null, shiftKind: null, extras: ['food'], parts: { work: true, distance: null, pay: true, shift: null, start: null } }),
  ];
  const q = (query: Record<string, unknown>) => readOpenJobQuery(query) as OpenJobQuery;
  const ids = (query: Record<string, unknown>) => sortJobs(filterJobs(jobs, q(query), new Map([['Driver', 'chauffeur']])), q(query).sort).map((row) => row.vacancyId);

  it('finds by words, work, area, distance, pay, shift and extras, in four orders', () => {
    expect(ids({})).toEqual(['a', 'b', 'c']);
    expect(ids({ q: 'small cook' })).toEqual(['a', 'c']);
    expect(ids({ q: 'Chauffeur' })).toEqual(['b']);
    expect(ids({ work: 'driver,Waiter' })).toEqual(['b']);
    expect(ids({ area: 'jayanagar' })).toEqual(['a', 'c']);
    expect(ids({ maxKm: '5' })).toEqual(['a']);
    expect(ids({ minPayPaise: '2100000' })).toEqual(['b']);
    expect(ids({ shift: 'day' })).toEqual(['a', 'c']);
    expect(ids({ extras: 'food' })).toEqual(['c']);
    expect(ids({ sort: 'pay' })[0]).toBe('b');
    expect(ids({ sort: 'newest' })[0]).toBe('b');
    expect(ids({ sort: 'nearest' })).toEqual(['a', 'b', 'c']);
  });
  it('counts by work and area, and says which field it cannot read', () => {
    expect(countBy(jobs, (row) => row.trade)).toEqual([{ name: 'Cook', jobs: 2 }, { name: 'Driver', jobs: 1 }]);
    for (const [key, value] of [['maxKm', 'far'], ['minPayPaise', '-1'], ['sort', 'best'], ['shift', 'any'], ['page', '0']]) expect(readOpenJobQuery({ [key!]: value })).toEqual({ bad: key });
  });
});

describe('The steps of an application', () => {
  const meeting = (status: string, asked = true) => ({ id: 'm', matchInterestId: 'i', status, interviewId: null, timeChosen: null, seekerAskedAt: asked ? new Date() : null, bookedAt: null, seekerAnswer: null });
  it('tells where it stands and never that a payment is missing', () => {
    const open = { status: 'both_yes', closedReason: null };
    expect(stageOf(open, null, true)).toEqual({ stage: 'sent', result: null });
    expect(stageOf(open, null, false)).toEqual({ stage: 'result', result: 'job_closed' });
    expect(stageOf(open, meeting('waiting_seeker'), true).stage).toBe('accepted');
    expect(stageOf(open, meeting('needs_times', false), true).stage).toBe('sent');
    expect(stageOf(open, meeting('booked'), true).stage).toBe('booked');
    expect(stageOf(open, meeting('not_selected'), true)).toEqual({ stage: 'result', result: 'not_selected' });
    expect(stageOf({ status: 'closed', closedReason: 'business:app_no' }, null, true).result).toBe('not_now');
    expect(stageOf({ status: 'closed', closedReason: 'seeker:app_no' }, null, true).result).toBe('you_said_no');
  });
});
