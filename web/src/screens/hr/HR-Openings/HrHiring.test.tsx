import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrOpenings from './index';
import HrCandidates from '../HR-Candidates';
import CHrOpenings from '../../ceo/C-HrOpenings';

const opening = (over: Record<string, unknown> = {}) => ({ id: 'o1', role: 'call_agent', teamLeadId: null, headcount: 2, neededBy: null, status: 'requested', salaryRangeSet: false, note: null, joined: 0, createdAt: '2026-12-10T00:00:00Z', ...over });

describe('Hiring screens', () => {
  it('HR sees that a pay range is set but never an amount, and can ask to hire', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/hiring/openings': { rows: [opening({ status: 'approved', salaryRangeSet: true })] },
      'POST /hr/hiring/openings': opening(),
    });
    renderScreen(<HrOpenings />, { portal: 'hr', path: '/hr/openings' });
    expect(await screen.findByText('Set by the CEO')).toBeInTheDocument();
    expect(screen.getByText('Ask to hire. The CEO approves the opening. Pay is set on the joiner.')).toBeInTheDocument();
    expect(screen.queryByText(/₹/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(api.calls('POST /hr/hiring/openings')[0]?.body).toMatchObject({ role: 'call_agent', headcount: 1 });
  });

  it('lists candidates with the phone as last 4 digits only and a next-move menu', async () => {
    signInAs('hr');
    mockApi({
      'GET /hr/hiring/candidates': { rows: [{ id: 'c1', openingId: null, name: 'Asha K', role: 'call_agent', source: 'walk_in', stage: 'applied', reasonCategory: null, phoneLast4: '4321', consentGiven: true, deleteAfter: null, joinedStaffId: null, createdAt: '2026-12-10T00:00:00Z' }] },
      'GET /hr/hiring/openings': { rows: [] },
    });
    renderScreen(<HrCandidates />, { portal: 'hr', path: '/hr/candidates' });
    expect(await screen.findByText('Asha K')).toBeInTheDocument();
    expect(screen.getByText('ends 4321')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Move Asha K' })).toBeInTheDocument();
  });

  it('the CEO sees the pay range and an approve button for a request', async () => {
    signInAs('ceo');
    mockApi({ 'GET /hr/hiring/openings': { rows: [opening(), opening({ id: 'o2', status: 'approved', salaryRangeSet: true, salaryMinPaise: 1800000, salaryMaxPaise: 2200000 })] } });
    renderScreen(<CHrOpenings />, { portal: 'ceo', path: '/ceo/team/hiring' });
    expect(await screen.findByText('₹18,000 to ₹22,000')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve Call agent opening' })).toBeInTheDocument();
  });
});
