import type { Match, MeetingState } from '@/api/meetings';
import { homeNext, type NextFacts } from './homeNext';

const NOW = Date.parse('2026-12-28T04:00:00.000Z');
const match = (name: string, state: MeetingState | null, startsAt: string | null = null): Match => ({
  key: name, vacancyId: 'v-1', job: { trade: 'Cook', roleTitle: null, area: null, salaryMinPaise: null, salaryMaxPaise: null, salaryPeriod: 'monthly' }, person: { ref: name, name }, place: null,
  meeting: state === null ? null : ({ id: name, state, timesOffered: [], timeChosen: null, payBy: null, startsAt, needs: { payment: false, idCheck: false, idWithTeam: false } } as unknown as Match['meeting']),
});
const next = (over: Partial<NextFacts> = {}) => homeNext({ matches: [], resultDue: false, drafts: [], live: [{ id: 'v-1', trade: 'Cook' }, { id: 'v-2', trade: 'Waiter' }], counts: [], now: NOW, ...over });
const count = (vacancyId: string, suit: number, theyInterested = 0) => ({ vacancyId, suit, theyInterested, youInterested: 0, both: 0 });

describe('the one next step of a business', () => {
  it('what waits for an answer comes before everything else', () => {
    const matches = [match('Deepa Rao', null), match('Mohan', 'answer_due'), match('Kiran', 'waiting_payment')];
    expect(next({ matches, drafts: ['Cook'], counts: [count('v-1', 4, 2)] })).toMatchObject({ key: 'answer', to: 'B5Hiring' });
    expect(next({ resultDue: true }).key).toBe('answer');
    expect(next({ matches: matches.slice(0, 1), drafts: ['Cook'] })).toMatchObject({ key: 'both', title: 'Deepa also said yes', button: 'Pick a time' });
  });

  it('an interview of today is said first; one of another day waits behind the people to look at', () => {
    const today = match('Mohan Das', 'booked', '2026-12-28T10:30:00.000Z');
    const later = match('Mohan Das', 'booked', '2026-12-30T10:30:00.000Z');
    expect(next({ matches: [today, match('Deepa', null)] })).toMatchObject({ key: 'today', title: 'Interview today, 4:00 PM', line: 'Mohan' });
    expect(next({ matches: [later], counts: [count('v-1', 2)] }).key).toBe('suit');
    expect(next({ matches: [later] }).key).toBe('fixed');
  });

  it('a vacancy that is not live, then the vacancy most people want', () => {
    expect(next({ drafts: ['Cook'], counts: [count('v-2', 9)] })).toMatchObject({ key: 'draft', title: 'Your Cook vacancy is not live yet', params: { open: '1' } });
    expect(next({ counts: [count('v-1', 9), count('v-2', 2, 1)] })).toMatchObject({ key: 'want', title: '1 person wants your Waiter job', params: { vacancyId: 'v-2' } });
    expect(next({ counts: [count('v-1', 9), count('v-2', 2)] }).title).toBe('9 people suit your Cook vacancy');
  });

  it('nothing at all: add one; live with nobody: said so with no button; not counted: the way to the people with no number', () => {
    expect(next({ live: [] })).toMatchObject({ key: 'add', to: 'B8Setup' });
    expect(next({ counts: [count('v-1', 0)] })).toMatchObject({ key: 'looking', button: null });
    expect(next({ counts: null })).toMatchObject({ key: 'people', button: 'See people' });
  });
});
