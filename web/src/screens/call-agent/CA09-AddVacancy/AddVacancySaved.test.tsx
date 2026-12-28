import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import AddVacancy from './index';
import { EMPTY_VACANCY, type VacancyForm } from './payload';

/** The one card after Save (design CAVac, 28 Dec 2026): from the server's answer and the business's own status. */
const NOW = new Date('2026-12-28T02:30:00Z');
const cook = { id: 't1', name: 'Cook', salaryMinPaise: 1800000, salaryMaxPaise: 3000000, minimumWageLevel: 'unskilled', legalMinimumPaise: 1500000 };
const shop = { id: 'b1', code: 'BZ-00318', name: 'Sri Sai Hotel', locality: 'HSR Layout', verificationStatus: 'lead', canShowCandidates: false, contactName: 'Shankar', contactRole: 'owner', branches: [] };
const morning = { id: 'sh-1', name: 'Morning', startTime: '07:00', endTime: '15:00', label: 'Morning 07:00–15:00', category: 'day' };
const form: VacancyForm = { ...EMPTY_VACANCY, business: shop, trade: 'Cook', headcount: '2', salaryMinPaise: 1800000, salaryMaxPaise: 2200000, startsAt: '07:00', endsAt: '15:00', weeklyOff: 'monday' };
const signedPaid = { required: true, agreementSigned: true, upfrontDue: false, paid: true, plan: 'starter', planChosen: true, firstHireFeePaise: 49900, laterHireFeePercent: 15 };
const due = { ...signedPaid, upfrontDue: true, paid: false };
const button = { show: true, canSend: true, reason: null, toNumbers: [{ key: 'main', label: 'Main', last4: '4321' }] };
const links = { agreement: button, firstHire: { ...button, amountPaise: 49900 }, atSelection: [], guaranteeUpgrade: null };

async function save(status: Record<string, unknown>, answer: Record<string, unknown> = { id: 'v1', code: 'VC-00071', status: 'open' }, business = shop) {
  const user = userEvent.setup();
  const api = mockApi({
    'GET /trades': [cook],
    'GET /businesses/b1/shifts': [morning],
    'GET /businesses/b1/first-hire': status,
    'GET /businesses/b1/pay-links': links,
    'GET /matches/vacancies/v1/job-seekers': { total: 7, people: [{ bookable: true }, { bookable: true }, { bookable: true }, { bookable: false }] },
    'POST /vacancies': answer,
  });
  signInAs('call_agent');
  sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify({ ...form, business }));
  sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
  renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
  await user.click(await screen.findByRole('button', { name: 'Save vacancy' }));
  await waitFor(() => expect(api.calls('POST /vacancies')).toHaveLength(1));
  return api;
}

describe('Add a vacancy — after Save', () => {
  it('A: signed and paid: open, with the people who fit and the three next steps', async () => {
    await save(signedPaid, undefined, { ...shop, verificationStatus: 'verified', canShowCandidates: true });
    expect(await screen.findByText(/VC-00071 Cook ×2 is open/)).toBeInTheDocument();
    expect(await screen.findByText('7 people fit now · 3 ready to book')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in Matches' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add another' })).toBeInTheDocument();
    expect(screen.queryByTestId('pay-links')).not.toBeInTheDocument();
    expect(screen.queryByTestId(/^vacancy-pending-/)).not.toBeInTheDocument();
  });

  it('B: not signed: the agreement link with Copy, not the payment link', async () => {
    await save({ ...due, agreementSigned: false, required: false });
    expect(await screen.findByTestId('vacancy-pending-sign')).toBeInTheDocument();
    expect(await screen.findByTestId('pay-link-agreement')).toBeInTheDocument();
    expect(screen.getByTestId('copy-pay-link-agreement')).toBeInTheDocument();
    expect(screen.queryByTestId('pay-link-firstHire')).not.toBeInTheDocument();
  });

  it('C: signed, fee due: the payment link with Copy', async () => {
    await save(due);
    expect(await screen.findByTestId('vacancy-pending-pay')).toBeInTheDocument();
    expect(await screen.findByTestId('copy-pay-link-firstHire')).toBeInTheDocument();
    expect(screen.queryByTestId('pay-link-agreement')).not.toBeInTheDocument();
  });

  it('C: the 15% at selection plan has nothing to pay now', async () => {
    await save({ ...signedPaid, plan: 'full_at_selection', paid: false, upfrontDue: false });
    expect(await screen.findByText(/VC-00071 Cook ×2 is open/)).toBeInTheDocument();
    expect(screen.queryByTestId('vacancy-pending-pay')).not.toBeInTheDocument();
  });

  it('D: the Team Lead check comes first, whatever the payment says', async () => {
    await save(due, { id: 'v1', code: 'VC-00071', status: 'pending_tl_check' });
    expect(await screen.findByTestId('vacancy-pending-check')).toBeInTheDocument();
    expect(screen.queryByTestId('pay-links')).not.toBeInTheDocument();
  });
});
