import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import MoneyIn from '../FN-MoneyIn';
import Bank from '../FN-Bank';
import MoneyToday from '../FN-Home';

const downloads = vi.hoisted(() => [] as { name: string }[]);
vi.mock('../../../lib/csv', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/csv')>();
  return { ...actual, downloadTextFile: (name: string) => void downloads.push({ name }) };
});

/**
 * Found live at 00:10 IST on 4 Dec 2026, when UTC was still 3 Dec 18:40: every
 * "today" on these screens is the day in India, never the UTC day.
 */
const AFTER_MIDNIGHT = new Date('2026-12-03T18:40:00Z'); // 00:10 IST, 4 Dec
const BEFORE_MIDNIGHT = new Date('2026-12-03T18:25:00Z'); // 23:55 IST, 3 Dec
const common = { 'GET /finance/counts': { bankCreditsUnmatched: 0, invoicesUnpaid: 0, payoutsDue: 0, expensesToApprove: 0 }, 'GET /refunds/due': [] };
const moneyIn = { rows: [], summary: { receivedPaise: 0, receivedCount: 0, matchedAutoCount: 0, needYouCount: 0, tdsThisMonthPaise: 0 } };
const bank = { lines: [], days: [], summary: { booksBalancePaise: 0, lastClosedDay: null, lastBankClosingPaise: null, linesToSort: 0, staleClosedDays: [] } };

async function openStatementForm() {
  await userEvent.click(await screen.findByRole('button', { name: 'Add from statement' }));
  const dialog = screen.getByRole('dialog', { name: 'Add a credit from the bank statement' });
  await userEvent.type(within(dialog).getByLabelText(/Amount credited/), '499');
  await userEvent.type(within(dialog).getByLabelText(/UTR \/ reference/), '431200000001');
  return dialog;
}

describe('Add from statement just after midnight IST', () => {
  afterEach(() => vi.useRealTimers());

  it("starts on today's IST date and sends a line with no time as the date alone", async () => {
    const api = mockApi({ ...common, 'GET /finance/money-in': moneyIn, 'GET /payments/review-flags': [], 'POST /payments/bank-credits': { id: 'c9', status: 'unmatched' } });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in', now: AFTER_MIDNIGHT });
    const dialog = await openStatementForm();
    expect(within(dialog).getByLabelText(/Date on the statement/)).toHaveValue('2026-12-04');
    const add = within(dialog).getByRole('button', { name: 'Add the credit' });
    expect(add).toBeEnabled();
    await userEvent.click(add);
    await waitFor(() => expect(api.calls('POST /payments/bank-credits')).toHaveLength(1));
    expect(api.calls('POST /payments/bank-credits')[0].body).toMatchObject({ bankUtr: '431200000001', amountPaise: 49900, receivedAt: '2026-12-04' });
  });

  it('a page opened before midnight starts the form on the new IST day', async () => {
    let now = BEFORE_MIDNIGHT;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockApi({ ...common, 'GET /finance/money-in': moneyIn, 'GET /payments/review-flags': [] });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in', now: () => now });
    await screen.findByRole('button', { name: 'Add from statement' });
    now = AFTER_MIDNIGHT;
    await act(async () => {
      vi.advanceTimersByTime(61_000);
    });
    vi.useRealTimers();
    await userEvent.click(screen.getByRole('button', { name: 'Add from statement' }));
    expect(within(screen.getByRole('dialog')).getByLabelText(/Date on the statement/)).toHaveValue('2026-12-04');
  });

  it('refuses a time later than now today in plain words, and allows one already past', async () => {
    mockApi({ ...common, 'GET /finance/money-in': moneyIn, 'GET /payments/review-flags': [] });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in', now: AFTER_MIDNIGHT });
    const dialog = await openStatementForm();
    const time = within(dialog).getByLabelText(/Time \(if shown\)/);
    await userEvent.type(time, '09:30');
    expect(within(dialog).getByText('The date and time can’t be later than now.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Add the credit' })).toBeDisabled();
    await userEvent.clear(time);
    await userEvent.type(time, '00:05');
    expect(within(dialog).queryByText('The date and time can’t be later than now.')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Add the credit' })).toBeEnabled();
  });

  it("shows the server's future refusal in plain words, never the field name", async () => {
    mockApi({ ...common, 'GET /finance/money-in': moneyIn, 'GET /payments/review-flags': [], 'POST /payments/bank-credits': apiError(400, 'receivedAt cannot be in the future') });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in', now: AFTER_MIDNIGHT });
    const dialog = await openStatementForm();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add the credit' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('The date and time can’t be later than now.');
    expect(alert).not.toHaveTextContent('receivedAt');
  });
});

describe('Bank "This week" just after midnight IST', () => {
  afterEach(() => vi.useRealTimers());

  it('on a page opened at 00:10 IST, this week ends on 4 Dec', async () => {
    const api = mockApi({ ...common, 'GET /finance/bank': bank });
    signInAs('finance');
    renderScreen(<Bank />, { portal: 'finance', path: '/finance/bank', now: AFTER_MIDNIGHT });
    expect(await screen.findByText(/Showing 28 Nov – 4 Dec\./)).toBeInTheDocument();
    await waitFor(() => expect(api.calls('GET /finance/bank').length).toBeGreaterThan(0));
    expect(api.calls('GET /finance/bank')[0].query.get('fromDate')).toBe('2026-11-27T18:30:00.000Z');
    expect(api.calls('GET /finance/bank')[0].query.get('toDate')).toBe('2026-12-04T18:29:59.999Z');
  });

  it('a page left open past midnight moves its preset on to the new IST day, by itself and when picked again', async () => {
    let now = BEFORE_MIDNIGHT;
    const api = mockApi({ ...common, 'GET /finance/bank': bank });
    signInAs('finance');
    renderScreen(<Bank />, { portal: 'finance', path: '/finance/bank', now: () => now });
    expect(await screen.findByText(/Showing 27 Nov – 3 Dec\./)).toBeInTheDocument();

    // Picked again after midnight: the clock at the click, not the one the page opened with.
    now = AFTER_MIDNIGHT;
    await userEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(await screen.findByText(/Showing 4 Dec\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'This week' }));
    expect(await screen.findByText(/Showing 28 Nov – 4 Dec\./)).toBeInTheDocument();
    await waitFor(() => expect(api.calls('GET /finance/bank').at(-1)!.query.get('toDate')).toBe('2026-12-04T18:29:59.999Z'));
  });

  it('left alone past midnight, "This week" rolls on to 28 Nov – 4 Dec within a minute', async () => {
    let now = BEFORE_MIDNIGHT;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = mockApi({ ...common, 'GET /finance/bank': bank });
    signInAs('finance');
    renderScreen(<Bank />, { portal: 'finance', path: '/finance/bank', now: () => now });
    expect(await screen.findByText(/Showing 27 Nov – 3 Dec\./)).toBeInTheDocument();
    now = AFTER_MIDNIGHT;
    await act(async () => {
      vi.advanceTimersByTime(61_000);
    });
    expect(await screen.findByText(/Showing 28 Nov – 4 Dec\./)).toBeInTheDocument();
    await waitFor(() => expect(api.calls('GET /finance/bank').at(-1)!.query.get('fromDate')).toBe('2026-11-27T18:30:00.000Z'));
  });

  it('a custom range is never moved', async () => {
    let now = BEFORE_MIDNIGHT;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockApi({ ...common, 'GET /finance/bank': bank });
    signInAs('finance');
    renderScreen(<Bank />, { portal: 'finance', path: '/finance/bank', now: () => now });
    await screen.findByText(/Showing 27 Nov – 3 Dec\./);
    await userEvent.click(screen.getByRole('button', { name: 'Custom' }));
    now = AFTER_MIDNIGHT;
    await act(async () => {
      vi.advanceTimersByTime(61_000);
    });
    expect(screen.getByText(/Showing 27 Nov – 3 Dec\./)).toBeInTheDocument();
  });
});

describe('Money today download just after midnight IST', () => {
  it("names the file with the IST day, not the UTC one", async () => {
    downloads.length = 0;
    mockApi({
      ...common,
      'GET /finance/home': {
        stats: { receivedThisMonthPaise: 0, paidOutThisMonthPaise: 0, booksBalancePaise: 0, refundsToPayPaise: 0, refundsToPayCount: 0, gstLastMonthPaise: 0, gstMonth: '2026-10-31T18:30:00.000Z', gstDue: { gstr1: '2026-12-11', gstr3b: '2026-12-20' } },
        todo: { refundsWithinLimit: { count: 0, paise: 0 }, refundsWithCeo: { count: 0, paise: 0 }, paymentsToSort: { count: 0, paise: 0 }, payoutsReady: { count: 0, paise: 0 }, payoutsFailed: { count: 0, paise: 0 }, feesOverdue: { count: 0, paise: 0 }, billsToPay: { count: 0, paise: 0 }, tdsWarnings: 0 },
        today: [],
        limits: { businessRefundLimitPaise: 1500000, expenseLimitPaise: 1000000, referralTdsYearlyLimitPaise: 2000000 },
      },
    });
    signInAs('finance');
    renderScreen(<MoneyToday />, { portal: 'finance', path: '/finance', now: AFTER_MIDNIGHT });
    const button = await screen.findByRole('button', { name: /Download today/ });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    expect(downloads.map((d) => d.name)).toEqual(['money-today-2026-12-04.csv']);
  });
});
