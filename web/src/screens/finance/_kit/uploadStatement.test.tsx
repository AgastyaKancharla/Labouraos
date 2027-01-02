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
  counts: { new: 1, already_in_books: 1, repeated_in_file: 0, money_out: 1, money_out_already: 0, unreadable: 1 },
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
    expect(preview).toHaveTextContent('Money out (will be kept)');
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

  const FACTS = {
    fileKind: 'pdf',
    fromDay: '2026-12-21',
    toDay: '2026-12-26',
    openingPaise: 1018518,
    closingPaise: 1554818,
    balance: { status: 'ok', words: 'Balance check passed: opening ₹10,185.18 + money in ₹5,462 − money out ₹99 = closing ₹15,548.18.' },
    missingDays: ['2026-12-19', '2026-12-20'],
    missingDaysWords: '19 and 20 Dec are missing',
  };
  const PDF_PREVIEW = { ...PREVIEW, statement: FACTS, counts: { new: 17, already_in_books: 22, repeated_in_file: 0, money_out: 1, money_out_already: 0, unreadable: 0 }, newTotalPaise: 168300 };
  const pdfCalls = (api: ReturnType<typeof mockApi>, path: string) => api.fetch.mock.calls.filter(([url]) => String(url).includes(path)).map(([, init]) => init?.body as FormData);

  it('takes the PDF as the bank gives it, sends it to our server as a file, and shows the balance check and the missing days in words', async () => {
    const api = mockApi({
      ...common,
      'GET /finance/money-in': moneyIn,
      'GET /payments/review-flags': [],
      'POST /payments/bank-credits/statement/preview': PDF_PREVIEW,
      'POST /payments/bank-credits/statement/import': { added: 17, matched: 9, alreadyInBooks: 22, failed: 0, rows: [], newMoneyOut: 1, summary: '40 lines: 17 new, 9 linked by themselves, 14 still waiting (22 already in the books, 1 money out kept)', statement: FACTS },
    });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in', now: new Date('2026-12-27T06:00:00Z') });
    await userEvent.click(await screen.findByRole('button', { name: 'Upload statement' }));
    const dialog = screen.getByRole('dialog', { name: 'Upload the bank statement' });
    await userEvent.type(within(dialog).getByLabelText(/PDF password/), 'secret-word');
    await userEvent.upload(within(dialog).getByLabelText(/Statement file/), new File(['%PDF-1.4 sample'], 'statement.pdf', { type: 'application/pdf' }));
    const preview = await within(dialog).findByTestId('statement-preview');
    expect(within(preview).getByTestId('statement-balance')).toHaveTextContent('Balance check passed');
    expect(within(preview).getByTestId('statement-missing-days')).toHaveTextContent('19 and 20 Dec are missing');
    expect(preview).toHaveTextContent('17 new');
    expect(preview).toHaveTextContent('22 already in the books');
    // The PDF goes up as a file in a form, with the password (used once), never as text.
    const [form] = pdfCalls(api, '/statement/preview');
    expect(form).toBeInstanceOf(FormData);
    expect((form.get('file') as File).name).toBe('statement.pdf');
    expect(form.get('password')).toBe('secret-word');
    await userEvent.click(within(dialog).getByRole('button', { name: /Add 17 credits .* and keep 1 money out/ }));
    const done = await within(dialog).findByTestId('statement-done');
    expect(within(done).getByTestId('statement-summary')).toHaveTextContent('40 lines: 17 new, 9 linked by themselves, 14 still waiting');
    expect(within(done).getByTestId('statement-missing-days')).toHaveTextContent('19 and 20 Dec are missing');
    const [importForm] = pdfCalls(api, '/statement/import');
    expect((importForm.get('file') as File).name).toBe('statement.pdf');
    expect(importForm.get('acceptDifference')).toBeNull();
  });

  it('a statement that does not add up is a red warning, and the lines are added only after Finance ticks that they read it', async () => {
    const bad = { ...FACTS, missingDays: [], missingDaysWords: null, balance: { status: 'differs', words: 'Balance check FAILED. Opening ₹1,000 + money in ₹198 − money out ₹0 should give ₹1,198, but the statement closes at ₹7,777.77 (₹6,579.77 more). A line may be missing or read wrongly: check before you add these lines.' } };
    const api = mockApi({
      ...common,
      'GET /finance/money-in': moneyIn,
      'GET /payments/review-flags': [],
      'POST /payments/bank-credits/statement/preview': { ...PDF_PREVIEW, statement: bad },
      'POST /payments/bank-credits/statement/import': { added: 17, matched: 0, alreadyInBooks: 0, failed: 0, rows: [], summary: '17 lines: 17 new, 0 linked by themselves, 17 still waiting', statement: bad },
    });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in', now: new Date('2026-12-27T06:00:00Z') });
    await userEvent.click(await screen.findByRole('button', { name: 'Upload statement' }));
    const dialog = screen.getByRole('dialog', { name: 'Upload the bank statement' });
    await userEvent.upload(within(dialog).getByLabelText(/Statement file/), new File(['%PDF-1.4 sample'], 'statement.pdf', { type: 'application/pdf' }));
    const warning = await within(dialog).findByTestId('statement-balance');
    expect(warning).toHaveTextContent('Balance check FAILED');
    expect(warning).toHaveAttribute('role', 'alert');
    const add = within(dialog).getByRole('button', { name: /Add 17 credits/ });
    expect(add).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /read the warning/ }));
    expect(add).toBeEnabled();
    await userEvent.click(add);
    await within(dialog).findByTestId('statement-done');
    expect(pdfCalls(api, '/statement/import')[0].get('acceptDifference')).toBe('true');
  });

  it('a locked PDF: the server asks for the password and the PDF can be read again with it', async () => {
    let tries = 0;
    mockApi({
      ...common,
      'GET /finance/money-in': moneyIn,
      'GET /payments/review-flags': [],
      'POST /payments/bank-credits/statement/preview': () => {
        tries += 1;
        return tries === 1 ? apiError(400, 'This PDF is locked with a password. Type the password in the box and choose the file again.') : PDF_PREVIEW;
      },
    });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in', now: new Date('2026-12-27T06:00:00Z') });
    await userEvent.click(await screen.findByRole('button', { name: 'Upload statement' }));
    const dialog = screen.getByRole('dialog', { name: 'Upload the bank statement' });
    await userEvent.upload(within(dialog).getByLabelText(/Statement file/), new File(['%PDF-1.4 sample'], 'statement.pdf', { type: 'application/pdf' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('locked with a password');
    await userEvent.type(within(dialog).getByLabelText(/PDF password/), 'abc');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Read the PDF again' }));
    expect(await within(dialog).findByTestId('statement-preview')).toHaveTextContent('17 new');
  });
});
