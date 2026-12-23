import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import CallAgents from '.';

const SCREEN_ROW = { id: 'a1', callingPhone: '9812300001', agentId: '5003_33339475', source: 'screen', staff: { id: 's1', name: 'Asha', role: 'call_agent' }, updatedAt: '2026-12-10T05:00:00.000Z' };
const SERVER_ROW = { id: 'server:9812300002', callingPhone: '9812300002', agentId: '5004_33339475', source: 'server', staff: null, updatedAt: null };

describe('C-CallAgents (10 Dec 2026)', () => {
  it('lists the agents with who each phone is set for and where it is kept, and is a tab under Staff and access in the CEO menu', async () => {
    signInAs('ceo');
    mockApi({ 'GET /ceo/telecmi-agents': { rows: [SCREEN_ROW, SERVER_ROW], serverSettingRows: 1 } });
    renderScreen(<CallAgents />, { portal: 'ceo', path: '/ceo/call-agents' });
    expect(await screen.findByText('+91 9812300001')).toBeInTheDocument();
    expect(screen.getByText('5003_33339475')).toBeInTheDocument();
    expect(screen.getByText(/Asha · Call agent/)).toBeInTheDocument();
    expect(screen.getByText('Nobody has this calling phone yet')).toBeInTheDocument();
    expect(screen.getAllByText('This screen').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Server setting').length).toBeGreaterThan(0);
    expect(screen.getByText(/1 still come from the server setting/)).toBeInTheDocument();
    const tabs = await screen.findByTestId('ceo-hub-tabs');
    expect(within(tabs).getByRole('link', { name: 'Calling agents' })).toHaveAttribute('href', '/ceo/call-agents');
  });

  it('adds an agent: Save stays off until the phone is 10 digits and the user id is valid, then posts both', async () => {
    signInAs('ceo');
    const api = mockApi({
      'GET /ceo/telecmi-agents': { rows: [], serverSettingRows: 0 },
      'POST /ceo/telecmi-agents': { id: 'a2', callingPhone: '9812300003', agentId: '5005_33339475', source: 'screen', staff: null, updatedAt: null },
    });
    renderScreen(<CallAgents />, { portal: 'ceo', path: '/ceo/call-agents' });
    await userEvent.click(await screen.findByRole('button', { name: '+ Add agent' }));
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    await userEvent.type(within(screen.getByRole('dialog')).getByLabelText(/Calling phone/), '9812300003');
    expect(save).toBeDisabled();
    await userEvent.type(within(screen.getByRole('dialog')).getByLabelText(/TeleCMI user id/), '5005_33339475');
    expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() => expect(api.calls('POST /ceo/telecmi-agents')).toHaveLength(1));
    expect(api.calls('POST /ceo/telecmi-agents')[0].body).toEqual({ callingPhone: '9812300003', agentId: '5005_33339475' });
  });

  it('changes a row on this screen with PUT, and "Take over here" on a server row posts it as a new row', async () => {
    signInAs('ceo');
    const api = mockApi({
      'GET /ceo/telecmi-agents': { rows: [SCREEN_ROW, SERVER_ROW], serverSettingRows: 1 },
      'PUT /ceo/telecmi-agents/a1': SCREEN_ROW,
      'POST /ceo/telecmi-agents': SERVER_ROW,
    });
    renderScreen(<CallAgents />, { portal: 'ceo', path: '/ceo/call-agents' });
    await userEvent.click(await screen.findByRole('button', { name: 'Change' }));
    const id = within(screen.getByRole('dialog')).getByLabelText(/TeleCMI user id/);
    await userEvent.clear(id);
    await userEvent.type(id, '5009_33339475');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls('PUT /ceo/telecmi-agents/a1')).toHaveLength(1));
    expect(api.calls('PUT /ceo/telecmi-agents/a1')[0].body).toEqual({ callingPhone: '9812300001', agentId: '5009_33339475' });
    await userEvent.click(await screen.findByRole('button', { name: 'Take over here' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls('POST /ceo/telecmi-agents')).toHaveLength(1));
    expect(api.calls('POST /ceo/telecmi-agents')[0].body).toEqual({ callingPhone: '9812300002', agentId: '5004_33339475' });
  });
});
