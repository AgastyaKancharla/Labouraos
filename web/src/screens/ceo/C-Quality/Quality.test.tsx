import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import CeoQuality from '.';

const pick = (callId: string, kind: string, label: string, over: Record<string, unknown> = {}) => ({
  callId,
  code: `CR-${callId}`,
  kind,
  label,
  at: '2026-12-22T05:30:00.000Z',
  direction: 'outbound',
  durationSec: 125,
  outcome: null,
  with: 'JS-1 · Ravi',
  phoneLast4: '1234',
  scored: false,
  audits: [],
  ...over,
});
const agent = (id: string, name: string, picks: unknown[], done: number) => ({
  staff: { id, code: `AG-${id}`, name, role: 'call_agent' },
  teamLead: 'Lata TL',
  target: 5,
  available: picks.length,
  done,
  picks,
});

describe('C-Quality (CEO weekly picks)', () => {
  it('shows each agent with an x-of-5 bar, a play button and the score button, and is in the CEO menu', async () => {
    signInAs('ceo');
    const api = mockApi({
      'GET /ceo/quality/picks': {
        week: { from: '2026-12-21', to: '2026-12-27' },
        target: 5,
        summary: { agents: 2, picks: 6, done: 2 },
        agents: [
          agent('1', 'Asha Rao', [pick('c1', 'long', 'Long call (over 1 minute)', { scored: true, audits: [{ id: 'a1', score: 88, criticalFail: false, byMe: true, auditLabel: 'CEO' }] }), pick('c2', 'short', 'Very short call (under 30 seconds)', { durationSec: 12 }), pick('c3', 'not_interested', 'Not interested', { outcome: 'not_interested' }), pick('c4', 'payment_link', 'Payment link sent')], 1),
          agent('2', 'Bala K', [pick('c5', 'long', 'Long call (over 1 minute)', { scored: true, audits: [{ id: 'a2', score: 70, criticalFail: false, byMe: true, auditLabel: 'CEO' }] }), pick('c6', 'random', 'Random answered call')], 1),
        ],
      },
    });
    renderScreen(<CeoQuality />, { portal: 'ceo', path: '/ceo/quality' });
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument();
    expect(screen.getByText('Bala K')).toBeInTheDocument();
    const bar = screen.getByRole('progressbar', { name: 'Asha Rao: 1 of 5 scored' });
    expect(bar).toHaveAttribute('aria-valuenow', '1');
    expect(bar).toHaveAttribute('aria-valuemax', '5');
    const card = screen.getByLabelText('Picks for Asha Rao');
    expect(within(card).getByText('1 of 5 scored')).toBeInTheDocument();
    expect(within(card).getAllByRole('button', { name: '▶ Play' })).toHaveLength(4);
    expect(within(card).getByText('Payment link sent')).toBeInTheDocument();
    expect(within(card).getByText('Scored 88')).toBeInTheDocument();
    expect(within(card).getAllByRole('button', { name: 'Score this call' })).toHaveLength(3);
    expect(within(card).getByRole('button', { name: 'Open score' })).toBeInTheDocument();
    expect(within(screen.getByLabelText('Picks for Bala K')).getByText(/Only 2 recorded calls/)).toBeInTheDocument();
    expect(document.querySelector('.lb-page')?.textContent).not.toMatch(/₹|rupee|revenue/i);
    expect(api.calls('GET /ceo/quality/picks')).toHaveLength(1);
    const nav = screen.getAllByRole('navigation')[0];
    expect(await within(nav).findByRole('link', { name: /^Quality$/ })).toHaveAttribute('href', '/ceo/quality');
  });

  it('says so when an agent has no recorded calls this week', async () => {
    signInAs('ceo');
    mockApi({
      'GET /ceo/quality/picks': { week: { from: '2026-12-21', to: '2026-12-27' }, target: 5, summary: { agents: 1, picks: 0, done: 0 }, agents: [agent('3', 'Chitra P', [], 0)] },
    });
    renderScreen(<CeoQuality />, { portal: 'ceo', path: '/ceo/quality' });
    expect(await screen.findByText('Chitra P')).toBeInTheDocument();
    expect(screen.getByText('0 of 5 scored')).toBeInTheDocument();
    expect(screen.getByText('No answered calls with a recording this week.')).toBeInTheDocument();
  });
});
