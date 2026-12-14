import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import MoneyIn from '../FN-MoneyIn';
import Expenses from '../FN-Expenses';

/**
 * BUG-FIN-01 (real QA pass, 14 Dec 2026): on "Add from statement" (money in)
 * and "Add a bill" (expenses) the amount box silently dropped a typed minus
 * sign — "-499" showed as "499" and the Save/Add button stayed enabled, so a
 * negative amount could be saved as a real positive-amount record — and ₹0
 * gave no explanation at all, just a greyed-out button. Both fields share
 * MoneyField's `mustBePositive` prop (web/src/components/fields/MoneyField.tsx);
 * these tests exercise the fix through the actual screens, not just the field.
 */
const common = { 'GET /finance/counts': { bankCreditsUnmatched: 0, invoicesUnpaid: 0, payoutsDue: 0, expensesToApprove: 0 }, 'GET /refunds/due': [] };
const moneyIn = { rows: [], summary: { receivedPaise: 0, receivedCount: 0, matchedAutoCount: 0, needYouCount: 0, tdsThisMonthPaise: 0 } };
const expensesResponse = {
  rows: [],
  auto: [],
  refundsAgainstRevenue: { count: 0, paise: 0 },
  summary: { spentPaise: 0, billsPaise: 0, autoPaise: 0, budgetPaise: 0, toPayCount: 0, dueNowPaise: 0, waitingCeoCount: 0, waitingCeoPaise: 0, limitPaise: 1000000 },
};

describe('"Add from statement" never saves a typed negative or zero amount (BUG-FIN-01)', () => {
  it('typing "-499" never results in a saved ₹499 credit, and explains why the button is disabled', async () => {
    const api = mockApi({ ...common, 'GET /finance/money-in': moneyIn, 'GET /payments/review-flags': [] });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in' });
    await userEvent.click(await screen.findByRole('button', { name: 'Add from statement' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a credit from the bank statement' });
    await userEvent.type(within(dialog).getByLabelText(/Amount credited/), '-499');
    await userEvent.type(within(dialog).getByLabelText(/UTR \/ reference/), '431200000001');
    expect(within(dialog).getByText('Amount must be more than ₹0.')).toBeInTheDocument();
    const add = within(dialog).getByRole('button', { name: 'Add the credit' });
    expect(add).toBeDisabled();
    await userEvent.click(add);
    expect(api.calls('POST /payments/bank-credits')).toHaveLength(0);
  });

  it('typing "0" shows a message instead of just greying out the button', async () => {
    mockApi({ ...common, 'GET /finance/money-in': moneyIn, 'GET /payments/review-flags': [] });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in' });
    await userEvent.click(await screen.findByRole('button', { name: 'Add from statement' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a credit from the bank statement' });
    await userEvent.type(within(dialog).getByLabelText(/Amount credited/), '0');
    expect(within(dialog).getByText('Enter an amount more than ₹0.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Add the credit' })).toBeDisabled();
  });
});

describe('"Add a bill" never saves a typed negative or zero amount (BUG-FIN-01)', () => {
  it('typing "-5" never results in a saved ₹5 bill, and explains why the button is disabled', async () => {
    const api = mockApi({ ...common, 'GET /finance/expenses': expensesResponse });
    signInAs('finance');
    renderScreen(<Expenses />, { portal: 'finance', path: '/finance/expenses' });
    await userEvent.type(screen.getByLabelText(/^Supplier/), 'Exotel');
    await userEvent.type(screen.getByLabelText(/^What/), 'November bill');
    await userEvent.type(screen.getByLabelText(/^Amount/), '-5');
    expect(screen.getByText('Amount must be more than ₹0.')).toBeInTheDocument();
    const addBill = screen.getByRole('button', { name: 'Add bill' });
    expect(addBill).toBeDisabled();
    await userEvent.click(addBill);
    expect(api.calls('POST /finance/expenses')).toHaveLength(0);
  });

  it('typing "0" shows a message instead of just greying out the button', async () => {
    mockApi({ ...common, 'GET /finance/expenses': expensesResponse });
    signInAs('finance');
    renderScreen(<Expenses />, { portal: 'finance', path: '/finance/expenses' });
    await userEvent.type(screen.getByLabelText(/^Supplier/), 'Exotel');
    await userEvent.type(screen.getByLabelText(/^What/), 'November bill');
    await userEvent.type(screen.getByLabelText(/^Amount/), '0');
    expect(screen.getByText('Enter an amount more than ₹0.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add bill' })).toBeDisabled();
  });
});
