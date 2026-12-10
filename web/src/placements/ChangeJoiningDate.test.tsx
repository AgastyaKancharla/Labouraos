import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../test/utils';
import { ChangeJoiningDate } from './ChangeJoiningDate';

const NOW = new Date('2026-12-10T06:30:00Z'); // 12:00 IST

describe('Change joining date (10 Dec 2026)', () => {
  it('needs the new day and a reason, then moves the placement and says both people are told', async () => {
    const api = mockApi({ 'POST /placements/pl1/joining-date': { placementId: 'pl1', joiningDate: '2026-12-14' } });
    signInAs('team_lead');
    renderScreen(<ChangeJoiningDate placementId="pl1" current="2026-12-08T00:00:00.000Z" />, { portal: 'team-lead', path: '/team-lead/placements/pl1', now: NOW });
    await userEvent.click(screen.getByRole('button', { name: 'Change joining date' }));
    expect(await screen.findByText(/Now: .*8 Dec/)).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Change date' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/New joining date/), { target: { value: '2026-12-14' } });
    await userEvent.type(screen.getByLabelText('Why does it move?'), 'Agreed with Ravi on the call');
    expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() => expect(api.calls('POST /placements/pl1/joining-date')).toHaveLength(1));
    expect(api.calls('POST /placements/pl1/joining-date')[0]!.body).toEqual({ joiningDate: '2026-12-14', reason: 'Agreed with Ravi on the call' });
    expect(await screen.findByText('Joining date changed. Both people are told.')).toBeInTheDocument();
  });

  it('shows the server\'s reason when the day is refused', async () => {
    mockApi({ 'POST /placements/pl1/joining-date': apiError(400, 'The new joining date is at most 60 days away') });
    signInAs('manager');
    renderScreen(<ChangeJoiningDate placementId="pl1" current={null} />, { portal: 'manager', path: '/manager/placements/pl1', now: NOW });
    await userEvent.click(screen.getByRole('button', { name: 'Change joining date' }));
    fireEvent.change(await screen.findByLabelText(/New joining date/), { target: { value: '2027-06-01' } });
    await userEvent.type(screen.getByLabelText('Why does it move?'), 'Owner asked');
    await userEvent.click(screen.getByRole('button', { name: 'Change date' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The new joining date is at most 60 days away');
  });
});
