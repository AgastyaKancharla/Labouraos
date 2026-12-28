import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, mockApi, renderScreen } from '../../../test/utils';
import { QR_SVG } from '../shared/testData';
import PayFee from './index';

const pending = {
  type: 'placement_fee', state: 'pending', amountPaise: 944000, upiReference: 'PAY-9-ab', confirmedAt: null, language: null, jobSeeker: null,
  placement: {
    candidateFirstName: 'Ramesh', businessName: 'Sri Sai Hotel', agreedSalaryPaise: 1600000, feePercent: 50, placementFeePaise: 800000,
    gstPercent: 18, gstPaise: 144000, paymentDueAt: '2026-11-12T09:30:00Z',
  },
  pay: { amountPaise: 944000, payeeName: 'LABOURA PRIVATE LIMITED', upiReference: 'PAY-9-ab', upiUri: 'upi://pay?pa=laboura%40upi&am=9440.00', qrSvg: QR_SVG },
};
const render = () => renderScreen(<PayFee />, { portal: 'public', path: '/p/fee/PAY-9-ab', route: '/p/fee/:token' });

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36';
const realUa = navigator.userAgent;
const setUa = (ua: string) => Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
afterEach(() => setUa(realUa));

describe('P05b-PayFee', () => {
  it('shows the 50% fee, 18% GST, total and deadline, and a UPI link for the exact amount', async () => {
    setUa(ANDROID);
    mockApi({ 'GET /payments/request/PAY-9-ab/summary': pending });
    render();
    expect(await screen.findByText('Thank you — Ramesh selected')).toBeInTheDocument();
    expect(screen.getByText('Fee (50% of ₹16,000)')).toBeInTheDocument();
    expect(screen.getByText('₹8,000')).toBeInTheDocument();
    expect(screen.getByText('GST 18%')).toBeInTheDocument();
    expect(screen.getByText('₹1,440')).toBeInTheDocument();
    expect(screen.getByText('₹9,440')).toBeInTheDocument();
    expect(screen.getByText(/Thu,? 12 Nov, 3:00 PM/)).toBeInTheDocument();
    // 16 Dec (owner): on a phone, one big "Pay ₹…" button opens the phone's UPI apps.
    const pay = screen.getByRole('link', { name: 'Pay ₹9,440' });
    expect(pay).toHaveAttribute('href', 'upi://pay?pa=laboura%40upi&am=9440.00');
    await userEvent.click(pay);
    expect(screen.getByText('Paid — confirming.')).toBeInTheDocument();
    expect(screen.queryByText(/Payment received/)).not.toBeInTheDocument();
  });

  it('shows "received" only after the bank confirms, and says the invoice went by SMS (INF-1: no invoice link on the page)', async () => {
    mockApi({
      'GET /payments/request/PAY-9-ab/summary': {
        ...pending, state: 'received', confirmedAt: '2026-11-11T08:00:00Z', pay: null, sentBySms: 'receipt_and_invoice',
      },
    });
    render();
    expect(await screen.findByText('Payment received · ₹9,440')).toBeInTheDocument();
    expect(screen.getByText('Sent to you on WhatsApp, with the receipt.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'View invoice' })).not.toBeInTheDocument();
  });

  it('4 Dec 2026: a ₹0 fee covered by the ₹499 first hire says so, with no "confirmed by the bank" and no invoice line', async () => {
    mockApi({
      'GET /payments/request/PAY-9-ab/summary': {
        ...pending, state: 'received', amountPaise: 0, confirmedAt: '2026-12-04T18:25:00Z', pay: null, sentBySms: null,
        coveredByFirstHire: { amountPaise: 49900, paidAt: '2026-12-02T06:00:00Z' },
        placement: { ...pending.placement, candidateFirstName: 'Ravi', candidateFullName: 'Ravi K', joiningDate: '2026-12-07', feePercent: 15, gstPercent: 0, gstPaise: 0, placementFeePaise: 49900, firstHireCreditPaise: 49900 },
      },
    });
    render();
    expect(await screen.findByText(/Covered by your ₹499 first-hire payment of .*2 Dec/)).toBeInTheDocument();
    expect(screen.getByText('Ravi K')).toBeInTheDocument();
    expect(screen.queryByText(/Payment received/)).not.toBeInTheDocument();
    expect(screen.queryByText('Confirmed by the bank')).not.toBeInTheDocument();
    expect(screen.queryByText('GST invoice')).not.toBeInTheDocument();
    expect(screen.queryByText(/Sent to you on WhatsApp/)).not.toBeInTheDocument();
    expect(screen.queryByText('₹0')).not.toBeInTheDocument();
    // No message goes to the owner for a covered hire, so the page never says one was sent.
    expect(screen.queryByText(/sent you their full name/)).not.toBeInTheDocument();
    expect(screen.getByText(/Their full name and joining date are shown above/)).toBeInTheDocument();
  });

  it('also serves the ₹499 registration payment link with its QR', async () => {
    mockApi({
      'GET /payments/request/PAY-9-ab/summary': {
        ...pending, type: 'activation', amountPaise: 49900, placement: null, jobSeeker: { firstName: 'Kavya', code: 'JS-1042' },
        pay: { ...pending.pay, amountPaise: 49900 },
      },
    });
    render();
    expect(await screen.findByRole('heading', { name: 'Pay ₹499 · Registration' })).toBeInTheDocument();
    expect(screen.getByText('Laboura registration for Kavya · JS-1042')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'UPI QR code' })).toBeInTheDocument();
  });

  it('a business\'s ₹499 first hire says "First hire", not "Registration" (1 Dec 2026)', async () => {
    mockApi({
      'GET /payments/request/PAY-9-ab/summary': {
        ...pending, type: 'activation', forWhat: 'first_hire', businessName: 'Sri Sai Tea Stall', amountPaise: 49900, placement: null, jobSeeker: null,
        pay: { ...pending.pay, amountPaise: 49900 },
      },
    });
    render();
    expect(await screen.findByRole('heading', { name: 'Pay ₹499 · First hire' })).toBeInTheDocument();
    expect(screen.getByText(/Sri Sai Tea Stall · first hire with Laboura/)).toBeInTheDocument();
  });

  it('19 Dec 2026: the ₹499 link shows the plan the agent set (never set = ₹499) and the way to pay at once, no choice', async () => {
    const summary = (plan: 'starter' | 'guarantee', chosen: boolean) => ({
      ...pending, type: 'activation', forWhat: 'first_hire', businessName: 'Sri Sai Tea Stall', amountPaise: 49900, placement: null, jobSeeker: null,
      pay: { ...pending.pay, amountPaise: 49900 },
      firstHire: {
        plan, chosen, locked: false, feePaise: 49900, percent: 15, gstPercent: 0, refundDays: 15, refundTurnDowns: 2,
        guaranteeDays: 60, replacementSearchDays: 15, freeReplacements: 2,
      },
    });
    const api = mockApi({ 'GET /payments/request/PAY-9-ab/summary': summary('starter', false) });
    const { unmount } = render();
    expect(await screen.findByText('₹499 · First person only')).toBeInTheDocument();
    expect(screen.getByText(/No replacement if the person leaves/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /QR/i })).toBeInTheDocument();
    expect(screen.queryByText("15% of first month's salary · With guarantee")).toBeNull();
    expect(screen.queryByRole('button', { name: /Choose|Change plan/ })).toBeNull();
    expect(api.calls('POST /payments/request/PAY-9-ab/first-hire-plan')).toHaveLength(0);
    unmount();
    mockApi({ 'GET /payments/request/PAY-9-ab/summary': summary('guarantee', true) });
    render();
    expect(await screen.findByText("15% of first month's salary · With guarantee")).toBeInTheDocument();
    expect(screen.getByText(/Up to 2 new people free if the person leaves/)).toBeInTheDocument();
    expect(screen.getByText(/Example: salary ₹15,000 → 15% = ₹2,250\. You pay ₹1,751 more/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /QR/i })).toBeInTheDocument();
  });

  it('a 15% first hire shows the ₹499 already paid, and no GST line when GST is 0', async () => {
    mockApi({
      'GET /payments/request/PAY-9-ab/summary': {
        ...pending, amountPaise: 250100,
        placement: { ...pending.placement, feePercent: 15, placementFeePaise: 300000, gstPercent: 0, gstPaise: 0, agreedSalaryPaise: 2000000, firstHireCreditPaise: 49900 },
        pay: { ...pending.pay, amountPaise: 250100 },
      },
    });
    render();
    expect(await screen.findByText('Already paid (first hire)')).toBeInTheDocument();
    expect(screen.getByText('− ₹499')).toBeInTheDocument();
    expect(screen.queryByText(/GST/)).toBeNull();
  });

  it('a ₹499 the ID check no longer allows (under 18): only "can\'t go ahead", no UPI link or QR', async () => {
    mockApi({
      'GET /payments/request/PAY-9-ab/summary': {
        ...pending, type: 'activation', state: 'closed', stopped: true, amountPaise: 49900, placement: null, jobSeeker: { firstName: 'Kavya', code: 'JS-1042' }, pay: null,
      },
    });
    render();
    expect(await screen.findByText("This payment can't go ahead. Please contact Laboura.")).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /by UPI/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'UPI QR code' })).not.toBeInTheDocument();
  });

  it('explains an unknown reference', async () => {
    mockApi({ 'GET /payments/request/PAY-9-ab/summary': apiError(404, 'Payment request not found') });
    render();
    expect(await screen.findByText(/This link isn't valid/)).toBeInTheDocument();
  });
});

describe('whose link this is (owner, 28 Dec 2026)', () => {
  it('shows the first name and the last 4 digits above the amount', async () => {
    mockApi({ 'GET /payments/request/PAY-9-ab/summary': { ...pending, forPerson: { firstName: 'Kavya', phoneLast4: '1234' } } });
    render();
    expect(await screen.findByText('This payment is for Kavya (…1234). Not you? Don’t pay, ask Laboura for your own link.')).toBeInTheDocument();
  });

  it('says nothing when the server does not tell', async () => {
    mockApi({ 'GET /payments/request/PAY-9-ab/summary': pending });
    render();
    await screen.findAllByText(/Ramesh/);
    expect(screen.queryByText(/This payment is for/)).not.toBeInTheDocument();
  });
});
