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

describe('connected Hiring (LiveB5Hiring)', () => {
  it('shows the server\'s vacancies, counts and interviews, and no sample value', async () => {
    const api = fakeApi({ hiring: async () => hiringAnswer(), home: async () => approved([interview()]) });
    await show(api);
    await fireEvent.press(await screen.findByText('Interviews · 1'));
    expect(screen.getByTestId('b5-interview-iv-1')).toHaveTextContent(/Mon.*28.*Dec.*Anil, 24.*Housekeeping · 1 year of work.*11:00 AM · VC-00018.*Fixed/);
    await fireEvent.press(screen.getByText('Active · 1'));
    expect(api.hiring).toHaveBeenCalledWith('p-biz');
    const first = screen.getByTestId('b5-vac-v-1');
    expect(first).toHaveTextContent(/Housekeeping.*Open/);
    expect(first).toHaveTextContent(/VC-00018 · ₹17,000 to ₹19,000 a month.*1 of 2 filled/);
    expect(first).toHaveTextContent(/4 people shown · 2 interviews · 1 selected · 1 joined/);
    expect(screen.queryByTestId('b5-vac-v-2')).toBeNull();
    expect(screen.getByTestId('b5-numbers')).toHaveTextContent('1Vacancies open now1Interviews today2Staff under guarantee');
    await fireEvent.press(screen.getByText('Done · 1'));
    expect(screen.getByTestId('b5-vac-v-2')).toHaveTextContent(/Cook · Tandoor.*Closed.*No one shown yet/);
    // Nothing of the sample screen: its people, its fee option, its counts.
    expect(screen.queryByText(/Sunil/)).toBeNull();
    expect(screen.queryByText(/15% option/)).toBeNull();
    expect(screen.queryByText(/of your 3 used/)).toBeNull();
    expect(api.payFirstHire).not.toHaveBeenCalled();
  });

  it('before Laboura approves the business a confirmed vacancy is not called open', async () => {
    await show(fakeApi({ hiring: async () => hiringAnswer(), home: async () => bizHome() }));
    await waitFor(() => expect(screen.getByTestId('b5-vac-v-1')).toHaveTextContent(/Confirmed/));
    expect(screen.getByTestId('b5-numbers')).toHaveTextContent(/^0Vacancies open now/);
    // Nothing says that anyone waits for the team, and nothing speaks of a fee.
    expect(screen.queryByText(/approval|Team Lead|\bfee\b|\bpay\b|paid/i)).toBeNull();
  });

  it('a vacancy opens its own page, and Add a vacancy opens the form', async () => {
    await show(fakeApi({ hiring: async () => hiringAnswer(), home: async () => approved() }));
    await fireEvent.press(await screen.findByTestId('b5-vac-v-1'));
    expect(router.push).toHaveBeenCalledWith('/v2/Q6Vacancy?vacancyId=v-1');
    await fireEvent.press(screen.getByTestId('b5-add'));
    expect(router.push).toHaveBeenCalledWith('/v2/B8Setup?add=1');
  });

  it('a result that is due cannot be given here: it says so and offers a real call', async () => {
    const api = fakeApi({ hiring: async () => hiringAnswer(), home: async () => approved([interview({ state: 'result_due' })]), requestCallback: async () => ({ id: 'cb-1' }) });
    await show(api);
    expect(await screen.findByTestId('b5-result-call')).toHaveTextContent('Tell Laboura how the interview went. Ask for a call, and our team will note your answer.');
    await fireEvent.press(screen.getByTestId('b5-call'));
    await waitFor(() => expect(api.requestCallback).toHaveBeenCalledWith({ profileId: 'p-biz', topic: 'interview', when: 'now', from: null, to: null, note: null }));
  });

  it('paid interviews on: what waits for the business stands above the numbers, and a due answer is asked once', async () => {
    const config = async () => ({ ...(await configWith(true)()), appInterviews: true });
    const due: Match = {
      key: 'ref-1', vacancyId: 'v-1', job: { trade: 'Cook', roleTitle: null, area: null, salaryMinPaise: 1_500_000, salaryMaxPaise: null, salaryPeriod: 'monthly' }, person: { ref: 'ref-1', name: 'Deepa' }, place: null,
      meeting: { id: 'm-1', state: 'answer_due', timesOffered: [], timeChosen: null, payBy: null, startsAt: '2026-12-25T05:30:00.000Z', needs: { payment: false, idCheck: false, idWithTeam: false } },
    };
    await show(fakeApi({ config, matches: async () => [due], shopCheck: async () => null as never, hiring: async () => hiringAnswer(), home: async () => approved([interview({ state: 'result_due' })]) }));
    expect(await screen.findByTestId('match-ref-1')).toHaveTextContent(/Did you select this person/);
    expect(screen.queryByTestId('b5-result-call')).toBeNull();
    const page = JSON.stringify(screen.toJSON());
    expect(page.indexOf('match-ref-1')).toBeLessThan(page.indexOf('b5-numbers'));
  });

  it('empty: no vacancies and no interviews', async () => {
    await show(fakeApi({ hiring: async () => hiringAnswer({ vacancies: [], interviewsToday: 0, staffUnderGuarantee: 0 }), home: async () => approved() }));
    expect(await screen.findByTestId('b5-none')).toHaveTextContent(/No vacancies yet/);
    await fireEvent.press(screen.getByText('Interviews · 0'));
    expect(await screen.findByTestId('b5-no-interviews')).toBeTruthy();
    await fireEvent.press(screen.getByText('Done · 0'));
    expect(await screen.findByTestId('b5-none-done')).toBeTruthy();
  });

  it('a failed load can be tried again', async () => {
    const hiring = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(hiringAnswer());
    await show(fakeApi({ hiring, home: async () => approved() }));
    expect(await screen.findByText('Could not reach Laboura. Check your internet and try again.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('live-retry'));
    expect(await screen.findByTestId('b5-vac-v-1')).toBeTruthy();
  });

  it('an interview with its result is under Done, not among those still to come', async () => {
    await show(fakeApi({ hiring: async () => hiringAnswer(), home: async () => approved([interview({ state: 'result_sent', result: 'selected' })]) }));
    await fireEvent.press(await screen.findByText('Done · 2'));
    expect(screen.getByTestId('b5-interview-iv-1')).toHaveTextContent(/Anil, 24.*Selected/);
    await fireEvent.press(screen.getByText('Interviews · 0'));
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
    expect(await screen.findByTestId('b5-vac-v-1')).toBeTruthy();
    expect(screen.queryByText(/Sunil/)).toBeNull();
  });
});
