import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import FloodBoardScreen, { type FloodBoard } from './index';

const board: FloodBoard = {
  generatedAt: '2026-12-21T16:30:00.000Z',
  cap: 15,
  chats: { waiting: 248, unassigned: 7, oldestWaitingSince: '2026-12-21T10:00:00.000Z', oldestWaitMinutes: 390 },
  missedCalls: { peopleWaiting: 195, rings: 406, neverCalledBack: 161, answeredByChat: 34, unassigned: 18, oldestWaitingSince: '2026-12-21T12:00:00.000Z', oldestWaitMinutes: 45 },
  inBothLists: 12,
  unassigned: 25,
  agents: [
    { id: 'a1', code: 'CA-00001', name: 'Asha', chatsWaiting: 181, missedCallsWaiting: 4, holds: 185, overCap: true },
    { id: 'a2', code: 'CA-00002', name: 'Ravi', chatsWaiting: 3, missedCallsWaiting: 2, holds: 5, overCap: false },
  ],
};

describe('Flood board', () => {
  it.each(['team_lead', 'manager', 'ceo'] as const)('shows the counts, the waits and who holds how many for the %s', async (role) => {
    const api = mockApi({ 'GET /inbox/board': board });
    signInAs(role);
    const portal = role === 'team_lead' ? 'team-lead' : role;
    renderScreen(<FloodBoardScreen />, { portal, path: `/${portal}/flood-board`, route: `/${portal}/flood-board` });
    expect(await screen.findByText('248')).toBeInTheDocument();
    expect(screen.getByText('161')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('25')).toBeInTheDocument();
    expect(screen.getByText('6 h 30 min')).toBeInTheDocument();
    expect(screen.getByText('45 min')).toBeInTheDocument();
    expect(screen.getByText('CA-00001 Asha')).toBeInTheDocument();
    expect(screen.getByText('185')).toBeInTheDocument();
    expect(screen.getByText(/Over 15/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/₹|\+91|rupee/i);
    expect(api.calls('GET /inbox/board')).toHaveLength(1);
  });
});
