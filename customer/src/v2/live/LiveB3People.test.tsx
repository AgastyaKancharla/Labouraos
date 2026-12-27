import { fireEvent, screen } from '@testing-library/react-native';
import { ApiError, networkError } from '@/api/errors';
import type { PeopleWaiting } from '@/api/interest';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, bizHome, bizProfile } from '@/test/fixtures';
import { configWith, peoplePage, suitablePerson } from '@/test/interestFixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { hiringAnswer } from '@/test/v3bFixtures';
import B3People from '../screens/B3People';
import { V2Provider } from '../store';
import LiveB3People, { peopleFilters } from './LiveB3People';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const base = { config: configWith(true), hiring: async () => hiringAnswer(), home: async () => bizHome({ vacancies: [] }) };
const refused = (status: number, body: Record<string, unknown>) => new ApiError({ status, messages: ['staff words'], body });
const show = (api: ReturnType<typeof fakeApi>) => renderWithApp(<V2Provider><LiveB3People /></V2Provider>, { api, account: account({ profiles: [bizProfile] }) });

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = { vacancyId: 'v-1' };
});

describe('connected People for your vacancy (LiveB3People)', () => {
  it('shows the server\'s people for that vacancy with only what it sent, and opens one', async () => {
    const api = fakeApi({
      ...base,
      suitablePeople: async () => peoplePage([suitablePerson(), suitablePerson({ ref: 'ref-2', firstName: 'Mohan', age: null, yearsExperience: 0, languages: [], distanceKm: null, shift: null, interest: 'other_side' })]),
    });
    await show(api);
    const first = await screen.findByTestId('b3-person-ref-1');
    expect(api.suitablePeople.mock.calls).toEqual([['p-biz', 'v-1', 1]]);
    expect(first).toHaveTextContent(/Deepa, 33.*5 years.*of work.*2.3 km.*away.*Night shift.*Speaks Kannada, Tamil/);
    const second = screen.getByTestId('b3-person-ref-2');
    expect(second).toHaveTextContent(/Mohan.*Wants this job.*New.*of work/);
    expect(second).not.toHaveTextContent(/km|shift|Speaks|null/);
    expect(screen.getByTestId('b3-count')).toHaveTextContent(/2 people suit it/);
    expect(await screen.findByTestId('b3-board')).toHaveTextContent(/Housekeeping.*Live/);
    // Who already wants this job stands first.
    const page = JSON.stringify(screen.toJSON());
    expect(page.indexOf('b3-person-ref-2')).toBeLessThan(page.indexOf('b3-person-ref-1'));
    // Nothing of the sample: its people, pay, photos or money.
    // The pay on the board is the business's own; what a person wants to earn is never sent, so it is never shown.
    for (const row of [first, second]) expect(row).not.toHaveTextContent(/₹/);
    for (const sample of [/JP Nagar/, /Aadhaar/, /photo/i, /Verified/i, /WhatsApp/, /Ready to talk/]) expect(screen.queryByText(sample)).toBeNull();
    await fireEvent.press(first);
    expect(router.push).toHaveBeenCalledWith('/v2/B4Candidate?vacancyId=v-1&ref=ref-1');
  });

  it('the filters divide the people on the screen, and "All" brings everyone back', async () => {
    const people = [
      suitablePerson({ interest: 'other_side' }),
      suitablePerson({ ref: 'ref-2', firstName: 'Mohan', yearsExperience: 1, distanceKm: 6, languages: ['Hindi'] }),
      suitablePerson({ ref: 'ref-3', firstName: 'Kiran', yearsExperience: 0, distanceKm: null, languages: [] }),
      suitablePerson({ ref: 'ref-4', firstName: 'Suma', yearsExperience: 2, distanceKm: 7 }),
    ];
    expect(peopleFilters(people).map((f) => f.key)).toEqual(['keen', 'near', 'long', 'speaks:Kannada', 'speaks:Tamil', 'speaks:Hindi']);
    expect(peopleFilters(people.slice(0, 3))).toEqual([]);
    await show(fakeApi({ ...base, suitablePeople: async () => peoplePage(people) }));
    await fireEvent.press(await screen.findByText('Hindi'));
    expect(screen.getByTestId('b3-person-ref-2')).toBeTruthy();
    expect(screen.queryByTestId('b3-person-ref-1')).toBeNull();
    // The number is the server's own, whatever is filtered on this screen.
    expect(screen.getByTestId('b3-count')).toHaveTextContent(/4 people suit it/);
    await fireEvent.press(screen.getByText('All'));
    expect(screen.getByTestId('b3-person-ref-1')).toBeTruthy();
  });

  it('both said yes: that person is under Interviews, not here a second time', async () => {
    await show(fakeApi({ ...base, suitablePeople: async () => peoplePage([suitablePerson(), suitablePerson({ ref: 'ref-2', firstName: 'Mohan', interest: 'both' })]) }));
    expect(await screen.findByTestId('b3-person-ref-1')).toBeTruthy();
    expect(screen.queryByTestId('b3-person-ref-2')).toBeNull();
    expect(screen.getByTestId('b3-count')).toHaveTextContent(/1 person suits it/);
    expect(screen.getByTestId('b3-agreed')).toHaveTextContent(/1 person also said yes.*See them under Interviews/);
    await fireEvent.press(screen.getByTestId('b3-agreed'));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/B5Hiring');
  });

  it('"Show more people" asks for the next page', async () => {
    const api = fakeApi({ ...base, suitablePeople: async (_p: string, _v: string, page: number) => peoplePage([suitablePerson({ ref: `ref-${page}` })], { page, pageSize: 1, total: 2 }) });
    await show(api);
    await fireEvent.press(await screen.findByTestId('b3-more'));
    expect(await screen.findByTestId('b3-person-ref-2')).toBeTruthy();
    expect(api.suitablePeople.mock.calls).toEqual([['p-biz', 'v-1', 1], ['p-biz', 'v-1', 2]]);
    expect(screen.queryByTestId('b3-more')).toBeNull();
  });

  it('always people, never a list of vacancies: it opens on the vacancy most people want, and the buttons change it', async () => {
    searchParams.current = {};
    const two = hiringAnswer();
    const api = fakeApi({
      ...base,
      hiring: async () => ({ ...two, vacancies: [...two.vacancies, { ...two.vacancies[0]!, id: 'v-3', code: 'VC-00019', trade: 'Waiter' }] }),
      home: async () => bizHome({ vacancies: [{ id: 'd-1', code: null, trade: 'Cook', openings: 1, status: 'draft', belowLegalMinimum: false }] }),
      peopleCounts: async () => [{ vacancyId: 'v-1', suit: 5, theyInterested: 0, youInterested: 0, both: 0 }, { vacancyId: 'v-3', suit: 2, theyInterested: 1, youInterested: 0, both: 0 }],
      suitablePeople: async (_p: string, v: string) => peoplePage([suitablePerson({ ref: `of-${v}` })]),
    });
    await show(api);
    expect(await screen.findByTestId('b3-person-of-v-3')).toBeTruthy();
    expect(screen.getByTestId('b3-pick-v-1')).toHaveTextContent('Housekeeping · 5');
    expect(screen.getByTestId('b3-pick-v-3')).toHaveTextContent('Waiter · 2');
    expect(screen.queryByTestId('b3-pick-v-2')).toBeNull(); // the closed one
    await fireEvent.press(screen.getByTestId('b3-pick-v-1'));
    expect(await screen.findByTestId('b3-person-of-v-1')).toBeTruthy();
    // Not live: only that, and nobody of another vacancy under it.
    await fireEvent.press(screen.getByTestId('b3-pick-d-1'));
    expect(await screen.findByTestId('b3-draft')).toHaveTextContent(/Your Cook vacancy is not live yet/);
    expect(screen.queryByTestId('b3-person-of-v-1')).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('one open vacancy: straight to its people, nothing to pick', async () => {
    searchParams.current = {};
    const api = fakeApi({ ...base, suitablePeople: async () => peoplePage([suitablePerson()]) });
    await show(api);
    expect(await screen.findByTestId('b3-person-ref-1')).toBeTruthy();
    expect(api.suitablePeople.mock.calls).toEqual([['p-biz', 'v-1', 1]]);
    expect(screen.queryByTestId('b3-vacancies')).toBeNull();
  });

  it('a vacancy that is not live: it says that no one can see it and leads to making it live', async () => {
    searchParams.current = {};
    await show(fakeApi({ ...base, hiring: async () => hiringAnswer({ vacancies: [] }), home: async () => bizHome({ vacancies: [{ id: 'd-1', code: null, trade: 'Cook', openings: 1, status: 'draft', belowLegalMinimum: true }] }) }));
    expect(await screen.findByTestId('b3-draft')).toHaveTextContent(/Your Cook vacancy is not live yet.*No one can see it/);
    await fireEvent.press(screen.getByTestId('b3-draft-go'));
    expect(router.push).toHaveBeenCalledWith('/v2/B8Setup?open=1');
  });

  it('with no open vacancy it says so and leads to adding one', async () => {
    searchParams.current = {};
    await show(fakeApi({ ...base, hiring: async () => hiringAnswer({ vacancies: [] }) }));
    expect(await screen.findByTestId('b3-no-vacancy')).toHaveTextContent(/Tell us who you need/);
    await fireEvent.press(screen.getByTestId('b3-add'));
    expect(router.push).toHaveBeenCalledWith('/v2/B8Setup?add=1');
  });

  it('switched off in the config: an honest empty state, never "coming soon", and no list is asked for', async () => {
    const api = fakeApi({ config: configWith(undefined) });
    await show(api);
    expect(await screen.findByTestId('b3-soon')).toHaveTextContent(/People who suit you will show here.*We look for people for your vacancies.*under Interviews/);
    expect(screen.queryByText(/coming soon/i)).toBeNull();
    expect(api.suitablePeople).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('b3-soon-hiring'));
    expect(router.push).toHaveBeenCalledWith('/v2/B5Hiring');
    await fireEvent.press(screen.getByTestId('b3-soon-help'));
    expect(router.push).toHaveBeenCalledWith('/v2/X2Help');
  });

  it.each([
    ['FEATURE_OFF', { code: 'FEATURE_OFF' }],
    ['a plain 404', { statusCode: 404, message: 'Cannot GET' }],
  ])('the server answers %s: the empty state, never an error', async (_name, body) => {
    await show(fakeApi({ ...base, suitablePeople: jest.fn().mockRejectedValue(refused(404, body)) }));
    expect(await screen.findByTestId('b3-soon')).toBeTruthy();
    expect(screen.queryByTestId('b3-retry')).toBeNull();
  });

  it.each<[PeopleWaiting, RegExp, string]>([
    ['not_confirmed', /This vacancy is not live yet.*No one can see it/, '/v2/B8Setup?open=1'],
    ['not_approved', /People are not showing for this vacancy right now/, '/v2/B8Setup'],
    ['fee_due', /People are not showing for this vacancy right now/, '/v2/X2Help'],
    ['paused', /People are not showing for your business right now/, '/v2/X2Help'],
    ['full', /This vacancy is full/, '/v2/B8Setup'],
    ['closed', /This vacancy is closed/, '/v2/B8Setup'],
    ['other', /People are not showing for this vacancy right now/, '/v2/X2Help'],
  ])('waiting "%s" says why in plain words and leads on', async (waiting, words, route) => {
    await show(fakeApi({ ...base, suitablePeople: async () => peoplePage([], { waiting }) }));
    expect(await screen.findByTestId('b3-waiting')).toHaveTextContent(words);
    expect(screen.queryByTestId('b3-empty')).toBeNull();
    await fireEvent.press(screen.getByTestId('b3-waiting-next'));
    expect(router.push).toHaveBeenCalledWith(route);
  });

  it('looking is free: a fee an older server waits for is never named or asked for', async () => {
    const api = fakeApi({ ...base, suitablePeople: async () => peoplePage([], { waiting: 'fee_due' }) });
    await show(api);
    expect(await screen.findByTestId('b3-waiting')).not.toHaveTextContent(/fee|pay|₹/i);
    expect(api.payFirstHire).not.toHaveBeenCalled();
    expect(api.chooseFirstHirePlan).not.toHaveBeenCalled();
  });

  it('no one suits, a vacancy that is not there, and a list that did not load', async () => {
    const empty = await show(fakeApi({ ...base, suitablePeople: async () => peoplePage([]) }));
    expect(await screen.findByTestId('b3-empty')).toHaveTextContent(/No one suits this vacancy yet/);
    await empty.unmount();

    const missing = await show(fakeApi({ ...base, suitablePeople: jest.fn().mockRejectedValue(refused(404, { code: 'VACANCY_NOT_FOUND' })) }));
    expect(await screen.findByText('We could not find this vacancy in your business.')).toBeTruthy();
    expect(screen.queryByTestId('b3-soon')).toBeNull();
    await missing.unmount();

    await show(fakeApi({ ...base, suitablePeople: jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(peoplePage()) }));
    await fireEvent.press(await screen.findByTestId('b3-retry'));
    expect(await screen.findByTestId('b3-person-ref-1')).toBeTruthy();
  });

  it('works without the hiring list, which only names the vacancy', async () => {
    await show(fakeApi({ config: configWith(true), hiring: jest.fn().mockRejectedValue(networkError()), suitablePeople: async () => peoplePage() }));
    expect(await screen.findByTestId('b3-person-ref-1')).toBeTruthy();
    expect(screen.queryByTestId('b3-retry')).toBeNull();
  });
});

describe('the switch', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('the connected build draws the connected screen', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><B3People /></V2Provider>, { api: fakeApi({ ...base, suitablePeople: async () => peoplePage() }), account: account({ profiles: [bizProfile] }) });
    expect(await screen.findByTestId('b3-person-ref-1')).toBeTruthy();
    expect(screen.queryByText('Your top salary')).toBeNull();
  });
});
