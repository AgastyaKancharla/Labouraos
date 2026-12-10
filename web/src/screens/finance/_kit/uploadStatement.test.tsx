import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import MoneyIn from '../FN-MoneyIn';

const common = { 'GET /finance/counts': { bankCreditsUnmatched: 0, invoicesUnpaid: 0, payoutsDue: 0, expensesToApprove: 0 }, 'GET /refunds/due': [] };
const moneyIn = { rows: [], summary: { receivedPaise: 0, receivedCount: 0, matchedAutoCount: 0, needYouCount: 0, tdsThisMonthPaise: 0 } };
const CSV = 'Date,Narration,Credit\n04/12/2026,UPI 412345678901,499.00\n';
const PREVIEW = {
  columns: ['Date', 'Narration', 'Credit'],
  counts: { new: 1, already_in_books: 1, repeated_in_file: 0, money_out: 1, unreadable: 1 },
  newTotalPaise: 49900,
  rows: [
    { line: 2, kind: 'credit', receivedAt: '2026-12-04', amountPaise: 49900, utr: '412345678901', status: 'new', note: null },
    { line: 3, kind: 'credit', receivedAt: '2026-12-05', amountPaise: 49900, utr: '412345678902', status: 'already_in_books', note: 'a bank credit already has this UTR' },
    { line: 4, kind: 'debit', receivedAt: '2026-12-05', amountPaise: 12000, utr: null, status: 'money_out', note: null },
    { line: 5, kind: 'invalid', receivedAt: null, amountPaise: null, utr: null, status: 'unreadable', note: "The date 'x' is not a date I can read" },
  ],
};

describe('Upload statement (10 Dec 2026)', () => {
  it('reads the file, shows each line and what happens to it, then adds the new credits and reports the result', async () => {
    const api = mockApi({
      ...common,
      'GET /finance/money-in': moneyIn,
      'GET /payments/review-flags': [],
      'POST /payments/bank-credits/statement/preview': PREVIEW,
      'POST /payments/bank-credits/statement/import': { added: 1, matched: 1, alreadyInBooks: 1, failed: 0, rows: [{ line: 2, utr: '412345678901', result: 'matched', note: null }] },
    });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in' });
    await userEvent.click(await screen.findByRole('button', { name: 'Upload statement' }));
    const dialog = screen.getByRole('dialog', { name: 'Upload the bank statement' });
    expect(within(dialog).getByRole('button', { name: 'Nothing new to add' })).toBeDisabled();
    await userEvent.upload(within(dialog).getByLabelText(/Statement file/), new File([CSV], 'dec.csv', { type: 'text/csv' }));
    const preview = await within(dialog).findByTestId('statement-preview');
    expect(preview).toHaveTextContent('1 new');
    expect(preview).toHaveTextContent('1 cannot be read');
    expect(preview).toHaveTextContent('Money out (skipped)');
    expect(preview).toHaveTextContent("The date 'x' is not a date I can read");
    expect(api.calls('POST /payments/bank-credits/statement/preview')[0].body).toEqual({ csv: CSV });
    expect(api.calls('POST /payments/bank-credits/statement/import')).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: /Add 1 credit/ }));
    const done = await within(dialog).findByTestId('statement-done');
    expect(done).toHaveTextContent('1 added (1 matched to a payment)');
    expect(done).toHaveTextContent('1 already in the books');
    expect(api.calls('POST /payments/bank-credits/statement/import')[0].body).toEqual({ csv: CSV });
  });

  it('shows the server message when the file has no heading line, and adds nothing', async () => {
    const api = mockApi({
      ...common,
      'GET /finance/money-in': moneyIn,
      'GET /payments/review-flags': [],
      'POST /payments/bank-credits/statement/preview': apiError(400, 'Could not find the heading line. It needs a Date column and a Credit (or Amount with Dr/Cr) column.'),
    });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in' });
    await userEvent.click(await screen.findByRole('button', { name: 'Upload statement' }));
    const dialog = screen.getByRole('dialog', { name: 'Upload the bank statement' });
    await userEvent.upload(within(dialog).getByLabelText(/Statement file/), new File(['hello,world'], 'x.csv', { type: 'text/csv' }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toBeInTheDocument());
    expect(api.calls('POST /payments/bank-credits/statement/import')).toHaveLength(0);
    expect(within(dialog).getByRole('button', { name: 'Nothing new to add' })).toBeDisabled();
  });
});
