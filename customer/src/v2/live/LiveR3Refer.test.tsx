import { Linking } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import type { ReferralLeadsAnswer } from '@/api/types';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, refHome, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import R3Refer from '../screens/R3Refer';
import { V2Provider } from '../store';
import LiveR3Refer, { LEADS_OFF_TEXT, checkLead, leadProblem, tenDigits, toLeadBody, type LeadDraft } from './LiveR3Refer';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const LINK = 'https://app.test/r/RF-0042';
const refAccount = () => account({ pinSet: true, phoneVerified: false, profiles: [refProfile] });
const cfg = { googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, signInMode: 'pin' as const };
/** GET /config with the partners' "send a lead" switched on. */
const leadsOn = async () => ({ ...cfg, referralLeads: true });

const answer = (over: Partial<ReferralLeadsAnswer> = {}): ReferralLeadsAnswer => ({
  open: true,
  leads: [
    { id: 'l-1', firstName: 'Suma', kind: 'job_seeker', stage: 'registered', sentAt: '2026-11-20T06:00:00Z' },
    { id: 'l-2', firstName: 'Test Bakery', kind: 'business', stage: 'with_team', sentAt: '2026-11-21T06:00:00Z' },
    { id: 'l-3', firstName: null, kind: null, stage: 'closed', sentAt: '2026-11-22T06:00:00Z' },
  ],
  ...over,
});

const refused = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) => new ApiError({ status, messages: [message], body: { statusCode: status, code, message, ...extra } });

const show = (api: ReturnType<typeof fakeApi>) => renderWithApp(<V2Provider><LiveR3Refer /></V2Provider>, { api, account: refAccount() });
const pressText = (text: string) => fireEvent.press(screen.getByText(text));
const AGREED = 'This person agreed that Laboura can call them';
const draft = (over: Partial<LeadDraft> = {}): LeadDraft => ({ name: 'Kiran Rao', phone: '9876500000', kind: null, area: '', agreed: true, ...over });
/** The app's words are not under test here: any key reads as itself. */
const t = (key: string) => key;

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

describe('connected refer someone (LiveR3Refer): the code and the link', () => {
  it('shows the server\'s code, link and reward, a real QR of the link, and shares the server\'s own text', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const text = `Looking for a job in Bengaluru? Register with Laboura using my code RF-0042: ${LINK}`;
    const api = fakeApi({ home: async () => refHome({ shareText: text }) });
    await show(api);
    expect(await screen.findByTestId('r3-code')).toHaveTextContent('RF-0042');
    expect(api.home).toHaveBeenCalledWith('p-ref');
    expect(screen.getByTestId('r3-link')).toHaveTextContent('app.test/r/RF-0042');
    // The reward is the server's figure (₹200 in this answer), never the sample's ₹150.
    expect(screen.getByText('₹200 when they join a job')).toBeTruthy();
    expect(screen.queryByText(/₹150/)).toBeNull();

    // No QR is drawn until it is asked for, and then it carries the server's link.
    expect(screen.queryByTestId('qr-code')).toBeNull();
    await fireEvent.press(screen.getByTestId('r3-qr-toggle'));
    expect(screen.getByTestId('qr-code').props.accessibilityLabel).toBe(LINK);

    await fireEvent.press(screen.getByTestId('r3-share-whatsapp'));
    expect(openURL).toHaveBeenCalledWith(`https://wa.me/?text=${encodeURIComponent(text)}`);
    await fireEvent.press(screen.getByTestId('r3-copy'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(LINK);
    expect(await screen.findByText('Link copied')).toBeTruthy();

    // Nothing of the sample screen.
    expect(screen.queryByText(/RF-00482/)).toBeNull();
    expect(screen.queryByText(/Naveen/)).toBeNull();
    expect(screen.queryByTestId('r3-poster')).toBeNull();
    openURL.mockRestore();
  });

  it('with no ready text from the server it shares the server\'s link in the app\'s words', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await show(fakeApi({ home: async () => refHome() }));
    await fireEvent.press(await screen.findByTestId('r3-share-whatsapp'));
    expect(openURL).toHaveBeenCalledWith(`https://wa.me/?text=${encodeURIComponent(`Looking for a job in Bengaluru? Register with Laboura: ${LINK}`)}`);
    openURL.mockRestore();
  });

  it('shows no code, link or QR that the server did not give', async () => {
    await show(fakeApi({ home: async () => refHome({ code: null, shareLink: null }) }));
    expect(await screen.findByTestId('r3-share-none')).toHaveTextContent(/Your code and link are not ready yet/);
    expect(screen.queryByTestId('r3-share')).toBeNull();
    expect(screen.queryByTestId('r3-qr-toggle')).toBeNull();
    expect(screen.queryByTestId('r3-share-whatsapp')).toBeNull();
    await fireEvent.press(screen.getByTestId('r3-share-none'));
    expect(router.push).toHaveBeenCalledWith('/v2/X2Help');
  });

  it('while leads are switched off on the server that part is left out, and no list is asked for', async () => {
    const api = fakeApi({ home: async () => refHome() });
    await show(api);
    expect(await screen.findByTestId('r3-code')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Or send us their number')).toBeNull());
    expect(screen.queryByTestId('r3-form')).toBeNull();
    expect(api.referralLeads).not.toHaveBeenCalled();
    expect(api.sendReferralLead).not.toHaveBeenCalled();
  });

  it('a paused partner sees no code to share and no form, only the leads already sent', async () => {
    const api = fakeApi({ config: leadsOn, home: async () => refHome({ paused: true }), referralLeads: async () => answer({ open: false }) });
    await show(api);
    expect(await screen.findByTestId('r3-paused')).toHaveTextContent(/Your partner account is paused/);
    expect(await screen.findByTestId('r3-lead-l-1')).toBeTruthy();
    expect(screen.queryByTestId('r3-share')).toBeNull();
    expect(screen.queryByTestId('r3-form')).toBeNull();
  });

  it('a failed load can be tried again, and the server\'s own wording is not shown', async () => {
    const home = jest.fn().mockRejectedValueOnce(new ApiError({ status: 500, messages: ['boom'] })).mockResolvedValue(refHome());
    await show(fakeApi({ home }));
    await fireEvent.press(await screen.findByTestId('live-retry'));
    expect(await screen.findByTestId('r3-code')).toHaveTextContent('RF-0042');
    expect(screen.queryByText('boom')).toBeNull();
  });

  it('with no partner profile it goes back to the start', async () => {
    const api = fakeApi();
    await renderWithApp(<V2Provider><LiveR3Refer /></V2Provider>, { api, account: account({ profiles: [] }) });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(api.home).not.toHaveBeenCalled();
  });
});

describe('connected refer someone (LiveR3Refer): sending a number', () => {
  it('starts empty; a name, a number and the person\'s yes send exactly that', async () => {
    const api = fakeApi({ config: leadsOn, home: async () => refHome(), referralLeads: async () => answer({ leads: [] }), sendReferralLead: async () => ({ leadId: 'l-9', stage: 'with_team' }) });
    await show(api);
    await screen.findByTestId('r3-form');
    expect(api.referralLeads).toHaveBeenCalledWith('p-ref');
    expect(screen.getByTestId('r3-name').props.value).toBe('');
    expect(screen.getByTestId('r3-phone').props.value).toBe('');
    expect(screen.getByTestId('r3-leads-none')).toHaveTextContent('You have not sent anyone yet.');

    await fireEvent.changeText(screen.getByTestId('r3-name'), '  Kiran   Rao ');
    await fireEvent.changeText(screen.getByTestId('r3-phone'), '+91 98765 00000');
    expect(screen.getByTestId('r3-phone').props.value).toBe('9876500000');
    await pressText(AGREED);
    await fireEvent.press(screen.getByTestId('r3-send'));
    await waitFor(() => expect(api.sendReferralLead).toHaveBeenCalledTimes(1));
    expect(api.sendReferralLead).toHaveBeenCalledWith('p-ref', { name: 'Kiran Rao', phone: '9876500000', personAgreed: true });
    expect(await screen.findByTestId('r3-sent')).toHaveTextContent('Laboura has this number. Our team will call them. Its state is in the list below.');
    // The form is empty again and the list is asked for again.
    expect(screen.getByTestId('r3-name').props.value).toBe('');
    expect(screen.getByTestId('r3-phone').props.value).toBe('');
    await waitFor(() => expect(api.referralLeads).toHaveBeenCalledTimes(2));
    // It never says the person is linked or registered: a lead is not a registration.
    expect(screen.queryByText(/linked to you/)).toBeNull();
  });

  it('who they are and the area are sent only when given, the area from Laboura\'s own list', async () => {
    const api = fakeApi({ config: leadsOn, home: async () => refHome(), referralLeads: async () => answer({ leads: [] }), sendReferralLead: async () => ({ leadId: 'l-9', stage: 'registered' }) });
    await show(api);
    await screen.findByTestId('r3-form');
    await pressText('Need staff for a business');
    expect(screen.getByText('The reward is only for a person who joins a job. A business lead has no reward today.')).toBeTruthy();
    await pressText('Need a job');
    await fireEvent.changeText(screen.getByTestId('r3-name'), 'Manju Nath');
    await fireEvent.changeText(screen.getByTestId('r3-phone'), '9876543210');
    await fireEvent.changeText(screen.getByTestId('r3-area'), 'btm');
    await fireEvent.press(await screen.findByText('BTM Layout'));
    await pressText(AGREED);
    await fireEvent.press(screen.getByTestId('r3-send'));
    await waitFor(() => expect(api.sendReferralLead).toHaveBeenCalledWith('p-ref', { name: 'Manju Nath', phone: '9876543210', personAgreed: true, kind: 'job_seeker', area: 'BTM Layout' }));
    // A number sent before comes back in its own stage: the screen promises no call for it.
    expect(await screen.findByTestId('r3-sent')).toHaveTextContent('Laboura has this number. Its state is in the list below.');
  });

  it('sends nothing while the name, the number or the person\'s yes is missing, or the number is the partner\'s own', async () => {
    const api = fakeApi({ config: leadsOn, home: async () => refHome(), referralLeads: async () => answer({ leads: [] }), sendReferralLead: async () => ({ leadId: 'l-9', stage: 'with_team' }) });
    await show(api);
    await screen.findByTestId('r3-form');
    await fireEvent.press(screen.getByTestId('r3-send'));
    expect(screen.getByTestId('r3-problem')).toHaveTextContent(/Type their name/);

    await fireEvent.changeText(screen.getByTestId('r3-name'), 'Kiran');
    await fireEvent.press(screen.getByTestId('r3-send'));
    expect(screen.getByTestId('r3-problem')).toHaveTextContent('Type their 10-digit mobile number.');

    // The account's own number (9876504321 in the test account).
    await fireEvent.changeText(screen.getByTestId('r3-phone'), '9876504321');
    await fireEvent.press(screen.getByTestId('r3-send'));
    expect(screen.getByTestId('r3-problem')).toHaveTextContent('This is your own number. Type the number of the person you are referring.');

    await fireEvent.changeText(screen.getByTestId('r3-phone'), '9876500000');
    await fireEvent.press(screen.getByTestId('r3-send'));
    expect(screen.getByText('Tick that this person agreed that Laboura can call them.')).toBeTruthy();
    expect(api.sendReferralLead).not.toHaveBeenCalled();

    await pressText(AGREED);
    await fireEvent.press(screen.getByTestId('r3-send'));
    await waitFor(() => expect(api.sendReferralLead).toHaveBeenCalledWith('p-ref', { name: 'Kiran', phone: '9876500000', personAgreed: true }));
  });

  it('a refusal from the server is shown in plain words, never in the server\'s own', async () => {
    const sendReferralLead = jest.fn().mockRejectedValue(refused(403, 'NOT_ALLOWED', 'Finish your partner registration first', { reason: 'registration_unfinished' }));
    const api = fakeApi({ config: leadsOn, home: async () => refHome(), referralLeads: async () => answer({ leads: [] }), sendReferralLead });
    await show(api);
    await screen.findByTestId('r3-form');
    await fireEvent.changeText(screen.getByTestId('r3-name'), 'Kiran');
    await fireEvent.changeText(screen.getByTestId('r3-phone'), '9876500000');
    await pressText(AGREED);
    await fireEvent.press(screen.getByTestId('r3-send'));
    expect(await screen.findByTestId('r3-problem')).toHaveTextContent(/You can send a person's number after your four partner checks are done\./);
    expect(screen.queryByText(/Finish your partner registration first/)).toBeNull();
    expect(screen.queryByTestId('r3-sent')).toBeNull();
    // What was typed stays, so it can be sent again later.
    expect(screen.getByTestId('r3-name').props.value).toBe('Kiran');
  });

  it('every refusal the server can give for a lead has plain words', () => {
    expect(leadProblem(t, refused(501, 'NOT_IMPLEMENTED', 'Sending leads is not switched on yet'))).toBe(LEADS_OFF_TEXT);
    expect(leadProblem(t, refused(403, 'REFERRAL_PAUSED', 'Your referral account is paused'))).toBe('Your partner account is paused. New referrals are not taken for now. Money you already earned is still paid.');
    expect(leadProblem(t, refused(403, 'NOT_ALLOWED', 'Finish your partner registration first', { reason: 'registration_unfinished' }))).toMatch(/after your four partner checks are done.*For your payout details, ask Laboura's team for a call/);
    expect(leadProblem(t, refused(403, 'NOT_ALLOWED', 'Only the owner can do this'))).toBe('This is not open for your partner account. Ask Laboura in Help.');
    expect(leadProblem(t, refused(400, 'VALIDATION_FAILED', 'This is your own number', { field: 'phone' }))).toBe('This is your own number. Type the number of the person you are referring.');
    expect(leadProblem(t, refused(400, 'VALIDATION_FAILED', 'Give a 10-digit Indian mobile number', { field: 'phone' }))).toBe('Type their 10-digit mobile number.');
    expect(leadProblem(t, refused(400, 'VALIDATION_FAILED', 'Give the name (2 to 80 letters; a person’s name has no numbers)', { field: 'name' }))).toMatch(/^Type their name: 2 to 80 letters/);
    expect(leadProblem(t, refused(400, 'VALIDATION_FAILED', 'Pick an area from the list', { field: 'area' }))).toBe("Pick their area from Laboura's list, or leave it empty.");
    expect(leadProblem(t, refused(400, 'VALIDATION_FAILED', 'Tick that this person agreed Laboura may call them', { field: 'personAgreed' }))).toBe('Tick that this person agreed that Laboura can call them.');
    expect(leadProblem(t, refused(400, 'VALIDATION_FAILED', 'kind must be job_seeker or business', { field: 'kind' }))).toBe('Choose again whether they need a job or need staff.');
    expect(leadProblem(t, refused(400, 'VALIDATION_FAILED', 'staff wording'))).toBe('Some details were not accepted. Check the name and the number and try again.');
    // The live server puts the code and the field under `details`.
    expect(leadProblem(t, new ApiError({ status: 400, messages: ['This is your own number'], body: { statusCode: 400, message: 'This is your own number', details: { code: 'VALIDATION_FAILED', field: 'phone' } } }))).toMatch(/^This is your own number\. Type/);
    // Anything else falls back to the app's own words for the error, never the server's message.
    expect(leadProblem(t, new ApiError({ status: 500, messages: ['boom'] }))).toBe('common.error');
    expect(leadProblem(t, new ApiError({ status: 0, messages: ['x'], isNetworkError: true }))).toBe('common.networkError');
  });

  it('checks a lead by the server\'s own rules before sending, and builds its body', () => {
    expect(checkLead(draft(), '9876504321')).toBeNull();
    expect(checkLead(draft({ name: 'K' }), null)).toMatch(/^Type their name/);
    expect(checkLead(draft({ name: 'Kiran 9876500000' }), null)).toMatch(/^Type their name/);
    expect(checkLead(draft({ name: 'Kiran 2', kind: 'job_seeker' }), null)).toMatch(/^Type their name/);
    // A shop's name may carry a number ("24/7 Mart"); a person's may not.
    expect(checkLead(draft({ name: '24/7 Mart', kind: 'business' }), null)).toBeNull();
    expect(checkLead(draft({ phone: '5876500000' }), null)).toBe('Type their 10-digit mobile number.');
    expect(checkLead(draft({ phone: '98765' }), null)).toBe('Type their 10-digit mobile number.');
    expect(checkLead(draft({ phone: '9876504321' }), '+91 98765 04321')).toMatch(/^This is your own number/);
    expect(checkLead(draft({ agreed: false }), null)).toBe('Tick that this person agreed that Laboura can call them.');
    expect(tenDigits('098765 00000')).toBe('9876500000');
    expect(tenDigits('+91-98765-00000')).toBe('9876500000');
    expect(tenDigits('98765000001234')).toBe('9876500000');
    expect(toLeadBody(draft({ name: ' Test  Bakery ', kind: 'business', area: 'JP Nagar' }))).toEqual({ name: 'Test Bakery', phone: '9876500000', personAgreed: true, kind: 'business', area: 'JP Nagar' });
    expect(toLeadBody(draft())).toEqual({ name: 'Kiran Rao', phone: '9876500000', personAgreed: true });
  });

  it('a partner whose checks are not finished gets no form: it says why and opens what is left', async () => {
    const api = fakeApi({ config: leadsOn, home: async () => refHome({ steps: { terms: 'done', selfie: 'done', idCheck: 'not_started', upi: 'not_started' } }), referralLeads: async () => answer({ leads: [] }) });
    await show(api);
    expect(await screen.findByTestId('r3-leads-unfinished')).toHaveTextContent(/You can send a person's number after your four partner checks are done\. Do your terms, photo and ID check under Before you can be paid\. For your payout details, ask Laboura's team for a call/);
    expect(screen.queryByTestId('r3-form')).toBeNull();
    // The code and the link can still be shared.
    expect(screen.getByTestId('r3-code')).toHaveTextContent('RF-0042');
    await fireEvent.press(screen.getByTestId('r3-ready'));
    expect(router.push).toHaveBeenCalledWith('/v2/R5Ready');
    expect(api.sendReferralLead).not.toHaveBeenCalled();
  });

  it('the leads sent show the server\'s first name, kind, day and stage; closed to new leads shows no form', async () => {
    const api = fakeApi({ config: leadsOn, home: async () => refHome(), referralLeads: async () => answer({ open: false }) });
    await show(api);
    expect(await screen.findByTestId('r3-leads-closed')).toHaveTextContent(/not taking new numbers from partners right now/);
    expect(screen.queryByTestId('r3-form')).toBeNull();
    expect(screen.getByTestId('r3-lead-l-1')).toHaveTextContent(/Suma.*Needs a job · Sent Fri 20 Nov.*Registered/);
    expect(screen.getByTestId('r3-lead-l-2')).toHaveTextContent(/Test Bakery.*Needs staff · Sent Sat 21 Nov.*With our team/);
    expect(screen.getByTestId('r3-lead-l-3')).toHaveTextContent(/Name not shown.*Sent Sun 22 Nov.*Closed/);
    expect(screen.queryByTestId('r3-leads-none')).toBeNull();
  });

  it('a list that cannot be loaded can be tried again', async () => {
    const referralLeads = jest.fn().mockRejectedValueOnce(new ApiError({ status: 500, messages: ['boom'] })).mockResolvedValue(answer({ leads: [] }));
    await show(fakeApi({ config: leadsOn, home: async () => refHome(), referralLeads }));
    await fireEvent.press(await screen.findByTestId('live-retry'));
    expect(await screen.findByTestId('r3-form')).toBeTruthy();
    expect(screen.queryByText('boom')).toBeNull();
  });
});

describe('R3Refer: the switch between the sample and the connected screen', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('every other build still draws the sample, with no providers', async () => {
    await render(<V2Provider><R3Refer /></V2Provider>);
    expect(screen.getByText('RF-00482')).toBeTruthy();
    expect(screen.getByTestId('r3-poster')).toBeTruthy();
  });

  it('the connected build draws the real screen', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><R3Refer /></V2Provider>, { api: fakeApi({ home: async () => refHome() }), account: refAccount() });
    expect(await screen.findByTestId('r3-code')).toHaveTextContent('RF-0042');
    expect(screen.queryByText('RF-00482')).toBeNull();
  });
});
