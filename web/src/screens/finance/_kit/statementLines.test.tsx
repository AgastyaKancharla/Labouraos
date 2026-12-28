import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import Bank from '../FN-Bank';
import MoneyIn from '../FN-MoneyIn';

/**
 * 28 Dec 2026 (B08): the tile "Lines in the statement" is the list it opens; the paying app is shown where the bank gives no payer;
 * the Bank page lists the uploaded statements and warns about days no statement covers.
 */
const NOW = new Date('2026-12-27T06:00:00Z');
const common = { 'GET /finance/counts': { bankCreditsUnmatched: 0, invoicesUnpaid: 0, payoutsDue: 0, expensesToApprove: 0 }, 'GET /refunds/due': [], 'GET /payments/review-flags': [] };
const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  kind: 'bank_credit',
  at: '2026-12-22T06:00:00Z',
  utr: `60000000000${id.slice(-1)}`,
  payerName: null,
  payerVpaMasked: null,
  paidViaApp: 'PhonePe',
  remark: 'Paid via PhonePe',
  for: null,
  expectedPaise: null,
  receivedPaise: 9900,
  status: 'not_matched',
  shortByPaise: null,
  tds: null,
  returnedUtr: null,
  duplicateRefund: null,
  ...over,
});
const summary = { receivedPaise: 29700, receivedCount: 3, matchedAutoCount: 0, needYouCount: 3, tdsThisMonthPaise: 0, statementLinesCount: 3, statementMoneyOutCount: 2, statementMoneyOutPaise: 14018 };

describe('Money in: the tile "Lines in the statement" (B08)', () => {
  it('shows the count of bank lines, and tapping it lists exactly those lines', async () => {
    const api = mockApi({
      ...common,
      'GET /finance/money-in': ({ url }: { url: URL }) =>
        url.searchParams.get('lines') === 'statement'
          ? { rows: [row('c1'), row('c2'), row('c3')], summary }
          : { rows: [row('c1'), row('c2'), row('c3'), row('card1', { kind: 'card', paidViaApp: null, status: 'matched_auto' })], summary },
    });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in', now: NOW });
    const tile = await screen.findByRole('button', { name: /Lines in the statement/ });
    await waitFor(() => expect(screen.getByRole('button', { name: /Lines in the statement/ })).toHaveTextContent('2 money out kept'));
    expect(tile).toHaveTextContent(/^3Lines in the statement/);
    expect(tile).toHaveAttribute('aria-pressed', 'false');
    // The bank gives no payer: the list says so and names the app, never "LABOURA".
    expect((await screen.findAllByText('Payer not on the bank line · paid via PhonePe')).length).toBeGreaterThan(0);
    await userEvent.click(tile);
    expect(await screen.findByRole('button', { name: /Lines in the statement/ })).toHaveAttribute('aria-pressed', 'true');
    const table = screen.getByRole('table', { name: 'Money in' });
    await within(table).findAllByText('Payer not on the bank line · paid via PhonePe');
    expect(within(table).getAllByText('Payer not on the bank line · paid via PhonePe')).toHaveLength(3);
    const calls = api.calls('GET /finance/money-in');
    expect(calls[calls.length - 1].query.get('lines')).toBe('statement');
    expect(calls[0].query.get('lines')).toBeNull();
  });
});

describe('Bank: the statements uploaded so far (B08)', () => {
  it('lists them with their balance check and warns in words about the days no statement covers', async () => {
    mockApi({
      ...common,
      'GET /finance/bank': { lines: [], days: [], summary: { booksBalancePaise: 0, lastClosedDay: null, lastBankClosingPaise: null, linesToSort: 0 } },
      'GET /finance/bank/statements': {
        uploads: [
          { id: 'u2', at: '2026-12-27T06:30:00Z', by: 'Nisha Rao', fileKind: 'pdf', fromDay: '2026-12-21', toDay: '2026-12-26', openingPaise: 1018518, closingPaise: 1554818, balanceStatus: 'ok', balanceDifferencePaise: 0, lineCount: 41, newCredits: 17, newDebits: 1, alreadyInBooks: 22, linkedByThemselves: 9, stillWaiting: 14 },
          { id: 'u1', at: '2026-12-20T06:30:00Z', by: 'Nisha Rao', fileKind: 'pdf', fromDay: '2026-12-01', toDay: '2026-12-18', openingPaise: 0, closingPaise: 100, balanceStatus: 'differs', balanceDifferencePaise: 6579, lineCount: 4, newCredits: 4, newDebits: 0, alreadyInBooks: 0, linkedByThemselves: 0, stillWaiting: 4 },
        ],
        missingDays: ['2026-12-19', '2026-12-20'],
        missingDaysWords: '19 and 20 Dec are missing',
      },
    });
    signInAs('finance');
    renderScreen(<Bank />, { portal: 'finance', path: '/finance/bank', now: NOW });
    expect(await screen.findByTestId('bank-missing-days')).toHaveTextContent('19 and 20 Dec are missing');
    const table = await screen.findByRole('table', { name: 'Bank statements uploaded' });
    expect(within(table).getByText('Adds up')).toBeInTheDocument();
    expect(within(table).getByText(/Does not add up · ₹65\.79 apart/)).toBeInTheDocument();
    expect(within(table).getByText('₹15,548.18')).toBeInTheDocument();
    expect(within(table).getByText(/41 · 17 new · 9 linked by themselves · 14 still waiting/)).toBeInTheDocument();
  });

  it('shows nothing extra when no statement was uploaded yet', async () => {
    const mock = mockApi({
      ...common,
      'GET /finance/bank': { lines: [], days: [], summary: { booksBalancePaise: 0, lastClosedDay: null, lastBankClosingPaise: null, linesToSort: 0 } },
      'GET /finance/bank/statements': { uploads: [], missingDays: [], missingDaysWords: null },
    });
    signInAs('finance');
    renderScreen(<Bank />, { portal: 'finance', path: '/finance/bank', now: NOW });
    await waitFor(() => expect(mock.calls('GET /finance/bank/statements').length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('table', { name: 'Bank statements uploaded' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('bank-missing-days')).not.toBeInTheDocument();
  });
});
