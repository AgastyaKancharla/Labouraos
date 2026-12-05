import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import JobSeekersList from '../JobSeekers';
import JobSeekerDetail from '../C-JobSeeker';
import PaymentsGst from '../C-Payments-GST';
import PlacementsList from '../C-Placements';

/** Money bugs from the live CEO test, 5 Dec 2026 (NB-07, NB-16, NB-17). */
const NOW = new Date('2026-12-05T06:00:00Z');
const row = {
  id: 'js7', code: 'JS-00007', name: 'Test Seeker', phone: '9876543210', trade: 'Cook', salaryMinPaise: 1500000, salaryMaxPaise: 2000000, salaryPeriod: 'monthly',
  status: 'refunded', refundBeingPaid: true, hits: 0, maxHits: 3, kyc: 'verified', paidAt: '2026-11-01T05:00:00Z', guaranteeDaysLeft: null, registeredAt: '2026-11-01T05:00:00Z', registeredBy: 'Asha',
};
const detail = (over: Record<string, unknown>) => ({
  id: 'js14', code: 'JS-00014', name: 'Test Worker', phone: '9876500000', status: 'placed', createdAt: '2026-12-01T05:00:00.000Z',
  guarantee: { days: 30, paidAt: '2026-12-03T05:00:00.000Z', startsAt: '2026-12-03T05:00:00.000Z', daysLeft: null, floorPaise: null },
  hits: { count: 0, max: 3 }, offersMade: 1, interviews: 1,
  activation: { amountPaise: 49900, at: '2026-12-03T05:00:00.000Z', utr: null, confirmedBy: 'bank_feed' }, refunds: [],
  profile: { trades: [{ trade: 'Cook', years: 2, primary: true }], locality: 'JP Nagar', pincode: '560078', travelDistanceKm: 5, salaryMinPaise: 1500000, salaryMaxPaise: 2000000, salaryPeriod: 'monthly', shiftPreference: 'day', jobType: 'full_time', languages: [], qualification: null, referredBy: null, registeredBy: null, heardFrom: null, dateOfBirth: null, bestTime: null },
  registration: { phoneVerified: true, consentsGranted: 0, consentsAsked: 0, consentAt: null, selfieAt: null, idCheck: null, paymentAt: '2026-12-03T05:00:00.000Z' },
  consents: [], hitList: [], activity: [], placements: [], history: [],
  ...over,
});
const detailRoutes = (d: Record<string, unknown>) => ({
  [`GET /ceo/job-seekers/${d.id}`]: d,
  [`GET /legal/acceptances/job_seeker/${d.id}`]: [],
  [`GET /identity/job-seekers/${d.id}/aadhaar-check`]: { status: 'none' },
  'POST /app-signups/labels': {},
});

describe('CEO money screens, 5 Dec 2026', () => {
  it('NB-16: an approved refund not paid yet reads "Refund approved · being paid", not "Refunded"', async () => {
    signInAs('ceo');
    mockApi({
      'GET /ceo/job-seekers': { rows: [row], total: 1, page: 1, pageSize: 25, trades: ['Cook'], summary: { activeInPool: 0, registeredNotPaid: 0, waitingOnKyc: 0, withinFiveDaysOfRefund: 0, atTwoOfThreeHits: 0, deactivatedThisMonth: 0 } },
      'POST /app-signups/labels': {},
    });
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers', now: NOW });
    expect(await screen.findByText('Refund approved · being paid')).toBeInTheDocument();
    expect(screen.queryByText('Refunded · can pay again')).toBeNull();
  });

  it('NB-07: "Approve refund early" is disabled for a placed job seeker with no 30-day clock', async () => {
    signInAs('ceo');
    mockApi(detailRoutes(detail({})));
    renderScreen(<JobSeekerDetail />, { portal: 'ceo', path: '/ceo/job-seekers/js14', route: '/ceo/job-seekers/:id', now: NOW });
    expect(await screen.findByRole('button', { name: 'Approve refund early' })).toBeDisabled();
  });

  it('NB-07: still enabled for an active job seeker inside his 30 days', async () => {
    signInAs('ceo');
    mockApi(detailRoutes(detail({ id: 'js13', code: 'JS-00013', status: 'active', guarantee: { days: 30, paidAt: '2026-12-03T18:35:00.000Z', startsAt: '2026-12-03T18:35:00.000Z', daysLeft: 29, floorPaise: null } })));
    renderScreen(<JobSeekerDetail />, { portal: 'ceo', path: '/ceo/job-seekers/js13', route: '/ceo/job-seekers/:id', now: NOW });
    expect(await screen.findByRole('button', { name: 'Approve refund early' })).toBeEnabled();
  });

  it('NB-17: the GST ledger shows the ₹499 first hire and the guarantee added as invoice rows', async () => {
    signInAs('ceo');
    mockApi({
      'GET /ceo/payments/gst': {
        rows: [
          { id: 'p2', kind: 'payment', placementId: 'pl2', what: 'Guarantee added', code: 'PAY-2', invoiceCode: 'INV-00003', business: { id: 'b13', code: 'BZ-00013', name: 'Sri Sai Tea Stall' }, gstin: null, feePaise: 220100, gstPaise: 0, totalPaise: 220100, paidAt: '2026-12-04T05:00:00Z', status: 'paid' },
          { id: 'p1', kind: 'payment', placementId: null, what: '₹499 first hire', code: 'PAY-1', invoiceCode: 'INV-00002', business: { id: 'b13', code: 'BZ-00013', name: 'Sri Sai Tea Stall' }, gstin: null, feePaise: 49900, gstPaise: 0, totalPaise: 49900, paidAt: '2026-12-02T05:00:00Z', status: 'paid' },
        ],
        total: 2, page: 1, pageSize: 25,
        summary: { collectedPaise: 0, toPayPaise: 0, firstHireGstPaise: 0, firstHireInvoices: 2, creditNotes: 0, invoices: 2, due: { gstr1: '2027-01-11', gstr3b: '2027-01-20' } },
      },
    });
    renderScreen(<PaymentsGst />, { portal: 'ceo', path: '/ceo/payments/gst', now: NOW });
    expect(await screen.findByText('INV-00003')).toBeInTheDocument();
    expect(screen.getByText('INV-00002')).toBeInTheDocument();
    expect(screen.getAllByText(/₹499 first hire/).length).toBeGreaterThan(0);
  });

  it('each placement shows the fee and GST of its own signed agreement, not one footnote for all', async () => {
    signInAs('ceo');
    const base = { jobSeeker: { id: 'j', code: 'JS-1', name: 'Worker' }, business: { id: 'b', code: 'BZ-1', name: 'Shop' }, trade: 'Cook', agreedSalaryPaise: 1800000, joinedDate: null, guaranteeDay: null, guaranteeDays: 60, replacementNumber: 0, stage: 'paid_not_joined' };
    mockApi({
      'GET /ceo/placements': {
        rows: [
          { ...base, id: 'pl1', code: 'PL-00001', feePaise: 1250000, gstPaise: 225000, feePercent: 50, gstPercent: 18 },
          { ...base, id: 'pl2', code: 'PL-00002', feePaise: 270000, gstPaise: 0, feePercent: 15, gstPercent: 0 },
        ],
        total: 2, page: 1, pageSize: 25,
        summary: { working: 0, joinedThisMonth: 0, inReplacementSearch: 0, pausedAfterRejections: 0, cleared: 0, stillWorkingAtDay60Percent: 0, feePercent: 15, gstPercent: 0 },
        whyLeft: [], replacements: { freeThisMonth: 0, reachDeadlineIn3Days: 0, searchDays: 15 }, facets: { trades: [] },
      },
    });
    renderScreen(<PlacementsList />, { portal: 'ceo', path: '/ceo/placements', now: NOW });
    expect(await screen.findByText(/50% \+ 18% GST/)).toBeInTheDocument();
    expect(screen.getByText(/15% \+ 0% GST/)).toBeInTheDocument();
    expect(screen.getByText(/Each placement's fee and GST are the percentages of its own signed agreement/)).toBeInTheDocument();
  });
});
