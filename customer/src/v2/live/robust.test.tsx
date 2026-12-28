/**
 * Robustness: every live screen, for each kind of person, on hostile server answers. The answers go through the app's REAL HTTP
 * client and wire mapping (createApiClient + liveCustomerApi + liveStepsApi), so what is tested is what a phone would do.
 *
 *   npx jest src/v2/live/robust.test.tsx                      the quick set
 *   ROBUST_ONLY=J2Home,X5Chat npx jest …                      only these screens
 *   ROBUST_FULL=1 npx jest src/v2/live/robust.test.tsx        every field of every answer null / missing / odd, one by one
 *   ROBUST_OUT=/tmp/x.json                                     writes every finding to a file
 */
import { Component, type ReactNode } from 'react';
import { AppState, Linking, Text } from 'react-native';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiProvider } from '@/api/ApiProvider';
import { createApiClient } from '@/api/client';
import { liveCustomerApi, refreshSession } from '@/api/live';
import { AuthProvider } from '@/auth/AuthProvider';
import { SessionStore } from '@/auth/session';
import { I18nProvider } from '@/i18n';
import { createMemoryStore, secureStorage } from '@/lib/storage';
import { PushBridge } from '@/push/PushBridge';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { AadhaarScanner } from '@/verify/AadhaarScanner';
import { liveStepsApi } from '@/verify/stepsApi';
import { StepsApiProvider } from '@/verify/StepsApiProvider';
import { V2Provider } from '../store';
import { LIVE_SCREENS } from './liveScreens';
import V2Screen from '../../../app/v2/[screen]';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
// The inbox, too, is read through the real client here.
jest.mock('@/push/pushApi', () => {
  const actual = jest.requireActual('@/push/pushApi');
  return { ...actual, defaultPushApi: () => (globalThis as { __push?: unknown }).__push };
});

const FULL = process.env.ROBUST_FULL === '1';
jest.setTimeout(FULL ? 3_600_000 : 120_000);

// ------------------------------------------------------------ good answers, as the contract writes them

const T = '2027-01-05T06:00:00.000Z';
const PAST = '2026-12-20T06:00:00.000Z';
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Row = Record<string, Json>;
type Kind = 'job_seeker' | 'business' | 'referral';
const legal = (documentKey: string) => ({ documentKey, currentVersion: '1.1', acceptedVersion: '1.1', needsReconsent: false });

const config: Json = {
  signInMode: 'pin', pinLength: 4, pinNeedsCode: true, googleSignIn: false, googleClientIds: { android: null, ios: null, web: null }, appleSignIn: false, otpTestMode: false,
  referralLeads: true, workerLeftReports: true, jobsAndPeople: true, appInterviews: true, appPayments: true, smsCodes: false, chat: true, shopSearch: true,
  map: { tiles: 'https://tiles.test/{z}/{x}/{y}.png', credit: '© OpenStreetMap', google: true },
  support: { phone: '+91 80 4567 8900', email: 'help@example.com' },
  company: { legalName: 'LABOURA PRIVATE LIMITED', cin: 'U1', registeredOffice: 'Bengaluru', gstin: null, grievanceOfficer: { name: 'A', phone: '1', email: 'a@b.c' } },
};
const formOptions: Json = {
  languages: { app: ['en'], spokenSuggestions: ['Kannada', 'Hindi'] },
  areas: [{ name: 'Jayanagar', pincode: '560041', latitude: 12.93, longitude: 77.58 }, { name: 'JP Nagar', pincode: '560078', latitude: 12.9, longitude: 77.58 }],
  trades: [{ name: 'Cook', category: 'Food & hotel', alsoCalled: ['chef'], marketSalaryMinPaise: 1800000, marketSalaryMaxPaise: 2600000, minimumWageLevel: 'semi_skilled', legalMinimumPaise: 2571400, paidMaxPaise: 2200000, fresherMaxPaise: 2000000, experiencedMaxPaise: 3500000, experiencedFromYears: 2 }],
  legalMinimumWagePaise: { unskilled: 2337600, semi_skilled: 2571400, skilled: 2828600, highly_skilled: 3111400 }, legalMinimumWageEffectiveFrom: '2026-05-22', salaryDaysPerMonth: 26, adultMinimumAge: 18,
  jobSeeker: { bestTimeToCall: ['09-12'], shiftPreferences: ['day'], jobTypes: ['full_time'], salaryPeriods: ['monthly', 'daily'], maxTrades: 3, wantedExtras: ['food', 'pf_esi'] },
  business: { businessTypes: ['restaurant'], businessTypeGroups: [{ key: 'food', label: 'Food & hospitality', types: [{ value: 'restaurant', label: 'Restaurant' }] }], businessTypeOtherMax: 80, contactRoles: ['owner'], employeeCountBands: ['1-5'], yearsRunningBands: ['0-1'] },
  referral: { types: ['individual', 'business'], individualRoles: ['auto_driver'], rewardPaise: 15000 }, vacancy: { extras: ['food', 'pf_esi'], interviewTypes: ['walk_in'], salaryPeriods: ['monthly'] }, callbackTopics: ['signup'],
};
const jsHome: Json = {
  kind: 'job_seeker', code: 'JS-01234', firstName: 'Ravi', photoUrl: 'https://x.test/p.jpg', status: 'active',
  steps: { phone: true, profile: true, consent: true, selfie: true, idCheck: true, terms: true, payment: true }, currentStep: 'complete', stopped: null,
  idCheck: { lastResult: 'verified', waitingForTeamLead: false, partlyVerified: false, anotherIdRequested: false },
  payment: { state: 'confirmed', amountPaise: 49900, confirmedAt: PAST },
  money: { state: 'first', feePaise: 49900, paidPaise: 9900, leftPaise: 40000, paidAt: PAST, balanceRequest: { paymentId: 'pay-1', amountPaise: 40000 } },
  guarantee: { active: true, day: 12, days: 30, startedAt: PAST, endsAt: T, paidWaitingForId: false }, hits: { count: 1, max: 3 },
  interview: { id: 'iv-1', at: T, businessName: 'Sri Sai', address: 'BTM', latitude: 12.9, longitude: 77.6, replyBy: T, state: 'booked', interviewType: 'in_person', trade: 'Cook', canAskTimeChange: true, timeChangeRequested: false },
  refund: { state: 'due', dueOn: '2027-01-09', paidAt: null, reference: 'R1' }, nextAction: 'wait_for_offer', legal: legal('job_seeker_terms'),
};
const candidate = { firstName: 'Ravi', age: 27, trade: 'Cook', yearsExperience: 3, languages: ['Kannada'], photoUrl: null };
const bizInterview = { id: 'iv-1', vacancyCode: 'VC-1', trade: 'Cook', startsAt: T, endsAt: T, resultOpensAt: T, state: 'upcoming', result: null, resultReason: null, canAskTimeChange: true, timeChangeRequested: false, interviewType: 'in_person', candidate };
const bizHome: Json = {
  kind: 'business', code: 'BZ-1', name: 'Sri Sai Bakery', role: 'owner', branch: null, verificationStatus: 'lead',
  tracker: { phoneVerified: true, agreement: true, visitBooked: true, visitDone: true, approved: true, verified: true }, visit: { state: 'booked', requestedFor: T, agentFirstName: 'Suresh' },
  vacancies: [{ id: 'v-1', code: 'VC-1', trade: 'Cook', headcount: 1, status: 'open', salaryMinPaise: 1800000, salaryMaxPaise: 2000000, salaryPeriod: 'monthly', belowLegalMinimum: false, interviewsUpcoming: 0, placements: 0 }],
  drafts: [{ id: 'd-1', trade: 'Helper', headcount: 2, salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', updatedAt: PAST, belowLegalMinimum: true, legalMinimumPaise: 2000000 }],
  interviews: [bizInterview, { ...bizInterview, id: 'iv-2', state: 'result_due', startsAt: PAST, endsAt: PAST, resultOpensAt: PAST }], paused: false, suspension: null,
  counts: { interviewsUpcoming: 1, placements: 1, workersPlaced: 1 }, nextAction: 'none', legal: legal('business_agreement'),
};
const refHome: Json = {
  kind: 'referral', code: 'RF-1', firstName: 'Manju', paused: false, steps: { terms: true, selfie: true, idCheck: true, upi: true },
  share: { link: 'https://x.test/p/ref/a', qrText: 'https://x.test/p/ref/a', whatsappText: 'Join' }, referred: [{ firstName: 'Ravi', stage: 'joined', since: PAST }],
  money: { rewardPaise: 15000, duePaise: 15000, approvedPaise: 0, paidPaise: 30000, yearTotalPaise: 30000, statement: [{ amountPaise: 15000, status: 'paid', date: PAST, upiReference: 'U1' }] }, nextAction: 'share_link', legal: legal('referral_terms'),
};
const entry = { trade: 'Cook', area: 'BTM', salaryMinPaise: 1800000, salaryMaxPaise: 2000000, salaryPeriod: 'monthly', startsAt: T, interviewType: 'phone', replyDueAt: T, businessName: 'Sri Sai', address: 'BTM', latitude: 12.9, longitude: 77.6, result: 'selected', resultReason: null, selectedSalaryPaise: 1900000, joiningDate: '2027-01-10', hit: false, interviewId: 'iv-1', canReply: true, canAskTimeChange: true, timeChangeRequested: false, cancelReason: null, newStartsAt: T };
const journey: Json = {
  guarantee: { day: 12, of: 30, startsAt: PAST, endsAt: T }, counts: { shared: 1, offers: 1, interviews: 1, hits: 1, hitsMax: 3 },
  entries: ['shared', 'offer', 'offer_declined', 'offer_no_reply', 'interview_booked', 'interview_done', 'interview_missed', 'interview_cancelled', 'interview_rescheduled', 'joined'].map((kind, i) => ({ id: `e-${i}`, kind, at: PAST, ...entry })),
  hits: [{ id: 'h-1', reason: 'offer_declined', at: PAST, interviewId: 'iv-1', reversed: false }],
};
const payments: Json = {
  due: [{ id: 'due-1', kind: 'position_fee', amountPaise: 58882, label: 'PAY-1', payPageToken: 'pay-token-0123456789' }],
  paid: [{ id: 'paid-1', kind: 'placement_fee', amountPaise: 49900, paidAt: PAST, method: 'upi', referenceLast4: '1234', receiptUrl: 'https://x.test/r', invoiceUrl: 'https://x.test/i', code: 'PAY-2' }],
  refunds: [{ id: 'ref-1', amountPaise: 49900, status: 'due', dueBy: T, paidAt: null, referenceLast4: null }], payoutDetails: { type: 'upi', masked: 'ra••@ok', activeFrom: T },
};
const job: Row = { id: 'job-1', trade: 'Cook', roleTitle: 'Tandoor', businessKind: 'restaurant', area: 'BTM', salaryMinPaise: 1800000, salaryMaxPaise: 2000000, shift: 'day', workingHours: '09:00-18:00', weeklyOff: 'Monday', extras: ['food'], distanceKm: 2, fits: false, notes: [{ code: 'distance', distanceKm: 9, limitKm: 8 }, { code: 'pay', payUpToPaise: 1, wantedPaise: 2 }, { code: 'shift', shift: 'night' }, { code: 'start', date: '2027-01-09' }], interest: 'other_side' };
const suitableJobs: Json = { page: 1, pageSize: 20, total: 2, waiting: null, canSayInterested: true, jobs: [job, { ...job, id: 'job-2', fits: true, notes: [], interest: 'none' }], otherOpenings: [{ ...job, id: 'job-3', trade: 'Helper' }], almost: [{ reason: 'pay', jobs: 2, payUpToPaise: 2000000, nearestKm: 3 }] };
const person = { ref: 'ref-1', firstName: 'Deepa', age: 33, trade: 'Cook', yearsExperience: 5, languages: ['Kannada'], distanceKm: 2, shift: 'night', availableFrom: '2027-01-09', wants: ['food'], fits: true, notes: [], interest: 'other_side' };
const people: Json = { page: 1, pageSize: 20, total: 2, waiting: null, people: [person, { ...person, ref: 'ref-2', fits: false, notes: [{ code: 'pay', payUpToPaise: 1, wantedPaise: 2 }] }] };
const meeting = { id: 'm-1', state: 'waiting_seeker', timesOffered: [T], timeChosen: T, payBy: T, startsAt: T, needs: { payment: true, idCheck: true, idWithTeam: false }, plan: 'single', totalPaise: 58882, paid: true };
const matches = (kind: Kind): Json => ({
  matches: ['waiting_business', 'waiting_payment', 'needs_times', 'waiting_seeker', 'accepted', 'booked', 'answer_due', 'check'].map((state, i) => ({
    vacancyId: `v-${i}`, job: { trade: 'Cook', roleTitle: null, area: 'BTM', salaryMinPaise: 1800000, salaryMaxPaise: 2000000, salaryPeriod: 'monthly' },
    ...(kind === 'business' ? { person: { ref: `ref-${i}`, name: 'Deepa Rao' } } : { business: { name: 'Sri Sai', address: 'BTM', area: 'BTM', contactPerson: 'Sai', latitude: 12.9, longitude: 77.6 } }),
    meeting: { ...meeting, id: `m-${i}`, state, paid: state !== 'waiting_payment' },
  })),
});
const plans: Json = { covered: null, plans: [{ plan: 'single', feePaise: 49900, gstPaise: 8982, totalPaise: 58882, gstPercent: 18, people: 1, freeRebookings: 1, replacement: null }, { plan: 'full', feePaise: 300000, gstPaise: 54000, totalPaise: 354000, gstPercent: 18, people: 3, freeRebookings: 1, replacement: { days: 60, times: 2 } }], check: 'done', agreementSigned: true, paymentsOn: true, seekerHours: 24, times: { max: 3, notBefore: T, from: '10:30', to: '18:00' } };
const vacancy: Json = {
  id: 'v-1', code: 'VC-1', trade: 'Cook', role: null, openings: 2, filled: 1, experienceYears: 1, salaryMinPaise: 1800000, salaryMaxPaise: 2000000, salaryPeriod: 'monthly', shift: { id: 's-1', name: 'Day', startTime: '09:00', endTime: '18:00' }, startDate: '2027-01-09', description: 'x', extras: ['food'],
  status: 'open', belowLegalMinimum: true, legalMinimumPaise: 2571400, canEdit: true, canClose: true, canConfirm: true,
  pipeline: [{ candidate, shownAt: PAST, stage: 'joined', interview: { id: 'iv-1', startsAt: PAST, state: 'result_sent', result: 'selected', reason: null }, placement: { joinedOn: '2026-12-22', joiningOn: null, salaryPaise: 1800000 } }],
  interviews: { upcoming: [bizInterview], past: [{ ...bizInterview, id: 'iv-2' }], pastNextBefore: null },
};
const staff: Json = { staff: [{ placementId: 'pl-1', placementCode: 'PL-1', firstName: 'Ravi', trade: 'Cook', vacancyCode: 'VC-1', joinedOn: '2026-12-22', joiningOn: null, salaryPaise: 1800000, state: 'working', guarantee: { plan: 'guarantee', day: 5, of: 60, endsOn: '2027-02-20', replacementsLeft: 2, ended: false }, canReportLeft: true, claim: { state: 'checking', reportedAt: PAST, decisionDueAt: T, replacementDueAt: T } }] };
const workers: Json = { open: true, reasons: { covered: ['left_on_own'], notCovered: ['dismissed'], neverJoined: ['never_joined'] }, reportWithinDays: 7, windowDays: 60, workers: [{ placementId: 'pl-1', placementCode: 'PL-1', workerFirstName: 'Ravi', trade: 'Cook', joinedOn: '2026-12-22', joiningOn: null, neverJoined: false, guaranteeLastDay: '2027-02-20', leftOnEarliest: '2026-12-22', leftOnLatest: '2026-12-28', state: 'can_report' }], reports: [{ id: 'r-1', placementCode: 'PL-1', workerFirstName: 'Ravi', workerLeftOn: '2026-12-25', reason: 'left_on_own', status: 'open', claimDecision: null, reportedAt: PAST }] };
const firstHire: Json = { businessCode: 'BZ-1', required: true, agreementSigned: true, agreementVersion: '1.4', plan: 'starter', upfrontDue: true, planLocked: false, firstHireFeePaise: 49900, laterHireFeePercent: 15, gstPercent: 18, paid: false, paidAt: null, paidOutside: false, payment: { code: 'PAY-1', status: 'pending', amountPaise: 58882, upiUri: 'upi://pay?pa=a@b', qrSvg: '<svg/>' }, refund: { days: 15, turnDowns: 3, after: null }, guarantee: { windowDays: 60, freeReplacements: 2, searchDays: 15 }, firstPlacement: { code: 'PL-1', status: 'active', plan: 'starter', upgradedAt: null, canUpgrade: true, cannotUpgradeReason: null, upgradeDuePaise: 300000, upgradePayment: null } };
const details = (kind: Kind): Json => ({
  profileId: 'p-1', kind, code: 'JS-1', canEdit: true, locked: { minSalary: 'paid' }, pending: { name: { requestedAt: PAST } },
  values: kind === 'business'
    ? { name: 'Sri Sai', legalName: 'Sri Sai', ownerName: 'Sai', contactPersonName: 'Sai', businessType: 'restaurant', shopNumber: '1', street: 'A', landmark: 'B', locality: 'BTM', pincode: '560076', latitude: 12.9, longitude: 77.6, address: 'BTM', openingTime: '09:00', closingTime: '21:00', workingDays: ['mon'], employeeCountBand: '1-5', billingName: 'S', billingAddress: 'B', billingEmail: 'a@b.c' }
    : { name: 'Ravi', dateOfBirth: '1995-04-02', gender: 'male', messageLanguage: 'en', locality: 'BTM', pincode: '560076', latitude: 12.9, longitude: 77.6, travelDistanceKm: 8, preferredLocalities: ['BTM'], trades: [{ trade: 'Cook', yearsExperience: 3 }], availableFrom: '2026-12-30', minSalary: 1500000, maxSalary: 2000000, salaryPeriod: 'monthly', shiftPreference: 'day', jobType: 'full_time', spokenLanguages: ['Kannada'], wantedExtras: ['food'], language: 'en', individualRole: 'auto_driver', type: 'individual' },
});
const inbox: Json = { items: [{ id: 'msg-1', profileId: 'p-1', kind: 'interview_booked', category: 'service', priority: 'normal', title: 'T', body: 'B', deepLink: '/home', data: { interviewId: 'iv-1' }, createdAt: PAST, readAt: null }], nextCursor: 'c2', unreadCount: 1 };
const chat: Json = { assistant: { on: true, agreed: true, company: 'Anthropic' }, team: { open: false, nextOpensAt: T }, unread: 1, chat: { id: 'c-1', status: 'with_staff', messages: [{ id: 'm1', sender: 'customer', text: 'hi', at: PAST, reported: false, name: null }, { id: 'm2', sender: 'assistant', text: 'hi', at: PAST, reported: false, name: null }, { id: 'm3', sender: 'staff', text: 'hi', at: PAST, reported: false, name: 'Asha' }] } };
const document: Json = { key: 'job_seeker_terms', version: '1.1', language: 'en', title: 'Terms', summary: ['One <strong>two</strong>'], summaryHtml: '<p>s</p>', bodyHtml: '<h2>b</h2><p>c</p>', hash: 'h', consents: [{ purpose: 'job_matching', required: true, title: 'Match', description: 'd', withdrawal: 'w' }], signupPermissions: [{ purpose: 'agreement_terms', required: true, title: 'a', description: 'b' }] };
const shopCheck: Json = { state: 'photo', asked: true, canDo: true, reason: 'too_far', placeName: 'Sri Sai', photoKm: 3, placeSearch: true, home: false, calls: { days: ['mon'], from: '09:00', to: '19:00' }, hasPhoto: true, photoUrl: 'https://x.test/a.jpg', proof: { kind: 'gst', last4: '1234' }, proofKinds: ['gst', 'fssai'] };
const registration: Json = { otpRequired: false, maskedPhone: '••••1234', firstName: 'Ravi', jobSeekerCode: 'JS-1', currentStep: 'selfie', steps: { consent: true, selfie: false, idCheck: false, payment: false }, consentGiven: ['job_matching'], idCheck: { waitingForTeamLead: false, lastResult: 'none', partlyVerified: false, anotherIdRequested: false }, stopped: null, waitingForTrade: false, termsAcceptedAt: PAST, reconsent: null, payment: { state: 'pending', amountPaise: 49900, upiReference: 'R', confirmedAt: null, guaranteeEndsAt: null, paymentId: 'p' }, receiptToken: 'r', payPageToken: 'pay-token-0123456789', pageGate: { state: 'open', pass: 'x' } };
const partner: Json = { otpRequired: false, maskedPhone: '••1234', firstName: 'Manju', referralCode: 'RF-1', partnerType: 'individual', currentStep: 'terms', reconsent: null, steps: { terms: { state: 'in_progress' }, selfie: { state: 'not_started' }, id: { state: 'not_started' }, upi: { state: 'not_started' } }, idCheck: { waitingForTeamLead: false, lastResult: 'none' }, stopped: null, payout: null, pageGate: { state: 'open', pass: 'x' } };
const agreement: Json = { businessName: 'Sri Sai', maskedPhone: '••1234', agreementTermsHtml: '<p>a</p>', agreementSummaryHtml: '<p>s</p>', agreementBodyHtml: '<p>b</p>', version: '1.4', ownerName: 'Sai', terms: { feePercent: 15, gstPercent: 18, noBypassMonths: 12, noBypassPenaltyPercent: 50 }, guarantee: { replacementWindowDays: 60, maxFreeReplacements: 2, replacementSearchDays: 15 }, firstHire: { feePaise: 49900, refundDays: 15 }, ownerPhotos: { selfie: false, shop: false, shopKind: 'shop_board', shopKinds: ['shop_board'], smallBusiness: true }, pageGate: { state: 'open', pass: 'x' } };
const paySummary: Json = { paymentOnlyLinkMinutes: 30, type: 'activation', state: 'pending', stopped: false, underReview: false, amountPaise: 49900, upiReference: 'R', confirmedAt: null, pay: { amountPaise: 49900, payeeName: 'LABOURA', upiReference: 'R', upiUri: 'upi://pay?pa=a@b', qrSvg: '<svg/>' }, placement: { candidateFirstName: 'Ravi', agreedSalaryPaise: 1, feePercent: 15, placementFeePaise: 1, gstPercent: 18, gstPaise: 1, firstHireCreditPaise: 1, paymentDueAt: T } };
const session = (kind: Kind): Json => ({ accessToken: 'a', refreshToken: 'r', account: me(kind), linked: [], next: 'home' });

function me(kind: Kind): Json {
  return { id: 'acc-1', phone: '+919876504321', phoneVerified: true, pinSet: true, email: null, displayName: 'Ravi', language: 'en', contactMeConsent: true, status: 'active', signInMethods: ['phone'], lastProfileId: 'p-1', grievanceContact: 'x', profiles: [{ id: 'p-1', kind, role: kind === 'business' ? 'owner' : 'self', code: 'C-1', title: 'Ravi', branchName: null, minimumWageZone: 1 }] };
}

/** The good answer of each address, for one kind of person. The first pattern that fits answers. */
function good(kind: Kind): [string, Json][] {
  const link = { url: `https://app.test/p/register/token-0123456789abcdef`, expiresAt: T };
  return [
    ['GET /config', config], ['GET /me', me(kind)], ['PATCH /me', me(kind)], ['GET /me/form-options', formOptions], ['GET /me/places', { places: [{ name: 'BTM', city: 'Bengaluru', latitude: 12.9, longitude: 77.6 }] }], ['GET /me/places/around', { areas: [{ name: 'BTM', km: 1 }] }],
    ['GET /me/inbox', inbox], ['GET /me/notification-settings', { service: true, jobUpdates: true, promotions: false, quietStart: '21:00', quietEnd: '09:00', dailyCap: 3, serviceLocked: true }],
    ['GET /me/chat', chat], ['GET /me/chat/unread', { unread: 1 }], ['GET /me/callback-requests', [{ id: 'cb-1', topic: 'signup', status: 'open', preferredFrom: '09:00', preferredTo: '12:00', createdAt: PAST, doneAt: PAST }]],
    ['GET /me/deletion', { guaranteeRunning: true, keptByLaw: ['payments'], openRequest: { id: 'x', status: 'requested' }, canDeleteNow: false, blockers: [{ code: 'open_interview', profileKind: kind }] }],
    ['GET /P/home', kind === 'job_seeker' ? jsHome : kind === 'business' ? bizHome : refHome], ['GET /P/journey', journey], ['GET /P/payments', payments], ['GET /P/suitable-jobs', suitableJobs], ['GET /P/matches', matches(kind)],
    ['GET /P/people-counts', { vacancies: [{ vacancyId: 'v-1', suit: 3, theyInterested: 1, youInterested: 1, both: 1 }] }], ['GET /P/details', details(kind)], ['GET /P/hiring', { vacancies: [{ id: 'v-1', code: 'VC-1', trade: 'Cook', role: null, openings: 2, filled: 1, salaryMinPaise: 1, salaryMaxPaise: 2, salaryPeriod: 'monthly', status: 'open', startDate: '2027-01-09', counts: { shown: 1, interviews: 1, selected: 1, joined: 1 } }], interviewsToday: 1, staffUnderGuarantee: 1 }],
    ['GET /P/staff', staff], ['GET /P/workers', workers], ['GET /P/shifts', { shifts: [{ id: 's-1', name: 'Day', startTime: '09:00', endTime: '18:00', label: 'Day', category: 'day' }] }], ['GET /P/first-hire', firstHire], ['GET /P/shop-check', shopCheck],
    ['GET /P/agreement', { signedAt: PAST, version: '1.4', summary: { firstHireFeePaise: 1 }, signedCopyUrl: 'https://x.test/c' }], ['GET /P/team', { members: [{ profileId: 'p-1', firstName: 'Sai', role: 'owner', branchName: null, since: PAST, isMe: true, canRemove: false }] }],
    ['GET /P/referrals', [{ id: 'r-1', firstName: 'Ravi', kind: 'job_seeker', referredAt: PAST, stage: 'joined', next: 'team_will_call', earning: { amountPaise: 15000, status: 'paid', paidAt: PAST, referenceLast4: '1234' } }]],
    ['GET /P/earnings', { rewardPaise: 15000, duePaise: 1, approvedPaise: 1, paidThisYearPaise: 1, lines: [{ firstName: 'Ravi', joinedOn: '2026-12-22', amountPaise: 15000, status: 'paid', paidAt: PAST, referenceLast4: '1234' }], payoutDetails: { type: 'upi', masked: 'ra••' }, changePendingUntil: T }],
    ['GET /P/referral-leads', { open: true, leads: [{ id: 'l-1', firstName: 'Ravi', kind: 'job_seeker', stage: 'with_team', sentAt: PAST }] }], ['GET /P/documents', { documents: [{ kind: 'job_seeker_terms', title: 'Terms', signedAt: PAST, copyUrl: 'https://x.test/c' }] }],
    ['GET /P/permissions', { permissions: [{ purpose: 'job_matching', title: 'a', description: 'b', withdrawal: 'c', required: true, given: true, givenAt: PAST }] }], ['GET /P/legal', { status: legal('job_seeker_terms'), document }],
    ['GET /P/reuse-details', { kind, name: 'Ravi', area: 'BTM', pincode: '560076', latitude: 12.9, longitude: 77.6, businessName: null }],
    ['GET /P/vacancies/*/suitable-people', people], ['GET /P/vacancies/*/matches/*/plans', plans], ['GET /P/vacancies/*', vacancy], ['POST /P/links', link],
    ['POST /auth/pin/start', { state: 'enter_pin', lockedUntil: null, resetByCode: true }], ['POST /auth/pin/code/send', { requestId: 'o', resendAvailableAt: T, resendsLeft: 3 }], ['POST /auth/pin/code/check', { checked: true, found: [{ kind, name: 'Ravi', work: 'Cook', area: 'BTM', photoUrl: null }] }], ['POST /auth/pin/set', session(kind)], ['POST /auth/pin/verify', session(kind)], ['POST /me/signups', { signupId: 's', kind, stage: 'A', withTeam: false }],
    ['GET /registration/*/status', registration], ['GET /registration/*/terms', { jobSeekerCode: 'JS-1', trade: 'Cook', travelDistanceKm: 8, locality: 'BTM', shiftPreference: 'day', jobType: 'full_time', guaranteeFloorPaise: 1, guaranteeDays: 30, amountPaise: 49900, termsAcceptedAt: null, termsVersion: '1' }], ['GET /referral-registration/*/status', partner], ['GET /referral-registration/*/terms', { referralPayoutPaise: 15000, version: '1', termsHtml: '<p>a</p>', summaryHtml: '<p>s</p>', bodyHtml: '<p>b</p>', payoutDetailsCoolingHours: 48, activationFeePaise: 49900 }],
    ['GET /legal/documents/*', document], ['GET /payments/request/*/summary', paySummary], ['GET /consent/*/signed', { signedAt: PAST, signedName: 'Sai', businessName: 'S' }], ['GET /consent/*', agreement], ['GET /payout-accounts/link/*', { valid: true, ownerType: 'job_seeker', ownerName: 'R', maskedPhone: '1' }],
    ['POST /P/suitable-jobs/*/interest', { interest: 'both' }], ['POST /P/vacancies/*/suitable-people/*/interest', { interest: 'you' }], ['POST /me/callback-requests', { id: 'cb' }], ['POST /me/chat', chat], ['POST /P/interviews/*/reply', journey], ['POST /auth/step-up/pin', { purpose: 'x', validUntil: T }], ['POST /P/first-hire', firstHire],
  ];
}

// ------------------------------------------------------------ the hostile server

type Answer = { status?: number; body?: Json; html?: string } | 'never' | 'offline';
type Bend = (key: string, body: Json | undefined) => Answer;
const fine: Bend = (_key, body) => (body === undefined ? { status: 404, body: { statusCode: 404, message: 'Cannot GET' } } : { body });

function server(kind: Kind, bend: Bend, edits: Record<string, Json> = {}) {
  const table = good(kind).map(([pattern, body]) => [new RegExp(`^${pattern.replace('/P/', '/me/profiles/[^/]+/').replace(/\*/g, '[^/]+')}${pattern.startsWith('POST') ? '(/.*)?' : ''}$`), pattern, edits[pattern] ?? body] as const);
  const asked = new Set<string>();
  const fetchImpl = (async (input: string, init: RequestInit = {}) => {
    const path = new URL(String(input)).pathname.replace('/customer-api/v1', '');
    const line = `${init.method ?? 'GET'} ${path}`;
    const hit = table.find(([re]) => re.test(line));
    const key = hit?.[1] ?? line;
    if (hit) asked.add(key);
    const answer = bend(key, hit?.[2]);
    if (answer !== 'never') {
      underWay += 1;
      await new Promise((resolve) => setImmediate(resolve));
      underWay -= 1;
    }
    if (answer === 'offline') throw new TypeError('Network request failed');
    if (answer === 'never') {
      return new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))));
    }
    const status = answer.status ?? 200;
    return { ok: status < 300, status, text: async () => answer.html ?? (answer.body === undefined ? '' : JSON.stringify(answer.body)) } as Response;
  }) as unknown as typeof fetch;
  return { fetchImpl, asked };
}

// ------------------------------------------------------------ what went wrong

interface Finding { screen: string; who: string; what: string; how: string; detail: string }
const findings: Finding[] = [];
const caught: { error: Error; stack: string }[] = [];
const rejected: unknown[] = [];

class Catch extends Component<{ children: ReactNode }, { down: boolean }> {
  state = { down: false };
  static getDerivedStateFromError() {
    return { down: true };
  }
  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    caught.push({ error, stack: info.componentStack ?? '' });
  }
  render() {
    return this.state.down ? <Text testID="crashed">crashed</Text> : this.props.children;
  }
}

// The real process (Jest gives a test a copy of it, and takes unhandled rejections for itself): each one is noted with its page.
const real = (jest.requireActual('vm') as typeof import('vm')).runInThisContext('process') as NodeJS.Process;
const onReject = (reason: unknown) => void rejected.push(reason);
let jestsOwn: NodeJS.UnhandledRejectionListener[] = [];
beforeEach(() => {
  jestsOwn = real.listeners('unhandledRejection') as NodeJS.UnhandledRejectionListener[];
  real.removeAllListeners('unhandledRejection');
  real.on('unhandledRejection', onReject);
});
afterEach(() => {
  real.off('unhandledRejection', onReject);
  for (const own of jestsOwn) real.on('unhandledRejection', own);
});
beforeAll(() => {
  process.env.EXPO_PUBLIC_V2 = '1';
  // Not a jest.spyOn: a spy keeps every message, and there are thousands.
  console.error = () => undefined;
  console.warn = () => undefined;
});
afterAll(() => {
  if (process.env.ROBUST_OUT) (jest.requireActual('fs') as typeof import('fs')).writeFileSync(process.env.ROBUST_OUT, JSON.stringify(findings, null, 1));
});

/** Requests on their way now (one that is never answered does not count). */
let underWay = 0;
/** Until nothing is asked of the server any more: each answer may ask for the next. */
const settle = async () => {
  for (let quiet = 0, i = 0; quiet < 3 && i < 60; i += 1) {
    await act(async () => new Promise<void>((resolve) => setTimeout(resolve, 1)));
    quiet = underWay === 0 ? quiet + 1 : 0;
  }
};

interface Visit { screen: string; kind: Kind; params?: Record<string, string>; signedIn?: boolean }
const nameOf = (v: Visit) => `${v.screen}${v.params ? `?${new URLSearchParams(v.params).toString()}` : ''}`;

async function open(v: Visit, bend: Bend = fine, edits: Record<string, Json> = {}, saved: Record<string, string> = {}) {
  caught.length = 0;
  rejected.length = 0;
  // Every fake keeps what it was called with: thousands of pages would fill the memory.
  jest.clearAllMocks();
  searchParams.current = { screen: v.screen, ...v.params };
  const { fetchImpl, asked } = server(v.kind, bend, edits);
  const storage = createMemoryStore();
  const store = new SessionStore(storage);
  if (v.signedIn !== false) await store.start('token', 'refresh');
  // Forms keep what was typed in the phone's own store.
  for (const [key, value] of Object.entries(saved)) await secureStorage.setItem(key, value);
  const client = createApiClient({ baseUrl: 'https://api.test/customer-api/v1', getToken: () => store.token(), onUnauthorized: () => void store.clear('expired'), fetchImpl });
  const api = liveCustomerApi(client, { device: async () => ({ installationId: 'i', platform: 'android', appVersion: '1' }) });
  (globalThis as { __push?: unknown }).__push = jest.requireActual('@/push/pushApi').livePushApi(client);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  await render(
    <Catch>
      <ApiProvider api={api}>
        <QueryClientProvider client={queryClient}>
          <I18nProvider storage={storage} initialLanguage="en">
            <AuthProvider store={store} storage={storage}>
              <StepsApiProvider api={liveStepsApi('https://api.test', fetchImpl)}>
                <V2Provider>
                  <V2Screen />
                </V2Provider>
              </StepsApiProvider>
            </AuthProvider>
          </I18nProvider>
        </QueryClientProvider>
      </ApiProvider>
    </Catch>,
  );
  await settle();
  return { asked };
}

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };
function walk(node: unknown, see: (n: Node) => void): string {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map((n) => walk(n, see)).join(' ');
  if (!node || typeof node !== 'object') return '';
  see(node as Node);
  return walk((node as Node).children ?? [], see);
}

const BAD_WORDS = /NaN|undefined|\bnull\b|\[object|Invalid Date|Infinity/;

/** What is wrong with what is drawn now. */
function look(v: Visit, how: string, words = true): void {
  const add = (what: string, detail: string) => findings.push({ screen: nameOf(v), who: v.kind, what, how, detail: detail.slice(0, 300) });
  for (const { error, stack } of caught) add('CRASH', `${error.message} @ ${(stack.match(/(?:at|in) (\w+)/g) ?? []).slice(0, 4).join(' < ')} ${(error.stack ?? '').split('\n').filter((l) => /src\//.test(l) && !/robust/.test(l)).slice(0, 2).join(' ').replace(/\s+/g, ' ')}`);
  for (const reason of rejected) add('UNHANDLED', String((reason as Error)?.stack ?? reason).split('\n').slice(0, 4).join(' '));
  if (caught.length === 0) {
    let taps = 0;
    const text = walk(screen.toJSON(), (n) => {
      if (n.props.testID === 'redirect' || (['button', 'link', 'tab', 'checkbox', 'radio', 'switch'].includes(String(n.props.accessibilityRole ?? n.props.role)) && (n.props.accessibilityState as { disabled?: boolean } | undefined)?.disabled !== true)) taps += 1;
    }).trim();
    if (text === '') add('BLANK', '');
    // Sent elsewhere (router.replace) or a page being left counts as a way on.
    else if (taps === 0 && router.replace.mock.calls.length === 0) add('NO WAY OUT', text);
    // Every request was answered, and the page still says it is loading.
    if (/Loading…/.test(text) && !how.startsWith('no answer') && router.replace.mock.calls.length === 0) add('STUCK LOADING', text);
    if (words && BAD_WORDS.test(text)) add('BAD WORDS', (/.{0,50}(?:NaN|undefined|\bnull\b|\[object|Invalid Date|Infinity).{0,40}/.exec(text) ?? [''])[0]);
  }
  caught.length = 0;
  rejected.length = 0;
}

async function check(v: Visit, how: string, bend?: Bend, edits?: Record<string, Json>, words = true) {
  const seen = await open(v, bend, edits);
  look(v, how, words);
  await cleanup();
  return seen;
}

// ------------------------------------------------------------ who opens what

const js = (s: string, params?: Record<string, string>): Visit => ({ screen: s, kind: 'job_seeker', params });
const biz = (s: string, params?: Record<string, string>): Visit => ({ screen: s, kind: 'business', params });
const ref = (s: string, params?: Record<string, string>): Visit => ({ screen: s, kind: 'referral', params });
const VISITS: Visit[] = [
  { ...js('S1Welcome'), signedIn: false }, { ...js('S2Login'), signedIn: false }, { ...js('S2Login', { mode: 'Returning user' }), signedIn: false }, js('S2Login', { add: '1' }), { ...js('X4Privacy'), signedIn: false },
  js('J1Register'), js('J2Home'), js('J8Me'), js('J9Verify'), js('J9Verify', { pay: '1' }), js('J5Requests'), js('J6Interview', { interviewId: 'iv-1' }), js('J7MyJobs'), js('J3Jobs'), js('J4Job', { jobId: 'job-1' }), js('J4Job', { jobId: 'job-3' }), js('J4Job'),
  js('Q1Payment'), js('P1Pay'), js('P1Pay', { pay: 'pay-1' }), js('P1Pay', { pay: 'due-1' }), js('J2fSalaryNudge'), js('J2fSalaryNudge', { first: 'trades', add: 'Helper' }), js('Q3InterviewIssues', { at: T }), js('Q4Appeal'), js('X1Alerts'), js('X2Help'), js('X2Help', { tab: '1' }), js('X5Chat'), js('X3Delete'), js('X4Privacy'),
  biz('B1Register'), biz('B2Home'), biz('B7Account'), biz('B5Hiring'), biz('B6Staff'), biz('B8Setup'), biz('B8Setup', { shop: '1' }), biz('B8Setup', { add: '1' }), biz('B8Setup', { proof: '1' }), biz('Q6Vacancy', { vacancyId: 'v-1' }), biz('Q6Vacancy', { id: 'v-1' }), biz('B3People'), biz('B3People', { vacancyId: 'v-1' }), biz('B4Candidate', { vacancyId: 'v-1', ref: 'ref-1' }), biz('B4Candidate'),
  biz('J9Verify', { for: 'business' }), biz('Q1Payment', { for: 'business' }), biz('P1Pay', { for: 'business' }), biz('P1Pay', { for: 'business', pay: 'due-1' }), biz('J2fSalaryNudge', { for: 'business' }), biz('Q3InterviewIssues', { for: 'business' }), biz('X1Alerts'), biz('X2Help'), biz('X5Chat'), biz('X3Delete'), biz('X4Privacy'),
  ref('R1Register'), ref('R2Home'), ref('R6Me'), ref('R3Refer'), ref('R4Payouts'), ref('R5Ready'), ref('J9Verify', { for: 'referral_partner' }), ref('J2fSalaryNudge', { for: 'referral_partner' }), ref('X1Alerts'), ref('X2Help'), ref('X5Chat'), ref('X3Delete'), ref('X4Privacy'),
];
const only = process.env.ROBUST_ONLY?.split(',');
const VISITED = only ? VISITS.filter((v) => only.includes(v.screen)) : VISITS;

// ------------------------------------------------------------ the bends

const LONG = 'Verylongwordwithoutanyspace'.repeat(20);
/** Every leaf of an answer (the first two rows of each list), as a path. */
function paths(body: Json, at: (string | number)[] = []): (string | number)[][] {
  if (body === null || typeof body !== 'object') return [];
  const rows: [string | number, Json][] = Array.isArray(body) ? body.slice(0, 1).map((x, i) => [i, x]) : Object.entries(body);
  return rows.flatMap(([key, value]) => [[...at, key], ...paths(value, [...at, key])]);
}
const GONE = Symbol('gone');
function edited(body: Json, path: (string | number)[], to: Json | typeof GONE): Json {
  const copy = JSON.parse(JSON.stringify(body)) as Json;
  let at = copy as Record<string | number, Json>;
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, Json>;
  const last = path[path.length - 1]!;
  if (to === GONE) delete at[last];
  else at[last] = to;
  return copy;
}
const valueAt = (body: Json, path: (string | number)[]): Json => path.reduce<Json>((at, key) => (at as Record<string | number, Json>)[key] as Json, body);
function deep(body: Json, change: (value: Json, key: string) => Json | typeof GONE, key = ''): Json {
  if (Array.isArray(body)) return body.map((x) => deep(x, change, key));
  if (body !== null && typeof body === 'object') return Object.fromEntries(Object.entries(body).flatMap(([k, x]) => { const to = x !== null && typeof x === 'object' ? deep(x, change, k) : change(x, k); return to === GONE ? [] : [[k, to as Json]]; }));
  return body;
}
/** Kept as they are: without these the app rightly has nothing to draw (who it is, and which answer it is). */
const KEEP = new Set(['id', 'kind', 'accessToken', 'signInMode', 'jobsAndPeople', 'appInterviews', 'appPayments', 'url', 'ref', 'vacancyId', 'placementId', 'profileId', 'hash', 'key', 'otpRequired',
  // Never empty in the server's own tables (CustomerWorkerLeftReport, BusinessShift).
  'reason', 'startTime', 'endTime']);
const ALL: Record<string, (value: Json, key: string) => Json | typeof GONE> = {
  'every value null': (x, k) => (KEEP.has(k) ? x : null),
  'every value missing': (x, k) => (KEEP.has(k) ? x : GONE),
  'numbers 0': (x) => (typeof x === 'number' ? 0 : x),
  'numbers huge': (x) => (typeof x === 'number' ? 9e15 : x),
  'numbers minus': (x) => (typeof x === 'number' ? -5 : x),
  'unknown words': (x, k) => (typeof x === 'string' && !KEEP.has(k) && !/^https|^upi/.test(x) && !Number.isFinite(Date.parse(x)) ? 'zz_new_value' : x),
  'long words': (x, k) => (typeof x === 'string' && !KEEP.has(k) && !/^https|^upi/.test(x) && !Number.isFinite(Date.parse(x)) ? LONG : x),
  'empty words': (x, k) => (typeof x === 'string' && !KEEP.has(k) ? '' : x),
  'broken dates': (x) => (typeof x === 'string' && /^\d{4}-\d\d-\d\d/.test(x) ? 'soon' : x),
  'all switches the other way': (x, k) => (typeof x === 'boolean' && !KEEP.has(k) ? !x : x),
};
const emptied = (body: Json): Json => (Array.isArray(body) ? [] : body !== null && typeof body === 'object' ? Object.fromEntries(Object.entries(body).map(([k, x]) => [k, emptied(x)])) : body);

// ------------------------------------------------------------ the tests

it('the test itself sees a crash, a rejection nobody handles, a blank page', async () => {
  function Bad(): ReactNode { throw new Error('seen'); }
  await render(<Catch><Bad /></Catch>);
  expect(caught.map((c) => c.error.message)).toEqual(['seen']);
  await cleanup();
  void Promise.reject(new Error('nobody'));
  await settle();
  expect(rejected.map(String)).toEqual(['Error: nobody']);
  caught.length = 0;
  rejected.length = 0;
});

it('every live screen is visited', () => {
  expect([...LIVE_SCREENS].filter((s) => !VISITS.some((v) => v.screen === s))).toEqual([]);
});

describe('every live screen', () => {
  it.each(VISITED.map((v) => [nameOf(v), v.kind, v] as const))('%s (%s): good, whole answers bent, HTTP errors', async (_n, _k, v) => {
    const start = findings.length;
    await check(v, 'good answers');
    for (const [how, change] of Object.entries(ALL)) await check(v, how, (key, body) => (body === undefined ? fine(key, body) : { body: deep(body, (x, k) => (k === 'name' && key.endsWith('/form-options') ? x : change(x, k))) }), {}, how !== 'every value null');
    await check(v, 'every list empty', (key, body) => (body === undefined ? fine(key, body) : { body: key.endsWith('GET /me') ? body : emptied(body) }));
    for (const status of [401, 403, 404, 409, 429, 500, 503]) await check(v, `HTTP ${status}`, (key, body) => (key === 'GET /me' || body === undefined ? fine(key, body) : { status, body: { statusCode: status, message: 'x' } }));
    await check(v, 'HTTP 500, /me too', () => ({ status: 500, html: '<html>Bad gateway</html>' }));
    await check(v, 'HTML with 200', (key, body) => (key === 'GET /me' ? fine(key, body) : { html: '<!doctype html><html></html>' }));
    await check(v, 'HTML with 200, /me too', () => ({ html: '<!doctype html><html></html>' }));
    await check(v, 'an empty body with 200', (key, body) => (key === 'GET /me' ? fine(key, body) : { html: '' }));
    await check(v, 'no network', () => 'offline');
    await check(v, 'no network after sign-in', (key, body) => (key === 'GET /me' ? fine(key, body) : 'offline'));
    await check(v, 'no answer yet', () => 'never');
    await check(v, 'no answer yet after sign-in', (key, body) => (key === 'GET /me' ? fine(key, body) : 'never'));
    expect(findings.slice(start).filter((f) => f.what !== 'BAD WORDS').map((f) => `${f.what} | ${f.how} | ${f.detail}`)).toEqual([]);
  });
});

(FULL ? describe : describe.skip)('one field at a time', () => {
  it.each(VISITED.map((v) => [nameOf(v), v.kind, v] as const))('%s (%s)', async (_n, _k, v) => {
    const start = findings.length;
    const { asked } = await check(v, 'good answers');
    const table = new Map(good(v.kind));
    for (const key of asked) {
      const body = table.get(key)!;
      for (const path of paths(body)) {
        const was = valueAt(body, path);
        const odd: [string, Json | typeof GONE][] = [['null', null], ['missing', GONE]];
        if (typeof was === 'string') odd.push(['unknown', 'zz_new_value']);
        for (const [how, to] of odd) await check(v, `${key} ${path.join('.')} ${how}`, fine, { [key]: edited(body, path, to) });
      }
    }
// A list to read (ROBUST_OUT), not a pass or a fail: the contract never leaves many of these fields out.
    process.stdout.write(findings.slice(start).filter((f) => f.what !== 'BAD WORDS').map((f) => `${f.what} | ${f.screen} | ${f.how}\n`).join(''));
  });
});

type Phone = 'works' | 'refuses';
/** The phone's own parts (browser, UPI app, dialler, settings, clipboard, place, camera): all there, or each one failing. */
function phone(how: Phone) {
  const answer = how === 'works' ? async () => true : async () => { throw new Error('the phone refused'); };
  const { Linking, Share } = jest.requireActual('react-native') as typeof import('react-native');
  for (const [thing, name] of [[Linking, 'openURL'], [Linking, 'openSettings'], [Linking, 'canOpenURL'], [Share, 'share'], [jest.requireMock('expo-clipboard'), 'setStringAsync'], [jest.requireMock('expo-print'), 'printToFileAsync'], [jest.requireMock('expo-sharing'), 'shareAsync'], [jest.requireMock('expo-web-browser'), 'openBrowserAsync'], [jest.requireMock('expo-web-browser'), 'openAuthSessionAsync']] as [Record<string, unknown>, string][]) {
    if (thing[name]) thing[name] = jest.fn(answer);
  }
  const place = jest.requireMock('expo-location') as Record<string, unknown>;
  place.requestForegroundPermissionsAsync = jest.fn(how === 'works' ? async () => ({ granted: true, canAskAgain: true }) : async () => { throw new Error('the phone refused'); });
}
const tappable = (): string[] => {
  const ids = new Set<string>();
  walk(screen.toJSON(), (n) => { if (typeof n.props.testID === 'string' && typeof n.props.onClick === 'function') ids.add(n.props.testID); });
  return [...ids];
};
const sendDown: Bend = (key, body) => (key.startsWith('GET') ? fine(key, body) : { status: 503, html: '<html></html>' });
const sendHtml: Bend = (key, body) => (key.startsWith('GET') ? fine(key, body) : { html: '<html></html>' });

/** Taps every button of a page, each on a page opened anew; then every button that the tap brought (a sheet, a form). */
describe('every button', () => {
  const WAYS: [string, Bend, Phone][] = [['server fine', fine, 'works'], ['server down on send', sendDown, 'works'], ['HTML on send', sendHtml, 'works'], ['the phone refuses', fine, 'refuses']];
  const tap = async (id: string, v: Visit, how: string): Promise<boolean> => {
    const button = screen.queryAllByTestId(id)[0];
    if (!button) return false;
    try {
      await fireEvent.press(button);
      await settle();
    } catch (error) {
      findings.push({ screen: nameOf(v), who: v.kind, what: 'THROWN BY THE TAP', how, detail: String((error as Error).stack).split('\n').slice(0, 3).join(' ') });
    }
    look(v, how);
    return true;
  };
  it.each(VISITED.map((v) => [nameOf(v), v.kind, v] as const))('%s (%s)', async (_n, _k, v) => {
    const start = findings.length;
    phone('works');
    await open(v);
    const first = tappable();
    await cleanup();
    for (const id of first) {
      for (const [how, bend, parts] of WAYS) {
              phone(parts);
        await open(v, bend);
        await tap(id, v, `tap ${id}, ${how}`);
        const brought = how === 'server fine' || FULL ? tappable().filter((x) => !first.includes(x)) : [];
        await cleanup();
        for (const next of brought) {
          await open(v, bend);
          if (await tap(id, v, `tap ${id}, ${how}`)) await tap(next, v, `tap ${id} then ${next}, ${how}`);
          await cleanup();
        }
      }
    }
    expect(findings.slice(start).filter((f) => f.what !== 'BAD WORDS').map((f) => `${f.what} | ${f.how} | ${f.detail}`)).toEqual([]);
  });

  it.each(VISITED.map((v) => [nameOf(v), v.kind, v] as const))('%s (%s): two fast taps send once', async (_n, _k, v) => {
    const start = findings.length;
    phone('works');
    await open(v);
    const first = tappable();
    await cleanup();
    let sent: string[] = [];
    // What is sent is never answered, as on a slow phone line: the second tap comes 30 ms after the first.
    const slow: Bend = (key, body) => { if (key.startsWith('GET')) return fine(key, body); sent.push(key); return 'never'; };
    const twice = async (id: string, how: string): Promise<void> => {
      sent = [];
      const button = screen.queryAllByTestId(id)[0];
      if (!button) return;
      await fireEvent.press(button);
      await act(async () => new Promise<void>((resolve) => setTimeout(resolve, 30)));
      const again = screen.queryAllByTestId(id)[0];
      if (again) await fireEvent.press(again);
      await settle();
      // Marking a message read, or reporting an answer, twice changes nothing.
      const double = sent.filter((key, i) => sent.indexOf(key) !== i && !key.endsWith('/read') && !how.includes('x5-report'));
      if (double.length > 0) findings.push({ screen: nameOf(v), who: v.kind, what: 'SENT TWICE', how, detail: double.join(', ') });
    };
    for (const id of first) {
      await open(v, slow);
      const button = screen.queryAllByTestId(id)[0];
      if (button) { await fireEvent.press(button); await settle(); }
      const brought = tappable().filter((x) => !first.includes(x));
      await cleanup();
      await open(v, slow);
      await twice(id, `two taps on ${id}`);
      await cleanup();
      for (const next of brought) {
        await open(v, slow);
        await fireEvent.press(screen.queryAllByTestId(id)[0]!);
        await settle();
        await twice(next, `tap ${id}, then two taps on ${next}`);
        await cleanup();
      }
    }
    expect(findings.slice(start).filter((f) => f.what === 'SENT TWICE')).toEqual([]);
  });
});

describe('opened from outside', () => {
  const ODD = ['', 'zzz', '%', '../../x', '9'.repeat(400), '{"a":1}', '__proto__', 'constructor', '-1', 'null'];
  it.each(VISITED.map((v) => [nameOf(v), v.kind, v] as const))('%s (%s): a link with odd parameters', async (_n, _k, v) => {
    const start = findings.length;
    for (const odd of ODD) {
      const params = Object.fromEntries(['for', 'pay', 'jobId', 'interviewId', 'vacancyId', 'ref', 'at', 'first', 'add', 'shop', 'proof', 'tab', 'mode', 'state', 'id'].map((key) => [key, odd]));
      await check({ ...v, params: { ...v.params, ...params } }, `odd parameters ${odd.slice(0, 20)}`, fine);
      if (odd !== '') await check({ ...v, params: { ...params, for: v.params?.for ?? '' } }, `odd parameters ${odd.slice(0, 20)}, own kind`, fine);
    }
    expect(findings.slice(start).filter((f) => f.what !== 'BAD WORDS').map((f) => `${f.what} | ${f.how} | ${f.detail}`)).toEqual([]);
  });
});

describe('a half-typed form saved by an older version of the app', () => {
  const OLD: [string, string, Visit, Json][] = [
    ['a vacancy of 1.3.3 (no food, stay or PF yet)', 'laboura_draft_vacancy_v2', biz('B8Setup', { add: '1' }), { trade: 'Cook', fields: { openings: 1, salaryPeriod: 'monthly', salaryMinPaise: 1800000, salaryMaxPaise: null, shiftId: '', startDate: '', experience: '', description: '', ownerTold: false } }],
    ['a vacancy with nothing in it', 'laboura_draft_vacancy_v2', biz('B8Setup', { add: '1' }), { trade: 'Cook', fields: {} }],
    ['a business of 1.3.3', 'laboura_draft_business', biz('B1Register'), { contactName: 'Sai', boardName: 'Sri Sai', staffNeeded: [{ trade: 'Cook', count: 1 }] }],
    ['a job seeker of 1.3.3', 'laboura_draft_job_seeker', js('J1Register'), { fullName: 'Ravi', dateOfBirth: '1995-04-02', trades: [{ trade: 'Cook', otherName: '', years: 3 }] }],
    ['not a form at all', 'laboura_draft_job_seeker', js('J1Register'), [1, 2]],
    ['null', 'laboura_draft_referral_partner', ref('R1Register'), null],
  ];
  it.each(OLD)('%s', async (how, key, v, draft) => {
    const start = findings.length;
    await open(v, fine, {}, { [key]: JSON.stringify(draft) });
    look(v, `saved form: ${how}`);
    await cleanup();
    expect(findings.slice(start).filter((f) => f.what !== 'BAD WORDS').map((f) => `${f.what} | ${f.how} | ${f.detail}`)).toEqual([]);
  });
});

// ------------------------------------------------------------ the phone and the line

const expired = { ok: false, status: 401, text: async () => JSON.stringify({ statusCode: 401, code: 'CUSTOMER_TOKEN_EXPIRED', message: 'x' }) } as Response;

async function signedIn(refreshAnswer: () => Promise<Response>) {
  const store = new SessionStore(createMemoryStore());
  await store.start('old', 'refresh-1');
  const fetchImpl = (async (url: string) => (String(url).endsWith('/auth/refresh') ? refreshAnswer() : expired)) as unknown as typeof fetch;
  const client = createApiClient({ baseUrl: 'https://api.test', getToken: () => store.token(), refresh: () => refreshSession('https://api.test', store, fetchImpl), onUnauthorized: () => void store.clear('expired'), fetchImpl });
  return { store, client };
}

describe('the 15-minute token is renewed on a bad line', () => {
  it('no signal at that moment: the person stays signed in', async () => {
    const { store, client } = await signedIn(async () => { throw new TypeError('Network request failed'); });
    await expect(client.get('/me')).rejects.toMatchObject({ isRetryable: true });
    expect(store.session()?.refreshToken).toBe('refresh-1');
  });
  it('the server is restarting (503): the person stays signed in', async () => {
    const { store, client } = await signedIn(async () => ({ ok: false, status: 503, text: async () => '<html></html>' }) as Response);
    await expect(client.get('/me')).rejects.toMatchObject({ isRetryable: true });
    expect(store.session()).not.toBeNull();
  });
  it('the server says the renewal is over: signed out, as before', async () => {
    const { store, client } = await signedIn(async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ code: 'CUSTOMER_REFRESH_INVALID', message: 'x' }) }) as Response);
    await expect(client.get('/me')).rejects.toBeTruthy();
    expect(store.session()).toBeNull();
  });
  it('a renewal nobody answers ends by itself', async () => {
    jest.useFakeTimers();
    let signal: AbortSignal | null | undefined;
    const store = new SessionStore(createMemoryStore());
    await store.start('old', 'refresh-1');
    const asked = refreshSession('https://api.test', store, ((_u: string, init: RequestInit) => { signal = init.signal; return new Promise((_r, no) => init.signal?.addEventListener('abort', () => no(Object.assign(new Error('Aborted'), { name: 'AbortError' })))); }) as unknown as typeof fetch).catch(() => 'ended');
    await jest.advanceTimersByTimeAsync(30_000);
    jest.useRealTimers();
    expect(signal?.aborted).toBe(true);
    await asked;
  });
});

it('an answer that starts and never ends is given up like any other', async () => {
  jest.useFakeTimers();
  const stalled = (async (_u: string, init: RequestInit) => ({ ok: true, status: 200, text: () => new Promise((_r, no) => init.signal?.addEventListener('abort', () => no(Object.assign(new Error('Aborted'), { name: 'AbortError' })))) }) as unknown as Response) as unknown as typeof fetch;
  const client = createApiClient({ baseUrl: 'https://api.test', getToken: () => null, onUnauthorized: () => undefined, fetchImpl: stalled });
  let said: unknown = 'still waiting';
  void client.get('/me').then(() => (said = 'answered'), (error) => (said = error));
  await jest.advanceTimersByTimeAsync(60_000);
  jest.useRealTimers();
  expect(said).toMatchObject({ isNetworkError: true });
});

it('a page of another program (HTML with 200) is an error, not an answer', async () => {
  const client = createApiClient({ baseUrl: 'https://api.test', getToken: () => null, onUnauthorized: () => undefined, fetchImpl: (async () => ({ ok: true, status: 200, text: async () => '<html></html>' }) as Response) as unknown as typeof fetch });
  await expect(client.get('/me')).rejects.toMatchObject({ isRetryable: true });
});

it('reading the push token once does not read it again without end', async () => {
  const push = jest.requireMock('expo-notifications');
  let heard: ((token: unknown) => void) | null = null;
  let reads = 0;
  push.getPermissionsAsync.mockResolvedValue({ status: 'granted' });
  push.addPushTokenListener.mockImplementation((listener: (token: unknown) => void) => { heard = listener; return { remove: () => { heard = null; } }; });
  // As expo-notifications 58.1.7 does on both phones: reading the phone's own token also sends the "token" event
  // (PushTokenModule.kt: promise.resolve(token); onNewToken(token). PushTokenModule.swift: didRegister).
  push.getExpoPushTokenAsync.mockImplementation(async (options: { devicePushToken?: unknown }) => {
    if (!options.devicePushToken && reads < 50) { reads += 1; setTimeout(() => heard?.({ type: 'android', data: 'same' }), 0); }
    return { type: 'expo', data: 'ExponentPushToken[x]' };
  });
  const put = jest.fn(async () => undefined);
  const page = await renderWithApp(<PushBridge api={{ putDevice: put } as never} />, { api: fakeApi(), account: account({ profiles: [jsProfile] }) });
  await waitFor(() => expect(put).toHaveBeenCalled());
  await act(async () => new Promise<void>((resolve) => setTimeout(resolve, 300)));
  await page.unmount();
  expect(reads).toBeLessThanOrEqual(2);
  expect(put.mock.calls.length).toBeLessThanOrEqual(3);
});

it('back from the phone settings with the camera allowed, the camera opens', async () => {
  // The real hook of expo-modules-core on a pretend phone.
  let allowed = false;
  const now = async () => ({ granted: allowed, status: allowed ? 'granted' : 'denied', canAskAgain: false, expires: 'never' });
  const { createPermissionHook } = jest.requireActual('expo-modules-core');
  (jest.requireMock('expo-camera') as { useCameraPermissions: unknown }).useCameraPermissions = createPermissionHook({ getMethod: now, requestMethod: now });
  const states: ((state: string) => void)[] = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, listener: (state: string) => void) => { states.push(listener); return { remove: () => undefined }; }) as never);
  Linking.openSettings = jest.fn(async () => undefined);
  await renderWithApp(<AadhaarScanner onText={jest.fn()} onCancel={jest.fn()} />, { api: fakeApi() });
  await fireEvent.press(await screen.findByTestId('qr-start'));
  await fireEvent.press(await screen.findByTestId('qr-settings'));
  allowed = true;
  await act(async () => { for (const tell of states) tell('active'); });
  expect(await screen.findByTestId('qr-camera')).toBeTruthy();
});
