/** A made-up business in the server's shape, for tests only (never shipped to a screen). */
import type { BusinessLink, BusinessProfile, ProfileVacancy } from './api';

const toNumbers = [{ key: 'main', label: 'Main number', last4: '0022' }];

export const link = (over: Partial<BusinessLink> & { kind: BusinessLink['kind'] }): BusinessLink => ({
  state: 'not_sent', button: 'send', sentAt: null, sentBy: null, channel: null, openedAt: null, finishedAt: null, late: false, placementId: null,
  placementCode: null, canSend: true, reason: null, toNumbers, ...over,
});

export const vacancy = (over: Partial<ProfileVacancy> = {}): ProfileVacancy => ({
  id: 'v1', code: 'VC-00016', trade: 'Waiter', roleTitle: null, headcount: 7, filled: 0, salaryMinPaise: 1300000, salaryMaxPaise: 1600000,
  salaryPeriod: 'monthly', status: 'open', createdAt: '2026-12-22T12:00:00Z', state: 'ready', stuck: [], accessBlocker: null,
  paidFor: { state: 'paid', covered: 1, openings: 7 }, jobSeekers: { total: 4, paid: 0 },
  steps: (['confirmed', 'fits', 'offered', 'interview', 'selected', 'fee_paid', 'joined'] as const).map((key, i) => ({ key, state: i === 0 ? 'done' as const : i === 1 ? 'waiting' as const : 'none' as const, at: i === 0 ? '2026-12-22T12:00:00Z' : null, count: i === 1 ? 4 : null })),
  interviews: [], placements: [], ...over,
});

/** `role` decides what the server would leave out: payment amounts are the CEO's only; a link's price is not a total. */
export function businessFixture(role: 'ceo' | 'call_agent' = 'ceo', over: Partial<BusinessProfile> = {}): BusinessProfile {
  const ceo = role === 'ceo';
  const sahana = { id: 's1', name: 'Sahana', active: true };
  return {
    showsMoney: ceo,
    header: {
      id: 'b22', code: 'BZ-00022', name: 'Vedanth Veg Restaurant', verificationStatus: 'verified', verified: true, ready: true, paused: false,
      suspended: false, banned: false, tab: 'waiting', now: { code: 'ask_to_pay', vacancyId: 'v1', trade: 'Waiter', count: 4 },
      chips: (['agreement', 'first_fee', 'vacancies_confirmed', 'interview', 'selected', 'fee_paid', 'joined'] as const).map((key, i) => ({ key, state: i < 3 ? 'done' as const : 'none' as const, count: null })),
      registeredAt: '2026-12-22T12:06:00Z', registeredBy: sahana, activeSince: '2026-12-22T15:32:00Z',
    },
    contact: {
      phone: '+919000000022', whatsappPhone: '+919000000022', personName: 'Murugan S', personRole: 'manager', ownerName: null, language: 'english',
      accountAgent: null, addedBy: sahana, otherNumbers: 0, doNotCall: false, wrongNumber: false,
    },
    about: {
      legalName: null, type: 'restaurant', typeOther: null, sizeBand: null, employeeCount: 30, address: null, area: 'Udupi', pincode: '576101',
      minimumWageZone: 3, gstNumber: '29ABCDE1234F1Z5', fssaiNumber: null, openingTime: null, closingTime: null, workingDays: [], visited: false,
      heardFrom: 'whatsapp', leadChannel: 'phone_call',
    },
    plan: { plan: 'starter', vacancies: 1, people: 7, firstHireFeePaise: 49900, feePercent: 15, gstPercent: 0, noBypassMonths: 12, noBypassPercent: 22.5 },
    promise15: { state: 'running', paidAt: '2026-12-22T15:32:00Z', recordedByHand: false, day: 6, of: 15, daysLeft: 9, deadline: '2027-01-06', turnDowns: 0, turnDownLimit: 2, blocker: null, autoRefund: true },
    doNow: [
      { code: 'ask_to_pay', level: 'next', vacancyId: 'v1', trade: 'Waiter', count: 4, by: null },
      { code: 'assign_account_agent', level: 'next', vacancyId: null, trade: null, count: null, by: null },
    ],
    links: [
      link({ kind: 'agreement', state: 'waiting', button: 'resend', sentAt: '2026-12-22T12:06:00Z', sentBy: 'Sahana', channel: 'whatsapp', openedAt: '2026-12-22T12:08:00Z' }),
      link({ kind: 'first_fee', amountPaise: 49900 }),
      link({ kind: 'selection', placementId: 'p1', placementCode: 'PL-00001', amountPaise: 210000 }),
    ],
    vacancies: [vacancy()],
    placed: [],
    payments: [{ id: 'pay23', code: 'PAY-00023', type: 'first_hire_fee', state: 'received', at: '2026-12-22T15:32:00Z', placementId: null, ...(ceo ? { amountPaise: 49900 } : {}) }],
    refunds: { asked: 0, paidBack: 0 },
    agreement: { version: '1.4', signedAt: '2026-12-22T15:29:00Z', signedName: 'Murugan', signedRole: 'manager', proofMethod: null, noBypassMonths: 12, feePercent: 15, gstPercent: 0, noBypassPercent: 22.5 },
    idAndProofs: { gstSaved: true, fssaiSaved: false, ownerIdResult: null, businessProof: null, addressResult: null },
    fieldVisits: { visits: [], asked: [] },
    reach: { lastReachedAt: null, lastWroteAt: null, waitingChats: 0, triesSinceReached: 0 },
    ...over,
  };
}
