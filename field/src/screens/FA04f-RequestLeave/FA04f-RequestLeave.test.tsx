import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { todayKeyIst } from '@/components/form';
import { kiran, renderWithApp } from '@/test/render';
import { routeTable } from '@/test/selling-fixtures';
import RequestLeaveScreen from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
beforeEach(() => jest.clearAllMocks());

const balance = {
  asOfMonth: '2026-11',
  casual: { earned: 3, taken: 1, paidTaken: 1, unpaidTaken: 0, left: 2 },
  emergency: { earned: 3, taken: 0, paidTaken: 0, unpaidTaken: 0, left: 3 },
};
const month = {
  month: '2026-11', fullDays: 0, halfDays: 0, absentDays: 0, paidLeaveDays: { casual: 0, emergency: 0, other: 0, total: 0 }, unpaidLeaveDays: 0,
  lateLogins: { count: 0, days: [] }, productionSeconds: 0, shortfallSeconds: 0, makeUpSeconds: 0, deductibleShortfallSeconds: 0, workingDays: 25, holidays: [], days: [],
};
const status = (over: Record<string, unknown> = {}) => ({ declared: false, declaredAt: null, available: true, eligible: false, perMonth: 1, thisMonth: { month: '2026-11', taken: 0, left: 1 }, ...over });

describe('FA04f menstrual leave (11 Dec 2026)', () => {
  it('is hidden until she declares: the card shows, there is no third option', async () => {
    const { route } = routeTable({ '/attendance/leave/balance': balance, '/attendance/month': month, '/attendance/leave/menstrual': status() });
    await renderWithApp(<RequestLeaveScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa04f-menstrual-card'));
    await fireEvent.press(screen.getByTestId('fa04f-kind'));
    await waitFor(() => screen.getByText('Planned (casual) leave · 2 left'));
    expect(screen.queryByTestId('fa04f-kind-option-menstrual')).toBeNull();
  });

  it('declares once with a tick', async () => {
    const { route, calls } = routeTable({
      '/attendance/leave/balance': balance,
      '/attendance/month': month,
      '/attendance/leave/menstrual': status(),
      'POST /attendance/leave/menstrual/declare': () => ({ status: 201, body: { declared: true } }),
    });
    await renderWithApp(<RequestLeaveScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa04f-menstrual-card'));
    expect(screen.getByTestId('fa04f-declare')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('fa04f-declare-tick'));
    await fireEvent.press(screen.getByTestId('fa04f-declare'));
    await waitFor(() => expect(calls).toContainEqual({ method: 'POST', path: '/attendance/leave/menstrual/declare', body: { confirm: true } }));
  });

  it('after declaring it is the third option: one date, no half day, no reason, sent without them', async () => {
    const today = todayKeyIst();
    const { route, calls } = routeTable({
      '/attendance/leave/balance': balance,
      '/attendance/month': month,
      '/attendance/leave/menstrual': status({ declared: true, declaredAt: '2026-11-01T05:00:00Z' }),
      'POST /attendance/leave': () => ({ status: 201, body: { kind: 'leave', id: 'lv-11', status: 'approved', where: 'decided', routeReason: 'team_lead', fromDate: today, toDate: today, days: 1, createdAt: '', decided: null, reason: 'Menstrual leave', leaveKind: 'menstrual' } }),
    });
    await renderWithApp(<RequestLeaveScreen />, { signedInAs: kiran, route });
    await fireEvent.press(screen.getByTestId('fa04f-kind'));
    await waitFor(() => screen.getByText('Menstrual leave · 1 left this month'));
    expect(screen.queryByTestId('fa04f-menstrual-card')).toBeNull();
    await fireEvent.press(screen.getByTestId('fa04f-kind-option-menstrual'));
    expect(screen.queryByTestId('fa04f-half-full')).toBeNull();
    expect(screen.queryByTestId('fa04f-reason')).toBeNull();
    expect(screen.queryByTestId('fa04f-to')).toBeNull();
    expect(screen.queryByTestId('fa04f-goes-to')).toBeNull();
    expect(screen.getByTestId('fa04f-menstrual-note')).toHaveTextContent('No approval, reason or certificate needed.');
    expect(screen.getByTestId('fa04f-send')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('fa04f-from'));
    await fireEvent.press(screen.getByTestId(`fa04f-from-day-${today}`));
    await fireEvent.press(screen.getByTestId('fa04f-send'));
    await waitFor(() => screen.getByTestId('fa04f-sent'));
    expect(calls).toContainEqual({ method: 'POST', path: '/attendance/leave', body: { kind: 'menstrual', fromDate: today, toDate: today } });
  });
});
