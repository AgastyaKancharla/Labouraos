/** A made-up job seeker in the server's shape, for tests only (never shipped to a screen). */
import type { JobSeekerProfile, ProfileInterview, ProfileLinkRow } from './api';

const to = [{ key: 'main', label: 'Main number', last4: '0096' }];

const link = (over: Partial<ProfileLinkRow> & { kind: ProfileLinkRow['kind'] }): ProfileLinkRow => ({
  state: 'not_sent', button: 'send', canSend: true, reason: null, sent: null, opened: null, finished: null, copied: null, toNumbers: to, ...over,
});

export const interview: ProfileInterview = {
  id: 'iv1', code: 'IV-00001', status: 'offered',
  vacancy: { id: 'v1', code: 'VC-00009', trade: 'IT support', salaryMinPaise: 2400000, salaryMaxPaise: 2400000 },
  business: { id: 'b1', code: 'BZ-00001', name: 'Infotech Solutions', locality: 'Hebbal' },
  placement: null,
  steps: [
    { key: 'offered', state: 'done', at: '2026-12-29T04:30:00Z', by: 'Sathya C', detail: null },
    { key: 'reply', state: 'waiting', at: null, by: null, detail: null },
    { key: 'interview', state: 'todo', at: null, by: null, detail: null },
    { key: 'result', state: 'todo', at: null, by: null, detail: null },
    { key: 'balance', state: 'todo', at: null, by: null, detail: null },
    { key: 'joining_date', state: 'todo', at: null, by: null, detail: null },
    { key: 'joined', state: 'todo', at: null, by: null, detail: null },
  ],
};

export function profileFixture(role: 'ceo' | 'manager' | 'team_lead' | 'call_agent' = 'ceo', over: Partial<JobSeekerProfile> = {}): JobSeekerProfile {
  const manager = role === 'manager';
  const ceo = role === 'ceo';
  const price = (paise: number) => (manager ? {} : { amountPaise: paise });
  const sathya = { id: 's1', code: 'CA-00001', name: 'Sathya C' };
  return {
    id: 'js96', code: 'JS-00096', viewer: { role, seesPrices: !manager, canEdit: true },
    header: {
      name: 'Chandu', code: 'JS-00096', status: 'active', statusLabel: 'Active', hasPhoto: false, hasAppAccount: false,
      stage: [
        { key: 'consent', state: 'done' }, { key: 'first_payment', state: 'done' }, { key: 'match', state: 'blocked' }, { key: 'interview', state: 'todo' },
        { key: 'selected', state: 'todo' }, { key: 'balance', state: 'todo' }, { key: 'joined', state: 'todo' },
      ],
      registeredAt: '2026-12-22T05:22:00Z', registeredBy: sathya, activeSince: '2026-12-22T05:28:00Z',
      promise: { day: 7, ofDays: 30, endsAt: '2027-01-21T05:28:00Z', refundStillPossible: true },
    },
    refundButton: ceo ? { mode: 'goodwill', amountPaise: 9900 } : null,
    contact: {
      phone: '+919000000096', whatsappPhone: null, sameNumberOnWhatsApp: true, languages: ['Kannada', 'English', 'Telugu', 'Hindi'], bestTime: { from: '9:00 AM', to: '9:00 PM' },
      handledBy: sathya, chat: { id: 'c1', with: 'Agastya CA', readable: true }, extraNumbers: 0, maxExtraNumbers: 3, doNotCall: false, wrongNumber: false, whatsappWorks: true,
    },
    wants: {
      trades: [{ trade: 'IT Field', yearsExperience: 0, isPrimary: true }], minSalary: 2200000, maxSalary: 3500000, salaryPeriod: 'monthly', shiftPreference: 'any', jobType: 'full_time',
      locality: 'Yelahanka', pincode: '560064', travelDistanceKm: 20, preferredLocalities: [], availableFrom: '2026-12-22',
    },
    about: {
      dateOfBirth: '2002-04-13', age: 24, gender: 'male', lastEmployer: 'ARUNIKA PRIVATE LIMITED', lastRole: null, lastSalaryPaise: 3000000, currentlyWorking: false,
      educationLevel: null, keySkills: [], heardFrom: 'social_media', referredBy: null, fileInChat: { at: '2026-12-23T06:00:00Z', chatId: 'c1' },
      note: { text: 'Wants IT support / office work near Hebbal or Yelahanka. Sent a CV on WhatsApp.', by: 'Agastya CA', at: '2026-12-23T06:00:00Z' },
    },
    doNow: [
      { key: 'reply_chat', label: 'Reply to 3 WhatsApp messages', since: '2026-12-23T06:41:00Z' },
      { key: 'add_areas', label: 'Add preferred work areas', since: null },
      { key: 'find_business', label: 'No IT Field vacancy · find a business before 21 Jan', since: null },
    ],
    links: [
      link({ kind: 'consent', state: 'done', button: 'none', sent: { at: '2026-12-22T05:22:00Z', by: 'Sathya C', channel: 'whatsapp', delivery: 'read' }, opened: { at: '2026-12-22T05:24:00Z' }, finished: { at: '2026-12-22T05:25:00Z' }, consentGiven: { given: 6, of: 6 } }),
      link({ kind: 'first', state: 'done', button: 'none', sent: { at: '2026-12-23T06:14:00Z', by: null, channel: 'whatsapp', delivery: 'read' }, opened: { at: '2026-12-23T06:15:00Z' }, finished: { at: '2026-12-23T06:15:00Z' }, ...price(9900) }),
      link({ kind: 'full', state: 'not_needed', button: 'none', ...price(49900) }),
      link({ kind: 'balance', ...price(40000) }),
    ],
    payments: [
      { id: 'p31', code: 'PAY-00031', kind: 'first', state: 'received', at: '2026-12-22T05:28:00Z', utrLast4: '9171', confirmedBy: 'finance', ...(ceo ? { amountPaise: 9900 } : {}) },
      { id: 'p13', code: 'PAY-00013', kind: 'full', state: 'failed', at: '2026-12-22T05:26:00Z', utrLast4: null, confirmedBy: null, ...(ceo ? { amountPaise: 49900 } : {}) },
    ],
    refunds: 0, proofs: 0,
    consent: {
      items: ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'job_updates', 'promotions'].map((purpose) => ({ purpose, given: true, at: '2026-12-22T05:25:00Z' })),
      given: 6, of: 6, at: '2026-12-22T05:25:00Z', method: 'registration_link', noticeVersion: '1.3', signedPhoneLast4: '0096', termsVersion: '1.4', termsAcceptedAt: '2026-12-22T05:25:00Z', idCheck: 'none',
      acceptanceId: ceo || manager ? 'acc1' : null,
    },
    reach: {
      lastReached: { at: '2026-12-22T07:52:00Z', durationSec: 53 }, lastWroteAt: '2026-12-24T09:32:00Z', triesSince: 0, waitingCount: 3,
      waiting: [
        { id: 'm1', at: '2026-12-23T06:41:00Z', text: 'Please as soon as possible' },
        { id: 'm2', at: '2026-12-24T06:41:00Z', text: 'Did you find any job vacancy?' },
        { id: 'm3', at: '2026-12-24T09:32:00Z', text: '??' },
      ],
      recentCalls: [
        { id: 'call2', at: '2026-12-22T07:52:00Z', answered: true, by: 'Sathya C' },
        { id: 'call1', at: '2026-12-22T07:50:00Z', answered: false, by: 'Sathya C' },
      ],
    },
    matching: { matches: 0, offers: 0, interviews: 0, openVacancies: 20 },
    interviews: [],
    hits: { count: 0, maxHits: 3, list: [] },
    ...over,
  };
}

export const timelineFixture = {
  events: [
    { kind: 'message', id: 'e1', at: '2026-12-24T09:32:00Z', direction: 'in', by: 'customer', staffName: null, text: 'Did you find any job vacancy?', templateName: null, media: null, status: 'received', failed: false },
    { kind: 'change', id: 'e2', at: '2026-12-23T06:45:00Z', staffName: 'Sathya C', changes: [{ field: 'preferredLocalities', label: 'Preferred areas', from: 'none', to: 'Hebbal' }, { field: 'name', label: 'Name', from: null, to: null }] },
    { kind: 'payment', id: 'e3', at: '2026-12-23T06:15:00Z', type: 'activation', label: '₹99 payment', state: 'received' },
    { kind: 'registered', id: 'e4', at: '2026-12-22T05:22:00Z', staffName: 'Sathya C', code: 'JS-00096' },
  ],
  hasMore: false,
  nextCursor: null,
};

/** The same person under another id and name, for the old screens' tests (call agent list, seniors' pages). */
export function personFixture(role: Parameters<typeof profileFixture>[0], id: string, code: string, name: string, over: Partial<JobSeekerProfile> = {}): JobSeekerProfile {
  const base = profileFixture(role);
  return { ...base, id, code, header: { ...base.header, name, code }, ...over };
}

/** An interview in one state: `marks` sets steps by key; everything else is still to do. */
export function interviewAs(id: string, status: string, business: string, marks: Partial<Record<ProfileInterview['steps'][number]['key'], Partial<ProfileInterview['steps'][number]>>> = {}): ProfileInterview {
  return {
    ...interview, id, status,
    business: { ...interview.business, name: business },
    steps: interview.steps.map((s) => ({ ...s, state: 'todo' as const, at: null, by: null, detail: null, ...marks[s.key] })),
  };
}
