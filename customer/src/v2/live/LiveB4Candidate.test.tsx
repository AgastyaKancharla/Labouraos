import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import type { Interest, SuitablePerson } from '@/api/interest';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, bizProfile } from '@/test/fixtures';
import { configWith, peoplePage, suitablePerson } from '@/test/interestFixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { vacancyView } from '@/test/v3bFixtures';
import B4Candidate from '../screens/B4Candidate';
import { V2Provider } from '../store';
import LiveB4Candidate, { whyFits } from './LiveB4Candidate';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const refused = (status: number, body: Record<string, unknown>) => new ApiError({ status, messages: ['staff words'], body });
const show = (api: ReturnType<typeof fakeApi>) => renderWithApp(<V2Provider><LiveB4Candidate /></V2Provider>, { api, account: account({ profiles: [bizProfile] }) });

/** A pretend server that keeps what was said, as the real one does. */
function serverWith(over: Partial<SuitablePerson> = {}) {
  let interest: Interest = over.interest ?? 'none';
  return fakeApi({
    config: configWith(true),
    suitablePeople: async () => peoplePage([suitablePerson({ ...over, interest })]),
    sayInterestedInPerson: async () => (interest = interest === 'other_side' ? 'both' : 'you'),
    takeBackInterestInPerson: async () => (interest = 'none'),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = { vacancyId: 'v-1', ref: 'ref-1' };
});

describe('one connected person (LiveB4Candidate)', () => {
  it('shows what the server sent, no number, photo, check mark or payment', async () => {
    const api = serverWith();
    await show(api);
    expect(await screen.findByTestId('b4-facts')).toHaveTextContent(/WorkHousekeeping.*Experience5 years of work.*SpeaksKannada, Tamil.*Distance2.3 km away.*ShiftNight shift/);
    expect(screen.getByText('Deepa, 33')).toBeTruthy();
    expect(screen.getByTestId('b4-no-number')).toHaveTextContent(/Phone numbers are not shown/);
    for (const sample of [/₹/, /Aadhaar/, /Selfie/, /15% option/, /24 hours/, /WhatsApp/, /JP Nagar/, /Your 3/i, /Call/]) expect(screen.queryByText(sample)).toBeNull();
    expect(screen.queryByLabelText('Verified')).toBeNull();
    expect(api.payFirstHire).not.toHaveBeenCalled();
  });

  it('says why the person fits only from the vacancy and the person\'s own answers', async () => {
    const api = fakeApi({ config: configWith(true), suitablePeople: async () => peoplePage(), vacancyView: async () => vacancyView() });
    await show(api);
    expect(await screen.findByTestId('b4-why')).toHaveTextContent(/Does the work you need: Housekeeping.*Has the experience you asked for: 5 years of work/);
    expect(api.vacancyView).toHaveBeenCalledWith('p-biz', 'v-1');
    expect(whyFits(suitablePerson(), null)).toEqual([]);
    expect(whyFits(suitablePerson({ trade: 'Cook', yearsExperience: 1 }), { trade: 'Waiter', experienceYears: 3 })).toEqual([]);
    expect(whyFits(suitablePerson({ yearsExperience: null }), { trade: 'Housekeeping', experienceYears: 2 })).toEqual(['Does the work you need: Housekeeping']);
  });

  it('how it goes on: with paid interviews but no payment in the app, nothing speaks of paying', async () => {
    const config = async () => ({ ...(await configWith(true)()), appInterviews: true });
    await show(fakeApi({ config, suitablePeople: async () => peoplePage() }));
    expect(await screen.findByTestId('b4-how')).toHaveTextContent(/You tap Interested. It is free.*pick the times for the interview under Hiring/);
    expect(screen.queryByText(/\bfee\b|\bpay\b|paid|GST/i)).toBeNull();
  });

  it('"I\'m interested" sends it for that vacancy and person, and can be taken back', async () => {
    const api = serverWith();
    await show(api);
    await fireEvent.press(await screen.findByTestId('b4-interested'));
    expect(await screen.findByTestId('b4-state')).toHaveTextContent(/We told this person. If they also say yes, the next step shows under Hiring./);
    expect(api.sayInterestedInPerson.mock.calls).toEqual([['p-biz', 'v-1', 'ref-1']]);
    await waitFor(() => expect(api.suitablePeople).toHaveBeenCalledTimes(2));
    await fireEvent.press(screen.getByTestId('b4-take-back'));
    expect(await screen.findByTestId('b4-interested')).toBeTruthy();
    expect(api.takeBackInterestInPerson.mock.calls).toEqual([['p-biz', 'v-1', 'ref-1']]);
  });

  it('when the person was interested already, both said yes and nothing is left to press', async () => {
    await show(serverWith({ interest: 'other_side' }));
    expect(await screen.findByTestId('b4-state')).toHaveTextContent(/This person is interested in your vacancy/);
    await fireEvent.press(screen.getByTestId('b4-interested'));
    await waitFor(() => expect(screen.getByTestId('b4-state')).toHaveTextContent('Both said yesPick the interview time under Hiring.'));
    expect(screen.queryByTestId('b4-interested')).toBeNull();
    expect(screen.queryByTestId('b4-take-back')).toBeNull();
  });

  it('two quick taps send one answer', async () => {
    let interest: Interest = 'none';
    let finish: (answer: Interest) => void = () => undefined;
    const sayInterestedInPerson = jest.fn(() => new Promise<Interest>((resolve) => { finish = resolve; }));
    await show(fakeApi({ config: configWith(true), suitablePeople: async () => peoplePage([suitablePerson({ interest })]), sayInterestedInPerson }));
    await fireEvent.press(await screen.findByTestId('b4-interested'));
    await fireEvent.press(screen.getByTestId('b4-interested'));
    interest = 'you';
    await act(async () => finish('you'));
    expect(await screen.findByTestId('b4-state')).toBeTruthy();
    expect(sayInterestedInPerson).toHaveBeenCalledTimes(1);
  });

  it('the outcome stays on screen when the list no longer has the person', async () => {
    const suitablePeople = jest.fn().mockResolvedValueOnce(peoplePage([suitablePerson({ interest: 'other_side' })])).mockResolvedValue(peoplePage([]));
    await show(fakeApi({ config: configWith(true), suitablePeople, sayInterestedInPerson: async () => 'both' as const }));
    await fireEvent.press(await screen.findByTestId('b4-interested'));
    await waitFor(() => expect(suitablePeople).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId('b4-state')).toHaveTextContent(/Both said yes/);
    expect(screen.queryByTestId('b4-gone')).toBeNull();
  });

  it.each([
    ['SIGN_UP_NOT_FINISHED', 409, /This person cannot take an interview yet/],
    ['NO_LONGER_SUITABLE', 409, /does not suit this vacancy any more, or has another job/],
    ['VACANCY_NOT_FOUND', 404, /We could not find this vacancy in your business/],
    ['NOT_ALLOWED', 403, /Your account cannot do this/],
    ['FEATURE_OFF', 404, /^Your answer was not saved. Talk to Laboura in Help/],
    ['ALREADY_BOTH', 409, /You both said yes already/],
  ])('a refusal %s is said in plain words', async (code, status, words) => {
    await show(fakeApi({ config: configWith(true), suitablePeople: async () => peoplePage(), sayInterestedInPerson: jest.fn().mockRejectedValue(refused(status, { code })) }));
    await fireEvent.press(await screen.findByTestId('b4-interested'));
    expect(await screen.findByTestId('b4-problem')).toHaveTextContent(words);
    expect(screen.queryByTestId('b4-state')).toBeNull();
    expect(screen.queryByText('staff words')).toBeNull();
  });

  it('a person who is gone after the refusal: the reason stays, with the way back to the others', async () => {
    const suitablePeople = jest.fn().mockResolvedValueOnce(peoplePage()).mockResolvedValue(peoplePage([]));
    await show(fakeApi({ config: configWith(true), suitablePeople, sayInterestedInPerson: jest.fn().mockRejectedValue(refused(409, { code: 'NO_LONGER_SUITABLE' })) }));
    await fireEvent.press(await screen.findByTestId('b4-interested'));
    expect(await screen.findByTestId('b4-gone')).toBeTruthy();
    expect(screen.getByTestId('b4-problem')).toHaveTextContent(/does not suit this vacancy any more/);
    await fireEvent.press(screen.getByTestId('b4-to-people'));
    expect(router.push).toHaveBeenCalledWith('/v2/B3People?vacancyId=v-1');
  });

  it('switched off, a fee that is due, and no person in the address', async () => {
    const offApi = fakeApi({ config: configWith(false) });
    const off = await show(offApi);
    expect(await screen.findByTestId('b4-soon')).toBeTruthy();
    expect(offApi.suitablePeople).not.toHaveBeenCalled();
    await off.unmount();

    const due = await show(fakeApi({ config: configWith(true), suitablePeople: async () => peoplePage([], { waiting: 'fee_due' }) }));
    expect(await screen.findByTestId('b4-waiting')).toHaveTextContent(/People are not showing for this vacancy right now/);
    expect(screen.queryByTestId('b4-interested')).toBeNull();
    await due.unmount();

    searchParams.current = { vacancyId: 'v-1' };
    const api = fakeApi({ config: configWith(true) });
    await show(api);
    expect(await screen.findByTestId('b4-no-person')).toBeTruthy();
    expect(api.suitablePeople).not.toHaveBeenCalled();
  });
});

describe('the switch', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('the connected build draws the connected screen', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><B4Candidate /></V2Provider>, { api: serverWith(), account: account({ profiles: [bizProfile] }) });
    expect(await screen.findByTestId('b4-facts')).toBeTruthy();
    expect(screen.queryByTestId('b4-cta')).toBeNull();
  });
});
