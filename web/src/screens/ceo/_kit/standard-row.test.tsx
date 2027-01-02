import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lastCallLine, lastChatLine, lastContactLines } from '../../../lib/lastContact';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { listPage, seeker } from '../../call-agent/_lists/fixtures';
import MyJobSeekers from '../../call-agent/CA-MyJobSeekers/LegacyMyJobSeekers';
import JobSeekersList from '../JobSeekers/LegacyJobSeekers';
import BusinessesList from '../C-Businesses/LegacyBusinesses';
import VacanciesList from '../C-Vacancies';
import InterviewsList from '../C-Interviews';

/** WP7 (23 Dec 2026): one standard row — last call and last chat line on the Job seekers, Businesses, Vacancies, Interviews and call agent lists. */
const NOW = new Date('2026-12-23T06:30:00Z');
const common = { 'GET /login-codes/pending': [], 'GET /review-flags': [], 'GET /refunds/due': [], 'GET /app-signups/labels': {} };
beforeEach(() => localStorage.setItem('laboura_list_view', 'cards'));

const contact = {
  call: { at: '2026-12-23T05:40:00Z', direction: 'out' as const, answered: true, by: 'Sneha' },
  chat: { from: 'them' as const, at: '2026-12-22T09:00:00Z', text: 'Can I come tomorrow?' },
};

describe('the last contact lines', () => {
  it('say who called, when, and the last chat line; an older answer shows nothing, no record says none', () => {
    expect(lastCallLine(contact, NOW)).toBe('Last call: Today 11:10 AM · Sneha called, answered');
    expect(lastChatLine(contact, NOW)).toContain('Last chat: They · 22 Dec');
    expect(lastChatLine(contact, NOW)).toContain('Can I come tomorrow?');
    expect(lastContactLines(undefined)).toEqual([]);
    expect(lastContactLines({ call: null, chat: null })).toEqual(['Last call: none yet', 'Last chat: none']);
    expect(lastCallLine({ call: { at: '2026-12-23T05:40:00Z', direction: 'in', answered: true, by: null }, chat: null }, NOW)).toContain('they called');
  });
});

describe('Job seekers, Businesses, Vacancies and Interviews show the standard row', () => {
  // The cards read the real clock, and the fixtures are dated 23 Dec: pin it, or "Today" turns into a date after midnight IST.
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('Job seekers (CEO): the card has last call and chat, the name opens the person page', async () => {
    const row = { id: 'js1', code: 'JS-00231', name: 'Ramesh Kumar', phone: '+919845012412', trade: 'Cook', salaryMinPaise: 1400000, salaryMaxPaise: 1600000, salaryPeriod: 'monthly', status: 'active', hits: 1, maxHits: 3, kyc: 'verified', paidAt: null, guaranteeDaysLeft: 4, registeredAt: '2026-12-01T06:00:00Z', registeredBy: 'Sneha', locality: 'Bommanahalli', pincode: '560068', lastContact: contact };
    mockApi({ ...common, 'GET /ceo/job-seekers': { rows: [row, { ...row, id: 'js2', code: 'JS-00232', name: 'Old Server', lastContact: undefined }], total: 2, page: 1, pageSize: 25, summary: {}, trades: [] } });
    signInAs('ceo');
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers', now: NOW });
    const [card, older] = await screen.findAllByTestId('record-card');
    expect(card).toHaveTextContent('Last call: Today 11:10 AM · Sneha called, answered');
    expect(card).toHaveTextContent('Can I come tomorrow?');
    expect(older).not.toHaveTextContent('Last call');
    await userEvent.click(within(card!).getByRole('button', { name: /Ramesh Kumar/ }));
    const panel = await screen.findByTestId('record-panel');
    expect(within(panel).getByText('Last chat')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Open full page →' })).toHaveAttribute('href', '/ceo/person/js1');
  });

  it('Job seekers (Team Lead): same row, own portal link', async () => {
    const row = { id: 'js1', code: 'JS-00231', name: 'Ramesh Kumar', phone: '******2412', trade: 'Cook', salaryMinPaise: 1, salaryMaxPaise: 2, salaryPeriod: 'monthly', status: 'active', hits: 0, maxHits: 3, kyc: 'none', paidAt: null, guaranteeDaysLeft: null, registeredAt: '2026-12-01T06:00:00Z', registeredBy: null, lastContact: { call: null, chat: contact.chat } };
    mockApi({ ...common, 'GET /team-lead/job-seekers': { rows: [row], total: 1, page: 1, pageSize: 25, summary: {}, trades: [] }, 'GET /team-lead/job-seekers/areas': { areas: [] } });
    signInAs('team_lead');
    renderScreen(<JobSeekersList />, { portal: 'team-lead', path: '/team-lead/job-seekers', now: NOW });
    const [card] = await screen.findAllByTestId('record-card');
    expect(card).toHaveTextContent('Last call: none yet');
    expect(card).toHaveTextContent('Can I come tomorrow?');
  });

  it('Businesses (Manager): last call and chat, no rupee amount', async () => {
    const b = { id: 'b1', code: 'BZ-00012', name: 'Sri Sai Tea Stall', type: 'tea_shop', area: 'JP Nagar', status: 'verified', noDocuments: false, accountAgent: 'Ravi K', openVacancies: 0, openPositions: 0, placements: 1, lastVisitAt: null, flags: [], createdAt: '2026-12-01T06:00:00Z', lastContact: contact };
    mockApi({ ...common, 'GET /manager/businesses': { rows: [b], total: 1, page: 1, pageSize: 25, summary: {}, byType: [], byArea: [], facets: { agents: [], areas: [], types: [] } }, 'GET /manager/businesses/areas': { areas: [] } });
    signInAs('manager');
    renderScreen(<BusinessesList />, { portal: 'manager', path: '/manager/businesses', now: NOW });
    const [card] = await screen.findAllByTestId('record-card');
    expect(card).toHaveTextContent('Last call: Today 11:10 AM');
    expect(card).not.toHaveTextContent('₹');
    await userEvent.click(within(card!).getByRole('button', { name: /Sri Sai Tea Stall/ }));
    expect(within(await screen.findByTestId('record-panel')).getByRole('link', { name: 'Open full page →' })).toHaveAttribute('href', '/manager/business-page/b1');
  });

  it('Vacancies (Manager register): the business last call and chat on the card, and a link to the business page', async () => {
    const v = { id: 'v1', code: 'VC-00087', trade: 'Cook', role: 'Cook', headcount: 2, filled: 0, business: { id: 'b1', name: 'Sri Sai Tea Stall', locality: 'JP Nagar' }, area: 'JP Nagar', salaryMinPaise: 1400000, salaryMaxPaise: 1600000, belowLegalMinimum: false, replacement: false, openDays: 3, matches: 4, shown: 1, interviews: 0, status: 'open', lastContact: contact };
    mockApi({ ...common, 'GET /manager/vacancies': { rows: [v], total: 1, page: 1, pageSize: 25, summary: {}, whyOpen: { shortTrades: [], slowOwners: [], slowOwnerCount: 0 }, timeToFillByTrade: [], facets: { trades: [], areas: [] } } });
    signInAs('manager');
    renderScreen(<VacanciesList />, { portal: 'manager', path: '/manager/vacancies', now: NOW });
    const [card] = await screen.findAllByTestId('record-card');
    expect(card).toHaveTextContent('Last call: Today 11:10 AM');
    expect(within(card!).getByTestId('vacancy-business-link')).toHaveAttribute('href', '/manager/business-page/b1');
  });

  it('Interviews: the candidate cell carries the last call and chat, and still links to the person page', async () => {
    const i = { id: 'i1', code: 'IN-1', slotStartsAt: '2026-12-23T08:00:00Z', slotEndsAt: '2026-12-23T08:30:00Z', jobSeeker: { id: 'js1', code: 'JS-00231', name: 'Ramesh Kumar' }, trade: 'Cook', vacancy: { id: 'v1', code: 'VC-1' }, business: { id: 'b1', code: 'BZ-1', name: 'Tea Stall' }, owner: null, type: 'walk_in', fieldAgent: null, status: 'confirmed', result: null, resultDueAt: '2026-12-24T05:00:00Z', overdue: false, offerSentAt: '2026-12-22T05:00:00Z', replyDueAt: '2026-12-24T05:00:00Z', candidateCheckAnswer: null, lastContact: contact };
    mockApi({ ...common, 'GET /ceo/interviews': { summary: { today: 1, inRange: 1, resultsDueToday: 0, resultsOverdue: 0, mismatches: 0, awaitingReply: 0, noShowsThisWeek: 0 }, rows: [i], resultsPending: [], mismatches: [], awaitingReply: [] } });
    signInAs('ceo');
    renderScreen(<InterviewsList />, { portal: 'ceo', path: '/ceo/interviews', now: NOW });
    const cell = (await screen.findByRole('link', { name: 'Ramesh Kumar' })).closest('td')!;
    expect(cell).toHaveTextContent('Last chat: They');
    expect(screen.getByRole('link', { name: 'Ramesh Kumar' })).toHaveAttribute('href', '/ceo/person/js1');
    expect(screen.getByRole('link', { name: 'Tea Stall' })).toHaveAttribute('href', '/ceo/business-page/b1');
  });

  it('My job seekers (call agent): the row shows the last call and chat and opens the person page', async () => {
    mockApi({ 'GET /call-work/my/job-seekers': listPage([seeker({ lastContact: contact })]) });
    signInAs('call_agent');
    renderScreen(<MyJobSeekers />, { portal: 'call-agent', path: '/call-agent/my/job-seekers' });
    const row = await screen.findByTestId('seeker-row-JS-00101');
    expect(row).toHaveTextContent('Last call: ');
    expect(row).toHaveTextContent('Can I come tomorrow?');
    expect(within(row).getByRole('link', { name: /Ravi Kumar/ })).toHaveAttribute('href', '/call-agent/people/JS-00101');
  });
});

describe('Phone layout (375 px): stacked, no sideways scrolling', () => {
  const css = (path: string) => new TextDecoder().decode(readFileSync(`${process.cwd()}/src/${path}`));
  it('record cards are one column under 760 px and their text wraps instead of scrolling', () => {
    const cards = css('components/record-cards.css');
    expect(cards).toMatch(/@media \(max-width: 760px\)\s*{[^}]*\.rc-grid\s*{\s*grid-template-columns: 1fr/);
    expect(cards).toMatch(/\.rc-card__line[^{]*{[^}]*overflow-wrap: anywhere/);
    expect(cards).not.toMatch(/white-space: nowrap/);
  });
  it('the Matches contact lines wrap', () => {
    expect(css('screens/call-agent/CA-Matches/matches.css')).toMatch(/\.mt-contact__line\s*{\s*overflow-wrap: anywhere/);
  });
});
