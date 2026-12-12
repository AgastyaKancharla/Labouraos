import { screen, waitFor } from '@testing-library/react-native';
import { kiran, renderWithApp } from '@/test/render';
import { routeTable } from '@/test/selling-fixtures';
import PayslipScreen from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

// Petrol allowance (owner decision 11 Dec 2026): a field agent's payslip shows it as an earning, and gross includes it.
const slip = {
  month: '2026-10', label: 'October 2026', status: 'paid', paidOn: '2026-11-01T06:00:00Z',
  company: { name: 'Laboura Private Limited', address: null, city: 'Bengaluru' },
  employee: { name: 'Kiran Kumar', code: 'FA-00017', designation: 'Field agent', reportsTo: 'Ravi Shankar', joinedOn: '2026-08-01T00:00:00Z', paymentRefLast4: '4417', paidFrom: null },
  days: { salaryDays: 26, calendarDays: 31, paidDays: 26, lossOfPayDays: 0, notEmployedDays: 0, shortfallMinutes: 0 },
  earnings: [
    { key: 'basic', label: 'Basic', paise: 1000000 },
    { key: 'hra', label: 'HRA', paise: 400000 },
    { key: 'special', label: 'Special', paise: 600000 },
    { key: 'petrol', label: 'Petrol allowance', paise: 250000 },
  ],
  grossPaise: 2250000,
  deductions: [{ key: 'loss_of_pay', label: 'LOP', paise: 0, note: null }],
  deductionsPaise: 0, netPaise: 2250000, netInWords: 'Twenty two thousand five hundred rupees', note: '',
};

describe('FA04g Payslip: petrol allowance', () => {
  it('shows the petrol allowance line and a gross that includes it', async () => {
    const { route } = routeTable({
      '/payroll/my-payslips': { months: [{ month: '2026-10', label: 'October 2026', paidOn: '2026-11-01T06:00:00Z' }] },
      '/payroll/my-payslips/2026-10': slip,
    });
    await renderWithApp(<PayslipScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa04g-slip'));
    expect(screen.getByTestId('fa04g-slip')).toHaveTextContent(/Special allowance.*Petrol allowance₹2,500/);
    expect(screen.getByTestId('fa04g-gross')).toHaveTextContent(/Gross₹22,500/);
    expect(screen.getByTestId('fa04g-net')).toHaveTextContent(/Net pay₹22,500/);
  });
});
