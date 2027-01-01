import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError, networkError } from '@/api/errors';
import type { PlacedWorker, WorkersAnswer } from '@/api/types';
import { searchParams } from '@/test/expo-router-mock';
import { account, bizHome, bizProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { staffMembers } from '@/test/v3bFixtures';
import B6Staff from '../screens/B6Staff';
import { V2Provider } from '../store';
import LiveB6Staff, { claimSteps, claimWords, guaranteeLine, leftDay, reasonWords } from './LiveB6Staff';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const ravi: PlacedWorker = {
  placementId: 'pl-1', placementCode: 'PL-00001', workerFirstName: 'Ravi', trade: 'Housekeeping', joinedOn: '2026-12-04', joiningOn: '2026-12-04', neverJoined: false,
  guaranteeLastDay: '2027-02-02', leftOnEarliest: '2026-12-04', leftOnLatest: '2026-12-25', state: 'can_report',
};
const workersAnswer = (over: Partial<WorkersAnswer> = {}): WorkersAnswer => ({
  open: true,
  reasons: { covered: ['resigned', 'absconded_3_days'], notCovered: ['business_closed'], neverJoined: ['never_joined'] },
  reportWithinDays: 7,
  windowDays: 60,
  workers: [ravi],
  reports: [],
  ...over,
});
const base = { staff: async () => staffMembers(), workers: async () => workersAnswer(), home: async () => bizHome() };
const show = (api: ReturnType<typeof fakeApi>) => renderWithApp(<V2Provider><LiveB6Staff /></V2Provider>, { api, account: account({ profiles: [bizProfile] }) });

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

describe('connected staff (LiveB6Staff)', () => {
  it('shows the people the server reports with their guarantee, and no sample value', async () => {
    const api = fakeApi(base);
    await show(api);
    const first = await screen.findByTestId('b6-staff-pl-1');
    expect(api.staff).toHaveBeenCalledWith('p-biz');
    expect(first).toHaveTextContent(/Ravi.*Working/);
    expect(first).toHaveTextContent(/Pay ₹18,000/);
    expect(screen.getByTestId('b6-guarantee-pl-1')).toHaveTextContent(/^18 \/ 60days2free replacements.*2 Feb 2027last day$/);
    expect(screen.getByTestId('b6-guarantee-pl-1').props.accessibilityLabel).toMatch(/^Guarantee day 18 of 60 · 2 free replacements left · ends .*2 Feb 2027$/);
    expect(screen.getByTestId('b6-summary')).toHaveTextContent('2hired1under guarantee');
    expect(screen.getByTestId('b6-guarantee-pl-2')).toHaveTextContent('First hire option: no free replacement');
    expect(screen.queryByTestId('b6-left-pl-2')).toBeNull();
    expect(screen.queryByText(/Ravi Kumar/)).toBeNull();
    expect(screen.queryByText(/Day 9 of 60/)).toBeNull();
    expect(screen.queryByText(/3 waiters/)).toBeNull();
  });

  it('reports that a worker left with exactly the day, the reason and the note', async () => {
    const api = fakeApi({ ...base, reportWorkerLeft: async () => ({ reportId: 'r-1', status: 'open' }) });
    await show(api);
    await fireEvent.press(await screen.findByTestId('b6-left-pl-1'));
    await fireEvent.press(await screen.findByTestId('b6-report-send'));
    expect(screen.getByTestId('b6-report-day-problem')).toHaveTextContent('Type the day as DD/MM/YYYY.');
    expect(screen.getByTestId('b6-report-reason-problem')).toBeTruthy();
    expect(api.reportWorkerLeft).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('b6-report-day'), '20122026');
    await fireEvent.press(screen.getByText('They resigned or left the job'));
    await fireEvent.press(screen.getByTestId('b6-report-send'));
    await waitFor(() => expect(api.reportWorkerLeft).toHaveBeenCalledWith('p-biz', 'pl-1', { workerLeftOn: '2026-12-20', reason: 'resigned', note: null }));
    expect(await screen.findByTestId('b6-report-done')).toHaveTextContent("We have your report about Ravi. Laboura's team will call you to confirm.");
  });

  it('a day outside the days the server allows is not sent', async () => {
    const api = fakeApi(base);
    await show(api);
    await fireEvent.press(await screen.findByTestId('b6-left-pl-1'));
    await fireEvent.changeText(await screen.findByTestId('b6-report-day'), '01122026');
    await fireEvent.press(screen.getByText('They resigned or left the job'));
    await fireEvent.press(screen.getByTestId('b6-report-send'));
    expect(screen.getByTestId('b6-report-day-problem')).toHaveTextContent(/^The day must be from .*4 Dec 2026 to .*25 Dec 2026\.$/);
    expect(api.reportWorkerLeft).not.toHaveBeenCalled();
    expect(leftDay('31/02/2026', ravi).key).toBeNull();
    expect(leftDay('25/12/2026', ravi).key).toBe('2026-12-25');
  });

  it('a refused report says why in plain words', async () => {
    const reportWorkerLeft = jest.fn().mockRejectedValue(new ApiError({ status: 409, messages: ['staff words'], body: { code: 'NOT_ALLOWED', reason: 'claim_open' } }));
    await show(fakeApi({ ...base, reportWorkerLeft }));
    await fireEvent.press(await screen.findByTestId('b6-left-pl-1'));
    await fireEvent.changeText(await screen.findByTestId('b6-report-day'), '20122026');
    await fireEvent.press(screen.getByText('They resigned or left the job'));
    await fireEvent.press(screen.getByTestId('b6-report-send'));
    expect(await screen.findByTestId('b6-report-problem')).toHaveTextContent("This is already with Laboura's team.");
    expect(screen.queryByTestId('b6-report-done')).toBeNull();
    expect(screen.queryByText('staff words')).toBeNull();
  });

  it('with reports switched off on the server it says so and offers a call', async () => {
    await show(fakeApi({ ...base, workers: async () => workersAnswer({ open: false }) }));
    await fireEvent.press(await screen.findByTestId('b6-left-pl-1'));
    expect(await screen.findByTestId('b6-report-closed')).toHaveTextContent(/This cannot be reported in the app right now/);
    expect(screen.getByTestId('b6-report-call')).toBeTruthy();
    expect(screen.queryByTestId('b6-report-send')).toBeNull();
  });

  it('with paying switched off no fee is spoken of; a claim is the server\'s, and past reports are listed', async () => {
    const rows = staffMembers().map((s, i) =>
      i === 0
        ? { ...s, claim: { state: 'checking', reportedAt: '2026-12-20T05:00:00Z', decisionDueAt: '2026-12-22T05:00:00Z', replacementDueAt: null } }
        : { ...s, state: 'fee_due', guarantee: null },
    );
    const report = { id: 'r-1', placementCode: 'PL-00001', workerFirstName: 'Ravi', workerLeftOn: '2026-12-19', reason: 'resigned', status: 'claim_filed' as const, claimDecision: null, reportedAt: '2026-12-20T05:00:00Z' };
    const api = fakeApi({ ...base, staff: async () => rows, workers: async () => workersAnswer({ reports: [report] }) });
    await show(api);
    expect(await screen.findByTestId('b6-claim-pl-1')).toHaveTextContent('Laboura is checking this. A decision comes by Tue 22 Dec.');
    expect(screen.queryByTestId('b6-left-pl-1')).toBeNull();
    expect(screen.getByTestId('b6-steps-pl-1')).toHaveTextContent(/You told us.*Sun 20 Dec.*Laboura checks with both of you.*by Tue 22 Dec.*Laboura finds a new person.*The new person joins/);
    expect(screen.getByTestId('b6-staff-pl-2')).toHaveTextContent(/Meena.*Selected/);
    expect(screen.queryByTestId('b6-fee-pl-2')).toBeNull();
    expect(screen.queryByText(/\bfee\b|not paid/i)).toBeNull();
    expect(await screen.findByTestId('b6-told-r-1')).toHaveTextContent(/Ravi · PL-00001.*They resigned or left the job.*Being checked/);
    expect(api.payFirstHire).not.toHaveBeenCalled();
    expect(api.addFirstHireGuarantee).not.toHaveBeenCalled();
  });

  it('a fee that is due is only shown while paying is switched on, and nothing is asked here', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    try {
      const config = async () => ({ googleSignIn: true, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: true, appPayments: true });
      const api = fakeApi({ ...base, config, staff: async () => staffMembers().map((s) => ({ ...s, state: 'fee_due', guarantee: null })) });
      await show(api);
      expect(await screen.findByTestId('b6-fee-pl-2')).toHaveTextContent('The fee for this hire is not paid yet.');
      expect(screen.getByTestId('b6-pay-soon-pl-2')).toHaveTextContent(/The owner can pay this by UPI in this app/);
      expect(api.payFirstHire).not.toHaveBeenCalled();
    } finally {
      delete process.env.EXPO_PUBLIC_V2;
    }
  });

  it('empty, and a failed load that can be tried again', async () => {
    const staff = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue([]);
    await show(fakeApi({ ...base, staff }));
    await fireEvent.press(await screen.findByTestId('live-retry'));
    expect(await screen.findByTestId('b6-none')).toBeTruthy();
  });

  it('says only what the server reports', () => {
    expect(guaranteeLine({ guarantee: null, guaranteeEnded: false })).toBeNull();
    expect(guaranteeLine({ guarantee: null, guaranteeEnded: true })).toBe('Guarantee over');
    expect(claimWords({ state: 'something_new', reportedAt: null, decisionDueAt: null, replacementDueAt: null })).toBe("This is with Laboura's team.");
    expect(reasonWords('a_new_reason')).toBe('a new reason');
    const claim = { reportedAt: '2026-12-20T05:00:00Z', decisionDueAt: null, replacementDueAt: null };
    expect(claimSteps({ ...claim, state: 'rejected' })).toEqual([]);
    expect(claimSteps({ ...claim, state: 'accepted' }).map((s) => s.done)).toEqual([true, true, false, false]);
    expect(claimSteps({ ...claim, state: 'replaced' }).every((s) => s.done)).toBe(true);
  });
});

describe('the switch', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('the connected build draws the connected screen', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><B6Staff /></V2Provider>, { api: fakeApi(base), account: account({ profiles: [bizProfile] }) });
    expect(await screen.findByTestId('b6-staff-pl-1')).toBeTruthy();
    expect(screen.queryByTestId('b6-ask')).toBeNull();
  });
});
