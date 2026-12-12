import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import Salaries from '../FN-Salaries';
import CeoSalaries from '../../ceo/C-Team-Salaries';
import MyPayslips from '../../call-agent/CA14g-Payslip';
import { SettlementLines, type SettlementView } from './settlements';

/** Petrol allowance (owner decision 11 Dec 2026): who can edit it, where it shows, the payslip line. */

const NOW = new Date('2026-11-11T06:30:00Z');
const common = { 'GET /finance/counts': { bankCreditsUnmatched: 0, invoicesUnpaid: 0, payoutsDue: 0, expensesToApprove: 0 }, 'GET /refunds/due': [], 'GET /payroll/corrections': { status: 'waiting', rows: [] }, 'GET /login-codes/pending': [], 'GET /review-flags': [] };

const person = (over: Record<string, unknown> = {}) => ({ staffId: 's1', staffCode: 'CA-0007', name: 'Deepa Nair', role: 'call_agent', joinedAt: '2026-08-01T04:00:00Z', joinedOn: '2026-08-01', monthlyPaise: 1800000, effectiveFromMonth: '2026-08', upcoming: null, history: [], petrolAllowed: false, petrolMonthlyPaise: 0, petrolEffectiveFromMonth: null, petrolUpcoming: null, ...over });
const staffSalaries = {
  month: '2026-11',
  rows: [person(), person({ staffId: 's2', staffCode: 'FA-0003', name: 'Kiran Kumar', role: 'field_agent', petrolAllowed: true, petrolMonthlyPaise: 250000, petrolEffectiveFromMonth: '2026-08' })],
};
const sheetRow = (over: Record<string, unknown> = {}) => ({
  staffId: 's2', staffCode: 'FA-0003', name: 'Kiran Kumar', role: 'field_agent', joinedOn: '2026-08-01', monthlyPaise: 2000000, salaryDays: 26, calendarDays: 31, workingDays: 26, holidays: 1, fullDays: 26, halfDays: 0, paidLeaveDays: 0, unpaidLeaveDays: 0, absentDays: 0,
  notEmployedDays: 0, unmarkedDays: 0, paidDays: 26, lossOfPayDays: 0, shortfallMinutes: 0, basicPaise: 1000000, hraPaise: 400000, specialPaise: 600000, grossPaise: 2000000, petrolMonthlyPaise: 250000, petrolPaise: 250000,
  notEmployedPaise: 0, lossOfPayPaise: 0, shortfallPaise: 0, pfPaise: 0, esiPaise: 0, professionalTaxPaise: 0, deductionsPaise: 0, correctionPaise: 0, correctionNote: null, netPaise: 2250000, line: null, ...over,
});
const sheet = {
  month: '2026-10', label: 'October 2026', status: 'draft', closed: false, salaryDays: 26, calendarDays: 31, prepareFrom: '2026-11-01', canPrepare: true, payDay: '2026-11-01', run: null,
  totals: { people: 1, grossPaise: 2000000, petrolPaise: 250000, deductionsPaise: 0, lossOfPayAndShortfallPaise: 0, correctionsPaise: 0, netPaise: 2250000, paidCount: 0, paidPaise: 0, unpaidCount: 1 },
  missingSalary: [], openDays: [], statutory: { lines: [], note: 'Added after company registration' }, petrolInStatutoryWages: false, rows: [sheetRow()],
};

describe('Petrol allowance screens', () => {
  it('the CEO sets petrol for a field agent only, with the usual-range hint, and sends the amount from the chosen month', async () => {
    const api = mockApi({ ...common, 'GET /finance/salaries': sheet, 'GET /finance/staff-salaries': staffSalaries, 'GET /payroll/statutory': { petrolInPfEsiWages: false, petrolNote: 'CA to confirm' }, 'PUT /finance/staff-allowances/s2': { id: 'x' } });
    signInAs('ceo');
    renderScreen(<CeoSalaries />, { portal: 'ceo', path: '/ceo/team/salaries', now: NOW });
    // One field agent row: exactly one petrol button; the call agent has none.
    const change = await screen.findByRole('button', { name: 'Change petrol' });
    expect(screen.queryByRole('button', { name: 'Set petrol' })).toBeNull();
    await userEvent.click(change);
    const d = await screen.findByRole('dialog');
    expect(within(d).getByText('Usually ₹2,000–₹3,000')).toBeInTheDocument();
    const money = within(d).getByLabelText(/Petrol a month/);
    await userEvent.clear(money);
    await userEvent.type(money, '3000');
    await userEvent.click(within(d).getByRole('button', { name: 'Petrol allowance · Kiran Kumar' }));
    await waitFor(() => expect(api.calls('PUT /finance/staff-allowances/s2')[0]?.body).toEqual(expect.objectContaining({ monthlyPaise: 300000 })));
    // The sheet shows the petrol column with the amount.
    expect(screen.getAllByText('₹2,500').length).toBeGreaterThan(0);
  });

  it('the CEO can switch petrol into PF and ESI wages (CA to confirm), with a reason', async () => {
    const api = mockApi({ ...common, 'GET /finance/salaries': sheet, 'GET /finance/staff-salaries': staffSalaries, 'GET /payroll/statutory': { petrolInPfEsiWages: false, petrolNote: 'CA to confirm' }, 'PUT /payroll/statutory/petrol-in-wages': {} });
    signInAs('ceo');
    renderScreen(<CeoSalaries />, { portal: 'ceo', path: '/ceo/team/salaries', now: NOW });
    expect(await screen.findByText(/Petrol counts in PF\/ESI wages \(CA to confirm\)/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Count petrol in PF/ESI wages' }));
    const d = await screen.findByRole('dialog');
    await userEvent.type(within(d).getByLabelText(/Reason/), 'CA confirmed');
    await userEvent.click(within(d).getByRole('button', { name: 'Petrol in PF and ESI wages' }));
    await waitFor(() => expect(api.calls('PUT /payroll/statutory/petrol-in-wages')[0]?.body).toEqual({ included: true, reason: 'CA confirmed' }));
  });

  it('Finance sees petrol read-only: no edit button and no switch', async () => {
    mockApi({ ...common, 'GET /finance/salaries': ({ url }: { url: URL }) => ({ ...sheet, month: url.searchParams.get('month') }), 'GET /finance/staff-salaries': staffSalaries, 'GET /payroll/statutory': { petrolInPfEsiWages: true, petrolNote: 'CA to confirm' } });
    signInAs('finance');
    renderScreen(<Salaries />, { portal: 'finance', path: '/finance/salaries', now: NOW });
    expect(await screen.findByText(/Petrol counts in PF\/ESI wages \(CA to confirm\)/)).toBeInTheDocument();
    expect(screen.getByTestId('petrol-wages-switch')).toHaveTextContent('Yes');
    expect(screen.queryByRole('button', { name: /^(Set petrol|Change petrol|Count petrol|Stop counting)/ })).toBeNull();
    expect(screen.getAllByText('Petrol a month').length).toBeGreaterThan(0);
  });

  it('the payslip shows the petrol earning in words, and gross includes it', async () => {
    const slip = {
      month: '2026-10', label: 'October 2026', status: 'paid', paidOn: '2026-11-01T05:00:00Z',
      company: { name: 'Laboura Private Limited', address: null, city: 'Bengaluru' },
      employee: { name: 'Kiran Kumar', code: 'FA-0003', designation: 'Field agent', reportsTo: null, joinedOn: '2026-08-01T04:00:00Z', paymentRefLast4: '4417', paidFrom: 'bank_transfer' },
      days: { salaryDays: 26, calendarDays: 31, paidDays: 26, lossOfPayDays: 0, notEmployedDays: 0, shortfallMinutes: 0 },
      earnings: [{ key: 'basic', label: 'Basic', paise: 1000000 }, { key: 'hra', label: 'House rent allowance', paise: 400000 }, { key: 'special', label: 'Special allowance', paise: 600000 }, { key: 'petrol', label: 'Petrol allowance', paise: 250000 }],
      grossPaise: 2250000, deductions: [], deductionsPaise: 0, netPaise: 2250000, netInWords: 'Twenty two thousand five hundred rupees', note: '',
    };
    mockApi({ 'GET /payroll/my-payslips': { months: [{ month: '2026-10', label: 'October 2026', paidOn: '2026-11-01T05:00:00Z' }] }, 'GET /payroll/my-payslips/2026-10': slip });
    signInAs('call_agent');
    renderScreen(<MyPayslips />, { portal: 'call-agent', path: '/call-agent/attendance/payslip', now: NOW });
    expect(await screen.findByText('Petrol allowance')).toBeInTheDocument();
    expect(screen.getAllByText('₹22,500').length).toBeGreaterThan(0);
  });

  it('the leaver settlement lists the petrol line', () => {
    const s: SettlementView = {
      id: 'st1', status: 'draft', salaryMonth: '2026-12',
      lines: [{ key: 'salary_days', label: 'Pay for days worked in the last month', kind: 'earning', paise: 1500000, detail: null }, { key: 'petrol', label: 'Petrol allowance (last month)', kind: 'earning', paise: 125000, detail: '2026-12: for the days on staff' }],
      earningsPaise: 1625000, deductionsPaise: 0, netPaise: 1625000, dueOn: '2026-12-30', preparedBy: 'Nisha', preparedAt: '2026-12-16T05:00:00Z', approvedBy: null, approvedAt: null, paidBy: null, paidOn: null, paidRef: null,
    };
    renderScreen(<SettlementLines settlement={s} />, { portal: 'finance', path: '/finance/settlements', now: NOW });
    expect(screen.getByText('Petrol allowance (last month)')).toBeInTheDocument();
    expect(screen.getByText('₹1,250')).toBeInTheDocument();
  });
});
