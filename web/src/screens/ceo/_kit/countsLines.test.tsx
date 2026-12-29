import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { HOME_COUNTS, PEOPLE_COUNTS, CALL_COUNTS } from '../../../i18n/tileWords';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import BusinessesList from '../C-Businesses/LegacyBusinesses';
import CallCenter from '../C-CallCenter';
import FieldOps from '../C-FieldOps';
import JobSeekersList from '../JobSeekers/LegacyJobSeekers';
import CommandCenter from '../Main';

/**
 * Owner, 27 Dec 2026 (Build 2, "Plain words"): under EVERY number tile there is one short grey line that says what the number counts.
 * The same line component (CountsLine) is used everywhere. This test opens Home, Job seekers, Businesses, Calls and Field, finds every
 * tile on the page and checks that each one carries its grey line; then it checks the wording of the lines the owner named.
 */
vi.setConfig({ testTimeout: 20_000 });

const NOW = new Date('2026-12-27T13:00:00Z');
const near = { count: 3, atStakePaise: 100000, buckets: { '0-5': 3, '6-10': 0, '11-15': 0 } };
const switchesOn = { outcomeGate: true, inboxScreen: false, floodMode: false, automaticHits: true, idCheck: true };

const homeRoutes = {
  'GET /ceo/command-center/money': {
    activationPaise: 99800, activationCount: 2, placementFeePaise: 800000, placementCount: 1, gstPaise: 144000, grossPaise: 899800, refundsPaidPaise: 49900, netPaise: 849900,
    receivedInclGstPaise: 1043800, changePercent: 18, refundExposure: { owedNowPaise: 849900, owedNowCount: 2, atRiskPaise: 249500, totalPaise: 1099400 },
    payouts: { duePaise: 40000, dueCount: 2, referralDueCount: 1, failedCount: 1 }, bankNotLinked: { count: 29, paise: 527100 },
  },
  'GET /ceo/command-center/pipeline': {
    jobSeekers: { registered: 412, stuckBeforePaying: 92, paid: 320, paidPercent: 78, offered: 96, accepted: 52, declined: 44, acceptedPercent: 54, joined: 40, joinedPercent: 77, closeToRefund: near },
    businesses: { fieldVisits: 88, signedUp: 58, vacanciesAdded: 40, openingsAdded: 58, openNow: { vacancies: 20, people: 53 }, filled: 40, fillPercent: 69, droppedOut: 5, replacingNow: 4, closeToRefund: near },
    windowDays: 15,
  },
  'GET /ceo/command-center/verticals': {
    jobSeekers: { activeInPool: 128, nearRefund: 5, atTwoHits: 3, waitingOnKyc: 14 },
    referrals: { partners: 22, individual: 15, business: 7, referredJoined: 9, payoutsDueCount: 6, payoutsDuePaise: 120000 },
    businesses: { active: 54, signedInRange: 3, geofenceFlagged: 1, topArea: 'Koramangala' },
    vacancies: { open: 12, positions: 20, over15Days: 3, replacements: 2, averageDaysToFill: 9 },
    placements: { working: 37, replacing: 4, paused: 1, cleared: 18 },
    payments: { receivedInclGstPaise: 53700000, failed: 2, processing: 3, settled: 360 },
    refunds: { waiting: 4, waitingPaise: 1987800, businessCount: 2, businessPaise: 1888000, jobSeekerCount: 2, jobSeekerPaise: 99800, oldestDays: 2 },
    callCenter: { callsMade: 63, madePickedUp: 24, connectPercent: 38, incomingPickedUp: 9, missedPeople: 7, missedRings: 11, missedWaiting: 5, missedWaitingRings: 8 },
    fieldOps: { visitsToday: 14, vacanciesThisWeek: 9, geofenceToday: 1, agentsInField: 3 },
    team: { accounts: 11, twoFactorOnAllManagement: true, invitesPending: 2, signedInNow: 7 },
    staffStarted: { started: 3, expected: 5 },
  },
  'GET /ceo/command-center/insights': { revenueByWeek: [], joinedByWeek: [], supplyDemand: [], shortTrades: [], team: { callAgents: [], fieldAgents: [] }, openVacanciesByArea: [], openVacanciesTotal: 0, activity: [], pricing: { activationFeePaise: 49900, guaranteeDays: 30, placementFeePercent: 50, gstPercent: 18, replacementWindowDays: 60, replacementSearchDays: 15, referralPayoutPaise: 20000, effectiveFrom: '2026-10-20T00:00:00Z' } },
  'GET /growth/money-under-guarantee': { range: { from: '2026-12-01', to: '2026-12-27', total: { receivedPaise: 1043800, couldGoBackPaise: 600000, safelyEarnedPaise: 443800, refundedPaise: 0 } }, asOfNow: { total: { receivedPaise: 0, couldGoBackPaise: 0, safelyEarnedPaise: 0, refundedPaise: 0 } } },
  'GET /ceo/scoreboard': { date: '2026-12-27', leads: 12, newLeads: 9, closed: 3, closedDefinition: 'job_seeker_paid_499', couldNotClose: 9, couldNotCloseReasons: [], couldNotCloseNoReason: 0, businessesOnboarded: 2, businessesStaffed: 1, revenueTodayPaise: 149700 },
  'GET /hr/today': { attendance: { signedIn: 4, onLeave: 1, notIn: 1 } },
  'GET /matches/overview': { openVacancies: 10, sameWork: { none: 6, oneOrTwo: 3, threeOrMore: 1 }, withRelated: { none: 2, oneOrTwo: 3, threeOrMore: 5 }, stuck: { ownerNotConfirmed: { vacancies: 3, oldestDays: 6 }, businessCheckOrPayment: { vacancies: 10, oldestDays: 4 } }, peopleWithoutVacancy: [], recruitFor: [], askToRaise: { businesses: 2, gapFromPaise: 100000, gapToPaise: 500000 } },
  'GET /growth/days-to-first-interview/summary': { minDays: 10, waitingCount: 7, waitingAnyDays: 30, oldestDays: 14 },
  'GET /system/status/details': { status: 'healthy', components: [{ name: 'PostgreSQL Database', status: 'healthy' }] },
  'GET /attendance/live': { asOf: '2026-12-27T13:00:00Z', counts: {}, people: [] },
  'GET /complaints/summary': { open: 0, overdue: 0, toAcknowledge: 0, escalated: 0 },
  'GET /notifications/bell': { openCount: 0, unseenCount: 0, todoCount: 0, infoCount: 0, latest: [], doneToday: [], asOf: '2026-12-27T13:00:00Z' },
  'GET /login-codes/pending': [],
  'GET /review-flags': [],
  'GET /refunds/due': [],
};

const jobSeekerRoutes = {
  'GET /ceo/job-seekers': { rows: [], total: 0, page: 1, pageSize: 25, summary: { activeInPool: 1, registeredNotPaid: 2, waitingOnKyc: 14, paidWaitingForId: 2, withinFiveDaysOfRefund: 0, atTwoOfThreeHits: 3, deactivatedThisMonth: 0, banned: 0 }, trades: [] },
  'GET /ceo/job-seekers/areas': { areas: [] },
  'POST /app-signups/labels': {},
  'GET /runtime-switches/mine': switchesOn,
};

const businessRoutes = {
  'GET /ceo/businesses': {
    rows: [], total: 0, page: 1, pageSize: 25, byType: [], byArea: [], facets: { agents: [], areas: [], types: [] },
    summary: { active: 8, signedThisMonth: 3, noDocuments: 2, hiredMoreThanOnce: 0, flags: 1, revisitsDueThisWeek: 4, repeatPercent: 0, withPlacements: 0 },
  },
  'POST /app-signups/labels': {},
};

const callRoutes = {
  'GET /ceo/quality/by-type': { range: { from: '2026-12-27', to: '2026-12-27' }, teams: [] },
  'GET /ceo/call-center': {
    summary: { made: 63, madePickedUp: 24, connectPercent: 38, incomingPickedUp: 9, missedPeople: 4, missedRings: 6, missedNotReturned: 1, missedNotReturnedRings: 2, missedNotReturnedToday: 1, averageTalkSeconds: 250, agentsIdleNow: 1 },
    rows: [], missed: [], recordings: [], followUps: [], stuck: [], agents: [],
  },
  'GET /telephony/missed-calls': { now: '2026-12-27T06:30:00Z', rows: [], counts: { nobody: 0, with_agent: 0, called_back: 0 }, rings: { nobody: 0, with_agent: 0, called_back: 0 }, agents: [] },
};

const fieldRoutes = {
  'GET /ceo/field-ops': {
    summary: { visits: 3, onboarded: 1, vacancies: 4, visitToOnboardPercent: 33, geofenceMismatches: 1, openFlags: 2 },
    fieldFlagKinds: ['visit_short'], visits: [], visitsTotal: 0, visitsCut: false, proofTotal: 0, agentsNow: [], proof: [], rows: [], requests: [], revisitsDue: [], revisits: [], agents: [],
  },
};

/**
 * Home's section 1 tiles (owner, locked 27 Dec 2026) carry no grey line on the tile: it is in the box a tile opens when tapped
 * (checked in Main/LeadsTile.test.tsx and below).
 */
const SECTION1_TILE = '.s1-tile';

/** Every number tile on a page: the StatTile, the Home stages, the "every part of the business" cards and the small money tiles. */
const TILE = '.lb-stat, .stage, .vcard, .ceo-mini';

interface Case {
  name: string;
  routes: Record<string, unknown>;
  screen: ReactElement;
  path: string;
  /** A tile that shows once the page has loaded. */
  ready: () => Promise<unknown>;
  /** At least this many tiles are on the page. */
  tiles: number;
  /** The tiles whose grey line the owner named: [tile text, grey line]. */
  lines: Array<[RegExp, string]>;
}

const cases: Case[] = [
  {
    name: 'Home',
    routes: homeRoutes,
    screen: <CommandCenter />,
    path: '/ceo',
    ready: async () => {
      const box = await screen.findByTestId('ceo-home-eight');
      await waitFor(() => expect(within(box).getByTestId('h8-staff')).toHaveTextContent(/\d/));
      await screen.findByTestId('cc-under-guarantee');
      await screen.findByRole('link', { name: /Job Seekers.*128/s });
    },
    tiles: 19,
    lines: [
      [/Money earned/, HOME_COUNTS.moneyEarned],
      [/Registered, not paid/, HOME_COUNTS.registeredNotPaid],
      [/Meeting fixed/, HOME_COUNTS.meetingFixed],
      [/Shop visits/, HOME_COUNTS.shopVisits],
      [/in pool \(paid, free to match\)/, HOME_COUNTS.inPool],
    ],
  },
  {
    name: 'Job seekers',
    routes: jobSeekerRoutes,
    screen: <JobSeekersList />,
    path: '/ceo/job-seekers',
    ready: async () => {
      await screen.findByRole('button', { name: /^[^A-Za-z]*ID not checked/ });
      await waitFor(() => expect(document.querySelector('.lb-stat[aria-busy="true"]')).toBeNull());
    },
    tiles: 7,
    lines: [
      [/In pool \(paid, free to match\)/, PEOPLE_COUNTS.jsPool],
      [/Registered, not paid/, PEOPLE_COUNTS.jsRegisteredNotPaid],
      [/^[^A-Za-z]*ID not checked/, PEOPLE_COUNTS.jsIdNotChecked],
      [/^[^A-Za-z]*Paid, ID not checked/, PEOPLE_COUNTS.jsPaidIdNotChecked],
      [/No-shows 2 of 3/, PEOPLE_COUNTS.jsNoShows],
    ],
  },
  {
    name: 'Businesses',
    routes: businessRoutes,
    screen: <BusinessesList />,
    path: '/ceo/businesses',
    ready: async () => {
      await screen.findByRole('button', { name: /Verified businesses/ });
    },
    tiles: 6,
    lines: [
      [/Verified businesses/, PEOPLE_COUNTS.bzVerified],
      [/Signed the agreement this month/, PEOPLE_COUNTS.bzSignedMonth],
      [/Shop revisits due this week/, PEOPLE_COUNTS.bzRevisits],
    ],
  },
  {
    name: 'Calls',
    routes: callRoutes,
    screen: <CallCenter />,
    path: '/ceo/call-center',
    ready: async () => {
      await waitFor(() => expect(screen.getByText('4m 10s')).toBeInTheDocument());
    },
    tiles: 8,
    lines: [
      [/^\d+Calls we made(?!: picked)/, CALL_COUNTS.made],
      [/Calls we made: picked up/, CALL_COUNTS.madePickedUp],
      [/Calls to us: picked up/, CALL_COUNTS.toUsPickedUp],
      [/Calls to us: missed, people/, CALL_COUNTS.toUsMissed],
      [/\dMissed calls waiting, all days/, CALL_COUNTS.missedWaiting],
      [/Average talk time/, CALL_COUNTS.talk],
    ],
  },
  {
    name: 'Field',
    routes: fieldRoutes,
    screen: <FieldOps />,
    path: '/ceo/field-ops',
    ready: async () => {
      await screen.findByRole('button', { name: /Registered on a visit/ });
    },
    tiles: 6,
    lines: [
      [/Shop visits/, CALL_COUNTS.visits],
      [/Registered on a visit/, CALL_COUNTS.registeredOnVisit],
      [/Visits that ended in a registration/, CALL_COUNTS.visitRate],
      [/GPS far from the shop/, CALL_COUNTS.gpsFar],
    ],
  },
];

describe.each(cases)('Grey "what this counts" line: $name (27 Dec 2026)', (c) => {
  it('every tile on the page carries its grey line, in the one shared style', async () => {
    signInAs('ceo');
    mockApi(c.routes);
    const { container } = renderScreen(c.screen, { portal: 'ceo', path: c.path, now: NOW });
    await c.ready();
    const tiles = Array.from(container.querySelectorAll<HTMLElement>(TILE)).filter((t) => !t.matches(SECTION1_TILE));
    expect(tiles.length).toBeGreaterThanOrEqual(c.tiles);
    const without = tiles.filter((t) => !t.querySelector('[data-counts]')?.textContent?.trim()).map((t) => (t.textContent ?? '').slice(0, 60));
    expect(without).toEqual([]);
    // One style everywhere: the shared class, and one line only (a plain sentence, no list).
    for (const t of tiles) {
      const lines = t.querySelectorAll('[data-counts]');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toHaveClass('ceo-counts');
    }
  });

  it('says in plain words what the named tiles count', async () => {
    signInAs('ceo');
    mockApi(c.routes);
    const { container } = renderScreen(c.screen, { portal: 'ceo', path: c.path, now: NOW });
    await c.ready();
    const tiles = Array.from(container.querySelectorAll<HTMLElement>(TILE));
    for (const [label, line] of c.lines) {
      const tile = tiles.find((t) => label.test(t.textContent ?? ''));
      expect(tile, String(label)).toBeTruthy();
      expect(tile?.querySelector('[data-counts]')?.textContent, String(label)).toBe(line);
    }
  });
});

describe('Tiles for a switched-off feature stay hidden (27 Dec 2026)', () => {
  it('Job seekers: no tile and no grey line for the ID check or the automatic no-show rule while their switches are off', async () => {
    signInAs('ceo');
    mockApi({ ...jobSeekerRoutes, 'GET /runtime-switches/mine': { ...switchesOn, automaticHits: false, idCheck: false } });
    const { container } = renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers', now: NOW });
    await screen.findByRole('button', { name: /^[^A-Za-z]*Registered, not paid/ });
    await waitFor(() => expect(document.querySelector('.lb-stat[aria-busy="true"]')).toBeNull());
    expect(screen.queryByRole('button', { name: /^[^A-Za-z]*ID not checked/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^[^A-Za-z]*No-shows 2 of 3/ })).toBeNull();
    const text = container.textContent ?? '';
    expect(text).not.toContain(PEOPLE_COUNTS.jsIdNotChecked);
    expect(text).not.toContain(PEOPLE_COUNTS.jsNoShows);
  });
});

describe('Home section 1: the grey line is in the box a tile opens (27 Dec 2026)', () => {
  it('every one of the seven tiles opens a box that says what its numbers count', async () => {
    signInAs('ceo');
    mockApi(homeRoutes);
    const { container } = renderScreen(<CommandCenter />, { portal: 'ceo', path: '/ceo', now: NOW });
    await screen.findByTestId('ceo-home-eight');
    // Inyora's tile has its own list under the grid (Main/InyoraTile.test.tsx).
    const tiles = Array.from(container.querySelectorAll<HTMLElement>(SECTION1_TILE)).filter((t) => t.dataset.testid !== 'h8-inyora-box');
    expect(tiles).toHaveLength(7);
    for (const t of tiles) {
      await userEvent.click(within(t).getByRole('button'));
      const lines = screen.getByTestId('h8-tile-box').querySelectorAll('[data-counts]');
      expect(lines.length, t.textContent ?? '').toBeGreaterThan(0);
    }
  });
});
