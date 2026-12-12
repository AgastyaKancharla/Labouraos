import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import MoneyIn from '../FN-MoneyIn';
import Bank from '../FN-Bank';
import Salaries from '../FN-Salaries';
import MatchPayment from '../FN-Match';
import Refunds from '../FN-Refunds';
import RefundDetail from '../FN-Refund';
import { utrWarning } from './kit';
import { payerWord } from './wrongAmount';

/** Finance must-haves and money fixes before go-live (5 Dec 2026). */

const NOW = new Date('2026-12-05T09:30:00Z'); // 15:00 IST
const common = { 'GET /finance/counts': { bankCreditsUnmatched: 1, invoicesUnpaid: 0, payoutsDue: 0, expensesToApprove: 0 }, 'GET /refunds/due': [], 'GET /finance/refunds': { rows: [], summary: {} } };

const credit = (over: Record<string, unknown>) => ({
  id: 'c1',
  kind: 'bank_credit',
  at: '2026-12-05T04:50:00Z',
  utr: '431212008800',
  payerName: 'Ravi',
  payerVpaMasked: 'ra***@okicici',
  remark: 'LB-JS1',
  for: null,
  expectedPaise: null,
  receivedPaise: 499000,
  status: 'not_matched',
  shortByPaise: null,
  tds: null,
  returnedUtr: null,
  duplicateRefund: null,
  ...over,
});
const moneyIn = (rows: unknown[]) => ({ rows, summary: { receivedPaise: 0, receivedCount: rows.length, matchedAutoCount: 0, needYouCount: rows.length, tdsThisMonthPaise: 0 } });

describe('UTR shape note (S9)', () => {
  it('says nothing for a 12-digit UTR, warns for a bank reference, and says the server refuses junk', () => {
    expect(utrWarning('4312 1200 8877')).toBeUndefined();
    expect(utrWarning('HDFCN5202612051')).toMatch(/not the 12 digits/);
    expect(utrWarning('abc')).toMatch(/Not a UTR/);
    expect(utrWarning('')).toBeUndefined();
  });
});

describe('Money in: a credit typed wrongly is corrected or voided (M-1)', () => {
  it('corrects the amount with a reason, sending only what changed', async () => {
    const api = mockApi({ ...common, 'GET /finance/money-in': moneyIn([credit({})]), 'POST /finance/bank-credits/c1/correct': { id: 'c1', closedDays: [] } });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in', now: NOW });
    await userEvent.click(await screen.findByRole('button', { name: 'Typed wrongly? Correct' }));
    const amount = screen.getByLabelText(/Amount on the statement/);
    await userEvent.clear(amount);
    await userEvent.type(amount, '499');
    await userEvent.type(screen.getByLabelText(/What was typed wrongly/), 'Typed 4,990 for 499');
    await userEvent.click(screen.getByRole('button', { name: 'Save the correction' }));
    await waitFor(() => expect(api.calls('POST /finance/bank-credits/c1/correct')).toHaveLength(1));
    expect(api.calls('POST /finance/bank-credits/c1/correct')[0].body).toEqual({ amountPaise: 49900, reason: 'Typed 4,990 for 499' });
  });

  it('voids a line that is not on the statement, with a reason', async () => {
    const api = mockApi({ ...common, 'GET /finance/money-in': moneyIn([credit({})]), 'POST /finance/bank-credits/c1/void': { id: 'c1', status: 'void', closedDays: ['2026-12-05'] } });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in', now: NOW });
    await userEvent.click(await screen.findByRole('button', { name: 'Not on the statement? Void' }));
    await userEvent.type(screen.getByLabelText(/Why it is voided/), 'Typed twice');
    await userEvent.click(screen.getByRole('button', { name: 'Void the credit' }));
    await waitFor(() => expect(api.calls('POST /finance/bank-credits/c1/void')[0]?.body).toEqual({ reason: 'Typed twice' }));
  });
});

describe('Money in: a "Wrong amount" credit (S11)', () => {
  it('offers Match, Correct, Return, Set aside and Void, and asks the job seeker (not "the business") when short', async () => {
    mockApi({
      ...common,
      'GET /finance/money-in': moneyIn([credit({ status: 'wrong_amount', receivedPaise: 40000, expectedPaise: 49900, for: { paymentId: 'p1', paymentCode: 'PAY-00001', type: 'activation', invoiceCode: null, placementCode: null, who: { code: 'JS-00001', name: 'Ravi' } } })]),
    });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in', now: NOW });
    const table = await screen.findByRole('table', { name: 'Money in' });
    expect(await within(table).findByRole('link', { name: 'Match' })).toHaveAttribute('href', '/finance/money-in/match?credit=c1');
    for (const name of ['Typed wrongly? Correct', 'Ask the job seeker to pay again', 'Return the money', 'Set aside', 'Not on the statement? Void']) {
      expect(within(table).getByRole('button', { name })).toBeInTheDocument();
    }
    expect(within(table).queryByRole('button', { name: 'Ask the business' })).toBeNull();
  });

  it('an overpayment is returned (no "pay the full amount" button)', async () => {
    mockApi({
      ...common,
      'GET /finance/money-in': moneyIn([credit({ status: 'wrong_amount', receivedPaise: 60000, expectedPaise: 49900, for: { paymentId: 'p1', paymentCode: 'PAY-00001', type: 'first_hire_fee', invoiceCode: null, placementCode: null, who: { code: 'BZ-00001', name: 'Shop' } } })]),
    });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in', now: NOW });
    expect(await screen.findByText(/Paid ₹101 more than the ₹499 owed: return it, and the business pays the exact amount/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /pay again/ })).toBeNull();
    expect(payerWord('placement_fee')).toBe('the business');
    expect(payerWord('reactivation')).toBe('the job seeker');
  });
});

const day = (d: string, over: Record<string, unknown> = {}) => ({ day: d, openingPaise: 0, inPaise: 0, outPaise: 0, booksClosingPaise: 0, bankClosingPaise: null, differencePaise: null, unmatched: 0, closed: null, ...over });
const closed = { bankClosingPaise: 0, differencePaise: 0, note: null, closedBy: 'Nisha', closedAt: '2026-12-04T13:00:00Z', stale: false, differenceNowPaise: 0 };

describe('Bank: reopen, close in order, opening balance (M-5, M-6, S16)', () => {
  it('sets the opening balance once when it is missing', async () => {
    const api = mockApi({
      ...common,
      'GET /finance/bank': { lines: [], days: [day('2026-12-05')], summary: { booksBalancePaise: 0, lastClosedDay: null, lastBankClosingPaise: null, linesToSort: 0, openingBalance: null } },
      'PUT /finance/bank/opening-balance': { day: '2026-12-05', amountPaise: 12345600 },
    });
    signInAs('finance');
    renderScreen(<Bank />, { portal: 'finance', path: '/finance/bank', now: NOW });
    expect(await screen.findByText('Opening balance not set yet')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Set the opening balance' }));
    await userEvent.type(screen.getByLabelText(/Balance at the start of that day/), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Save the opening balance' }));
    await waitFor(() => expect(api.calls('PUT /finance/bank/opening-balance')[0]?.body).toEqual({ day: '2026-12-05', amountPaise: 12345600 }));
  });

  it('shows where the books start, reopens the newest closed day with a reason, and marks days before the opening balance', async () => {
    const api = mockApi({
      ...common,
      'GET /finance/bank': {
        lines: [],
        days: [day('2026-12-05'), day('2026-12-04', { closed: { ...closed, stale: true, differenceNowPaise: -5900 } }), day('2026-12-03', { beforeOpening: true })],
        summary: { booksBalancePaise: 0, lastClosedDay: '2026-12-04', lastBankClosingPaise: 0, linesToSort: 0, openingBalance: { day: '2026-12-04', amountPaise: 500000, note: null, setAt: '2026-12-04T05:00:00Z' } },
      },
      'POST /finance/bank/reopen-day': { day: '2026-12-04', reopened: true },
    });
    signInAs('finance');
    renderScreen(<Bank />, { portal: 'finance', path: '/finance/bank', now: NOW });
    expect(await screen.findByText(/Our books start on/)).toBeInTheDocument();
    expect(screen.getByText('Before the opening balance')).toBeInTheDocument();
    expect(screen.getByText('Changed after closing')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    await userEvent.type(screen.getByLabelText(/Why it is reopened/), 'Bank charge missed');
    await userEvent.click(screen.getByRole('button', { name: 'Reopen the day' }));
    await waitFor(() => expect(api.calls('POST /finance/bank/reopen-day')[0]?.body).toEqual({ day: '2026-12-04', reason: 'Bank charge missed' }));
  });

  it('NB-02/NB-04: only the next day to close has the button, the balance starts empty; NB-05: says where a long period was cut', async () => {
    const api = mockApi({
      ...common,
      'GET /finance/bank': {
        lines: [],
        days: [day('2026-12-05'), day('2026-12-04', { booksClosingPaise: 500000 })],
        summary: { booksBalancePaise: 0, lastClosedDay: '2026-12-03', lastBankClosingPaise: 0, linesToSort: 0, openingBalance: { day: '2026-12-01', amountPaise: 0, note: null, setAt: '2026-12-01T05:00:00Z' }, nextDayToClose: '2026-12-04', cutBeforeDay: '2026-10-05' },
      },
      'POST /finance/bank/close-day': { day: '2026-12-04' },
    });
    signInAs('finance');
    renderScreen(<Bank />, { portal: 'finance', path: '/finance/bank', now: NOW });
    expect(await screen.findByText('Close 4 Dec first')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close 5 Dec' })).toBeNull();
    expect(screen.getByText(/showing the newest 62/)).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Close 4 Dec' })[0]);
    const box = screen.getByLabelText(/Closing balance on the bank statement/) as HTMLInputElement;
    expect(box.value).toBe('');
    await userEvent.type(box, '5000');
    await userEvent.click(screen.getByRole('button', { name: 'Close the day' }));
    await waitFor(() => expect(api.calls('POST /finance/bank/close-day')[0]?.body).toEqual({ day: '2026-12-04', bankClosingPaise: 500000 }));
  });

  it('when the next day to close is outside the period, offers to show it', async () => {
    mockApi({
      ...common,
      'GET /finance/bank': { lines: [], days: [day('2026-12-05')], summary: { booksBalancePaise: 0, lastClosedDay: null, lastBankClosingPaise: null, linesToSort: 0, openingBalance: null, nextDayToClose: '2026-09-01' } },
    });
    signInAs('finance');
    renderScreen(<Bank />, { portal: 'finance', path: '/finance/bank', now: NOW });
    expect(await screen.findByRole('button', { name: /Next day to close: 1 Sep/ })).toBeInTheDocument();
    expect(screen.getByText('Close 1 Sep first')).toBeInTheDocument();
  });
});

describe('Refunds waiting for bank details (NB-03)', () => {
  it('says so, offers the payout details link and shows the days left; not counted as ready', async () => {
    mockApi({
      ...common,
      'GET /finance/refunds': {
        rows: [{ ref: 'pay-1', kind: 'job_seeker', subject: { id: 'j7', code: 'JS-00007', name: 'Ravi Kumar' }, placement: null, amountPaise: 49900, why: 'refund requested by the job seeker (ID not verified)', check: { eligible: true, text: 'Approved · ready to pay' }, approval: 'within_limit', approvalText: 'Approved', state: 'to_pay', paymentId: 'p1', paymentCode: 'PAY-00010', jobSeekerId: 'j7', placementId: null, daysOwed: null, since: '2026-12-01T05:00:00Z', owner: { ownerType: 'job_seeker', ownerId: 'j7' }, details: 'none', payableAt: null, approvedDaysAgo: 4 }],
        summary: { withinLimitCount: 0, waitingDetailsCount: 1, waitingDetailsPaise: 49900, toPayPaise: 0, withCeoCount: 0, withCeoPaise: 0, paidThisMonthPaise: 0, paidThisMonthCount: 0, businessRefundLimitPaise: 1500000 },
      },
    });
    signInAs('finance');
    renderScreen(<Refunds />, { portal: 'finance', path: '/finance/refunds', now: NOW });
    expect(await screen.findByText('Waiting for bank details — send the payout details link')).toBeInTheDocument();
    expect(screen.getByText('Approved · waiting for bank details')).toBeInTheDocument();
    expect(screen.getByText('3 days left to pay')).toBeInTheDocument();
    expect(screen.getByText('1 more waiting for bank details')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve and pay' })).toBeNull();
    expect(screen.getByTestId('payout-link-j7')).toBeInTheDocument();
  });

  it('a refund page with a bad reference says "Refund not found" with the way back (NB-10)', async () => {
    mockApi({ ...common, 'GET /finance/refunds/nope': { status: 404, body: { statusCode: 404, message: "Refund 'nope' not found" } } });
    signInAs('finance');
    renderScreen(<RefundDetail />, { portal: 'finance', path: '/finance/refunds/nope', route: '/finance/refunds/:id', now: NOW });
    expect(await screen.findByText('Refund not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Refunds' })).toBeInTheDocument();
  });
});

describe('Salaries: where to send each salary (M-2)', () => {
  it('lists salary accounts masked and saves one', async () => {
    const api = mockApi({
      ...common,
      'GET /finance/staff-salary-accounts': {
        rows: [
          { staffId: 's1', code: 'CA-00001', name: 'Asha', role: 'call_agent', active: true, account: { method: 'upi', masked: 'a***@okaxis', ifsc: null, holderName: 'Asha K', setAt: '2026-12-01T05:00:00Z' } },
          { staffId: 's2', code: 'FA-00001', name: 'Bala', role: 'field_agent', active: true, account: null },
        ],
      },
      'PUT /finance/staff-salary-accounts/s2': { staffId: 's2', account: { method: 'bank', masked: '••••••••9012' } },
    });
    signInAs('finance');
    renderScreen(<Salaries />, { portal: 'finance', path: '/finance/salaries', now: NOW });
    expect(await screen.findByText('Salary accounts · 1 not saved yet')).toBeInTheDocument();
    expect(screen.getByText('UPI a***@okaxis · Asha K')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save account' }));
    await userEvent.selectOptions(screen.getByLabelText(/Paid by/), 'bank');
    await userEvent.type(screen.getByLabelText(/Account number/), '123456789012');
    await userEvent.type(screen.getByLabelText(/IFSC/), 'HDFC0001234');
    await userEvent.click(screen.getByRole('button', { name: 'Save the salary account' }));
    await waitFor(() => expect(api.calls('PUT /finance/staff-salary-accounts/s2')[0]?.body).toEqual({ method: 'bank', accountNumber: '123456789012', ifsc: 'HDFC0001234', holderName: 'Bala' }));
  });
});

describe('Match: the real line of a payment whose credit was voided (Codex P1)', () => {
  it('offers the payment and links the credit to it', async () => {
    const api = mockApi({
      ...common,
      'GET /finance/bank-credits/c9/matches': { credit: { id: 'c9', utr: '431212008899', amountPaise: 49900, at: '2026-12-05T04:50:00Z', payerName: null, payerVpaMasked: null, remark: null, status: 'unmatched', returnedUtr: null }, candidates: [] },
      'GET /finance/bank-credits/c9/voided-payments': { rows: [{ paymentId: 'p1', paymentCode: 'PAY-00001', type: 'activation', who: { code: 'JS-00001', name: 'Ravi' }, amountPaise: 49900, voidedAt: '2026-12-05T05:00:00Z', voidedUtr: '431212008877' }] },
      'POST /finance/bank-credits/c9/relink-voided': { id: 'c9', status: 'matched' },
    });
    signInAs('finance');
    renderScreen(<MatchPayment />, { portal: 'finance', path: '/finance/money-in/match?credit=c9', now: NOW });
    expect(await screen.findByText('Waiting for its real bank line')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Link the real line' }));
    await userEvent.click(screen.getByRole('button', { name: 'Link the credit' }));
    await waitFor(() => expect(api.calls('POST /finance/bank-credits/c9/relink-voided')[0]?.body).toEqual({ paymentId: 'p1' }));
  });

  it('names every role in words on the salary accounts list (quality auditor, HR), never the code', async () => {
    mockApi({
      ...common,
      'GET /finance/staff-salary-accounts': {
        rows: [
          { staffId: 's3', code: 'QA-00001', name: 'Qura', role: 'quality_auditor', active: true, account: null },
          { staffId: 's4', code: 'HR-00001', name: 'Hema', role: 'hr', active: true, account: null },
        ],
      },
    });
    signInAs('finance');
    renderScreen(<Salaries />, { portal: 'finance', path: '/finance/salaries', now: NOW });
    expect(await screen.findByText('QA-00001 · Qura')).toBeInTheDocument();
    expect(screen.getByText('Quality auditor')).toBeInTheDocument();
    expect(screen.getAllByText('HR').length).toBeGreaterThan(0);
    expect(screen.queryByText('quality_auditor')).toBeNull();
    expect(screen.queryByText('hr')).toBeNull();
  });
});
