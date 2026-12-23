import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../test/utils';
import { MissedBacklogPanel, type Backlog } from './MissedBacklogPanel';

const data: Backlog = {
  now: '2026-12-23T10:00:00Z',
  counts: { top: 1, normal: 0, low: 1 },
  rows: [
    { maskedPhone: '98765 43210', rings: 3, lastRangAt: null, state: 'tried', tries: 1, waitingSince: null, reopenAt: null, score: 9, bucket: 'top', priority: 1, kind: 'business', trade: null, wroteOnWhatsApp: false, askedForCall: false, inCallPile: true, holder: null },
    { maskedPhone: '98000 11111', rings: 1, lastRangAt: null, state: 'waiting', tries: 0, waitingSince: '2026-12-23T08:00:00Z', reopenAt: null, score: 2, bucket: 'low', priority: 3, kind: null, trade: 'Cook', wroteOnWhatsApp: true, askedForCall: false, inCallPile: false, holder: null },
  ],
};

describe('MissedBacklogPanel', () => {
  it('loads nothing until opened, then shows state, score, bucket and priority per person', async () => {
    signInAs('ceo');
    const api = mockApi({ 'GET /telephony/missed-calls/backlog': data });
    renderScreen(<MissedBacklogPanel />, { portal: 'ceo', path: '/ceo/missed-calls' });
    expect(api.calls('GET /telephony/missed-calls/backlog')).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: /open callers by priority/i }));
    expect(await screen.findByText('98765 43210')).toBeInTheDocument();
    expect(screen.getByText(/Tried, no answer \(1 try\)/)).toBeInTheDocument();
    expect(screen.getByText('P1 handle now')).toBeInTheDocument();
    expect(screen.getByText('Waiting for their reply')).toBeInTheDocument();
    expect(screen.getByText(/2 people · Top 1 · Normal 0 · Low 1/)).toBeInTheDocument();
  });
});
