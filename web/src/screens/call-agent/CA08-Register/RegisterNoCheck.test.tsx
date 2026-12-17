import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import RegisterJobSeeker from './index';
import { EMPTY_FORM, type JobSeekerForm } from './payload';

const NOW = new Date('2026-11-11T05:30:00Z');
const housekeeping = { id: 't1', name: 'Housekeeping', salaryMinPaise: 1600000, salaryMaxPaise: 2300000, minimumWageLevel: 'unskilled', legalMinimumPaise: 2340000 };
const filled: JobSeekerForm = {
  ...EMPTY_FORM,
  name: 'Kavya Reddy',
  mobile: '9845012345',
  dateOfBirth: '1998-03-14',
  gender: 'female',
  heardFrom: 'toll_free_missed_call',
  place: { area: 'BTM Layout 2nd Stage', pincode: '560076', latitude: 12.9166, longitude: 77.6101 },
  travelKm: '8',
  preferredAreas: [],
  trades: [{ trade: 'Housekeeping', other: '', years: '3' }],
  minSalaryPaise: 1300000,
  maxSalaryPaise: 1600000,
  availableFrom: '2026-11-12',
  shift: 'day',
  jobType: 'full_time',
  spoken: ['Kannada'],
};

describe('CA08 with no number check at all (NUMBER_CHECK=off, owner 17 Dec 2026)', () => {
  it('types the number and saves straight away: no section 8, no "Still needed: number proof"', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /health': { status: 'ok', smsCodes: false, cardPayments: false, noCodeProof: true, noCodeGates: [], numberCheck: false },
      'GET /trades': [housekeeping],
      'GET /screens/call-registration/options': { city: 'Bengaluru', areas: [{ name: 'BTM Layout 2nd Stage', pincode: '560076', latitude: 12.9166, longitude: 77.6101 }] },
      'POST /job-seekers': { id: 'js-1', code: 'JS-00500' },
    });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.job-seeker.staff-ca', JSON.stringify(filled));
    sessionStorage.setItem('laboura.draft.open.job-seeker.staff-ca', 'draft'); // opened by Resume (owner, 17 Dec 2026)
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    expect(await screen.findByRole('heading', { name: 'Register a job seeker' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Check the mobile number')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Save job seeker' }));
    await waitFor(() => expect(api.calls('POST /job-seekers')).toHaveLength(1));
    expect(screen.queryByText(/Still needed: Number proof/)).not.toBeInTheDocument();
  });

  it('a separate WhatsApp number that is half typed is named in "Still needed", never as a missing number proof', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /health': { status: 'ok', smsCodes: false, cardPayments: false, noCodeProof: true, noCodeGates: [], numberCheck: false },
      'GET /trades': [housekeeping],
      'GET /screens/call-registration/options': { city: 'Bengaluru', areas: [{ name: 'BTM Layout 2nd Stage', pincode: '560076', latitude: 12.9166, longitude: 77.6101 }] },
      'POST /job-seekers': { id: 'js-2', code: 'JS-00501' },
    });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.job-seeker.staff-ca', JSON.stringify({ ...filled, whatsappSame: false, whatsapp: '98450' }));
    sessionStorage.setItem('laboura.draft.open.job-seeker.staff-ca', 'draft'); // opened by Resume (owner, 17 Dec 2026)
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    expect(await screen.findByRole('heading', { name: 'Register a job seeker' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save job seeker' }));
    expect(await screen.findByText(/Still needed:/)).toBeInTheDocument();
    expect(screen.queryByText(/Number proof/)).not.toBeInTheDocument();
    expect(api.calls('POST /job-seekers')).toHaveLength(0);
  });
});
