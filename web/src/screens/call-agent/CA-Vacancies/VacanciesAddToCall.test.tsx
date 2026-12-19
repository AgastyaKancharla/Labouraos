import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import type { VacancyBoard } from './api';
import Vacancies from './index';

const phoneState = vi.hoisted(() => ({ canAdd: true, add: vi.fn(async () => true) }));
vi.mock('../../../phone/addToCall', () => ({
  useAddToCall: () => ({ canAdd: phoneState.canAdd, add: phoneState.add, busy: false, error: null }),
}));

const board: VacancyBoard = {
  now: '2026-12-19T06:00:00Z', lane: null, total: 1, offset: 0, limit: 50,
  rows: [{
    id: 'v1', code: 'VC-00011', trade: 'Cook', roleTitle: null, area: 'Jayanagar', pincode: '560041', city: 'Bengaluru',
    salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', shift: null, workingHours: null,
    weeklyOff: null, extras: [], genderRequirement: null, experienceRequiredYears: 0, interviewType: null, urgency: null,
    startDate: null, headcount: 1, openingsLeft: 1, createdAt: '2026-12-17T06:00:00Z', daysOpen: 2, branchName: null,
    business: { id: 'b1', code: 'BZ-00021', name: 'Sri Sai Hotel', businessType: null },
    profiles: { canSend: true, blockedReason: null, agreementSigned: true, firstHire: 'paid' },
  }],
  filters: { trades: ['Cook'], areas: ['Jayanagar'] },
  applied: { trade: null, area: null, q: null, ready: false },
};

describe('Vacancies: add the business to the call (owner, 19 Dec 2026)', () => {
  beforeEach(() => {
    phoneState.canAdd = true;
    phoneState.add.mockClear();
  });

  it('during a call, "Add business to call" rings this vacancy\'s business (its branch contact) and opens the Call page', async () => {
    mockApi({ 'GET /call-work/vacancies': board });
    signInAs('call_agent');
    renderScreen(<Vacancies />, { portal: 'call-agent', path: '/call-agent/vacancies' });
    const user = userEvent.setup();
    await user.click((await screen.findAllByTestId('vb-card'))[0]!);
    const panel = await screen.findByTestId('vb-panel');
    await user.click(within(panel).getByRole('button', { name: 'Add business to call' }));
    expect(phoneState.add).toHaveBeenCalledWith({ subjectType: 'business', subjectId: 'b1', vacancyId: 'v1' });
    // The Call page (with "Join all three") opens.
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
  });

  it('with no live call, there is no such button', async () => {
    phoneState.canAdd = false;
    mockApi({ 'GET /call-work/vacancies': board });
    signInAs('call_agent');
    renderScreen(<Vacancies />, { portal: 'call-agent', path: '/call-agent/vacancies' });
    const user = userEvent.setup();
    await user.click((await screen.findAllByTestId('vb-card'))[0]!);
    const panel = await screen.findByTestId('vb-panel');
    expect(within(panel).queryByRole('button', { name: 'Add business to call' })).toBeNull();
  });
});
