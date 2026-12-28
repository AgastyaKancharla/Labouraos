import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import type { BusinessInterview, ProfileDetails } from '@/api/types';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, bizHome, bizProfile, refHome, refProfile } from '@/test/fixtures';
import { configWith } from '@/test/interestFixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { hiringAnswer, referralTracks, staffMembers, teamMembers } from '@/test/v3bFixtures';
import B7Account from '../screens/B7Account';
import R2Home from '../screens/R2Home';
import { V2Provider } from '../store';
import LiveB2Home, { businessStatus } from './LiveB2Home';
import LiveB7Account from './LiveB7Account';
import LiveR2Home from './LiveR2Home';
import LiveR6Me from './LiveR6Me';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const bizAccount = () => account({ pinSet: true, phoneVerified: false, profiles: [bizProfile] });
const refAccount = () => account({ pinSet: true, phoneVerified: false, profiles: [refProfile] });
/** What the server has saved about the partner (made up). */
const refDetails = (): ProfileDetails => ({
  profileId: 'p-ref',
  kind: 'referral_partner',
  code: 'RF-0042',
  canEdit: true,
  values: { name: 'Test Partner Rao', individualRole: 'shop_owner', partnerBusinessType: null, partnerBusinessName: null, locality: 'JP Nagar', pincode: '560078' },
  locked: {},
});

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

describe('connected business home (LiveB2Home)', () => {
  it('shows the server\'s name, Business ID and status, and no sample value', async () => {
    const api = fakeApi({ home: async () => bizHome() });
    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api, account: bizAccount() });
    expect(await screen.findByTestId('b2-setup')).toHaveTextContent('Your shop and the agreementLeft to do: your photos and the agreement');
    expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel)).toEqual(['Home', 'People', 'Interviews', 'Account', 'Contact']);
    expect(screen.queryByText(/call me|call back/i)).toBeNull();
    expect(screen.queryByTestId('b2-stopped')).toBeNull();
    expect(api.home).toHaveBeenCalledWith('p-biz');
    expect(screen.getByText('Test Tiffins')).toBeTruthy();
    expect(screen.getByText('ID BZ-0318')).toBeTruthy();
    // Nothing of the sample home: its business, its owner, its ID, its people or its money.
    expect(screen.queryByText('Sri Sai Tiffins')).toBeNull();
    expect(screen.queryByText(/BZ-00412/)).toBeNull();
    expect(screen.queryByText(/Suresh/)).toBeNull();
    expect(screen.queryByText(/verified cooks/)).toBeNull();
    expect(screen.queryByText(/15,000|20,000/)).toBeNull();
    expect(screen.queryByText('Verified')).toBeNull();
    expect(screen.queryByText('Checked')).toBeNull();
    // The vacancies are the server's, with the pay the business typed; no area, owner or count that did not come.
    expect(screen.getByTestId('b2-vac-v-1')).toHaveTextContent(/Cook.*Not live yet.*Needs 2 people/);
    expect(screen.queryByText(/Owner/)).toBeNull();
    expect(screen.queryByText(/live vacanc/)).toBeNull();
  });

  it('says where the business stands in plain words', () => {
    expect(businessStatus(bizHome()).title).toBe('Left to do: your photos and the agreement');
    expect(businessStatus(bizHome({ tracker: { ...bizHome().tracker, agreement: 'signed' } })).title).toBe('Your agreement is signed');
    expect(businessStatus(bizHome({ tracker: { ...bizHome().tracker, visit: 'booked' } })).title).toBe('A Laboura visit to your shop is booked');
    expect(businessStatus(bizHome({ tracker: { ...bizHome().tracker, approval: 'approved' } })).title).toBe('Your business is checked');
    expect(businessStatus(bizHome({ tracker: { ...bizHome().tracker, approval: 'paused' } })).title).toBe('Your business is paused');
    expect(businessStatus(bizHome({ suspension: { until: null, permanent: false, reason: null } })).title).toBe('Your business account is on hold');
  });

  it('draws the business card, the interviews, the staff and the vacancies from the server', async () => {
    const iv: BusinessInterview = {
      id: 'iv-1', vacancyCode: 'VC-00018', trade: 'Housekeeping', startsAt: '2026-12-28T05:30:00.000Z', endsAt: '2026-12-28T06:30:00.000Z', resultOpensAt: '2026-12-28T06:30:00.000Z', state: 'upcoming', result: null, resultReason: null,
      candidate: { firstName: 'Anil', age: 24, trade: 'Housekeeping', yearsExperience: 1, languages: [], photoUrl: null },
    };
    const api = fakeApi({
      config: configWith(true),
      home: async () => bizHome({ tracker: { ...bizHome().tracker, approval: 'approved' }, vacancies: [], interviews: [iv, { ...iv, id: 'iv-2', state: 'result_due', candidate: { ...iv.candidate, firstName: 'Mohan' } }], counts: { interviewsUpcoming: 1, placements: 2, workersPlaced: 2 } }),
      hiring: async () => hiringAnswer(),
      staff: async () => staffMembers(),
      profileDetails: async () => ({ profileId: 'p-biz', kind: 'business' as const, code: 'BZ-0318', canEdit: true, values: { businessType: 'bakery', locality: 'Test Nagar', street: '2nd Main', ownerName: 'Meera' }, locked: {} }),
      peopleCounts: async () => [{ vacancyId: 'v-1', suit: 2, theyInterested: 1, youInterested: 0, both: 0 }],
    });
    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api, account: bizAccount() });
    await waitFor(() => expect(screen.getByTestId('b2-card')).toHaveTextContent(/Verified.*Test Tiffins.*Bakery.*Test Nagar.*1 live vacancy.*Owner: Meera.*ID BZ-0318.*Edit/));
    expect(screen.queryByText('Add the shop photo')).toBeNull();
    // One card says what to do now, and only one.
    await waitFor(() => expect(screen.getByTestId('b2-next-answer')).toHaveTextContent(/How did the interview go\?.*Give your answer/));
    expect(screen.queryAllByTestId(/^b2-next-/)).toHaveLength(1);
    // A person who wants the job is seen even while something else comes first.
    expect(screen.getByTestId('b2-wants-you')).toHaveTextContent(/1 person wants your Housekeeping job/);
    expect(screen.getByTestId('b2-vac-v-1')).toHaveTextContent(/Housekeeping.*Live.*Needs 2 people.*2 people suit it · 1 wants this job/);
    expect(screen.getByTestId('b2-interview-iv-1')).toHaveTextContent(/Mon.*28.*Dec.*Anil, 24.*Housekeeping · 1 year of work.*11:00 AM · VC-00018.*Fixed/);
    expect(await screen.findByTestId('b2-staff-pl-1')).toHaveTextContent(/18\/60.*Ravi · Housekeeping.*Guarantee day 18 of 60/);
    // A closed vacancy is under Vacancies, not on the home; the open one opens its own page.
    expect(screen.queryByTestId('b2-vac-v-2')).toBeNull();
    await fireEvent.press(screen.getByTestId('b2-vac-v-1'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/Q6Vacancy?vacancyId=v-1');
    await fireEvent.press(screen.getByTestId('b2-card'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J2fSalaryNudge?for=business');
  });

  it('with the switches off nothing speaks of a fee, of paying or of waiting for the team', async () => {
    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api: fakeApi({ home: async () => bizHome({ vacancies: [] }), hiring: async () => hiringAnswer() }), account: bizAccount() });
    expect(await screen.findByTestId('b2-vac-v-1')).toBeTruthy();
    expect(screen.queryByText(/\bfee\b|\bpay\b|paid|GST|499|refund|money back|Team Lead|approval/i)).toBeNull();
    expect(screen.queryByTestId('b2-protect')).toBeNull();
  });

  it('a business on hold is told so first', async () => {
    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api: fakeApi({ home: async () => bizHome({ suspension: { until: null, permanent: false, reason: null } }) }), account: bizAccount() });
    expect(await screen.findByTestId('b2-stopped')).toHaveTextContent(/Your business account is on hold/);
  });

  it('the tabs, Help and Add a vacancy lead to their screens', async () => {
    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api: fakeApi({ home: async () => bizHome() }), account: bizAccount() });
    await fireEvent.press(await screen.findByTestId('b2-add'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/B8Setup?add=1');
    await fireEvent.press(screen.getByTestId('b2-help'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
    await fireEvent.press(screen.getByRole('tab', { name: 'Account' }));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/B7Account');
  });

  it('opens the shop and agreement, Interviews and Your staff', async () => {
    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api: fakeApi({ home: async () => bizHome() }), account: bizAccount() });
    await fireEvent.press(await screen.findByTestId('b2-setup'));
    expect(router.push).toHaveBeenCalledWith('/v2/B8Setup');
    await fireEvent.press(screen.getByTestId('b2-hiring'));
    expect(router.push).toHaveBeenCalledWith('/v2/B5Hiring');
    await fireEvent.press(screen.getByTestId('b2-staff'));
    expect(router.push).toHaveBeenCalledWith('/v2/B6Staff');
  });

  it('what is left before the first interview stands in one row, and each opens its page', async () => {
    const api = fakeApi({
      config: async () => ({ ...(await configWith(true)()), appInterviews: true }), home: async () => bizHome({ vacancies: [] }), hiring: async () => hiringAnswer(),
      shopCheck: async () => ({ state: 'photo', asked: true, canDo: true, reason: null, placeName: null, placeSearch: true, calls: { from: '09:00', to: '19:00' }, hasPhoto: false, photoUrl: null, proof: null, proofKinds: ['gst'] }),
    } as never);
    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api, account: bizAccount() });
    expect(await screen.findByTestId('b2-steps')).toHaveTextContent(/Details.*Shop photo.*Do now.*Business proof.*Do now.*Agreement/);
    await fireEvent.press(screen.getByTestId('b2-step-proof'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/B8Setup?proof=1');
  });

  it('people switched off: no way to an empty page is offered; switched on: the way to them', async () => {
    const api = fakeApi({ home: async () => bizHome({ vacancies: [] }), hiring: async () => hiringAnswer() });
    const off = await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api, account: bizAccount() });
    expect(await screen.findByTestId('b2-vac-v-1')).toBeTruthy();
    expect(screen.queryByTestId('b2-next')).toBeNull();
    expect(api.peopleCounts).not.toHaveBeenCalled();
    await off.unmount();

    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api: fakeApi({ config: configWith(true), home: async () => bizHome({ tracker: { ...bizHome().tracker, approval: 'approved' }, vacancies: [] }), hiring: async () => hiringAnswer(), peopleCounts: async () => [{ vacancyId: 'v-1', suit: 2, theyInterested: 0, youInterested: 0, both: 0 }] }), account: bizAccount() });
    await waitFor(() => expect(screen.getByTestId('b2-next-suit')).toHaveTextContent(/2 people suit your Housekeeping vacancy/));
    await fireEvent.press(screen.getByTestId('b2-next'));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/B3People?vacancyId=v-1');
  });

  it('a job left as a draft by the sign-up: one tap opens it; with the old flow nothing is said', async () => {
    const on = async () => ({ ...(await configWith(true)()), appInterviews: true });
    const shown = await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api: fakeApi({ config: on, home: async () => bizHome() }), account: bizAccount() });
    expect(await screen.findByTestId('b2-next-draft')).toHaveTextContent(/Your Cook vacancy is not live yet.*No one can see it/);
    await fireEvent.press(screen.getByTestId('b2-next'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/B8Setup?open=1');
    await shown.unmount();

    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api: fakeApi({ config: configWith(true), home: async () => bizHome() }), account: bizAccount() });
    await screen.findByTestId('b2-hiring');
    expect(screen.queryByTestId('b2-next-draft')).toBeNull();
  });

  it('a failed load can be tried again', async () => {
    const home = jest.fn().mockRejectedValueOnce(new ApiError({ status: 500, messages: ['boom'] })).mockResolvedValue(bizHome());
    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api: fakeApi({ home }), account: bizAccount() });
    await fireEvent.press(await screen.findByTestId('live-retry'));
    expect(await screen.findByTestId('b2-hiring')).toBeTruthy();
    expect(screen.queryByText('boom')).toBeNull();
  });

  it('with no business profile it goes back to the start', async () => {
    const api = fakeApi();
    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api, account: account({ profiles: [refProfile] }) });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(api.home).not.toHaveBeenCalled();
  });
});

describe('connected partner home (LiveR2Home)', () => {
  it('shows the server\'s name, code and status, and no sample value', async () => {
    const api = fakeApi({ home: async () => refHome(), referrals: async () => referralTracks(), profileDetails: async () => refDetails() });
    await renderWithApp(<V2Provider><LiveR2Home /></V2Provider>, { api, account: refAccount() });
    expect(await screen.findByTestId('r2-refer')).toBeTruthy();
    expect(api.home).toHaveBeenCalledWith('p-ref');
    expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel)).toEqual(['Home', 'Payouts', 'Me', 'Contact']);
    expect(screen.queryByText(/call me|call back/i)).toBeNull();
    expect(screen.queryByTestId('r2-paused')).toBeNull();
    // The card: the saved name, what the partner is, the area, the code and the server's reward; VERIFIED from the ID check.
    await waitFor(() => expect(screen.getByTestId('r2-card')).toHaveTextContent(/PARTNER ID.*Verified.*Test Partner Rao.*Shop owner.*JP Nagar · 560078.*RF-0042.*₹200 per joining.*2 referred.*₹200 waiting.*Edit ›/));
    // The reward is the server's own figure (₹200 in this answer), never the sample's ₹150, and never without its conditions.
    expect(screen.getByTestId('r2-reward')).toHaveTextContent(/^You earn ₹200 when a person you referred joins a job\. It is paid after your checks are done and Laboura approves it\./);
    expect(screen.getByTestId('r2-ready')).toHaveTextContent('4 of 4 checks done. ₹200 reaches you after Laboura approves it.');
    expect(screen.getByTestId('r2-earned')).toHaveTextContent('Earned so far₹200');
    expect(screen.getByTestId('r2-waiting')).toHaveTextContent('Waiting for you₹200');
    // The people: a number sent is not yet a person referred, and someone who left is not "still looking".
    expect(await screen.findByTestId('r2-funnel')).toHaveTextContent('3referred1still looking1joined a job');
    expect(screen.getByTestId('r2-person-r-1')).toHaveTextContent(/Suma.*Joined a job · Registered Sun 1 Nov.*₹150 paid/);
    expect(screen.getByTestId('r2-person-r-2')).toHaveTextContent(/Mohan.*Registered Tue 10 Nov.*No job yet/);
    expect(screen.getByTestId('r2-person-r-3')).toHaveTextContent(/Kiran.*Sent Sat 5 Dec.*Number sent/);
    expect(screen.getByTestId('r2-person-r-4')).toHaveTextContent(/Ajay.*Did not join/);
    // Nothing of the sample home: its partner, its code, its people or its money.
    expect(screen.queryByText('Ramesh Reddy')).toBeNull();
    expect(screen.queryByText(/RF-00482|Suresh|Manju|₹450|linked/)).toBeNull();
  });

  it('checks not done: one small line, no VERIFIED, and never a card of steps', async () => {
    const home = refHome({ steps: { terms: 'done', selfie: 'not_started', idCheck: 'not_started', upi: 'not_started' }, money: { ...refHome().money, duePaise: 0, approvedPaise: 0, paidPaise: 0 }, referrals: [] });
    await renderWithApp(<V2Provider><LiveR2Home /></V2Provider>, { api: fakeApi({ home: async () => home, referrals: async () => [] }), account: refAccount() });
    expect(await screen.findByTestId('r2-ready')).toHaveTextContent('Before you can be paid: 1 of 4 checks done ›');
    expect(screen.getByTestId('r2-card')).toHaveTextContent(/Not verified yet.*Add photo.*0 referred.*1 of 4 checks/);
    expect(screen.queryByText('Verified')).toBeNull();
    expect(screen.queryByText(/Do this first/)).toBeNull();
    expect(screen.getByTestId('r2-waiting')).toHaveTextContent('Waiting for you₹0');
    expect(await screen.findByTestId('r2-people-none')).toHaveTextContent('No one yet. People who register with your code or link show here.');
  });

  it('money waiting while a check is left says so, with the real amount', async () => {
    const home = refHome({ steps: { terms: 'done', selfie: 'done', idCheck: 'done', upi: 'not_started' } });
    await renderWithApp(<V2Provider><LiveR2Home /></V2Provider>, { api: fakeApi({ home: async () => home, referrals: async () => [] }), account: refAccount() });
    expect(await screen.findByTestId('r2-ready')).toHaveTextContent('₹200 is waiting for you. 3 of 4 checks done. Tap to finish them ›');
  });

  it('people and details that cannot be read are left out; the rest still works', async () => {
    await renderWithApp(<V2Provider><LiveR2Home /></V2Provider>, { api: fakeApi({ home: async () => refHome() }), account: refAccount() });
    expect(await screen.findByTestId('r2-payouts')).toHaveTextContent(/Payouts and your people/);
    expect(screen.queryByTestId('r2-funnel')).toBeNull();
    expect(screen.getByText('Test Partner')).toBeTruthy();
    expect(screen.queryByTestId('live-retry')).toBeNull();
  });

  it('opens refer someone, payouts and what is left before being paid', async () => {
    await renderWithApp(<V2Provider><LiveR2Home /></V2Provider>, { api: fakeApi({ home: async () => refHome() }), account: refAccount() });
    await fireEvent.press(await screen.findByTestId('r2-refer'));
    expect(router.push).toHaveBeenCalledWith('/v2/R3Refer');
    await fireEvent.press(screen.getByTestId('r2-payouts'));
    expect(router.push).toHaveBeenCalledWith('/v2/R4Payouts');
    await fireEvent.press(screen.getByTestId('r2-ready'));
    expect(router.push).toHaveBeenCalledWith('/v2/R5Ready');
  });

  it('a paused partner is told so first; Help and Me lead to their screens', async () => {
    await renderWithApp(<V2Provider><LiveR2Home /></V2Provider>, { api: fakeApi({ home: async () => refHome({ paused: true }) }), account: refAccount() });
    expect(await screen.findByTestId('r2-paused')).toHaveTextContent(/Your partner account is paused/);
    await fireEvent.press(screen.getByTestId('r2-help'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
    await fireEvent.press(screen.getByRole('tab', { name: 'Me' }));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/R6Me');
  });

  it('with no partner profile it goes back to the start', async () => {
    await renderWithApp(<V2Provider><LiveR2Home /></V2Provider>, { api: fakeApi(), account: account({ profiles: [bizProfile] }) });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
  });
});

describe('connected account pages (LiveB7Account, LiveR6Me)', () => {
  it('business: the real name, ID and mobile; Alerts, Help and Delete my account open the remade screens', async () => {
    await renderWithApp(<V2Provider><LiveB7Account /></V2Provider>, { api: fakeApi(), account: bizAccount() });
    expect(await screen.findByTestId('b7-account-name')).toHaveTextContent('Test Tiffins');
    expect(screen.getByTestId('b7-account-code')).toHaveTextContent('ID BZ-0318');
    expect(screen.getByTestId('b7-account-mobile')).toHaveTextContent('Mobile +91 ••••••4321');
    expect(screen.queryByText('Sri Sai Tiffins')).toBeNull();
    expect(screen.queryByText(/29ABCDE1234F1Z5/)).toBeNull();
    expect(screen.queryByText(/9876504321/)).toBeNull();

    await fireEvent.press(screen.getByTestId('b7-account-alerts'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X1Alerts');
    await fireEvent.press(screen.getByTestId('b7-account-help'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
    await fireEvent.press(screen.getByTestId('b7-account-privacy'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X4Privacy');
    await fireEvent.press(screen.getByTestId('b7-account-delete'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X3Delete');
    // The old Help, Messages and Delete screens are not opened from here any more.
    for (const old of ['/help', '/inbox', '/delete-account']) expect(router.push).not.toHaveBeenCalledWith(old);
  });

  it('business: the vacancies, payments, details and people come from the server; a part that does not come is left out', async () => {
    const api = fakeApi({
      home: async () => bizHome({ vacancies: [], tracker: { ...bizHome().tracker, approval: 'approved' } }),
      hiring: async () => hiringAnswer(),
      team: async () => teamMembers(),
      payments: async () => ({ due: [{ id: 'due-1', kind: 'first_hire', amountPaise: 58_882, label: 'staff words', payPageToken: null }], paid: [{ id: 'pay-1', kind: 'position_fee', amountPaise: 58_882, paidAt: '2026-12-21T06:00:00Z', method: 'upi', referenceLast4: '4821', receiptUrl: null, invoiceUrl: null }], refunds: [], payoutDetails: null }),
      profileDetails: async () => ({ profileId: 'p-biz', kind: 'business' as const, code: 'BZ-0318', canEdit: true, values: { businessType: 'bakery', locality: 'Test Nagar', contactPersonName: 'Prakash' }, locked: { businessType: 'agreement_signed' as const } }),
    });
    await renderWithApp(<V2Provider><LiveB7Account /></V2Provider>, { api, account: bizAccount() });
    expect(await screen.findByTestId('b7-vac-v-1')).toHaveTextContent(/Housekeeping · 2 people.*Live.*1 of 2 filled/);
    expect(await screen.findByTestId('b7-paid-pay-1')).toHaveTextContent(/Paid .*21 Dec 2026.*₹588.82/);
    expect(await screen.findByTestId('b7-team-p-m2')).toHaveTextContent(/Prakash.*Manager/);
    expect(await screen.findByText('Bakery · Test Nagar')).toBeTruthy();
    // What is locked has no "Change"; the money that is due is on the payments page, never here.
    expect(screen.queryByText('staff words')).toBeNull();
    await fireEvent.press(screen.getByText('Closed · 1'));
    expect(await screen.findByTestId('b7-vac-v-2')).toHaveTextContent(/Cook · Tandoor/);
    expect(screen.queryByTestId('b7-vac-v-1')).toBeNull();
  });

  it('business: a manager is not shown the payments, and none are asked for', async () => {
    const api = fakeApi();
    await renderWithApp(<V2Provider><LiveB7Account /></V2Provider>, { api, account: account({ profiles: [{ ...bizProfile, businessRole: 'manager' }] }) });
    expect(await screen.findByTestId('b7-account-payments')).toBeTruthy();
    expect(api.payments).not.toHaveBeenCalled();
  });

  it('business: Log out really signs out, then goes to the start', async () => {
    const api = fakeApi();
    const { store } = await renderWithApp(<V2Provider><LiveB7Account /></V2Provider>, { api, account: bizAccount() });
    await fireEvent.press(await screen.findByTestId('b7-account-logout'));
    await waitFor(() => expect(api.signOut).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(store.token()).toBeNull();
  });

  it('partner: the real name, code and mobile, and Log out really signs out', async () => {
    const api = fakeApi();
    await renderWithApp(<V2Provider><LiveR6Me /></V2Provider>, { api, account: refAccount() });
    expect(await screen.findByTestId('r6-me-name')).toHaveTextContent('Test Partner');
    expect(screen.getByTestId('r6-me-code')).toHaveTextContent('Referral partner · code RF-0042');
    expect(screen.getByTestId('r6-me-mobile')).toHaveTextContent('Mobile +91 ••••••4321');
    expect(screen.queryByText('Ramesh Reddy')).toBeNull();
    await fireEvent.press(screen.getByTestId('r6-me-help'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
    await fireEvent.press(screen.getByTestId('r6-me-alerts'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X1Alerts');
    await fireEvent.press(screen.getByTestId('r6-me-delete'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X3Delete');
    expect(router.push).not.toHaveBeenCalledWith('/help');
    await fireEvent.press(screen.getByTestId('r6-me-logout'));
    await waitFor(() => expect(api.signOut).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
  });
});

describe('the partner\'s Me as designed (LiveR6Me)', () => {
  it('shows the saved details and the four checks as the server has them, each with its way on', async () => {
    const home = refHome({ steps: { terms: 'done', selfie: 'done', idCheck: 'not_started', upi: 'not_started' } });
    await renderWithApp(<V2Provider><LiveR6Me /></V2Provider>, { api: fakeApi({ home: async () => home, profileDetails: async () => refDetails() }), account: refAccount() });
    expect(await screen.findByTestId('r6-detail-role')).toHaveTextContent(/You are a.*Shop owner.*Change/);
    expect(screen.getByTestId('r6-detail-area')).toHaveTextContent(/Area.*JP Nagar · 560078.*Change/);
    expect(await screen.findByTestId('r6-check-selfie')).toHaveTextContent(/Your photo.*Done$/);
    expect(screen.getByTestId('r6-check-idCheck')).toHaveTextContent(/ID check.*To do$/);
    expect(screen.getByText('Finish your checks to be paid')).toBeTruthy();
    expect(screen.queryByText(/Date of birth/)).toBeNull();
    await fireEvent.press(screen.getByTestId('r6-check-idCheck'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/R5Ready');
    await fireEvent.press(screen.getByTestId('r6-detail-area'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J2fSalaryNudge?for=referral_partner');
    await fireEvent.press(screen.getByTestId('r6-refer'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/R3Refer');
  });

  it('checks and details that cannot be read are left out, never shown as not done', async () => {
    const api = fakeApi();
    await renderWithApp(<V2Provider><LiveR6Me /></V2Provider>, { api, account: refAccount() });
    expect(await screen.findByTestId('r6-detail-name')).toHaveTextContent(/Test Partner/);
    await waitFor(() => expect(api.home).toHaveBeenCalled());
    expect(screen.queryByText('Get paid')).toBeNull();
    expect(screen.queryByText('Finish your checks to be paid')).toBeNull();
    expect(screen.queryByTestId('r6-detail-role')).toBeNull();
  });
});

describe('the switch between the sample and the connected screen', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('every other build still draws the sample account page, with no providers', async () => {
    await render(<V2Provider><B7Account /></V2Provider>);
    expect(screen.getByTestId('b7-logout')).toBeTruthy();
    expect(screen.getAllByText('Sri Sai Tiffins').length).toBeGreaterThan(0);
  });

  it('every other build still draws the sample partner home, with no providers', async () => {
    await render(<V2Provider><R2Home /></V2Provider>);
    expect(screen.getByTestId('r2-refer')).toBeTruthy();
    expect(screen.getAllByText('Ramesh Reddy').length).toBeGreaterThan(0);
  });

  it('the connected build draws the real account page', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><B7Account /></V2Provider>, { api: fakeApi(), account: bizAccount() });
    expect(await screen.findByTestId('b7-account-name')).toHaveTextContent('Test Tiffins');
    expect(screen.queryByText('Sri Sai Tiffins')).toBeNull();
  });

  it('the connected build draws the real partner home', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><R2Home /></V2Provider>, { api: fakeApi({ home: async () => refHome() }), account: refAccount() });
    expect(await screen.findByTestId('r2-ready')).toBeTruthy();
    expect(screen.getByText('Test Partner')).toBeTruthy();
    expect(screen.queryByText('Ramesh Reddy')).toBeNull();
  });
});
