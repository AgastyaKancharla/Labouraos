import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderScreen } from '../../../test/utils';
import Agreement from '../P04-Agreement';
import Consent from '../P01-Consent';
import PartnerTerms from '../P-PartnerTerms';
import RegistrationOpen from '../P00-Open';
import PartnerOpenPage from '../P-PartnerOpen';
import PartnerUpiPage from '../P-PartnerUPI';
import VacancyConfirm from '../P07-VacancyConfirm';
import { PAGE_GATE_POLL_MS, pagePass, whatsappHiHref } from './pageGate';
import { legalDocument, openStatus, partnerStatus, TOKEN } from './testData';

/**
 * NO_CODE_PROOF (13 Dec 2026), link pages: no code box. The page opens, or asks for a WhatsApp "Hi" and waits.
 * `pageGate` is absent or `not_used` while the setting is off: then every page is exactly as before.
 */
const NUMBER = '919900011122';
const lockedBase = { otpRequired: true, maskedPhone: '******2345', language: null, registrationComplete: false };
const sendHi = { state: 'send_hi', whatsappNumber: NUMBER };
const regRender = () => renderScreen(<RegistrationOpen />, { portal: 'public', path: `/p/register/${TOKEN}`, route: '/p/register/:token' });
const headerOf = (api: ReturnType<typeof mockApi>, index: number) => (api.fetch.mock.calls[index]![1] as RequestInit).headers as Record<string, string>;

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.useRealTimers());

describe('page gate helpers', () => {
  it('builds the WhatsApp link only when a number is known', () => {
    expect(whatsappHiHref(NUMBER)).toBe(`https://wa.me/${NUMBER}?text=Hi`);
    expect(whatsappHiHref(undefined)).toBeNull();
    expect(whatsappHiHref('')).toBeNull();
  });
});

describe('P00-Open without a code', () => {
  it('send_hi: shows only "Send Hi on WhatsApp", no code box, nothing personal', async () => {
    mockApi({ [`GET /registration/${TOKEN}/status`]: { ...lockedBase, pageGate: sendHi } });
    regRender();
    const button = await screen.findByRole('link', { name: 'Send Hi on WhatsApp' });
    expect(button).toHaveAttribute('href', `https://wa.me/${NUMBER}?text=Hi`);
    expect(screen.getByText(/send us the word Hi on WhatsApp\. Send it from the phone number \*\*\*\*\*\*2345/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Send code/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/code/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/OTP/)).not.toBeInTheDocument();
  });

  it('send_hi: asks again every 5 seconds, and opens by itself with the pass it is given (kept for this tab, sent back)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let asked = 0;
    const api = mockApi({
      [`GET /registration/${TOKEN}/status`]: () => (++asked < 3 ? { ...lockedBase, pageGate: sendHi } : { ...openStatus(), pageGate: { state: 'open', pass: 'pass-one' } }),
    });
    regRender();
    await screen.findByRole('link', { name: 'Send Hi on WhatsApp' });
    expect(asked).toBe(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PAGE_GATE_POLL_MS + 50);
    });
    await waitFor(() => expect(asked).toBeGreaterThanOrEqual(2));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PAGE_GATE_POLL_MS + 50);
    });
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
    expect(pagePass.get(TOKEN)).toBe('pass-one');
    expect(pagePass.isOpen(TOKEN)).toBe(true);
    // The first calls carried no pass; once issued, the next status call sends it back.
    expect(headerOf(api, 0)['x-page-pass']).toBeUndefined();
    const last = api.fetch.mock.calls.length - 1;
    expect(headerOf(api, last)['x-page-pass']).toBe('pass-one');
  });

  it('send_hi with no WhatsApp number anywhere: says it in words, no broken link', async () => {
    mockApi({ [`GET /registration/${TOKEN}/status`]: { ...lockedBase, pageGate: { state: 'send_hi' } } });
    regRender();
    expect(await screen.findByText('Send Hi to the Laboura WhatsApp number.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Send Hi on WhatsApp' })).not.toBeInTheDocument();
  });

  it('the number from GET /health is used when the gate carries none', async () => {
    mockApi({
      [`GET /registration/${TOKEN}/status`]: { ...lockedBase, pageGate: { state: 'send_hi' } },
      'GET /health': { status: 'ok', noCodeProof: true, noCodeGates: [], whatsappNumber: NUMBER },
    });
    regRender();
    expect(await screen.findByRole('link', { name: 'Send Hi on WhatsApp' })).toHaveAttribute('href', `https://wa.me/${NUMBER}?text=Hi`);
  });

  it('too_many_browsers: asks them to ask the agent for a new link', async () => {
    mockApi({ [`GET /registration/${TOKEN}/status`]: { ...lockedBase, pageGate: { state: 'too_many_browsers' } } });
    regRender();
    expect(await screen.findByText(/ask your Laboura agent to send you a new link/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Send Hi on WhatsApp' })).not.toBeInTheDocument();
  });

  it('not_used (setting off for this link): the code box is exactly as before', async () => {
    mockApi({ [`GET /registration/${TOKEN}/status`]: { ...lockedBase, pageGate: { state: 'not_used' } } });
    regRender();
    expect(await screen.findByRole('button', { name: 'Send code to ******2345' })).toBeInTheDocument();
    expect(screen.queryByText('One small step')).not.toBeInTheDocument();
  });

  it('a page opened by a pass goes straight to its step and the steps use the stand-in request id', async () => {
    pagePass.set(TOKEN, 'pass-one');
    pagePass.setOpen(TOKEN, true);
    const api = mockApi({ [`GET /registration/${TOKEN}/status`]: { ...openStatus(), pageGate: { state: 'open' } } });
    regRender();
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
    expect(api.calls(`GET /registration/${TOKEN}/status`)[0]!.query.get('requestId')).toBe('page-pass');
  });
});

describe('P-PartnerOpen without a code', () => {
  const render = () => renderScreen(<PartnerOpenPage />, { portal: 'public', path: `/p/partner/${TOKEN}`, route: '/p/partner/:token' });
  it('send_hi shows the Hi button and no code box; too_many_browsers asks for a new link', async () => {
    mockApi({ [`GET /referral-registration/${TOKEN}/status`]: { otpRequired: true, maskedPhone: '******3210', language: null, registrationComplete: false, pageGate: sendHi } });
    const first = render();
    expect(await screen.findByRole('link', { name: 'Send Hi on WhatsApp' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Send code/ })).not.toBeInTheDocument();
    first.unmount();
    mockApi({ [`GET /referral-registration/${TOKEN}/status`]: { otpRequired: true, maskedPhone: '******3210', language: null, registrationComplete: false, pageGate: { state: 'too_many_browsers' } } });
    render();
    expect(await screen.findByText(/ask your Laboura agent to send you a new link/)).toBeInTheDocument();
  });

  it('not_used: the code box stays', async () => {
    mockApi({ [`GET /referral-registration/${TOKEN}/status`]: { otpRequired: true, maskedPhone: '******3210', language: null, registrationComplete: false, pageGate: { state: 'not_used' } } });
    render();
    expect(await screen.findByRole('button', { name: 'Send code to ******3210' })).toBeInTheDocument();
  });
});

describe('P-PartnerUPI keeps its code', () => {
  it('opened by a page pass, the payout details still need a code: send it, type it, then save', async () => {
    const user = userEvent.setup();
    pagePass.set(TOKEN, 'pass-one');
    pagePass.setOpen(TOKEN, true);
    const api = mockApi({
      [`GET /referral-registration/${TOKEN}/status`]: { ...partnerStatus({ currentStep: 'upi' }), pageGate: { state: 'open' } },
      'POST /consent/send-otp': { requestId: 'payout-req', phone: '******3210' },
      [`POST /referral-registration/${TOKEN}/verify-otp`]: partnerStatus({ currentStep: 'upi' }),
      [`POST /referral-registration/${TOKEN}/upi`]: { id: 'pa1', maskedValue: 'ra***@okaxis', status: 'pending' },
    });
    renderScreen(<PartnerUpiPage />, { portal: 'public', path: `/p/partner/${TOKEN}/upi`, route: '/p/partner/:token/upi' });
    await user.type(await screen.findByLabelText(/UPI ID \(like/), 'ramesh@okaxis');
    expect(screen.queryByRole('button', { name: 'Save payout details' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send code to save' }));
    expect(api.calls('POST /consent/send-otp')).toHaveLength(1);
    await user.click(screen.getAllByRole('textbox').find((el) => el.getAttribute('inputmode') === 'numeric')!);
    await user.paste('123456');
    await waitFor(() => expect(api.calls(`POST /referral-registration/${TOKEN}/upi`)).toHaveLength(1));
    expect(api.calls(`POST /referral-registration/${TOKEN}/verify-otp`)[0]!.body).toEqual({ requestId: 'payout-req', code: '123456' });
    expect(api.calls(`POST /referral-registration/${TOKEN}/upi`)[0]!.body).toEqual({ otpRequestId: 'payout-req', method: 'upi', upiId: 'ramesh@okaxis' });
  });
});

describe('P04-Agreement without a code', () => {
  const details = {
    subjectType: 'business', businessName: 'Annapoorna Mess', maskedPhone: '******4321', preferredLanguage: 'en',
    agreementTermsHtml: '<p>Full terms</p>', ownerName: 'Shankar Rao',
    terms: { feePercent: 50, gstPercent: 18, noBypassMonths: 12, noBypassPenaltyPercent: 50 },
    guarantee: { replacementWindowDays: 60, maxFreeReplacements: 2, replacementSearchDays: 15 },
  };
  const render = () => renderScreen(<Agreement />, { portal: 'public', path: '/p/agreement/atok', route: '/p/agreement/:token' });

  it('send_hi: nothing about the business shows, only the Hi button', async () => {
    mockApi({ 'GET /consent/atok': { maskedPhone: '******4321', pageGate: sendHi } });
    render();
    expect(await screen.findByRole('link', { name: 'Send Hi on WhatsApp' })).toBeInTheDocument();
    expect(screen.queryByText(/Annapoorna/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send code to sign' })).not.toBeInTheDocument();
  });

  it('open: no code box; "Sign the agreement" says what is missing, then signs with no code and sends the pass', async () => {
    const user = userEvent.setup();
    pagePass.set('atok', 'pass-two');
    const api = mockApi({
      'GET /consent/atok': { ...details, pageGate: { state: 'open' } },
      'POST /consent/submit': { signedAt: '2026-12-14T07:10:00Z' },
    });
    render();
    await screen.findByRole('heading', { name: 'Laboura agreement · Annapoorna Mess' });
    expect(screen.queryByRole('button', { name: 'Send code to sign' })).not.toBeInTheDocument();
    const sign = screen.getByRole('button', { name: 'Sign the agreement' });
    await user.click(sign);
    expect(screen.getByTestId('send-blocked')).toHaveTextContent(/tick the 3 box/);
    expect(api.calls('POST /consent/submit')).toHaveLength(0);
    await user.click(screen.getByRole('checkbox', { name: 'I agree to these terms' }));
    await user.click(screen.getByRole('checkbox', { name: 'I agree my calls with Laboura are recorded' }));
    await user.click(screen.getByRole('checkbox', { name: /I have authority to agree/ }));
    await user.click(sign);
    await screen.findByText('Agreement signed, Shankar Rao');
    expect(api.calls('POST /consent/submit')[0]!.body).toEqual({
      token: 'atok', signedName: 'Shankar Rao', purposes: ['agreement_terms', 'agreement_authority', 'call_recording'],
    });
    const submitCall = api.fetch.mock.calls.find((c) => String(c[0]).endsWith('/consent/submit'))!;
    expect(((submitCall[1] as RequestInit).headers as Record<string, string>)['x-page-pass']).toBe('pass-two');
  });

  it('not_used: the code box is exactly as before', async () => {
    mockApi({ 'GET /consent/atok': { ...details, pageGate: { state: 'not_used' } } });
    render();
    expect(await screen.findByRole('button', { name: 'Send code to sign' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign the agreement' })).not.toBeInTheDocument();
  });
});

describe('P07-VacancyConfirm without a code', () => {
  const details = {
    vacancyCode: 'VC-00071', status: 'awaiting_confirmation', maskedPhone: '******4321', sentToLast4: '4321', expiresAt: '2026-12-16T07:00:00Z',
    preferredLanguage: null, business: 'Sri Sai Hotel', trade: 'Cook', roleTitle: null, headcountCount: 2, salaryMinPaise: 1800000, salaryMaxPaise: 2200000,
    salaryPeriod: 'monthly', shift: 'day', startDate: '2026-12-20',
  };
  const render = () => renderScreen(<VacancyConfirm />, { portal: 'public', path: '/p/vacancy/vtok', route: '/p/vacancy/:token' });

  it('send_hi shows only the Hi button; open confirms with one tap and no code', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /vacancy-confirm/vtok': { maskedPhone: '******4321', pageGate: sendHi } });
    const first = render();
    expect(await screen.findByRole('link', { name: 'Send Hi on WhatsApp' })).toBeInTheDocument();
    expect(screen.queryByText(/Sri Sai Hotel/)).not.toBeInTheDocument();
    first.unmount();
    const api = mockApi({
      'GET /vacancy-confirm/vtok': { ...details, pageGate: { state: 'open', pass: 'vp' } },
      'POST /vacancy-confirm/vtok': { vacancyCode: 'VC-00071', status: 'open', confirmedAt: '2026-12-14T07:00:00Z' },
    });
    render();
    await user.click(await screen.findByRole('button', { name: 'Yes, these details are right' }));
    await waitFor(() => expect(api.calls('POST /vacancy-confirm/vtok')).toHaveLength(1));
    expect(api.calls('POST /vacancy-confirm/vtok')[0]!.body).toEqual({});
    expect(screen.queryByRole('button', { name: /Send code/ })).not.toBeInTheDocument();
    expect(await screen.findByText(/confirmed/i)).toBeInTheDocument();
  });

  it('open and below the legal minimum: the owner must tick first', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /vacancy-confirm/vtok': { ...details, belowLegalMinimum: true, legalMinimumPaise: 2340000, pageGate: { state: 'open' } },
      'POST /vacancy-confirm/vtok': { vacancyCode: 'VC-00071', status: 'open', confirmedAt: '2026-12-14T07:00:00Z' },
    });
    render();
    await user.click(await screen.findByRole('button', { name: 'Yes, these details are right' }));
    expect(screen.getByTestId('send-blocked')).toBeInTheDocument();
    expect(api.calls('POST /vacancy-confirm/vtok')).toHaveLength(0);
  });

  it('not_used: the code box stays', async () => {
    mockApi({ 'GET /vacancy-confirm/vtok': { ...details, pageGate: { state: 'not_used' } } });
    render();
    expect(await screen.findByRole('button', { name: 'Send code to confirm' })).toBeInTheDocument();
  });
});

describe('step pages (useStepGuard) with the page gate', () => {
  const consent = () => renderScreen(<Consent />, { portal: 'public', path: `/p/register/${TOKEN}/consent`, route: '/p/register/:token/consent' });
  const terms = () => renderScreen(<PartnerTerms />, { portal: 'public', path: `/p/partner/${TOKEN}/terms`, route: '/p/partner/:token/terms' });

  it('a fresh tab on an open page stays on its step (no request id from the server is not a reason to go back to P00)', async () => {
    const api = mockApi({
      [`GET /registration/${TOKEN}/status`]: { ...openStatus(), pageGate: { state: 'open', pass: 'p1' } },
      'GET /legal/documents/job_seeker_terms': legalDocument(),
    });
    consent();
    expect(await screen.findByRole('heading', { name: 'Your permission' })).toBeInTheDocument();
    expect(screen.queryByTestId('navigated-away')).not.toBeInTheDocument();
    // The steps then ask with the stand-in id and the pass.
    await waitFor(() => expect(api.calls(`GET /registration/${TOKEN}/status`).some((c) => c.query.get('requestId') === 'page-pass')).toBe(true));
  });

  it('a closed page (send Hi, too many browsers) on a step goes to the first page, which shows what to do', async () => {
    mockApi({ [`GET /registration/${TOKEN}/status`]: { ...lockedBase, pageGate: sendHi } });
    consent();
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
  });

  it('without pageGate (setting off) and no code in this tab: back to the first page, as before', async () => {
    mockApi({ [`GET /registration/${TOKEN}/status`]: { ...openStatus() } });
    consent();
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
  });

  it('partner steps: open stays, no pageGate and no code goes back', async () => {
    const termsBody = { referralPayoutPaise: 20000, activationFeePaise: 49900, version: 'v1', language: 'en', termsHtml: '<h1>Laboura Referral Partner Terms</h1>', payoutDetailsCoolingHours: 48 };
    mockApi({ [`GET /referral-registration/${TOKEN}/status`]: { ...partnerStatus(), pageGate: { state: 'open', pass: 'p2' } }, [`GET /referral-registration/${TOKEN}/terms`]: termsBody });
    const first = terms();
    expect(await screen.findByRole('heading', { name: 'Referral partner terms' })).toBeInTheDocument();
    expect(screen.queryByTestId('navigated-away')).not.toBeInTheDocument();
    first.unmount();
    sessionStorage.clear();
    mockApi({ [`GET /referral-registration/${TOKEN}/status`]: { ...partnerStatus() }, [`GET /referral-registration/${TOKEN}/terms`]: termsBody });
    terms();
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
  });
});
