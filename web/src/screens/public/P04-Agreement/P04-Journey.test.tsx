import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, mockApi, renderScreen } from '../../../test/utils';
import Agreement from './index';

/** One link for the whole business onboarding (16 Dec 2026): sign, ID and proofs, vacancies, ₹499, done. */
const details = {
  subjectType: 'business', businessName: 'Annapoorna Mess', maskedPhone: '******4321', preferredLanguage: 'en',
  agreementTermsHtml: '<p>Full terms</p>', ownerName: 'Shankar Rao',
  terms: { feePercent: 15, gstPercent: 0, noBypassMonths: 12, noBypassPenaltyPercent: 50 },
  guarantee: { replacementWindowDays: 60, maxFreeReplacements: 2, replacementSearchDays: 15 },
};
const journey = (over: Record<string, unknown> = {}) => ({
  businessName: 'Annapoorna Mess', ownerName: 'Shankar Rao', maskedPhone: '******4321',
  current: 'vacancies', index: 3, total: 4,
  steps: [{ key: 'sign', done: true }, { key: 'proofs', done: true }, { key: 'vacancies', done: false }, { key: 'pay', done: false }],
  signedAt: '2026-11-09T07:10:00Z', signedName: 'Shankar Rao', proof: { mode: 'code', ready: false },
  ...over,
});
const vacancy = {
  id: 'v1', code: 'VC-1', round: 'r1', trade: 'Cook', roleTitle: null, headcount: 2, salaryMinPaise: 2500000, salaryMaxPaise: 3000000,
  salaryPeriod: 'monthly', shift: 'day', startDate: '2026-12-28', belowLegalMinimum: false, legalMinimumPaise: null,
};
const render = () => renderScreen(<Agreement />, { portal: 'public', path: '/p/agreement/atok', route: '/p/agreement/:token' });
const codeBox = () => screen.getAllByRole('textbox').find((el) => el.getAttribute('inputmode') === 'numeric')!;

describe('P04-Agreement as the whole onboarding journey', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('shows a progress bar on the sign step, with only the steps this business needs', async () => {
    mockApi({
      'GET /consent/atok': details,
      'GET /consent/atok/journey': journey({ current: 'sign', index: 1, total: 2, steps: [{ key: 'sign', done: false }, { key: 'pay', done: false }], signedAt: null, signedName: null }),
    });
    render();
    expect(await screen.findByText('Step 1 of 2')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
    expect(screen.getByRole('button', { name: 'Send code to sign' })).toBeInTheDocument();
  });

  it('reopened in a later session: lists the waiting vacancies, asks for a code, then confirms them in one step', async () => {
    const api = mockApi({
      'GET /consent/atok': apiError(400, 'Consent link has already been used'),
      'GET /consent/atok/journey': journey(),
      'GET /consent/atok/journey/vacancies': { vacancies: [vacancy] },
      'POST /consent/atok/journey/send-otp': { requestId: 'jreq', phone: '******4321' },
      'POST /consent/atok/journey/proof': { journeyProof: 'jp-1' },
      'POST /consent/atok/journey/vacancies/confirm': { confirmed: 1, vacancies: [{ id: 'v1', code: 'VC-1', confirmed: true, status: 'open' }] },
    });
    render();
    expect(await screen.findByText('Step 3 of 4')).toBeInTheDocument();
    // Nothing done is asked again: no agreement form, no ID step.
    expect(screen.queryByRole('button', { name: 'Send code to sign' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('small-business-steps')).not.toBeInTheDocument();
    const card = await screen.findByTestId('journey-vacancy');
    expect(card).toHaveTextContent('Cook');
    expect(card).toHaveTextContent('2');
    expect(card).toHaveTextContent('28 Dec');
    await userEvent.click(screen.getByRole('button', { name: 'Send code to confirm' }));
    expect(api.calls('POST /consent/atok/journey/send-otp')).toHaveLength(1);
    await userEvent.click(codeBox());
    await userEvent.paste('802291');
    await waitFor(() => expect(api.calls('POST /consent/atok/journey/vacancies/confirm')).toHaveLength(1));
    expect(api.calls('POST /consent/atok/journey/proof')[0]!.body).toEqual({ otpRequestId: 'jreq', code: '802291' });
    expect(api.calls('POST /consent/atok/journey/vacancies/confirm')[0]!.body).toEqual({ vacancies: [{ id: 'v1', round: 'r1' }], acceptBelowMinimum: true });
    // The proof the code gave goes with the confirm.
    const confirm = api.fetch.mock.calls.find(([url]) => String(url).endsWith('/journey/vacancies/confirm'))!;
    expect(new Headers((confirm[1] as RequestInit).headers).get('x-journey-proof')).toBe('jp-1');
  });

  it('after signing in this session the number is already proved: one tap confirms, no second code', async () => {
    let signed = false;
    const api = mockApi({
      'GET /consent/atok': details,
      'GET /consent/atok/journey': () => (signed ? journey({ proof: { mode: 'code', ready: true } }) : journey({ current: 'sign', index: 1, steps: [{ key: 'sign', done: false }, { key: 'vacancies', done: false }, { key: 'pay', done: false }], total: 3, signedAt: null, signedName: null })),
      'GET /consent/atok/journey/vacancies': { vacancies: [vacancy] },
      'POST /consent/send-otp': { requestId: 'areq', phone: '******4321' },
      'POST /consent/submit': () => { signed = true; return { signedAt: '2026-11-09T07:10:00Z', journeyProof: 'jp-sign' }; },
      'POST /consent/atok/journey/vacancies/confirm': { confirmed: 1, vacancies: [{ id: 'v1', code: 'VC-1', confirmed: true, status: 'open' }] },
    });
    render();
    await screen.findByRole('heading', { name: 'Laboura agreement · Annapoorna Mess' });
    for (const box of screen.getAllByRole('checkbox')) await userEvent.click(box);
    await userEvent.click(screen.getByRole('button', { name: 'Send code to sign' }));
    await userEvent.click(codeBox());
    await userEvent.paste('802291');
    expect(await screen.findByTestId('journey-vacancy')).toBeInTheDocument();
    expect(screen.getByText('Step 3 of 4')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send code to confirm' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm this vacancy' }));
    await waitFor(() => expect(api.calls('POST /consent/atok/journey/vacancies/confirm')).toHaveLength(1));
    expect(api.calls('POST /consent/atok/journey/send-otp')).toHaveLength(0);
    const confirm = api.fetch.mock.calls.find(([url]) => String(url).endsWith('/journey/vacancies/confirm'))!;
    expect(new Headers((confirm[1] as RequestInit).headers).get('x-journey-proof')).toBe('jp-sign');
  });

  it('a salary below the legal minimum needs the owner to tick before anything is confirmed', async () => {
    const api = mockApi({
      'GET /consent/atok': apiError(400, 'Consent link has already been used'),
      'GET /consent/atok/journey': journey({ proof: { mode: 'code', ready: true } }),
      'GET /consent/atok/journey/vacancies': { vacancies: [{ ...vacancy, belowLegalMinimum: true, legalMinimumPaise: 1800000 }] },
      'POST /consent/atok/journey/vacancies/confirm': { confirmed: 1, vacancies: [{ id: 'v1', code: 'VC-1', confirmed: true, status: 'open' }] },
    });
    render();
    await screen.findByTestId('journey-vacancy');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm this vacancy' }));
    expect(screen.getByTestId('send-blocked')).toHaveTextContent('Tick the box under the salary first.');
    expect(api.calls('POST /consent/atok/journey/vacancies/confirm')).toHaveLength(0);
    await userEvent.click(screen.getByRole('checkbox', { name: /below the legal minimum/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm this vacancy' }));
    await waitFor(() => expect(api.calls('POST /consent/atok/journey/vacancies/confirm')).toHaveLength(1));
    expect(api.calls('POST /consent/atok/journey/vacancies/confirm')[0]!.body).toMatchObject({ acceptBelowMinimum: true });
  });

  it('12 waiting vacancies are confirmed in batches of 10 (the server takes 10 at a time)', async () => {
    const twelve = Array.from({ length: 12 }, (_, i) => ({ ...vacancy, id: `v${i + 1}`, code: `VC-${i + 1}`, round: `r${i + 1}` }));
    const api = mockApi({
      'GET /consent/atok': apiError(400, 'Consent link has already been used'),
      'GET /consent/atok/journey': journey({ proof: { mode: 'code', ready: true } }),
      'GET /consent/atok/journey/vacancies': { vacancies: twelve },
      'POST /consent/atok/journey/vacancies/confirm': { confirmed: 1, vacancies: [{ id: 'v1', code: 'VC-1', confirmed: true, status: 'open' }] },
    });
    render();
    await screen.findAllByTestId('journey-vacancy');
    await userEvent.click(screen.getByRole('button', { name: /Confirm (this vacancy|these)|Confirm/ }));
    await waitFor(() => expect(api.calls('POST /consent/atok/journey/vacancies/confirm')).toHaveLength(2));
    const bodies = api.calls('POST /consent/atok/journey/vacancies/confirm').map((c) => (c.body as { vacancies: unknown[] }).vacancies.length);
    expect(bodies).toEqual([10, 2]);
  });

  it('with number proof (NO_CODE_PROOF) and no "Hi" yet, the vacancy step waits behind the page gate', async () => {
    mockApi({
      'GET /consent/atok': apiError(400, 'Consent link has already been used'),
      'GET /consent/atok/journey': journey({ proof: { mode: 'number_proof', ready: false, pageGate: { state: 'send_hi', whatsappNumber: '919900000000' } } }),
      'GET /consent/atok/journey/vacancies': { vacancies: [vacancy] },
    });
    render();
    expect(await screen.findByTestId('journey-vacancy')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm this vacancy' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Send Hi on WhatsApp' })).toBeInTheDocument();
  });

  it('the ₹499 step shows the amount, the UPI pay button and the QR inline, and the bank line', async () => {
    const api = mockApi({
      'GET /consent/atok': apiError(400, 'Consent link has already been used'),
      'GET /consent/atok/journey': journey({ current: 'pay', index: 4, steps: [{ key: 'sign', done: true }, { key: 'proofs', done: true }, { key: 'vacancies', done: true }, { key: 'pay', done: false }] }),
      'POST /consent/atok/journey/payment': {
        paid: false, amountPaise: 49900, upiUri: 'upi://pay?pa=laboura@upi&am=499', qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', payeeName: 'Laboura', upiReference: 'PAY-1',
      },
    });
    render();
    expect(await screen.findByText('Step 4 of 4')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Pay ₹499 with UPI' })).toHaveAttribute('href', 'upi://pay?pa=laboura@upi&am=499');
    expect(screen.getByRole('img', { name: /QR/i })).toBeInTheDocument();
    expect(screen.getByText(/Candidates are shown once it reaches our bank/)).toBeInTheDocument();
    expect(api.calls('POST /consent/atok/journey/payment')).toHaveLength(1);
    // Nothing earlier is asked again.
    expect(screen.queryByTestId('journey-vacancy')).not.toBeInTheDocument();
  });

  it('when every step is finished the page says all done', async () => {
    mockApi({
      'GET /consent/atok': apiError(400, 'Consent link has already been used'),
      'GET /consent/atok/journey': journey({ current: 'done', index: 4, steps: [{ key: 'sign', done: true }, { key: 'proofs', done: true }, { key: 'vacancies', done: true }, { key: 'pay', done: true }] }),
    });
    render();
    expect(await screen.findByTestId('journey-done')).toHaveTextContent('All done');
    expect(screen.getByText('Step 4 of 4')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open (print or save as PDF)' })).toHaveAttribute('href', '/consent/atok/signed/copy');
  });

  it('the ID and proofs step continues on the same link and moves on when the server says it is done', async () => {
    const state = {
      required: true,
      ownerId: { method: null, type: null, result: null, last4: null, failureReason: null },
      businessProof: { given: false, kind: null, fromProofs: false },
      addressProof: { submitted: false, docType: null, result: null },
      videoCall: { done: false, at: null }, photos: { selfie: true, workspace: true }, missing: [],
    };
    mockApi({
      'GET /consent/atok': apiError(400, 'Consent link has already been used'),
      'GET /consent/atok/journey': journey({ current: 'proofs', index: 2 }),
      'GET /consent/atok/small-business': state,
    });
    render();
    expect(await screen.findByText('Step 2 of 4')).toBeInTheDocument();
    expect(await screen.findByText('A few more checks for your business')).toBeInTheDocument();
  });
});
