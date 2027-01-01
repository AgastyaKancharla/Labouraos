import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { networkError } from '@/api/errors';
import type { Match } from '@/api/meetings';
import type { BusinessInterview } from '@/api/types';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, bizHome, bizProfile } from '@/test/fixtures';
import { configWith } from '@/test/interestFixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { hiringAnswer } from '@/test/v3bFixtures';
import B5Hiring from '../screens/B5Hiring';
import { V2Provider } from '../store';
import { interviewWords } from './bizParts';
import LiveB5Hiring from './LiveB5Hiring';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const interview = (over: Partial<BusinessInterview> = {}): BusinessInterview => ({
  id: 'iv-1',
  vacancyCode: 'VC-00018',
  trade: 'Housekeeping',
  startsAt: '2026-12-28T05:30:00.000Z',
  endsAt: '2026-12-28T06:30:00.000Z',
  resultOpensAt: '2026-12-28T06:30:00.000Z',
  state: 'upcoming',
  result: null,
  resultReason: null,
  candidate: { firstName: 'Anil', age: 24, trade: 'Housekeeping', yearsExperience: 1, languages: [], photoUrl: null },
  ...over,
});
const approved = (interviews: BusinessInterview[] = []) => bizHome({ tracker: { ...bizHome().tracker, approval: 'approved' }, interviews });
const show = (api: ReturnType<typeof fakeApi>) => renderWithApp(<V2Provider><LiveB5Hiring /></V2Provider>, { api, account: account({ profiles: [bizProfile] }) });

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

const config = async () => ({ ...(await configWith(true)()), appInterviews: true });
const match = (key: string, name: string, state: string | null): Match => ({
  key, vacancyId: 'v-1', job: { trade: 'Cook', roleTitle: null, area: null, salaryMinPaise: 1_500_000, salaryMaxPaise: null, salaryPeriod: 'monthly' }, person: { ref: key, name }, place: null,
  meeting: state === null ? null : ({ id: `m-${key}`, state, timesOffered: [], timeChosen: null, payBy: null, startsAt: '2026-12-25T05:30:00.000Z', needs: { payment: false, idCheck: false, idWithTeam: false } } as Match['meeting']),
});

describe('connected Interviews (LiveB5Hiring)', () => {
  it('shows only people and interviews: no vacancy, no number tile, no sample value', async () => {
    await show(fakeApi({ hiring: async () => hiringAnswer(), home: async () => approved([interview()]) }));
    expect(await screen.findByTestId('b5-interview-iv-1')).toHaveTextContent(/Mon.*28.*Dec.*Anil, 24.*Housekeeping · 1 year of work.*11:00 AM · VC-00018.*Fixed/);
    expect(screen.getByText('Coming · 1')).toBeTruthy();
    expect(screen.queryByTestId('b5-vac-v-1')).toBeNull();
    expect(screen.queryByTestId('b5-numbers')).toBeNull();
    expect(screen.queryByText(/Sunil|15% option|of your 3 used/)).toBeNull();
  });

  it('opens on what the business has to do; the finished ones are under Done', async () => {
    await show(fakeApi({ config, matches: async () => [match('ref-1', 'Deepa', null), match('ref-2', 'Mohan', 'selected')], shopCheck: async () => null as never, home: async () => approved() }));
    expect(await screen.findByTestId('match-ref-1')).toHaveTextContent(/Deepa.*Pick a time and pay for this position/);
    expect(screen.queryByTestId('match-ref-2')).toBeNull();
    await fireEvent.press(screen.getByText('Done · 1'));
    expect(screen.getByTestId('match-ref-2')).toHaveTextContent(/Mohan.*This position is filled/);
    await fireEvent.press(screen.getByTestId('match-ref-2-staff'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/B6Staff');
    await fireEvent.press(screen.getByText('Coming · 0'));
    expect(await screen.findByTestId('b5-empty-coming')).toBeTruthy();
  });

  it('a result that is due cannot be given here: it says so and offers a real call', async () => {
    const api = fakeApi({ home: async () => approved([interview({ state: 'result_due' })]), requestCallback: async () => ({ id: 'cb-1' }) });
    await show(api);
    expect(await screen.findByTestId('b5-result-call')).toHaveTextContent('Tell Laboura how the interview went. Ask for a call, and our team will note your answer.');
    await fireEvent.press(screen.getByTestId('b5-call'));
    await waitFor(() => expect(api.requestCallback).toHaveBeenCalledWith({ profileId: 'p-biz', topic: 'interview', when: 'now', from: null, to: null, note: null }));
  });

  it('paid interviews on: a due answer is asked once', async () => {
    await show(fakeApi({ config, matches: async () => [match('ref-1', 'Deepa', 'answer_due')], shopCheck: async () => null as never, home: async () => approved([interview({ state: 'result_due' })]) }));
    expect(await screen.findByTestId('match-ref-1')).toHaveTextContent(/Did you select this person/);
    expect(screen.queryByTestId('b5-result-call')).toBeNull();
    expect(screen.getByText('To do · 1')).toBeTruthy();
  });

  it('empty: says what to do and leads to the people', async () => {
    await show(fakeApi({ config, matches: async () => [], shopCheck: async () => null as never, home: async () => approved() }));
    expect(await screen.findByTestId('b5-none')).toHaveTextContent(/No one has said yes yet.*Tap Interested on people you like/);
    await fireEvent.press(screen.getByTestId('b5-people'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/B3People');
  });

  it('a failed load can be tried again', async () => {
    const home = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(approved());
    await show(fakeApi({ home }));
    expect(await screen.findByText('Could not reach Laboura. Check your internet and try again.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('live-retry'));
    expect(await screen.findByTestId('b5-none')).toBeTruthy();
  });

  it('an interview with its result is under Done, not among those still to come', async () => {
    await show(fakeApi({ home: async () => approved([interview({ state: 'result_sent', result: 'selected' })]) }));
    expect(await screen.findByTestId('b5-interview-iv-1')).toHaveTextContent(/Anil, 24.*Selected/);
    expect(screen.getByText('Done · 1')).toBeTruthy();
    await fireEvent.press(screen.getByText('Coming · 0'));
    expect(screen.queryByTestId('b5-interview-iv-1')).toBeNull();
  });

  it('a past interview with no result is never called fixed', () => {
    expect(interviewWords({ state: 'upcoming', result: null }).pill).toBe('Fixed');
    expect(interviewWords({ state: 'upcoming', result: null }, true).pill).toBe('Over');
    expect(interviewWords({ state: 'result_due', result: null }, true).pill).toBe('Result not given yet');
    expect(interviewWords({ state: 'result_sent', result: 'candidate_no_show' }, true).pill).toBe('Did not come');
  });
});

describe('the switch', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('the connected build draws the connected screen', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><B5Hiring /></V2Provider>, { api: fakeApi({ hiring: async () => hiringAnswer(), home: async () => approved() }), account: account({ profiles: [bizProfile] }) });
    expect(await screen.findByTestId('b5-none')).toBeTruthy();
    expect(screen.queryByText(/Sunil/)).toBeNull();
  });
});
