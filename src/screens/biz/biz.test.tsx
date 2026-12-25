import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { PaymentsView } from '@/api/types';
import type { BusinessAgreement, StaffMember } from '@/api/v3b';
import { openSecureSheet } from '@/sheet/openSheet';
import { account, bizProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { staffMembers } from '@/test/v3bFixtures';
import Staff from '../Staff';
import WorkerLeft from '../WorkerLeft';
import BizAgreement from './BizAgreement';
import BizPayments from './BizPayments';
import BizSelected from './BizSelected';
import { claimSteps } from './claim';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
jest.mock('@/sheet/openSheet', () => ({ openSecureSheet: jest.fn(async () => 'returned') }));

const opts = (api: ReturnType<typeof fakeApi>) => ({ api, account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' });

const agreement = (over: Partial<BusinessAgreement> = {}): BusinessAgreement => ({
  signedAt: '2026-11-02T05:00:00Z',
  version: '1.2',
  summary: { firstHireFeePaise: 49_900, placementFeePercent: 50, gstPercent: 0, guaranteeDays: 60, freeReplacements: 2, replacementRefundDays: 45, claimReportDays: 7, bypassMonths: 12, bypassPenaltyPercent: 100 },
  signedCopyUrl: 'https://files.test/signed.pdf',
  ...over,
});

const payments = (over: Partial<PaymentsView> = {}): PaymentsView => ({
  due: [{ id: 'd-1', kind: 'placement_fee', amountPaise: 900_000, label: 'Fee for Ravi', payPageToken: 'tok-1' }],
  paid: [{ id: 'p-1', kind: 'first_hire', amountPaise: 49_900, paidAt: '2026-11-03T05:00:00Z', method: 'upi', referenceLast4: '1234', receiptUrl: 'https://files.test/r.pdf', invoiceUrl: null }],
  refunds: [],
  payoutDetails: null,
  ...over,
});

describe('My agreement (redesign, 7 Dec 2026)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('the 7 points are built only from the signed numbers', async () => {
    await renderWithApp(<BizAgreement />, opts(fakeApi({ agreement: jest.fn(async () => agreement()) })));
    expect(await screen.findByTestId('biz-agreement-point-firstHire')).toHaveTextContent(/₹499 first hire/);
    expect(screen.getByTestId('biz-agreement-point-fee')).toHaveTextContent(/50%/);
    expect(screen.getByTestId('biz-agreement-point-guarantee')).toHaveTextContent(/60-day guarantee.*2 free replacements.*45 days/);
    expect(screen.getByTestId('biz-agreement-point-claim')).toHaveTextContent(/within 7 days/);
    expect(screen.getByTestId('biz-agreement-point-bypass')).toHaveTextContent(/12 months.*100%/);
    expect(screen.getByTestId('biz-agreement-download')).toBeTruthy();
  });

  it('no signed copy link: no Download', async () => {
    await renderWithApp(<BizAgreement />, opts(fakeApi({ agreement: jest.fn(async () => agreement({ signedCopyUrl: null })) })));
    await screen.findByTestId('biz-agreement-points');
    expect(screen.queryByTestId('biz-agreement-download')).toBeNull();
  });
});

describe('Selected: the fee to pay (redesign, 7 Dec 2026)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('the amount is the server due amount; Pay opens /p/fee/<token>', async () => {
    const staff: StaffMember[] = [{ ...staffMembers()[0]!, placementId: 'pl-9', state: 'fee_due', joinedOn: null, guarantee: null }];
    const api = fakeApi({ payments: jest.fn(async () => payments()), staff: jest.fn(async () => staff), agreement: jest.fn(async () => agreement()), firstHire: jest.fn(async () => { throw new Error('none'); }) });
    await renderWithApp(<BizSelected />, opts(api));
    expect(await screen.findByTestId('biz-sel-amount-d-1')).toHaveTextContent('₹9,000');
    expect(screen.getByTestId('biz-sel-percent')).toHaveTextContent(/50% of the salary/);
    await fireEvent.press(screen.getByTestId('biz-sel-pay-d-1'));
    await waitFor(() => expect(openSecureSheet).toHaveBeenCalledWith(expect.stringMatching(/\/p\/fee\/tok-1$/)));
  });

  it('a fee without a pay page has no Pay button', async () => {
    const api = fakeApi({
      payments: jest.fn(async () => payments({ due: [{ id: 'd-2', kind: 'placement_fee', amountPaise: 900_000, label: '', payPageToken: null }] })),
      staff: jest.fn(async () => []),
      agreement: jest.fn(async () => agreement()),
      firstHire: jest.fn(async () => { throw new Error('none'); }),
    });
    await renderWithApp(<BizSelected />, opts(api));
    expect(await screen.findByTestId('biz-sel-no-page-d-2')).toBeTruthy();
    expect(screen.queryByTestId('biz-sel-pay-d-2')).toBeNull();
  });
});

describe('Payments & invoices (redesign, 7 Dec 2026)', () => {
  it('due now with its total, and receipts', async () => {
    await renderWithApp(<BizPayments />, opts(fakeApi({ payments: jest.fn(async () => payments()) })));
    await screen.findByTestId('biz-payments-due-total');
    await waitFor(() => expect(screen.getByTestId('biz-payments-due-total')).toHaveTextContent('₹9,000'));
    expect(screen.getByTestId('biz-payments-paid-p-1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('biz-payments-filter-invoices'));
    expect(screen.queryByTestId('biz-payments-paid-p-1')).toBeNull();
  });
});

describe('My staff and the worker-left tracker (redesign, 7 Dec 2026)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('fee due shows Pay the fee; a claim shows its tracker with the server dates', async () => {
    const base = staffMembers()[0]!;
    const staff: StaffMember[] = [
      { ...base, placementId: 'pl-a', firstName: 'Asha', state: 'fee_due', joinedOn: null, guarantee: null, canReportLeft: false },
      { ...base, placementId: 'pl-b', firstName: 'Bala', state: 'left', canReportLeft: false, claim: { state: 'accepted', reportedAt: '2026-12-05T05:00:00Z', decisionDueAt: '2026-12-07T05:00:00Z', replacementDueAt: '2026-12-20T05:00:00Z' } },
    ];
    await renderWithApp(<Staff />, opts(fakeApi({ staff: jest.fn(async () => staff), firstHire: jest.fn(async () => { throw new Error('none'); }) })));
    await fireEvent.press(await screen.findByTestId('staff-pay-pl-a'));
    expect(router.push).toHaveBeenCalledWith('/biz/selected?placementId=pl-a');
    expect(screen.getByTestId('staff-claim-pl-b')).toHaveTextContent(/We find a replacement.*By /);
    expect(screen.queryByTestId('staff-left-pl-b')).toBeNull();
  });

  it('worker left: with no claim the tracker explains the steps; no invented dates', () => {
    const t = (k: string) => k;
    const steps = claimSteps(t as never, null, 'Ravi');
    expect(steps.map((s) => s.state)).toEqual(['todo', 'todo', 'todo', 'todo']);
    const mid = claimSteps(t as never, { state: 'accepted', reportedAt: null, decisionDueAt: null, replacementDueAt: null }, 'Ravi');
    expect(mid.map((s) => s.state)).toEqual(['done', 'done', 'current', 'todo']);
  });

  it('the report screen shows the refund note from the agreement', async () => {
    const workers = { open: false, reportWithinDays: 7, workers: [], reports: [], reasons: { covered: [], notCovered: [], neverJoined: [] }, windowDays: 60 };
    const api = fakeApi({ workers: jest.fn(async () => workers as never), staff: jest.fn(async () => []), agreement: jest.fn(async () => agreement()) });
    await renderWithApp(<WorkerLeft />, opts(api));
    expect(await screen.findByTestId('workers-refund-note')).toHaveTextContent(/within 45 days.*full fee back/);
  });
});
