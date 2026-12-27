import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import { toMatches, type Match, type Meeting, type MeetingPlans } from '@/api/meetings';
import { router } from '@/test/expo-router-mock';
import { account, bizProfile, jsHome, jsProfile } from '@/test/fixtures';
import { configWith } from '@/test/interestFixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { V2Provider } from '../store';
import { interviewTold, mapUrl, Matches, MatchNews, matchWords, needsYou, pickable, seekerTab, visitOf } from './matchParts';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const NOW = Date.parse('2026-12-28T06:00:00.000Z');
const TIME = '2026-12-30T06:30:00.000Z';
const config = async () => ({ ...(await configWith(true)()), appInterviews: true, support: { phone: '08048318000', email: 'hello@laboura.com' } });
const meeting = (over: Partial<Meeting> = {}): Meeting => ({
  id: 'm-1', state: 'waiting_seeker', timesOffered: [TIME], timeChosen: null, payBy: '2026-12-29T06:00:00.000Z', startsAt: null,
  needs: { payment: true, idCheck: true, idWithTeam: false }, ...over,
});
const match = (over: Partial<Match> = {}): Match => ({
  key: 'ref-1', vacancyId: 'v-1', job: { trade: 'Cook', roleTitle: null, area: 'Test Nagar', salaryMinPaise: 1_500_000, salaryMaxPaise: 1_800_000, salaryPeriod: 'monthly' },
  person: { ref: 'ref-1', name: 'Deepa' }, place: null, meeting: null, ...over,
});
const plans = (over: Partial<MeetingPlans> = {}): MeetingPlans => ({
  covered: null, check: 'done', agreementSigned: true, paymentsOn: true, seekerHours: 24,
  times: { max: 3, notBefore: '2026-12-29T06:00:00.000Z', from: '10:00', to: '13:00' },
  plans: [
    { plan: 'single', feePaise: 49_900, gstPaise: 8_982, totalPaise: 58_882, gstPercent: 18, people: 1, freeRebookings: 1, replacement: null },
    { plan: 'full', feePaise: 270_000, gstPaise: 48_600, totalPaise: 318_600, gstPercent: 18, people: 3, freeRebookings: 1, replacement: { days: 60, times: 2 } },
  ], ...over,
});
const seeker = (m: Match, over: Parameters<typeof fakeApi>[0] = {}) => {
  const api = fakeApi({ config, matches: async () => [m], ...over });
  return renderWithApp(<V2Provider><Matches side="job_seeker" profile={jsProfile} now={NOW} /></V2Provider>, { api, account: account({ profiles: [jsProfile] }) }).then(() => api);
};
const owner = (m: Match, over: Parameters<typeof fakeApi>[0] = {}) => {
  const api = fakeApi({ config, matches: async () => [m], ...over });
  return renderWithApp(<V2Provider><Matches side="business" profile={bizProfile} now={NOW} /></V2Provider>, { api, account: account({ profiles: [bizProfile] }) }).then(() => api);
};

beforeEach(() => jest.clearAllMocks());

describe('the 30-day money-back clock of a business', () => {
  const back = { paidAt: '2026-12-27T06:00:00.000Z', until: '2027-01-26T06:00:00.000Z', days: 30, daysLeft: 29 };
  const paid = (over = {}) => match({ meeting: meeting({ state: 'not_taken', position: { plan: 'single', totalPaise: 58_882, paid: true, moneyBack: { ...back, ...over } } }) });

  it('says when it was paid, how many days are left and the last day', async () => {
    await owner(paid());
    expect(await screen.findByTestId('match-ref-1-money-back')).toHaveTextContent(/29 days left.*Paid on .*27 Dec.*by .*26 Jan.*full amount back/);
    expect(screen.queryByTestId('match-ref-1-money-back-ask')).toBeNull();
  });

  it('after the last day: a way to ask for it; nothing where there is no promise to count', async () => {
    await owner(paid({ daysLeft: 0 }));
    await fireEvent.press(await screen.findByTestId('match-ref-1-money-back-ask'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
  });

  it('reads the clock only when the server sent all of it', () => {
    const read = (moneyBack: unknown) => toMatches({ matches: [{ vacancyId: 'v-1', person: { ref: 'r', name: 'D' }, meeting: { id: 'm', state: 'booked', plan: 'single', totalPaise: 1, paid: true, moneyBack } }] })[0]?.meeting?.position?.moneyBack;
    expect(read(back)).toEqual(back);
    expect(read(undefined)).toBeNull();
    expect(read({ ...back, until: null })).toBeNull();
  });
});

describe('paid interviews: the job seeker', () => {
  it('nothing is asked and nothing is paid before the business has picked and paid', async () => {
    await seeker(match({ person: null, key: 'v-1' }));
    expect(await screen.findByTestId('match-v-1')).toHaveTextContent(/Both said yes.*You pay nothing now/);
    expect(screen.queryByText(/₹499/)).toBeNull();
  });

  it('picks a time, then the ID check, and only after it the fee, called "Confirm your interview"', async () => {
    let m = match({ key: 'v-1', person: null, meeting: meeting() });
    const api = await seeker(m, {
      matches: async () => [m],
      acceptMeeting: async () => { m = { ...m, meeting: meeting({ state: 'accepted', timeChosen: TIME }) }; return false; },
    });
    await fireEvent.press(await screen.findByTestId(`match-v-1-time-${TIME}`));
    expect(api.acceptMeeting).toHaveBeenCalledWith(jsProfile.id, 'm-1', TIME);
    await fireEvent.press(await screen.findByTestId('match-v-1-id'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J9Verify?pay=1');
    expect(screen.queryByTestId('match-v-1-pay')).toBeNull();
  });

  it('the fee comes last, and no word says that contact details are bought', async () => {
    await seeker(match({ key: 'v-1', person: null, meeting: meeting({ state: 'accepted', timeChosen: TIME, needs: { payment: true, idCheck: false, idWithTeam: false } }) }));
    expect(await screen.findByTestId('match-v-1-pay')).toHaveTextContent('Confirm your interview');
    expect(screen.queryByText(/unlock|contact details|phone number/i)).toBeNull();
    await fireEvent.press(screen.getByTestId('match-v-1-pay'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/P1Pay');
  });

  it('while the team looks at another ID his time stops, and nothing is asked', async () => {
    await seeker(match({ key: 'v-1', person: null, meeting: meeting({ state: 'accepted', timeChosen: TIME, payBy: null, needs: { payment: true, idCheck: true, idWithTeam: true } }) }));
    expect(await screen.findByTestId('match-v-1-id-team')).toHaveTextContent(/Your time has stopped until they finish/);
    expect(screen.queryByTestId('match-v-1-pay')).toBeNull();
  });

  it('a new interview shows its clock, the business only by its area, and the job and pay in rows', async () => {
    await seeker(match({ key: 'v-1', person: null, meeting: meeting() }));
    const card = await screen.findByTestId('match-v-1');
    expect(card).toHaveTextContent(/Reply in 24 hours.*A business in Test Nagar wants to meet you.*Job.*Cook.*Salary.*₹15,000 to ₹18,000 a month.*Pick the time you can go/);
    expect(card).not.toHaveTextContent(/₹499|\bfee\b/);
  });

  it('the last step names the amount the server gives, and a payment being checked is not asked for again', async () => {
    const pay = match({ key: 'v-1', person: null, meeting: meeting({ state: 'accepted', timeChosen: TIME, needs: { payment: true, idCheck: false, idWithTeam: false } }) });
    const first = await seeker(pay, { home: async () => jsHome() }).then(() => screen);
    await waitFor(() => expect(first.getByTestId('match-v-1')).toHaveTextContent(/You picked Wed 30 Dec, 12:00 PM.*ID check done.*You pay ₹499 once, GST included\. It covers up to 3 interviews\./));
    await first.unmount();
    await seeker(pay, { home: async () => jsHome({ payment: { status: 'confirming', amountPaise: 49_900 } }) });
    await waitFor(() => expect(screen.getByTestId('match-v-1')).toHaveTextContent(/Your payment is being checked\. Do not pay again\./));
    expect(screen.getByTestId('match-v-1-pay')).toHaveTextContent('See my payment');
  });

  it('fixed: name, time, map and a call through Laboura, and never a number of the shop', async () => {
    await seeker(match({ key: 'v-1', person: null, meeting: meeting({ state: 'booked', startsAt: TIME }), place: { name: 'Test Tiffins', address: '12 Test Road', area: 'Test Nagar', contactPerson: 'Meena', latitude: 12.9, longitude: 77.5 } }));
    expect(await screen.findByTestId('match-v-1-when')).toHaveTextContent(/Wed.*30.*Dec.*12:00 PM.*Starts in 2 days/);
    expect(screen.getByTestId('match-v-1')).toHaveTextContent(/Test Tiffins.*12 Test Road.*Ask for.*Meena.*Numbers are not shown/);
    expect(mapUrl({ name: 'x', address: null, area: null, contactPerson: null, latitude: null, longitude: null })).toBeNull();
  });
});

describe('paid interviews: the business', () => {
  it('picks a time and a plan, and pays for the position first', async () => {
    let m = match();
    const api = await owner(m, {
      matches: async () => [m], meetingPlans: async () => plans(),
      startMeeting: async () => { m = match({ meeting: meeting({ state: 'waiting_payment' }) }); return { meetingId: 'm-1', state: 'waiting_payment', amountPaise: 58_882, payPageToken: 'token' }; },
    });
    await fireEvent.press(await screen.findByTestId('match-ref-1-open'));
    expect(await screen.findByTestId('match-ref-1-plan-single')).toHaveTextContent(/₹588.82.*₹499 \+ ₹89.82 GST.*One person, one interview.*No replacement/);
    expect(screen.getByTestId('match-ref-1-plan-full')).toHaveTextContent(/₹3,186.*Up to 3 people for this position.*Up to 2 free replacements if they leave within 60 days/);
    expect(screen.getByTestId('match-ref-1-start')).toBeDisabled();
    await fireEvent.press(screen.getByText('12:00 PM'));
    await fireEvent.press(screen.getByTestId('match-ref-1-plan-single'));
    await fireEvent.press(screen.getByTestId('match-ref-1-start'));
    expect(api.startMeeting).toHaveBeenCalledWith(bizProfile.id, 'v-1', 'ref-1', { plan: 'single', times: [{ date: '2026-12-29', time: '12:00' }] });
  });

  it('a paid position with a place left asks for nothing', async () => {
    const api = await owner(match(), { meetingPlans: async () => plans({ covered: { peopleLeft: 2 }, plans: [] }), startMeeting: async () => ({ meetingId: 'm-2', state: 'waiting_seeker', amountPaise: null, payPageToken: null }) });
    await fireEvent.press(await screen.findByTestId('match-ref-1-open'));
    expect(await screen.findByTestId('match-ref-1-covered')).toHaveTextContent(/already paid for/);
    await fireEvent.press(screen.getByText('12:00 PM'));
    await fireEvent.press(screen.getByTestId('match-ref-1-start'));
    expect(api.startMeeting.mock.calls[0]?.[3]).toEqual({ times: [{ date: '2026-12-29', time: '12:00' }] });
  });

  it.each([
    ['an agreement not signed yet', plans({ agreementSigned: false }), 'match-ref-1-sign'],
    ['an unusual vacancy our team still looks at', plans({ check: 'vacancy' }), 'match-ref-1-vacancy-check'],
  ])('before any payment: %s', async (_what, answer, testID) => {
    await owner(match(), { meetingPlans: async () => answer });
    await fireEvent.press(await screen.findByTestId('match-ref-1-open'));
    expect(await screen.findByTestId(testID)).toBeTruthy();
    expect(screen.queryByTestId('match-ref-1-start')).toBeNull();
  });

  it('answers after the interview: Selected needs the pay and the day, Not selected a reason', async () => {
    const api = await owner(match({ meeting: meeting({ state: 'answer_due', startsAt: TIME }) }), { answerMeeting: async () => undefined });
    await fireEvent.press(await screen.findByTestId('match-ref-1-selected'));
    expect(screen.getByTestId('match-ref-1-send')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('match-ref-1-not-selected'));
    await fireEvent.press(screen.getByText('Skills do not fit'));
    await fireEvent.press(screen.getByTestId('match-ref-1-send'));
    await waitFor(() => expect(api.answerMeeting).toHaveBeenCalledWith(bizProfile.id, 'm-1', { answer: 'not_selected', reason: 'skills' }));
  });

  it('a refusal is said in plain words', async () => {
    await owner(match(), { meetingPlans: async () => plans(), startMeeting: async () => { throw new ApiError({ status: 409, messages: ['staff words'], body: { code: 'POSITION_LOCKED' } }); } });
    await fireEvent.press(await screen.findByTestId('match-ref-1-open'));
    await fireEvent.press(await screen.findByText('12:00 PM'));
    await fireEvent.press(screen.getByTestId('match-ref-1-plan-full'));
    await fireEvent.press(screen.getByTestId('match-ref-1-start'));
    expect(await screen.findByTestId('match-ref-1-problem')).toHaveTextContent(/You already picked someone for this position/);
    expect(screen.queryByText('staff words')).toBeNull();
  });
});

describe('paid interviews: the words and the days', () => {
  it('every state has words for both sides, and only what waits for this side asks', () => {
    for (const state of ['waiting_business', 'waiting_payment', 'needs_times', 'waiting_seeker', 'accepted', 'booked', 'answer_due', 'waiting_other_answer', 'check', 'selected', 'not_selected', 'no_show', 'not_taken', 'declined', 'cancelled', 'other'] as const) {
      for (const side of ['job_seeker', 'business'] as const) expect(matchWords(side, match({ meeting: meeting({ state }) }), NOW).pill).not.toBe('');
    }
    expect(needsYou(match({ meeting: meeting({ state: 'waiting_payment' }) }), 'job_seeker')).toBe(false);
    expect(needsYou(match(), 'business')).toBe(true);
    expect(needsYou(match(), 'job_seeker')).toBe(false);
  });

  it('sorts a match for the job seeker: what asks is new, what is over is past, the rest is accepted', () => {
    const tab = (state: Meeting['state']) => seekerTab(match({ meeting: meeting({ state }) }));
    expect((['waiting_seeker', 'accepted', 'answer_due'] as const).map(tab)).toEqual(['new', 'new', 'new']);
    expect((['waiting_business', 'booked', 'waiting_other_answer', 'check', 'selected', 'other'] as const).map(tab)).toEqual(Array(6).fill('accepted'));
    expect((['not_selected', 'no_show', 'not_taken', 'declined', 'cancelled'] as const).map(tab)).toEqual(Array(5).fill('past'));
    expect(seekerTab(match())).toBe('accepted');
  });

  it('gives the interview page only a fixed interview, with the place the match holds', () => {
    const place = { name: 'Test Tiffins', address: '12 Test Road', area: 'Test Nagar', contactPerson: null, latitude: 12.9, longitude: 77.5 };
    expect(visitOf(match({ place, meeting: meeting({ state: 'booked', startsAt: TIME }) }))).toMatchObject({ kind: 'interview_booked', startsAt: TIME, businessName: 'Test Tiffins', address: '12 Test Road', canAskTimeChange: false });
    expect(visitOf(match({ meeting: meeting({ state: 'waiting_seeker' }) }))).toBeNull();
  });

  it('on the homes: a fixed interview shows its time and place or person, one tap from the details', async () => {
    const booked = match({ key: 'v-1', person: null, place: { name: 'Test Tiffins', address: null, area: null, contactPerson: null, latitude: null, longitude: null }, meeting: meeting({ state: 'booked', startsAt: TIME }) });
    const api = fakeApi({ config, matches: async () => [booked] });
    await renderWithApp(<V2Provider><MatchNews side="job_seeker" profileId={jsProfile.id} testID="news" /></V2Provider>, { api, account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByTestId('news-fixed')).toHaveTextContent(/Your interview is fixed.*30 Dec, 12:00 PM · Test Tiffins/);
    expect(screen.queryByTestId('news')).toBeNull();
    await fireEvent.press(screen.getByTestId('news-fixed-go'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J5Requests');
  });

  it('on the homes: after the interview the card asks how it went, not to look at a match', async () => {
    const api = fakeApi({ config, matches: async () => [match({ meeting: meeting({ state: 'answer_due' }) })] });
    await renderWithApp(<V2Provider><MatchNews side="business" profileId={jsProfile.id} testID="news" /></V2Provider>, { api, account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByTestId('news')).toHaveTextContent(/How did the interview go\?.*Selected or Not selected.*Give your answer/);
    expect(screen.getByTestId('news')).not.toHaveTextContent(/A match is waiting/);
  });

  it('on the homes: when nobody came, the business reads that, and not that a match is waiting', async () => {
    const api = fakeApi({ config, matches: async () => [match({ meeting: meeting({ state: 'no_show' }) })] });
    await renderWithApp(<V2Provider><MatchNews side="business" profileId={jsProfile.id} testID="news" /></V2Provider>, { api, account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByTestId('news')).toHaveTextContent(/The interview did not happen.*pick a new time or another person.*See the next step/);
  });

  it('an interview that is fixed or already held is told by its own card, not a second time by the home', () => {
    for (const state of ['booked', 'answer_due', 'waiting_other_answer', 'check'] as const) expect(interviewTold([match(), match({ meeting: meeting({ state }) })])).toBe(true);
    for (const state of ['waiting_seeker', 'not_taken', 'not_selected'] as const) expect(interviewTold([match({ meeting: meeting({ state }) })])).toBe(false);
  });

  it('offers only times the server allows', () => {
    const { days, clocks, open } = pickable(plans().times);
    expect(clocks).toEqual(['10:00', '11:00', '12:00']);
    expect(days[0]).toBe('2026-12-29');
    expect(open({ date: '2026-12-29', time: '11:00' })).toBe(false);
    expect(open({ date: '2026-12-29', time: '12:00' })).toBe(true);
  });

  it('drops anything the server should not send', () => {
    const [m] = toMatches({ matches: [{ vacancyId: 'v-1', job: { trade: 'Cook' }, person: { ref: 'r', name: 'Deepa', phone: '9999999999' }, meeting: { id: 'm', state: 'something new' } }, { job: {} }] });
    expect(JSON.stringify(m)).not.toMatch(/9999999999/);
    expect(m?.meeting?.state).toBe('other');
  });
});
