import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../test/utils';
import { MessageHealthTile } from './MessageHealthTile';

const path = { portal: 'team-lead' as const, path: '/team-lead/missed-calls', now: new Date('2026-12-21T12:00:00Z') };
const data = { sent: 30, failed: 170, topFailureCode: '131048', topFailureLine: 'Meta has restricted sending from our number; check quality in WhatsApp Manager.', lastFailureAt: '2026-12-21T12:30:00Z', missedCallMessageOn: false };

describe('MessageHealthTile', () => {
  it('shows sent vs failed, the top code with its plain line, the switch state; counts only', async () => {
    mockApi({ 'GET /messages/health': data });
    signInAs('team_lead');
    renderScreen(<MessageHealthTile />, path);
    expect(await screen.findByText(/Sent 30 · Failed 170/)).toBeInTheDocument();
    expect(screen.getByText(/131048\. Meta has restricted sending/)).toBeInTheDocument();
    expect(screen.getByText(/switched off/)).toBeInTheDocument();
    expect(screen.getByTestId('message-health').textContent).not.toMatch(/₹|\+91|\d{10}/);
  });
});
