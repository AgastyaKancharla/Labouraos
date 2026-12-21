import { Linking } from 'react-native';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ProfileHome } from '@/api/types';
import { openSecureSheet } from '@/sheet/openSheet';
import { account, bizHome, bizProfile, jsHome, jsProfile, refHome, refProfile, runningJsHome } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { hiringAnswer, referralTracks, staffMembers } from '@/test/v3bFixtures';
import Home from './index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
jest.mock('@/sheet/openSheet', () => ({ openSecureSheet: jest.fn(async () => 'returned') }));

beforeEach(() => jest.clearAllMocks());

async function renderHome(home: ProfileHome, profiles = [jsProfile], activeProfileId = profiles[0].id) {
  const api = fakeApi({ home: async () => home, sheetLink: async () => ({ url: 'https://app.test/p/x' }) });
  const utils = await renderWithApp(<Home />, { api, account: account({ profiles }), activeProfileId });
  return { ...utils, api };
}

/** Everything the screen shows, as one string (to prove what is NOT there). */
function allText(): string {
  const texts: string[] = [];
  const walk = (node: unknown) => {
    if (typeof node === 'string') texts.push(node);
    else if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object' && 'children' in node) walk((node as { children: unknown }).children);
  };
  walk(screen.toJSON());
  return texts.join(' ');
}

describe('Job seeker Home', () => {
  it('registration not finished: shows each step and Continue opens the steps in the app', async () => {
    const { api } = await renderHome(jsHome({ stuckReason: 'UPI failed twice' }));
    const steps = await screen.findByTestId('js-home-steps');
    expect(within(steps).getByTestId('js-step-profile-done')).toBeTruthy();
    expect(within(steps).getByTestId('js-step-consent-not_started')).toBeTruthy();
    expect(within(steps).getByText('Terms and ₹499 payment')).toBeTruthy();
    expect(screen.getByTestId('js-home-stuck')).toHaveTextContent('UPI failed twice');
    await fireEvent.press(screen.getByTestId('js-home-continue'));
    expect(router.push).toHaveBeenCalledWith('/verify/registration?profileId=p-js');
    expect(api.sheetLink).not.toHaveBeenCalled();
    expect(openSecureSheet).not.toHaveBeenCalled();
  });

  it('7 Dec redesign: "Hi, Ravi" and the ID in the header; navy top says what to finish; each step its own colour, done ticks', async () => {
    await renderHome(jsHome());
    const hero = await screen.findByTestId('js-home-hero');
    expect(screen.getByText('Hi, Ravi')).toBeTruthy();
    expect(screen.getAllByText('JS-1234').length).toBeGreaterThan(0);
    expect(within(hero).getByTestId('js-home-hero-next')).toHaveTextContent(/Finish your registration/);
    const tile = (key: string, accent: string) => screen.getByTestId(`js-step-${key}-tile-${accent}`, { includeHiddenElements: true });
    expect(tile('phone', 'royal')).toBeTruthy();
    expect(tile('profile', 'navy')).toBeTruthy();
    expect(tile('consent', 'cyan')).toBeTruthy();
    expect(tile('selfie', 'gold')).toBeTruthy();
    expect(tile('idCheck', 'orange')).toBeTruthy();
    expect(tile('payment', 'good')).toBeTruthy();
    expect(screen.getByTestId('js-step-profile-tick')).toBeTruthy();
    expect(screen.queryByTestId('js-step-consent-tick')).toBeNull();
  });

  it('he says he paid, not matched with the bank yet: "Checking your payment" (21 Dec 2026), never "Pay ₹499"', async () => {
    await renderHome(
      jsHome({
        steps: { phone: 'done', profile: 'done', consent: 'done', selfie: 'done', idCheck: 'done', payment: 'in_progress' },
        payment: { status: 'confirming', amountPaise: 49_900 },
      }),
    );
    expect(await screen.findByTestId('js-home-confirming')).toHaveTextContent(/Checking your payment.*up to 1 working day.*Please do not pay again/);
    expect(allText()).not.toMatch(/Pay ₹499|few minutes/);
    expect(screen.queryByTestId('js-home-running')).toBeNull();
    expect(screen.queryByTestId('js-home-steps')).toBeNull();
  });

  it('rev 211: paying is confirming and the ID check is not done — the steps and Continue stay on Home', async () => {
    await renderHome(
      jsHome({
        steps: { phone: 'done', profile: 'done', consent: 'done', selfie: 'done', idCheck: 'not_started', payment: 'in_progress' },
        payment: { status: 'confirming', amountPaise: 49_900 },
      }),
    );
    expect(await screen.findByTestId('js-home-confirming')).toBeTruthy();
    expect(screen.getByTestId('js-home-steps')).toBeTruthy();
    expect(screen.getByTestId('js-home-waiting-id-note')).toHaveTextContent(/after your government ID is verified/);
    await fireEvent.press(screen.getByTestId('js-home-continue'));
    expect(router.push).toHaveBeenCalledWith('/verify/registration?profileId=p-js');
  });

  it('4 Dec: paid, Aadhaar partly verified — genuine, the name is being checked (never the Aadhaar name); after "Ask for another ID" says so', async () => {
    const waiting = {
      steps: { phone: 'done', profile: 'done', consent: 'done', selfie: 'done', idCheck: 'in_progress', payment: 'done' },
      payment: { status: 'paid', amountPaise: 49_900 },
      guarantee: { status: 'waiting_id', day: null, totalDays: 30, endsOn: null, hits: 0, maxHits: 3 },
      idPartlyVerified: true,
    } as const;
    await renderHome(jsHome({ ...waiting }));
    const box = await screen.findByTestId('js-home-id-partly');
    expect(box).toHaveTextContent(/Your Aadhaar is genuine\..*Your 30 days start then\./);
    expect(box).not.toHaveTextContent(/another ID/);
  });

  it('4 Dec: the Team Lead asked for another ID — Home says where to send it', async () => {
    await renderHome(
      jsHome({
        steps: { phone: 'done', profile: 'done', consent: 'done', selfie: 'done', idCheck: 'in_progress', payment: 'done' },
        payment: { status: 'paid', amountPaise: 49_900 },
        guarantee: { status: 'waiting_id', day: null, totalDays: 30, endsOn: null, hits: 0, maxHits: 3 },
        idPartlyVerified: true,
        anotherIdRequested: true,
      }),
    );
    expect(await screen.findByTestId('js-home-id-partly')).toHaveTextContent(/open your ID step and take a photo of your PAN card, driving licence or voter ID/);
  });

  it('guarantee running: day X of 30 and hits so far', async () => {
    await renderHome(runningJsHome());
    const running = await screen.findByTestId('js-home-running');
    expect(screen.getByTestId('js-home-ring').props.accessibilityLabel).toBe('Day 12 of 30');
    expect(running).toHaveTextContent(/Your job guarantee is on.*Job offer by Wed 2 Dec 2026, or full refund/);
    expect(screen.getByTestId('js-home-stat-left')).toHaveTextContent(/18.*Days left/);
    expect(screen.getByTestId('js-home-hits')).toHaveTextContent(/Hits 1 of 3/);
    expect(screen.getByTestId('hit-slot-1-used')).toBeTruthy();
    expect(screen.getByTestId('hit-slot-3-free')).toBeTruthy();
    expect(screen.getByTestId('talk-to-laboura')).toBeTruthy();
  });

  it('21 Dec 2026: one hit ends the refund, not the 30 days — "Day 4 of 30", still finding, and a refund line; never "30 days are over"', async () => {
    await renderHome(runningJsHome({ guarantee: { status: 'running', refundApplies: false, day: 4, totalDays: 30, endsOn: '2026-12-24', hits: 1, maxHits: 3 }, refund: { status: 'not_eligible', dueOn: null, amountPaise: 49_900, upiRef: null } }));
    const running = await screen.findByTestId('js-home-running');
    expect(screen.getByTestId('js-home-ring').props.accessibilityLabel).toBe('Day 4 of 30');
    expect(running).toHaveTextContent(/We're still finding you a job/);
    expect(screen.getByTestId('js-home-refund-ended')).toHaveTextContent('Your 30 days run until Thu 24 Dec 2026. Your ₹499 refund no longer applies.');
    expect(screen.getByTestId('js-home-stat-left')).toHaveTextContent(/26.*Days left/);
    expect(screen.getByTestId('js-home-finding')).toBeTruthy();
    expect(screen.queryByTestId('js-home-refund-not_eligible')).toBeNull();
    expect(allText()).not.toMatch(/30 days are over|or full refund/);
  });

  it('no interview booked: no business name anywhere (no-bypass)', async () => {
    await renderHome(runningJsHome());
    await screen.findByTestId('js-home-running');
    expect(screen.queryByTestId('js-home-interview')).toBeNull();
    expect(allText()).not.toMatch(/Test Tiffins|Annapoorna/);
  });

  it('interview booked: business name, address, time and directions', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderHome(
      runningJsHome({
        interview: {
          status: 'booked',
          startsAt: '2026-11-16T05:30:00Z',
          trade: 'Cook',
          businessName: 'Test Tiffins',
          address: '1st Main, JP Nagar',
          latitude: 12.9,
          longitude: 77.58,
          replyDueAt: '2026-11-15T05:30:00Z',
        },
      }),
    );
    const card = await screen.findByTestId('js-home-interview');
    expect(within(card).getByTestId('js-home-interview-business')).toHaveTextContent('Interview at Test Tiffins');
    expect(card).toHaveTextContent(/Mon 16 Nov · 11:00 AM.*Cook · 1st Main, JP Nagar/);
    await fireEvent.press(within(card).getByTestId('js-home-directions'));
    expect(openURL).toHaveBeenCalledWith('https://www.google.com/maps/dir/?api=1&destination=12.9%2C77.58');
  });

  it('5 Dec: an offer waiting for his reply — the time and reply-by, never a business name', async () => {
    await renderHome(runningJsHome({ offer: { startsAt: '2026-11-16T05:30:00Z', replyDueAt: '2026-11-15T05:30:00Z' } }));
    const card = await screen.findByTestId('js-home-offer');
    expect(card).toHaveTextContent(/New job offer/);
    expect(card).toHaveTextContent(/Interview Mon 16 Nov, 11:00 AM/);
    expect(screen.getByTestId('js-home-offer-reply-by')).toHaveTextContent(/Reply to the offer by Sun 15 Nov, 11:00 AM/);
    expect(screen.queryByTestId('js-home-interview')).toBeNull();
    expect(allText()).not.toMatch(/Test Tiffins|Annapoorna/);
  });

  it('Codex on #281: he said yes and the details are on their way — "You said yes", no reply deadline, no business', async () => {
    await renderHome(runningJsHome({ interviewAccepted: { startsAt: '2026-11-16T05:30:00Z' } }));
    const card = await screen.findByTestId('js-home-accepted');
    expect(card).toHaveTextContent(/You said yes to an interview/);
    expect(card).toHaveTextContent(/Interview on Mon 16 Nov, 11:00 AM/);
    expect(screen.queryByTestId('js-home-offer')).toBeNull();
    expect(screen.queryByTestId('js-home-offer-reply-by')).toBeNull();
    expect(allText()).not.toMatch(/Test Tiffins|Annapoorna/);
  });

  it('5 Dec: another ID sent — Home says a Team Lead checks it', async () => {
    await renderHome(
      jsHome({
        steps: { phone: 'done', profile: 'done', consent: 'done', selfie: 'done', idCheck: 'in_progress', payment: 'done' },
        payment: { status: 'paid', amountPaise: 49_900 },
        guarantee: { status: 'waiting_id', day: null, totalDays: 30, endsOn: null, hits: 0, maxHits: 3 },
        idWaitingForTeamLead: true,
      }),
    );
    const banner = await screen.findByTestId('js-home-id-with-tl');
    expect(banner).toHaveTextContent(/Sent to a Team Lead/);
    expect(banner).not.toHaveTextContent(/charged/);
  });

  it('refund paid: shows the UPI reference', async () => {
    await renderHome(runningJsHome({ guarantee: { status: 'ended', day: null, totalDays: 30, endsOn: null, hits: 0, maxHits: 3 }, refund: { status: 'paid', dueOn: '2026-12-14', amountPaise: 49_900, upiRef: 'UPI-TEST-9' } }));
    expect(await screen.findByTestId('js-home-refund-paid')).toHaveTextContent(/Refund of ₹499 paid. UPI reference UPI-TEST-9./);
  });

  it('after 3 hits: paused, with "Pay ₹499 to start again"', async () => {
    await renderHome(runningJsHome({ guarantee: { status: 'deactivated', day: null, totalDays: 30, endsOn: null, hits: 3, maxHits: 3 } }));
    await fireEvent.press(await screen.findByTestId('js-home-pay-again'));
    expect(router.push).toHaveBeenCalledWith('/verify/registration?profileId=p-js');
  });
});

describe('4 Dec 2026: "Ask to change the time"', () => {
  const booked = {
    status: 'booked' as const, id: 'iv-9', canAskTimeChange: true, timeChangeRequested: false,
    startsAt: '2026-11-16T05:30:00Z', trade: 'Cook', businessName: 'Test Tiffins', address: '1st Main, JP Nagar', latitude: 12.9, longitude: 77.58, replyDueAt: null,
  };

  it('job seeker: asks his agent for another time from the interview card (optional words); then says the team will call', async () => {
    const home = runningJsHome({ interview: booked });
    const api = fakeApi({
      home: async () => home,
      askInterviewTimeChange: jest.fn(async (_p: string, interviewId: string) => ({ interviewId, requested: true as const, alreadyAsked: false })),
    });
    await renderWithApp(<Home />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    const card = await screen.findByTestId('js-home-interview');
    await fireEvent.press(within(card).getByTestId('js-home-ask-time'));
    await fireEvent.changeText(screen.getByTestId('js-home-ask-time-text'), 'Any day after 2 PM');
    await fireEvent.press(screen.getByTestId('js-home-ask-time-send'));
    await waitFor(() => expect(api.askInterviewTimeChange).toHaveBeenCalledWith(jsProfile.id, 'iv-9', 'Any day after 2 PM'));
    expect(await screen.findByTestId('js-home-ask-time-asked')).toHaveTextContent(/You asked to change the time\. Our team will call you\./);
  });

  it('job seeker: an open request says so (no second button); an interview that can no longer change has no button', async () => {
    await renderHome(runningJsHome({ interview: { ...booked, timeChangeRequested: true } }));
    expect(await screen.findByTestId('js-home-ask-time-asked')).toBeTruthy();
    expect(screen.queryByTestId('js-home-ask-time')).toBeNull();
  });

  it('job seeker: no button when the server says it cannot change', async () => {
    await renderHome(runningJsHome({ interview: { ...booked, canAskTimeChange: false } }));
    await screen.findByTestId('js-home-interview');
    expect(screen.queryByTestId('js-home-ask-time')).toBeNull();
  });

  it('job seeker: a yes after the interview time says "We\'ll call you with a new time" (no business named)', async () => {
    await renderHome(runningJsHome({ interview: null, interviewTimePassed: true }));
    expect(await screen.findByTestId('js-home-time-passed')).toHaveTextContent(/This interview time has passed\. We'll call you with a new time\./);
    expect(screen.queryByTestId('js-home-interview')).toBeNull();
  });

  it('business: an upcoming interview opens the candidate sheet, which can ask the account agent for another time; a result-due one cannot', async () => {
    const candidate = { firstName: 'Ravi', age: 24, trade: 'Cook', yearsExperience: 3, languages: ['Kannada'], photoUrl: null };
    // Starts a minute from now, so it is still "today" in IST even late at night (an hour ahead is tomorrow after 11 pm).
    const base = { vacancyCode: 'V-1', trade: 'Cook', endsAt: '2026-11-26T07:30:00Z', result: null, resultReason: null, candidate };
    const home = liveHome({
      interviews: [
        { ...base, id: 'iv-1', startsAt: new Date(Date.now() + 60_000).toISOString(), endsAt: new Date(Date.now() + 120_000).toISOString(), resultOpensAt: new Date(Date.now() + 120_000).toISOString(), state: 'upcoming', canAskTimeChange: true, timeChangeRequested: false },
        { ...base, id: 'iv-2', startsAt: '2026-11-26T06:30:00Z', resultOpensAt: '2026-11-26T07:30:00Z', state: 'result_due', canAskTimeChange: false },
      ],
    });
    const api = bizApi(home, {
      askInterviewTimeChange: jest.fn(async (_p: string, interviewId: string) => ({ interviewId, requested: true as const, alreadyAsked: false })),
    });
    await renderWithApp(<Home />, { api, account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' });
    await fireEvent.press(await screen.findByTestId('biz-home-iv-iv-1'));
    await fireEvent.press(await screen.findByTestId('biz-cand-ask-time'));
    await fireEvent.press(screen.getByTestId('biz-cand-ask-time-send'));
    await waitFor(() => expect(api.askInterviewTimeChange).toHaveBeenCalledWith('p-biz', 'iv-1', ''));
    expect(await screen.findByTestId('biz-cand-ask-time-asked')).toBeTruthy();
  });
});

/** A business that is up and running: signed, approved, a live vacancy. */
const liveHome = (over: Partial<ReturnType<typeof bizHome>> = {}) =>
  bizHome({
    tracker: { phoneVerified: true, agreement: 'signed', visit: 'done', visitAt: null, visitAgentFirstName: null, approval: 'approved' },
    vacancies: [{ id: 'v-2', code: 'VC-0007', trade: 'Cook', roleTitle: null, openings: 1, salaryMinPaise: 2_400_000, salaryMaxPaise: null, salaryPeriod: 'monthly', status: 'open', belowLegalMinimum: false }],
    ...over,
  });

function bizApi(home: ReturnType<typeof bizHome>, extra: Partial<Parameters<typeof fakeApi>[0]> = {}) {
  return fakeApi({
    home: async () => home,
    hiring: jest.fn(async () => hiringAnswer()),
    staff: jest.fn(async () => staffMembers()),
    firstHire: jest.fn(async () => { throw new Error('none'); }),
    ...extra,
  });
}

describe('Business Home (redesign, 7 Dec 2026)', () => {
  it('getting started: the steps, one button for the next one (sign the agreement), Talk to Laboura with the ID', async () => {
    await renderHome(bizHome(), [bizProfile]);
    expect(await screen.findByTestId('biz-start-steps')).toHaveTextContent(/Sign the agreement/);
    expect(screen.getByTestId('biz-start-steps')).toHaveTextContent(/We check your business/);
    await fireEvent.press(screen.getByTestId('biz-start-action'));
    expect(router.push).toHaveBeenCalledWith('/verify/business_agreement?profileId=p-biz');
    expect(screen.getByTestId('talk-code')).toHaveTextContent(/BZ-0318/);
  });

  it('getting started: a drafted vacancy is confirmed by code', async () => {
    const home = bizHome({ tracker: { ...bizHome().tracker, agreement: 'signed' }, vacancies: [bizHome().vacancies[0]!] });
    await renderHome(home, [bizProfile]);
    await fireEvent.press(await screen.findByTestId('biz-start-action'));
    expect(router.push).toHaveBeenCalledWith('/vacancy/new?vacancyId=v-1');
  });

  it('running: the pipeline numbers come from Hiring, staff strip by first name, Hire more opens add vacancy', async () => {
    const api = bizApi(liveHome());
    await renderWithApp(<Home />, { api, account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' });
    await screen.findByTestId('biz-pl-shown');
    await waitFor(() => expect(screen.getByTestId('biz-pl-shown')).toHaveTextContent(/4/));
    expect(screen.getByTestId('biz-pl-interviews')).toHaveTextContent(/2/);
    expect(screen.getByTestId('biz-pl-hired')).toHaveTextContent(/1/);
    await waitFor(() => expect(screen.getByTestId('biz-home-staff')).toHaveTextContent(/Ravi/));
    expect(screen.getByTestId('biz-home-staff')).toHaveTextContent(/Day 18 of 60|day 18 of 60/);
    await fireEvent.press(screen.getByTestId('biz-home-hire-more'));
    expect(router.push).toHaveBeenCalledWith('/vacancy/new');
  });

  it('a result is due: "Did you hire Ravi?" with Selected / Not selected that open the result with the choice picked; never a surname or phone', async () => {
    const due = {
      id: 'iv-9', state: 'result_due' as const, startsAt: '2026-12-05T06:00:00Z', endsAt: '2026-12-05T07:00:00Z', resultOpensAt: '2026-12-05T07:00:00Z', trade: 'Cook', vacancyCode: 'VC-0007', result: null, resultReason: null,
      candidate: { firstName: 'Ravi', age: 24, trade: 'Cook', yearsExperience: 2, languages: ['Kannada'], photoUrl: null },
    };
    const api = bizApi(liveHome({ interviews: [due as never] }));
    await renderWithApp(<Home />, { api, account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' });
    expect(await screen.findByTestId('biz-home-action')).toHaveTextContent(/Did you hire Ravi\?/);
    expect(screen.getByTestId('biz-home-iv-iv-9')).toHaveTextContent(/Ravi, 24/);
    expect(screen.getByTestId('biz-home-iv-iv-9')).toHaveTextContent(/Cook · 2 yrs · Kannada/);
    expect(allText()).not.toMatch(/\d{10}/);
    await fireEvent.press(screen.getByTestId('biz-home-selected'));
    expect(router.push).toHaveBeenCalledWith('/interview-result?profileId=p-biz&interviewId=iv-9&pick=selected');
    await fireEvent.press(screen.getByTestId('biz-home-not-selected'));
    expect(router.push).toHaveBeenCalledWith('/interview-result?profileId=p-biz&interviewId=iv-9&pick=not_selected');
    // The candidate sheet offers all three results (the slot is over).
    await fireEvent.press(screen.getByTestId('biz-home-iv-iv-9'));
    await fireEvent.press(await screen.findByTestId('biz-cand-no-show'));
    expect(router.push).toHaveBeenCalledWith('/interview-result?profileId=p-biz&interviewId=iv-9&pick=no_show');
  });

  it('paused by Laboura: says so with the date and that staff and payments carry on', async () => {
    const api = bizApi(liveHome({ suspension: { permanent: false, until: '2026-12-20T05:00:00Z', reason: null } as never }));
    await renderWithApp(<Home />, { api, account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' });
    expect(await screen.findByTestId('biz-paused')).toHaveTextContent(/Your account is paused until/);
    expect(screen.getByTestId('biz-paused')).toHaveTextContent(/Your staff, guarantees and payments carry on/);
  });
});

describe('Referral partner Home (redesign, 7 Dec 2026)', () => {
  const partnerApi = (home = refHome(), extra: Partial<Parameters<typeof fakeApi>[0]> = {}) =>
    fakeApi({ home: async () => home, referrals: jest.fn(async () => referralTracks()), ...extra });

  it('earned = paid + on the way, from the server; the people funnel; first names only', async () => {
    const api = partnerApi();
    await renderWithApp(<Home />, { api, account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('partner-home-earned')).toHaveTextContent(/₹400/);
    expect(screen.getByTestId('partner-home-paid')).toHaveTextContent(/₹200/);
    expect(screen.getByTestId('partner-home-on-the-way')).toHaveTextContent(/₹200/);
    await waitFor(() => expect(screen.getByTestId('partner-funnel-joined')).toHaveTextContent(/1/));
    expect(screen.getByTestId('talk-code')).toHaveTextContent(/RF-0042/);
  });

  it('do this now: someone who has not paid; WhatsApp opens with a reminder and no phone number', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderWithApp(<Home />, { api: partnerApi(), account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('partner-home-nudge')).toHaveTextContent(/Mohan signed up but hasn't paid/);
    await fireEvent.press(screen.getByTestId('partner-home-remind'));
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/wa\.me\/\?text=Hi%20Mohan/));
    expect(decodeURIComponent(open.mock.calls[0][0])).not.toMatch(/\d{10}/);
    await fireEvent.press(screen.getByTestId('partner-home-share'));
    expect(router.push).toHaveBeenCalledWith('/referral-lead');
    open.mockRestore();
  });

  it('a payout the bank refused: "Payment failed — check your UPI details" with the amount, opens Earnings (21 Dec 2026)', async () => {
    const home = refHome();
    const api = partnerApi(refHome({ money: { ...home.money, duePaise: 0, failedPaise: 15_000 } }));
    await renderWithApp(<Home />, { api, account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('partner-home-failed')).toHaveTextContent(/Payment failed — check your UPI details/);
    expect(screen.getByTestId('partner-home-failed')).toHaveTextContent(/₹150 could not be paid to your UPI/);
    await fireEvent.press(screen.getByTestId('partner-home-failed-open'));
    expect(router.replace).toHaveBeenCalledWith('/earnings');
  });

  it('no failed payout: no failure card', async () => {
    await renderWithApp(<Home />, { api: partnerApi(), account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('partner-home-earned')).toBeTruthy();
    expect(screen.queryByTestId('partner-home-failed')).toBeNull();
  });

  it('paused: says so, hides the nudge and the share card', async () => {
    await renderWithApp(<Home />, { api: partnerApi(refHome({ paused: true, pausedReason: null })), account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('partner-paused')).toHaveTextContent(/New referrals are paused/);
    expect(screen.queryByTestId('partner-home-share')).toBeNull();
    expect(screen.queryByTestId('partner-home-nudge')).toBeNull();
  });

  it('unfinished: the steps (terms, selfie, ID check, UPI) with a button for the next one', async () => {
    const home = refHome({ steps: { terms: 'done', selfie: 'not_started', idCheck: 'not_started', upi: 'not_started' } });
    await renderWithApp(<Home />, { api: partnerApi(home), account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('partner-start')).toBeTruthy();
  });
});

describe('Home and profiles', () => {
  it('shows the remembered profile; app v3: the Me tab (which holds My profiles) replaces the profiles pill', async () => {
    await renderHome(refHome(), [jsProfile, refProfile], 'p-ref');
    expect(await screen.findByTestId('partner-home')).toBeTruthy();
    expect(screen.queryByTestId('home-switch-profile')).toBeNull();
    await fireEvent.press(screen.getByTestId('tab-bar-me'));
    expect(router.replace).toHaveBeenCalledWith('/me');
  });
});

describe('Home, app v3 (6 Dec 2026)', () => {
  it('no quick buttons, ad space or profiles pill; the role tab bar is there', async () => {
    await renderHome(jsHome());
    expect(await screen.findByTestId('js-home')).toBeTruthy();
    expect(screen.queryByTestId('home-quick')).toBeNull();
    expect(screen.queryByTestId('home-ad')).toBeNull();
    expect(screen.queryByTestId('js-home-refer')).toBeNull();
    expect(screen.getByTestId('tab-bar-jobs')).toBeTruthy();
    expect(screen.getByTestId('tab-bar-payments')).toBeTruthy();
    expect(screen.queryByTestId('tab-bar-centre')).toBeNull();
  });

  it('job seeker with an offer: "See the offer" opens the offer sheet from My jobs\' journey (Yes / No there)', async () => {
    const offer = { id: 'e-1', kind: 'offer' as const, at: '2026-12-05T06:00:00Z', trade: 'Cook', area: 'JP Nagar', salaryMinPaise: 1_800_000, salaryMaxPaise: 2_000_000, salaryPeriod: 'monthly' as const, startsAt: '2099-01-02T06:00:00Z', replyDueAt: '2099-01-01T12:00:00Z', businessName: null, address: null, latitude: null, longitude: null, result: null, resultReason: null, selectedSalaryPaise: null, joiningDate: null, hit: false, interviewId: 'iv-1', canReply: true, canAskTimeChange: false, timeChangeRequested: false, cancelReason: null, newStartsAt: null };
    const api = fakeApi({
      home: async () => runningJsHome({ offer: { startsAt: '2099-01-02T06:00:00Z', replyDueAt: '2099-01-01T12:00:00Z' } }),
      journey: async () => ({ guarantee: null, counts: { shared: 0, offers: 1, interviews: 0, hits: 1, hitsMax: 3 }, entries: [offer], hits: [] }),
      profileDetails: async () => { throw new Error('not needed'); },
    });
    await renderWithApp(<Home />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('js-home-offer')).toHaveTextContent(/New job offer/);
    await waitFor(() => expect(screen.getByTestId('js-home-stat-offers')).toHaveTextContent(/1/));
    await fireEvent.press(screen.getByTestId('js-home-offer-reply'));
    expect(await screen.findByTestId('offer-sheet')).toHaveTextContent(/Cook.*₹18,000 – ₹20,000\/month.*JP Nagar/);
  });

  it('job seeker not finished: the steps card with Continue, "How Laboura works" and Talk to Laboura; no tips yet', async () => {
    await renderHome(jsHome());
    expect(await screen.findByTestId('js-home-steps')).toHaveTextContent(/Consent/);
    expect(screen.getByTestId('js-home-how')).toHaveTextContent(/We match you/);
    expect(screen.getByTestId('talk-to-laboura')).toBeTruthy();
    expect(screen.queryByTestId('js-home-tips')).toBeNull();
  });

  it('paid, waiting for the ID: "One step left" and "Check my ID now"', async () => {
    await renderHome(jsHome({ steps: { phone: 'done', profile: 'done', consent: 'done', selfie: 'done', idCheck: 'not_started', payment: 'done' }, payment: { status: 'paid', amountPaise: 49_900 }, guarantee: { status: 'waiting_id', day: null, totalDays: 30, endsOn: null, hits: 0, maxHits: 3 } }));
    expect(await screen.findByTestId('js-home-waiting-id')).toHaveTextContent(/One step left.*after your government ID is verified/);
    expect(screen.getByTestId('js-home-continue')).toHaveTextContent('Check my ID now');
  });

  it('ID could not be verified: Try again opens the ID step; the ₹499 can be asked back once paid', async () => {
    await renderHome(jsHome({ steps: { phone: 'done', profile: 'done', consent: 'done', selfie: 'done', idCheck: 'in_progress', payment: 'done' }, payment: { status: 'paid', amountPaise: 49_900 }, guarantee: { status: 'waiting_id', day: null, totalDays: 30, endsOn: null, hits: 0, maxHits: 3 }, idCheckResult: 'failed' }));
    expect(await screen.findByTestId('js-home-id-failed')).toHaveTextContent(/We couldn't verify your ID.*ask for your ₹499 back/);
    await fireEvent.press(screen.getByTestId('js-home-id-retry'));
    expect(router.push).toHaveBeenCalledWith('/verify/registration?profileId=p-js');
  });

  it('waiting for an offer: "We\'re looking for" from my details, with Change', async () => {
    const api = fakeApi({
      home: async () => runningJsHome(),
      journey: async () => ({ guarantee: null, counts: { shared: 1, offers: 0, interviews: 0, hits: 0, hitsMax: 3 }, entries: [], hits: [] }),
      profileDetails: async () => ({ profileId: 'p-js', kind: 'job_seeker', code: 'JS-1234', canEdit: true, locked: {}, values: { trades: [{ trade: 'Housekeeping', years: 2 }], minSalary: 1_600_000, maxSalary: 1_800_000, salaryPeriod: 'monthly', travelDistanceKm: 5, shiftPreference: 'day' } }),
    });
    await renderWithApp(<Home />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('js-home-looking-for')).toHaveTextContent(/Housekeeping · ₹16,000–18,000\/month · within 5 km · Day shift/);
    await fireEvent.press(screen.getByTestId('js-home-looking-change'));
    expect(router.push).toHaveBeenCalledWith('/edit-details?profileId=p-js');
  });

  it('21 Dec 2026: after 3 hits the server shows his ₹499 as not paid (pay again) — still the stopped card, never the sign-up steps', async () => {
    await renderHome(runningJsHome({ payment: { status: 'not_paid', amountPaise: 49_900 }, steps: { phone: 'done', profile: 'done', consent: 'done', selfie: 'done', idCheck: 'done', payment: 'in_progress' }, guarantee: { status: 'deactivated', day: null, totalDays: 30, endsOn: null, hits: 3, maxHits: 3 } }));
    expect(await screen.findByTestId('js-home-deactivated')).toHaveTextContent(/Your registration stopped after 3 hits/);
    expect(screen.queryByTestId('js-home-steps')).toBeNull();
    await fireEvent.press(screen.getByTestId('js-home-pay-again'));
    expect(router.push).toHaveBeenCalledWith('/verify/registration?profileId=p-js');
  });

  it('21 Dec 2026: after 3 hits he says he paid again: "Checking your payment", no Pay again button', async () => {
    await renderHome(runningJsHome({ payment: { status: 'confirming', amountPaise: 49_900 }, guarantee: { status: 'deactivated', day: null, totalDays: 30, endsOn: null, hits: 3, maxHits: 3 } }));
    expect(await screen.findByTestId('js-home-pay-again-checking')).toHaveTextContent(/Checking your payment/);
    expect(screen.queryByTestId('js-home-pay-again')).toBeNull();
    await fireEvent.press(screen.getByTestId('js-home-see-payment'));
    expect(router.push).toHaveBeenCalledWith('/verify/registration?profileId=p-js');
  });

  it('after 3 hits: "stopped after 3 hits", Pay again and See hits', async () => {
    await renderHome(runningJsHome({ guarantee: { status: 'deactivated', day: null, totalDays: 30, endsOn: null, hits: 3, maxHits: 3 } }));
    expect(await screen.findByTestId('js-home-deactivated')).toHaveTextContent(/Your registration stopped after 3 hits/);
    await fireEvent.press(screen.getByTestId('js-home-see-hits'));
    expect(await screen.findByTestId('hits-sheet')).toBeTruthy();
  });

  it('business with a result due: the one action on Home is to give it; the business tab bar has the round + Vacancy', async () => {
    const due = {
      id: 'iv-9', state: 'result_due' as const, startsAt: '2026-12-05T06:00:00Z', endsAt: '2026-12-05T07:00:00Z', resultOpensAt: '2026-12-05T07:00:00Z', trade: 'Cook', vacancyCode: 'VC-0007', result: null, resultReason: null,
      candidate: { firstName: 'Ravi', age: 24, trade: 'Cook', yearsExperience: 2, languages: [], photoUrl: null },
    };
    const api = bizApi(liveHome({ interviews: [due as never] }));
    await renderWithApp(<Home />, { api, account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' });
    expect(await screen.findByTestId('biz-home-action')).toHaveTextContent(/Did you hire Ravi\?/);
    expect(screen.getByTestId('tab-bar-centre')).toBeTruthy();
    expect(screen.getByTestId('tab-bar-hiring')).toBeTruthy();
    expect(screen.getByTestId('tab-bar-staff')).toBeTruthy();
    expect(screen.getByTestId('tab-bar-me')).toHaveTextContent(/Profile/);
  });
});
