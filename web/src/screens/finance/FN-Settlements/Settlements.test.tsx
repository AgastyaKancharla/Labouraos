import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import FnSettlements from './index';
import CeoSettlements from '../../ceo/C-Team-Settlements';

const lines = [
  { key: 'salary_days', label: 'Pay for days worked in the last month', kind: 'earning', paise: 1_500_000, detail: '2026-12: 15 paid days of 26' },
  { key: 'notice_recovery', label: 'Notice pay not served', kind: 'recovery', paise: 520_000, detail: '6 days not served' },
];
const settlement = (status: string, over: Record<string, unknown> = {}) => ({
  id: 's1',
  status,
  salaryMonth: '2026-12',
  lines,
  earningsPaise: 1_500_000,
  deductionsPaise: 520_000,
  netPaise: 980_000,
  dueOn: '2026-12-17',
  preparedBy: 'Nisha Rao',
  preparedAt: '2026-12-16T05:00:00Z',
  approvedBy: null,
  approvedAt: null,
  paidBy: null,
  paidOn: null,
  paidRef: null,
  ...over,
});
const row = (s: unknown) => ({ exitId: 'x1', staff: { id: 'p1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent' }, reasonCategory: 'resignation', lastWorkingDay: '2026-12-15', noticeOutcome: 'pay_in_lieu', exitStatus: 'in_progress', dueOn: '2026-12-17', late: false, settlement: s });

describe('FN-Settlements', () => {
  it('Finance prepares a settlement that was not started: amounts in paise go to the server', async () => {
    const api = mockApi({
      'GET /finance/settlements': { total: 1, rows: [row(null)] },
      'POST /finance/exits/x1/settlement': settlement('draft'),
    });
    signInAs('finance');
    renderScreen(<FnSettlements />, { portal: 'finance', path: '/finance/settlements' });
    expect(await screen.findByText('Deepa Nair (CA-0007)')).toBeInTheDocument();
    expect(screen.getByText('Not prepared')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Prepare' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Work out the settlement' }));
    await screen.findByText('Settlement worked out. It is with the CEO now.');
    expect(api.calls('POST /finance/exits/x1/settlement')[0].body).toEqual({ incentivePaise: 0, bonusPaise: 0, expenseClaimsPaise: 0, advanceRecoveryPaise: 0, otherRecoveries: [] });
  });

  it('shows the lines and the net of a prepared settlement, and records the payment of an approved one with the UTR', async () => {
    const api = mockApi({
      'GET /finance/settlements': { total: 1, rows: [row(settlement('approved', { approvedBy: 'Agastya' }))] },
      'PUT /finance/settlements/s1/paid': settlement('paid', { paidOn: '2026-12-17', paidRef: 'UTR123456789' }),
    });
    signInAs('finance');
    renderScreen(<FnSettlements />, { portal: 'finance', path: '/finance/settlements' });
    expect(await screen.findByText('Approved, to pay')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'View lines of Deepa Nair' }));
    expect(await screen.findByText('Pay for days worked in the last month')).toBeInTheDocument();
    expect(screen.getByText('Notice pay not served')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mark paid' }));
    await userEvent.type(await screen.findByLabelText(/Bank reference/), 'UTR123456789');
    await userEvent.click(screen.getByRole('button', { name: 'Record the payment' }));
    await screen.findByText('Payment recorded. HR can close the exit.');
    expect(api.calls('PUT /finance/settlements/s1/paid')[0].body).toMatchObject({ paidRef: 'UTR123456789' });
  });
});

describe('C-Team-Settlements', () => {
  it('the CEO approves exactly the net he saw, and reads the rules', async () => {
    const api = mockApi({
      'GET /finance/settlements': { total: 1, rows: [row(settlement('draft'))] },
      'GET /finance/settlements/settings': { gratuityQualifyingYears: 5, leavePayEnabled: false },
      'PUT /finance/settlements/s1/approve': settlement('approved'),
    });
    signInAs('ceo');
    renderScreen(<CeoSettlements />, { portal: 'ceo', path: '/ceo/team/settlements' });
    expect(await screen.findByText('Prepared, waiting for the CEO')).toBeInTheDocument();
    expect(await screen.findByText(/not paid \(it lapses every month\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Approve' }));
    await screen.findByText('Approved. Finance will pay it.');
    expect(api.calls('PUT /finance/settlements/s1/approve')[0].body).toEqual({ netPaise: 980_000 });
  });
});
