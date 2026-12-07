import { Linking } from 'react-native';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import type { ProfileHome } from '@/api/types';
import { openSecureSheet } from '@/sheet/openSheet';
import { account, bizHome, bizProfile, jsHome, jsProfile, refHome, refProfile, runningJsHome } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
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

  it('paid but not matched with the bank yet: "Paid — confirming"', async () => {
    await renderHome(
      jsHome({
        steps: { phone: 'done', profile: 'done', consent: 'done', selfie: 'done', idCheck: 'done', payment: 'in_progress' },
        payment: { status: 'confirming', amountPaise: 49_900 },
      }),
    );
    expect(await screen.findByTestId('js-home-confirming')).toHaveTextContent(/Paid — confirming/);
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

  it('business: each upcoming interview card can ask the account agent; a result-due card cannot', async () => {
    const candidate = { firstName: 'Ravi', age: 24, trade: 'Cook', yearsExperience: 3, languages: [], photoUrl: null };
    const base = { vacancyCode: 'V-1', trade: 'Cook', endsAt: '2026-11-26T07:30:00Z', result: null, resultReason: null, candidate };
    const home = bizHome({
      interviews: [
        { ...base, id: 'iv-1', startsAt: '2026-11-27T05:30:00Z', resultOpensAt: '2026-11-27T06:30:00Z', state: 'upcoming', canAskTimeChange: true, timeChangeRequested: false },
        { ...base, id: 'iv-2', startsAt: '2026-11-26T06:30:00Z', resultOpensAt: '2026-11-26T07:30:00Z', state: 'result_due', canAskTimeChange: false },
      ],
    });
    const api = fakeApi({
      home: async () => home,
      askInterviewTimeChange: jest.fn(async (_p: string, interviewId: string) => ({ interviewId, requested: true as const, alreadyAsked: false })),
    });
    await renderWithApp(<Home />, { api, account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' });
    await fireEvent.press(await screen.findByTestId('biz-interview-iv-1-ask-time'));
    await fireEvent.press(screen.getByTestId('biz-interview-iv-1-ask-time-send'));
    await waitFor(() => expect(api.askInterviewTimeChange).toHaveBeenCalledWith('p-biz', 'iv-1', ''));
    expect(await screen.findByTestId('biz-interview-iv-1-ask-time-asked')).toBeTruthy();
    expect(screen.queryByTestId('biz-interview-iv-2-ask-time')).toBeNull();
  });
});

describe('Business Home', () => {
  it('tracker, agreement button, "candidates after the visit", vacancies with states', async () => {
    await renderHome(bizHome(), [bizProfile]);
    expect(await screen.findByTestId('biz-step-phone-done')).toBeTruthy();
    expect(screen.getByTestId('biz-step-agreement-not_started')).toBeTruthy();
    expect(screen.getByTestId('biz-step-visit-in_progress')).toBeTruthy();
    expect(screen.getByTestId('biz-home-visit-requested')).toHaveTextContent(/will call you to book a visit/);
    expect(screen.getByTestId('biz-home-after-visit')).toBeTruthy();
    expect(screen.getByTestId('biz-home-vacancy-v-1')).toHaveTextContent(/Cook × 2/);
    expect(screen.getByTestId('biz-home-vacancy-v-1')).toHaveTextContent(/below legal minimum/);
    expect(screen.getByTestId('biz-home-vacancy-v-2')).toHaveTextContent(/Waiting for approval/);
    await fireEvent.press(screen.getByTestId('biz-home-confirm-v-1'));
    expect(router.push).toHaveBeenCalledWith('/vacancy/new?vacancyId=v-1');
    expect(screen.queryByTestId('biz-home-confirm-v-2')).toBeNull();
    await fireEvent.press(screen.getByTestId('biz-home-sign'));
    expect(router.push).toHaveBeenCalledWith('/verify/business_agreement?profileId=p-biz');
  });

  it('5 Dec: a vacancy our team added or changed is confirmed by the SMS link, not by the in-app draft confirm', async () => {
    const home = bizHome();
    if (home.kind !== 'business') throw new Error('fixture');
    await renderHome({ ...home, vacancies: [{ id: 'VC-9', code: 'VC-9', trade: 'Helper', openings: 1, status: 'awaiting_otp', belowLegalMinimum: false }] }, [bizProfile]);
    expect(await screen.findByTestId('biz-home-confirm-sms-VC-9')).toHaveTextContent(/link we sent you by SMS/);
    expect(screen.queryByTestId('biz-home-confirm-VC-9')).toBeNull();
  });

  it('visit booked with the agent first name; verified hides the waiting banner; never a phone number', async () => {
    await renderHome(
      bizHome({ tracker: { phoneVerified: true, agreement: 'signed', visit: 'done', visitAt: '2026-11-16T05:30:00Z', visitAgentFirstName: 'Kiran', approval: 'approved' }, counts: { interviewsUpcoming: 2, placements: 1, workersPlaced: 1 } }),
      [bizProfile],
    );
    expect(await screen.findByTestId('biz-step-verified-done')).toBeTruthy();
    expect(screen.queryByTestId('biz-home-after-visit')).toBeNull();
    expect(screen.queryByTestId('biz-home-sign')).toBeNull();
    expect(allText()).not.toMatch(/\d{10}/);
    expect(screen.getByTestId('biz-stat-interviews')).toHaveTextContent(/2.*Interviews coming up/);
    expect(screen.getByTestId('biz-stat-placements')).toHaveTextContent(/1.*People hired/);
    expect(screen.getByTestId('biz-hero-agreement-green')).toBeTruthy();
    expect(screen.getByTestId('biz-hero-approval-green')).toBeTruthy();
    // A worker placed, but the report is switched off on the server: no card.
    expect(screen.queryByTestId('biz-home-workers')).toBeNull();
  });

  it('"Report a worker left" shows when a worker is placed and the server switched it on (contract 8.2)', async () => {
    const api = fakeApi({
      home: async () => bizHome({ counts: { interviewsUpcoming: 0, placements: 1, workersPlaced: 1 } }),
      config: async () => ({ googleSignIn: true, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, workerLeftReports: true }),
    });
    await renderWithApp(<Home />, { api, account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' });
    expect(await screen.findByTestId('biz-home-workers')).toHaveTextContent(/Did a worker leave\?/);
  });

  it('no worker placed yet: no "Report a worker left"', async () => {
    await renderHome(bizHome(), [bizProfile]);
    expect(await screen.findByTestId('biz-home-hero')).toBeTruthy();
    expect(screen.queryByTestId('biz-home-workers')).toBeNull();
  });

  it('hero chips colour agreement / visit / approval; stat tiles royal / cyan / green', async () => {
    await renderHome(bizHome(), [bizProfile]);
    expect(await screen.findByTestId('biz-home-hero')).toHaveTextContent(/Business/);
    expect(screen.getByTestId('biz-hero-agreement-amber')).toHaveTextContent('Sign the agreement');
    expect(screen.getByTestId('biz-hero-agreement-amber').props.accessibilityLabel).toBe('Agreement signed: Not started');
    expect(screen.getByTestId('biz-hero-visit-amber')).toHaveTextContent('Verification visit: In progress');
    expect(screen.getByTestId('biz-hero-approval-neutral')).toHaveTextContent('Laboura approval: Not started');
    expect(screen.getByTestId('biz-stat-vacancies')).toHaveTextContent(/2.*Vacancies/);
    expect(screen.getByTestId('biz-stat-vacancies-bar-royal')).toBeTruthy();
    expect(screen.getByTestId('biz-stat-interviews-bar-cyan')).toBeTruthy();
    expect(screen.getByTestId('biz-stat-placements-bar-good')).toBeTruthy();
  });

  it('26 Nov: interview cards — who and when, "Give the result" once due, the result once sent; never a surname or phone', async () => {
    const candidate = { firstName: 'Ravi', age: 24, trade: 'Cook', yearsExperience: 3, languages: ['Kannada', 'Hindi'], photoUrl: null };
    const base = { vacancyCode: 'V-1', trade: 'Cook', endsAt: '2026-11-26T07:30:00Z', result: null, resultReason: null, candidate };
    await renderHome(
      bizHome({
        interviews: [
          { ...base, id: 'iv-1', startsAt: '2026-11-26T06:30:00Z', resultOpensAt: '2026-11-26T07:30:00Z', state: 'result_due' },
          { ...base, id: 'iv-2', startsAt: '2026-11-27T05:30:00Z', resultOpensAt: '2026-11-27T06:30:00Z', state: 'upcoming', candidate: { ...candidate, firstName: 'Manjunath' } },
          { ...base, id: 'iv-3', startsAt: '2026-11-28T05:30:00Z', resultOpensAt: '2026-11-28T06:30:00Z', state: 'waiting_for_candidate', candidate: { ...candidate, firstName: 'Suresh' } },
          { ...base, id: 'iv-4', startsAt: '2026-11-25T05:30:00Z', resultOpensAt: '2026-11-25T06:30:00Z', state: 'result_sent', result: 'not_selected', resultReason: 'experience', candidate: { ...candidate, firstName: 'Anil' } },
        ],
      }),
      [bizProfile],
    );
    const cards = await screen.findByTestId('biz-interviews');
    expect(cards).toHaveTextContent(/Ravi shortlisted/);
    expect(cards).toHaveTextContent(/24 yrs · Cook · 3 yrs experience/);
    expect(cards).toHaveTextContent(/Speaks Kannada, Hindi/);
    expect(screen.getByTestId('biz-interview-iv-1-when')).toHaveTextContent('Cook interview · Thu 26 Nov, 12:00 PM');
    expect(screen.getByTestId('biz-interview-upcoming')).toHaveTextContent(/You can give the result from 12:00 PM/);
    expect(screen.getByTestId('biz-interview-waiting_for_candidate')).toHaveTextContent(/Waiting for Suresh to confirm/);
    expect(screen.getByTestId('biz-interview-result_sent')).toHaveTextContent(/Not selected \(Experience\)/);
    expect(allText()).not.toMatch(/\d{10}/);
    await fireEvent.press(screen.getByTestId('biz-interview-iv-1-result'));
    expect(router.push).toHaveBeenCalledWith('/interview-result?profileId=p-biz&interviewId=iv-1');
    expect(screen.queryByTestId('biz-interview-iv-2-result')).toBeNull();
  });

  it('rev 211: a shop with no visit is verified once the agreement is signed and approved', async () => {
    await renderHome(bizHome({ tracker: { phoneVerified: true, agreement: 'signed', visit: 'not_booked', visitAt: null, visitAgentFirstName: null, approval: 'approved' } }), [bizProfile]);
    expect(await screen.findByTestId('biz-step-verified-done')).toBeTruthy();
    expect(screen.queryByTestId('biz-step-visit-not_started')).toBeNull();
  });

  it('booked visit says who comes and when', async () => {
    await renderHome(bizHome({ tracker: { phoneVerified: true, agreement: 'signed', visit: 'booked', visitAt: '2026-11-16T05:30:00Z', visitAgentFirstName: 'Kiran', approval: 'waiting' } }), [bizProfile]);
    expect(await screen.findByTestId('biz-home-visit-booked')).toHaveTextContent('Kiran from Laboura visits on Mon 16 Nov, 11:00 AM.');
  });
});

describe('Referral partner Home', () => {
  it('share link, QR, WhatsApp text and copy', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderHome(refHome(), [refProfile]);
    expect(await screen.findByTestId('ref-home-link')).toHaveTextContent('https://app.test/r/RF-0042');
    expect(screen.getByTestId('qr-code').props.accessibilityLabel).toBe('https://app.test/r/RF-0042');
    await fireEvent.press(screen.getByTestId('ref-home-whatsapp'));
    expect(openURL).toHaveBeenCalledWith(`https://wa.me/?text=${encodeURIComponent('Looking for a job in Bengaluru? Register with Laboura: https://app.test/r/RF-0042')}`);
    await fireEvent.press(screen.getByTestId('ref-home-copy'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('https://app.test/r/RF-0042');
    expect(await screen.findByText('Link copied')).toBeTruthy();
  });

  it('people referred by first name and stage only; money due / approved / paid; signed papers', async () => {
    const { api } = await renderHome(refHome(), [refProfile]);
    expect(await screen.findByTestId('ref-home-person-r-1')).toHaveTextContent(/Suma.*Joined/);
    expect(screen.getByTestId('ref-home-person-r-2')).toHaveTextContent(/Mohan.*Registered/);
    expect(allText()).not.toMatch(/\d{10}/);
    expect(screen.getByTestId('ref-home-due')).toHaveTextContent(/₹200/);
    expect(screen.getByTestId('ref-home-paid')).toHaveTextContent(/₹200/);
    expect(screen.getByTestId('ref-home-referred-count')).toHaveTextContent(/2.*People you referred/);
    expect(screen.getByTestId('ref-home-referred-count-bar-cyan')).toBeTruthy();
    expect(screen.getByTestId('ref-home-due-bar-gold')).toBeTruthy();
    expect(screen.getByTestId('ref-home-paid-bar-good')).toBeTruthy();
    expect(screen.getByTestId('ref-home-share-accent-gold')).toBeTruthy();
    expect(screen.getByTestId('ref-home-payout-po-1')).toHaveTextContent(/UPI ref UPI-TEST-1/);
    await fireEvent.press(screen.getByTestId('ref-home-doc-consent'));
    await waitFor(() => expect(api.sheetLink).toHaveBeenCalledWith('p-ref', 'document', 'doc-consent'));
  });

  it('"Send a lead" shows only when the server switched it on (contract 7.3b)', async () => {
    await renderHome(refHome(), [refProfile]);
    expect(await screen.findByTestId('ref-home-link')).toBeTruthy();
    expect(screen.queryByTestId('ref-home-lead')).toBeNull();
    const api = fakeApi({
      home: async () => refHome(),
      config: async () => ({ googleSignIn: true, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, referralLeads: true }),
    });
    screen.unmount();
    await renderWithApp(<Home />, { api, account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('ref-home-lead')).toHaveTextContent(/Know someone\?/);
  });

  it('paused: says so, and hides the share link', async () => {
    await renderHome(refHome({ paused: true, pausedReason: null }), [refProfile]);
    expect(await screen.findByTestId('ref-home-paused')).toHaveTextContent(/Money you already earned is still paid/);
    expect(screen.queryByTestId('ref-home-share')).toBeNull();
  });

  it('unfinished: steps and Continue', async () => {
    await renderHome(refHome({ steps: { terms: 'done', selfie: 'not_started', idCheck: 'not_started', upi: 'not_started' }, shareLink: null }), [refProfile]);
    expect(await screen.findByTestId('ref-step-upi-not_started')).toBeTruthy();
    expect(screen.getByTestId('ref-home-continue')).toBeTruthy();
  });
});

describe('Home and profiles', () => {
  it('shows the remembered profile; app v3: the Me tab (which holds My profiles) replaces the profiles pill', async () => {
    await renderHome(refHome(), [jsProfile, refProfile], 'p-ref');
    expect(await screen.findByTestId('ref-home')).toBeTruthy();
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

  it('after 3 hits: "stopped after 3 hits", Pay again and See hits', async () => {
    await renderHome(runningJsHome({ guarantee: { status: 'deactivated', day: null, totalDays: 30, endsOn: null, hits: 3, maxHits: 3 } }));
    expect(await screen.findByTestId('js-home-deactivated')).toHaveTextContent(/Your registration stopped after 3 hits/);
    await fireEvent.press(screen.getByTestId('js-home-see-hits'));
    expect(await screen.findByTestId('hits-sheet')).toBeTruthy();
  });

  it('business with a result due: the next step is to give it', async () => {
    const due = {
      id: 'iv-9', state: 'result_due' as const, startsAt: '2026-12-05T06:00:00Z', endsAt: '2026-12-05T07:00:00Z', trade: 'Cook', vacancyCode: 'VC-0007', result: null, resultReason: null,
      candidate: { firstName: 'Ravi', age: 24, trade: 'Cook', yearsExperience: 2, languages: [], photoUrl: null },
    };
    await renderHome(bizHome({ tracker: { ...bizHome().tracker, agreement: 'signed' }, interviews: [due as never] }), [bizProfile]);
    expect(await screen.findByTestId('next-step-biz-result')).toHaveTextContent(/Give the result for Ravi's interview/);
    expect(screen.getByTestId('tab-bar-centre')).toBeTruthy();
    expect(screen.getByTestId('tab-bar-hiring')).toBeTruthy();
  });
});
