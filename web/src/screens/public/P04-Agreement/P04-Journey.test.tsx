import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, mockApi, renderScreen } from '../../../test/utils';
import Agreement from './index';

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36';
const realUa = navigator.userAgent;
const setUa = (ua: string) => Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
afterEach(() => setUa(realUa));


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
    setUa(ANDROID);
    const api = mockApi({
      'GET /consent/atok': apiError(400, 'Consent link has already been used'),
      'GET /consent/atok/journey': journey({ current: 'pay', index: 4, steps: [{ key: 'sign', done: true }, { key: 'proofs', done: true }, { key: 'vacancies', done: true }, { key: 'pay', done: false }] }),
      'POST /consent/atok/journey/payment': {
        paid: false, amountPaise: 49900, upiUri: 'upi://pay?pa=laboura@upi&am=499', qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', payeeName: 'Laboura', upiReference: 'PAY-1',
      },
    });
    render();
    expect(await screen.findByText('Step 4 of 4')).toBeInTheDocument();
    // 16 Dec (owner): on a phone, one big "Pay ₹499" button opens the phone's UPI apps (same as the job seeker's page).
    expect(await screen.findByRole('link', { name: 'Pay ₹499' })).toHaveAttribute('href', 'upi://pay?pa=laboura%40upi&am=499');
    expect(screen.getByRole('img', { name: /QR/i })).toBeInTheDocument();
    expect(screen.getByText(/Candidates are shown once it reaches our bank/)).toBeInTheDocument();
    expect(api.calls('POST /consent/atok/journey/payment')).toHaveLength(1);
    // Nothing earlier is asked again.
    expect(screen.queryByTestId('journey-vacancy')).not.toBeInTheDocument();
  });

  it('19 Dec 2026: the pay step shows the plan the agent set and the pay button at once; the owner chooses nothing', async () => {
    setUa(ANDROID);
    const api = mockApi({
      'GET /consent/atok': apiError(400, 'Consent link has already been used'),
      'GET /consent/atok/journey': journey({ current: 'pay', index: 4, steps: [{ key: 'sign', done: true }, { key: 'proofs', done: true }, { key: 'vacancies', done: true }, { key: 'pay', done: false }] }),
      'POST /consent/atok/journey/payment': {
        paid: false,
        choice: {
          plan: 'guarantee', chosen: true, locked: false, feePaise: 49900, percent: 15, gstPercent: 0, refundDays: 15, refundTurnDowns: 2,
          guaranteeDays: 60, replacementSearchDays: 15, freeReplacements: 2,
        },
        amountPaise: 49900, upiUri: 'upi://pay?pa=laboura@upi&am=499', qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', payeeName: 'Laboura', upiReference: 'PAY-1',
      },
    });
    render();
    expect(await screen.findByRole('link', { name: 'Pay ₹499' })).toBeInTheDocument();
    const plan = screen.getByTestId('first-hire-plan');
    expect(plan).toHaveTextContent('Your plan for the first hire');
    expect(plan).toHaveTextContent("15% of first month's salary · With guarantee");
    expect(plan).toHaveTextContent('Pay now: ₹499. Pay the rest of the 15% when you select the person.');
    expect(plan).toHaveTextContent('Your Laboura agent set this plan.');
    // No choice for the owner: no plan buttons, no "Change plan", nothing posted.
    expect(screen.queryByRole('button', { name: /Choose|Change plan/ })).toBeNull();
    expect(api.calls('POST /consent/atok/journey/first-hire-plan')).toHaveLength(0);
    expect(screen.getByTestId('journey-step-label')).toHaveTextContent('Step 4 of 4 · Pay');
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
    await waitFor(() => expect(screen.getByTestId('journey-step-label')).toHaveTextContent('Step 2 of 4 · ID and proofs (1 of 3)'));
    expect(await screen.findByText('A few more checks for your business')).toBeInTheDocument();
  });
});

const proofLabels: [string, string, string][] = [
  ['gst', 'GST number', '29ABCDE1234F1Z5'],
  ['udyam', 'Udyam number', 'UDYAM-KA-00-0000000'],
  ['fssai', 'FSSAI number (14 digits)', ''],
  ['licence', 'Licence number', ''],
  ['other_registration', 'Registration number', ''],
  ['bank_upi', 'UPI ID (like shopname@ybl) or bank account number', 'shopname@ybl'],
  ['website_listing', 'Paste the link', ''],
];

/** 16 Dec 2026: the ID and proofs step is three short screens, one at a time. */
const sbState = (over: Record<string, unknown> = {}) => ({
  required: true,
  ownerId: { method: null, type: null, result: null, last4: null, failureReason: null },
  businessProof: { given: false, kind: null, fromProofs: false },
  addressProof: { submitted: false, docType: null, result: null },
  videoCall: { done: false, at: null }, photos: { selfie: true, workspace: true }, missing: [],
  ...over,
});
const idDone = { ownerId: { method: 'aadhaar_qr', type: 'aadhaar', result: 'verified', last4: '1234', failureReason: null } };
const addressDone = { addressProof: { submitted: true, docType: 'electricity_bill', result: 'pending' } };

describe('P04-Agreement: ID and proofs, one at a time', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('2a: one big Scan Aadhaar QR, with the other ways always shown (17 Dec 2026); "What we keep" folded until tapped', async () => {
    mockApi({
      'GET /consent/atok': apiError(400, 'Consent link has already been used'),
      'GET /consent/atok/journey': journey({ current: 'proofs', index: 2 }),
      'GET /consent/atok/small-business': sbState(),
    });
    render();
    expect(await screen.findByText('Your government ID')).toBeInTheDocument();
    expect(screen.getByTestId('sb-still-needed')).toHaveTextContent('Still needed: your ID, one business proof, one address proof');
    expect(screen.getByRole('button', { name: 'Scan Aadhaar QR' })).toBeInTheDocument();
    expect(screen.queryByTestId('id-privacy')).not.toBeInTheDocument();
    // On a laptop the QR scan often cannot work: the other ways are there without a tap.
    expect(screen.queryByRole('button', { name: 'Other ways' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /e-Aadhaar PDF/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Another ID (PAN, driving licence, voter ID)' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'What we keep' }));
    expect(screen.getByTestId('id-privacy')).toHaveTextContent(/Read/);
    expect(screen.getByTestId('id-privacy')).toHaveTextContent(/Kept/);
    expect(screen.getByTestId('id-privacy')).toHaveTextContent(/Never kept/);
  });

  it('ID and address are done, business proof is missing: opens on 2b, says what is still needed, and moves on by itself once saved', async () => {
    let saved = false;
    mockApi({
      'GET /consent/atok': apiError(400, 'Consent link has already been used'),
      'GET /consent/atok/journey': () =>
        saved
          ? journey({ current: 'vacancies', index: 3 })
          : journey({ current: 'proofs', index: 2, steps: [{ key: 'sign', done: true }, { key: 'proofs', done: false }, { key: 'vacancies', done: false }, { key: 'pay', done: false }] }),
      'GET /consent/atok/small-business': () => sbState({ ...idDone, ...addressDone, businessProof: { given: saved, kind: saved ? 'bank_upi' : null, fromProofs: false } }),
      'POST /consent/atok/small-business/business-proof': () => {
        saved = true;
        return sbState({ ...idDone, ...addressDone, businessProof: { given: true, kind: 'bank_upi', fromProofs: false } });
      },
      'GET /consent/atok/journey/vacancies': { vacancies: [] },
    });
    render();
    expect(await screen.findByText('One business proof')).toBeInTheDocument();
    expect(screen.queryByText('Your government ID')).not.toBeInTheDocument();
    expect(screen.getByTestId('sb-still-needed')).toHaveTextContent('Still needed: one business proof');
    await waitFor(() => expect(screen.getByTestId('journey-step-label')).toHaveTextContent('Step 2 of 4 · ID and proofs (2 of 3)'));
    await userEvent.type(screen.getByRole('textbox', { name: /UPI ID/ }), 'shankar@upi');
    await userEvent.click(screen.getByRole('button', { name: 'Save business proof' }));
    // All three saved: the page goes on to the next journey step without a refresh.
    expect(await screen.findByText('Your vacancies are confirmed.')).toBeInTheDocument();
    expect(screen.queryByTestId('small-business-steps')).not.toBeInTheDocument();
  });

  it('2b then 2c: Next shows only once the part is saved, and the video call line is on the last screen', async () => {
    const getUserMedia = vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
    let proofSaved = false;
    mockApi({
      'GET /consent/atok': apiError(400, 'Consent link has already been used'),
      'GET /consent/atok/journey': journey({ current: 'proofs', index: 2 }),
      'GET /consent/atok/small-business': () => sbState({ ...idDone, businessProof: { given: proofSaved, kind: null, fromProofs: false } }),
      'POST /consent/atok/small-business/business-proof': () => {
        proofSaved = true;
        return sbState({ ...idDone, businessProof: { given: true, kind: 'bank_upi', fromProofs: false } });
      },
    });
    render();
    expect(await screen.findByText('One business proof')).toBeInTheDocument();
    expect(screen.queryByTestId('sb-next')).not.toBeInTheDocument();
    expect(screen.queryByText(/short video call/)).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: /UPI ID/ }), 'shankar@upi');
    await userEvent.click(screen.getByRole('button', { name: 'Save business proof' }));
    expect(await screen.findByText('Business proof saved')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('sb-next'));
    expect(await screen.findByText('One address proof')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('journey-step-label')).toHaveTextContent('ID and proofs (3 of 3)'));
    expect(screen.getByTestId('sb-still-needed')).toHaveTextContent('Still needed: one address proof');
    expect(screen.getByText(/A Team Lead will call you on a short video call/)).toBeInTheDocument();
  });

  it('2b: the field label and placeholder follow the picked proof type', async () => {
    mockApi({
      'GET /consent/atok': apiError(400, 'Consent link has already been used'),
      'GET /consent/atok/journey': journey({ current: 'proofs', index: 2 }),
      'GET /consent/atok/small-business': sbState(idDone),
    });
    render();
    expect(await screen.findByText('One business proof')).toBeInTheDocument();
    // Same default as before: the bank or UPI option.
    expect(screen.getByRole('textbox', { name: /UPI ID \(like shopname@ybl\)/ })).toHaveAttribute('placeholder', 'shopname@ybl');
    expect(screen.getByText(/only the last 4 digits are kept/)).toBeInTheDocument();
    for (const [kind, label, placeholder] of proofLabels) {
      await userEvent.selectOptions(screen.getByRole('combobox', { name: 'What is it?' }), kind);
      const box = screen.getByRole('textbox', { name: new RegExp(label.replace(/[()]/g, '\\$&')) });
      if (placeholder) expect(box).toHaveAttribute('placeholder', placeholder);
    }
  });
});
