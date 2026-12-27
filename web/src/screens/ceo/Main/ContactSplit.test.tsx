import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { periodFor } from '../../../lib/period';
import { HomeEight } from './HomeEight';

/** B09 (27 Dec 2026): the split of the people who contacted us, on Home, under the tile; each number opens its list. */
const NOW = new Date('2026-12-23T08:30:00Z');
const split = {
  contacted: 3270,
  byChannel: { whatsapp: 2025, call: 837, both: 372, pickedUpOnly: 36 },
  novelty: { new: 3100, cameBefore: 170 },
  state: { answered: 1250, waiting: 2020 },
  firstReached: [],
};
const board = (over: Record<string, unknown> = {}) => ({
  date: '2026-12-01',
  from: '2026-12-01',
  to: '2026-12-23',
  leads: 3270,
  newLeads: 3100,
  closed: 1,
  closedDefinition: 'job_seeker_paid_499',
  couldNotClose: 3269,
  couldNotCloseReasons: [],
  couldNotCloseNoReason: 3269,
  businessesOnboarded: 2,
  businessesStaffed: 1,
  revenueTodayPaise: 49900,
  contactSplit: split,
  ...over,
});
const q = <T,>(data: T) => ({ data, isPending: false, isError: false });
const verticals = q({ callCenter: { callsMade: 4, madePickedUp: 2, connectPercent: 50, incomingPickedUp: 1, missedPeople: 3, missedRings: 5, missedWaiting: 1, missedWaitingRings: 2 } } as never);
const today = { hr: q({ attendance: { signedIn: 3, onLeave: 0, notIn: 1 } } as never) };

function renderEight(over: Record<string, unknown> = {}) {
  mockApi({ 'GET /ceo/scoreboard': board(over) });
  signInAs('ceo');
  renderScreen(<HomeEight verticals={verticals as never} today={today as never} period={periodFor('month', NOW)} />, { portal: 'ceo', path: '/ceo', now: NOW });
}

describe('Home: People who contacted us, split', () => {
  it('shows WhatsApp / call / both / picked-up-only lines that add up to the number, each opening its list', async () => {
    renderEight();
    const box = await screen.findByTestId('h8-split');
    const lines = ['whatsapp', 'call', 'both', 'picked-up-only'].map((id) => within(box).getByTestId(`h8-split-${id}`));
    expect(lines.map((l) => l.textContent)).toEqual(['Only wrote on WhatsApp2025', 'Only rang us (missed)837', 'Wrote and rang372', 'Only a call we picked up36']);
    expect(lines.reduce((n, l) => n + Number(l.querySelector('strong')?.textContent), 0)).toBe(3270);
    expect(lines.map((l) => l.getAttribute('href'))).toEqual([
      '/ceo/contacted?from=2026-12-01&to=2026-12-23&channel=whatsapp',
      '/ceo/contacted?from=2026-12-01&to=2026-12-23&channel=call',
      '/ceo/contacted?from=2026-12-01&to=2026-12-23&channel=both',
      '/ceo/contacted?from=2026-12-01&to=2026-12-23&channel=picked_up_only',
    ]);
    await waitFor(() => expect(screen.getByTestId('h8-leads')).toHaveTextContent('3270'));
  });

  it('new / came before and answered / waiting each add up to the number too, and open their lists', async () => {
    renderEight();
    const box = await screen.findByTestId('h8-split');
    const read = (id: string) => Number(within(box).getByTestId(`h8-split-${id}`).querySelector('strong')?.textContent);
    expect(read('new') + read('came-before')).toBe(3270);
    expect(read('answered') + read('waiting')).toBe(3270);
    expect(within(box).getByTestId('h8-split-waiting')).toHaveAttribute('href', '/ceo/contacted?from=2026-12-01&to=2026-12-23&state=waiting');
    expect(within(box).getByTestId('h8-split-new')).toHaveAttribute('href', '/ceo/contacted?from=2026-12-01&to=2026-12-23&novelty=new');
  });

  it('carries the grey "what this counts" lines', async () => {
    renderEight();
    const box = await screen.findByTestId('h8-split');
    expect(box.querySelectorAll('[data-counts]')).toHaveLength(2);
    expect(box).toHaveTextContent('a person who wrote and rang is under “Wrote and rang”');
  });

  it('an older server without the split: no split box, the tile still shows', async () => {
    renderEight({ contactSplit: undefined });
    await waitFor(() => expect(screen.getByTestId('h8-leads')).toHaveTextContent('3270'));
    expect(screen.queryByTestId('h8-split')).toBeNull();
  });
});
