import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { periodFor } from '../../../lib/period';
import { HOME_COUNTS } from '../../../i18n/tileWords';
import { HomeEight } from './HomeEight';
import type { LeadsBox, NeedsUsNow } from './scoreboardTypes';

/**
 * Owner, 27 Dec 2026: the "Needs us now" strip and the "Leads" tile (it was "People who contacted us"). The numbers are the real
 * ones of 1 to 27 Dec from the plan. Every number opens its list; the check line adds up with the real numbers.
 */
const NOW = new Date('2026-12-27T13:00:00Z');
const box = (over: Partial<LeadsBox> = {}): LeadsBox => ({
  leads: 3411,
  answered: 902,
  notAnswered: 2509,
  whatsapp: { total: 2485, answered: 789, notAnswered: 1696 },
  calls: { total: 1308, missed: 1272, calledBack: 261, notCalledBack: 1011, pickedUp: 36 },
  both: 382,
  contactedBefore: 0,
  funnel: { leads: 3411, registered: 242, paid: 15, meeting: 0, selected: 0, joined: 0 },
  ...over,
});
const needs: NeedsUsNow = { total: 2509, chats: 1696, missedCalls: 1011, both: 198, oldestSince: '2026-12-18T04:30:00.000Z' };
const board = (over: Record<string, unknown> = {}) => ({
  date: '2026-12-01',
  from: '2026-12-01',
  to: '2026-12-27',
  leads: 3411,
  newLeads: 3411,
  closed: 12,
  closedDefinition: 'job_seeker_paid_499',
  couldNotClose: 3399,
  couldNotCloseReasons: [],
  couldNotCloseNoReason: 3399,
  businessesOnboarded: 2,
  businessesStaffed: 0,
  revenueTodayPaise: 49900,
  leadsBox: box(),
  needsUsNow: needs,
  ...over,
});
const q = <T,>(data: T) => ({ data, isPending: false, isError: false });
const verticals = q({ callCenter: { callsMade: 4, madePickedUp: 2, connectPercent: 50, incomingPickedUp: 1, missedPeople: 3, missedRings: 5, missedWaiting: 1, missedWaitingRings: 2 } } as never);
const today = { hr: q({ attendance: { signedIn: 3, onLeave: 0, notIn: 1 } } as never) };

function renderEight(over: Record<string, unknown> = {}) {
  const api = mockApi({ 'GET /ceo/scoreboard': board(over) });
  signInAs('ceo');
  renderScreen(<HomeEight verticals={verticals as never} today={today as never} period={periodFor('month', NOW)} />, { portal: 'ceo', path: '/ceo', now: NOW });
  return api;
}
const FROM_TO = 'from=2026-12-01&to=2026-12-27';

describe('Home: the Leads tile', () => {
  it('is called Leads, with the big number and "answered / not answered" under it', async () => {
    renderEight();
    const tile = await screen.findByTestId('h8-leads-box');
    expect(within(tile).getByText('Leads')).toBeInTheDocument();
    expect(within(tile).getByTestId('h8-leads-total')).toHaveTextContent('3,411');
    expect(within(tile).getByTestId('h8-leads-answered-line')).toHaveTextContent('answered 902 / not answered 2,509');
    expect(screen.queryByText(/People who contacted us/)).toBeNull();
    expect(tile.textContent).not.toMatch(/Came before|Only wrote|Only rang/);
  });

  it('shows WhatsApp, Calls and WhatsApp and call, and the check line written with the real numbers', async () => {
    renderEight();
    const tile = await screen.findByTestId('h8-leads-box');
    expect(within(tile).getByTestId('h8-leads-whatsapp')).toHaveTextContent('WhatsApp2,485');
    expect(within(tile).getByTestId('h8-leads-calls')).toHaveTextContent('Calls1,308');
    expect(within(tile).getByTestId('h8-leads-both')).toHaveTextContent('WhatsApp and call382');
    expect(within(tile).getByTestId('h8-leads-check')).toHaveTextContent('Check: 2,485 + 1,308 − 382 = 3,411');
    // the check really adds up with the numbers on the tile
    const b = box();
    expect(b.whatsapp.total + b.calls.total - b.both).toBe(b.leads);
  });

  it('says "Called back (tried)" while the strict missed-call rule is off, and breaks the lines down', async () => {
    renderEight();
    const tile = await screen.findByTestId('h8-leads-box');
    expect(within(tile).getByTestId('h8-leads-called-back')).toHaveTextContent('Called back (tried)261');
    expect(within(tile).getByTestId('h8-leads-not-called-back')).toHaveTextContent('Not called back1,011');
    expect(within(tile).getByTestId('h8-leads-missed')).toHaveTextContent('Missed calls1,272');
    expect(within(tile).getByTestId('h8-leads-picked-up')).toHaveTextContent('Picked up36');
    expect(within(tile).getByTestId('h8-leads-wa-answered')).toHaveTextContent('Answered789');
    expect(within(tile).getByTestId('h8-leads-wa-waiting')).toHaveTextContent('Not answered1,696');
    expect(tile.textContent).not.toMatch(/Called back(?! \(tried\))/);
  });

  it('every number is a link that opens the list behind it, for the same days', async () => {
    renderEight();
    const tile = await screen.findByTestId('h8-leads-box');
    const href = (id: string) => within(tile).getByTestId(id).getAttribute('href');
    expect(href('h8-leads-total')).toBe(`/ceo/contacted?${FROM_TO}`);
    expect(href('h8-leads-answered')).toBe(`/ceo/contacted?${FROM_TO}&state=answered`);
    expect(href('h8-leads-not-answered')).toBe(`/ceo/contacted?${FROM_TO}&state=waiting`);
    expect(href('h8-leads-whatsapp')).toBe(`/ceo/contacted?${FROM_TO}&line=whatsapp`);
    expect(href('h8-leads-wa-answered')).toBe(`/ceo/contacted?${FROM_TO}&line=wa_answered`);
    expect(href('h8-leads-wa-waiting')).toBe(`/ceo/contacted?${FROM_TO}&line=wa_waiting`);
    expect(href('h8-leads-calls')).toBe(`/ceo/contacted?${FROM_TO}&line=calls`);
    expect(href('h8-leads-missed')).toBe(`/ceo/contacted?${FROM_TO}&line=missed`);
    expect(href('h8-leads-called-back')).toBe(`/ceo/contacted?${FROM_TO}&line=called_back`);
    expect(href('h8-leads-not-called-back')).toBe(`/ceo/contacted?${FROM_TO}&line=not_called_back`);
    expect(href('h8-leads-picked-up')).toBe(`/ceo/contacted?${FROM_TO}&line=picked_up`);
    expect(href('h8-leads-both')).toBe(`/ceo/contacted?${FROM_TO}&line=both`);
  });

  it('the funnel reads Leads, Registered, Paid, Meeting, Selected, Joined with counts, each opening its list', async () => {
    renderEight();
    const funnel = await screen.findByTestId('h8-leads-funnel');
    const steps = within(funnel).getAllByRole('link');
    expect(steps.map((a) => a.textContent)).toEqual(['Leads 3,411', 'Registered 242', 'Paid 15', 'Meeting 0', 'Selected 0', 'Joined 0']);
    expect(steps.map((a) => a.getAttribute('href'))).toEqual([
      `/ceo/contacted?${FROM_TO}`,
      `/ceo/contacted?${FROM_TO}&step=registered`,
      `/ceo/contacted?${FROM_TO}&step=paid`,
      `/ceo/contacted?${FROM_TO}&step=meeting`,
      `/ceo/contacted?${FROM_TO}&step=selected`,
      `/ceo/contacted?${FROM_TO}&step=joined`,
    ]);
  });

  it('"contacted us before" shows only when it is not 0', async () => {
    renderEight();
    const tile = await screen.findByTestId('h8-leads-box');
    expect(within(tile).queryByTestId('h8-leads-before')).toBeNull();
  });

  it('on a short day it reads "contacted us before 29" and opens that list; "New" and "Came before" are gone', async () => {
    renderEight({ leadsBox: box({ contactedBefore: 29 }) });
    const before = await screen.findByTestId('h8-leads-before');
    expect(before).toHaveTextContent('contacted us before 29');
    expect(within(before).getByRole('link')).toHaveAttribute('href', `/ceo/contacted?${FROM_TO}&novelty=came_before`);
    expect(screen.getByTestId('h8-leads-box').textContent).not.toMatch(/Came before|\bNew\b/);
  });

  it('carries a grey "what this counts" line under each number group, in plain words', async () => {
    renderEight();
    const tile = await screen.findByTestId('h8-leads-box');
    const lines = Array.from(tile.querySelectorAll('[data-counts]')).map((l) => l.textContent);
    expect(lines).toEqual([
      HOME_COUNTS.contacted,
      HOME_COUNTS.leadsAnswered,
      HOME_COUNTS.leadsWhatsapp,
      HOME_COUNTS.leadsCalls,
      HOME_COUNTS.leadsCalledBack,
      HOME_COUNTS.leadsBoth,
      HOME_COUNTS.leadsCheck,
      HOME_COUNTS.leadsFunnel,
    ]);
    for (const l of tile.querySelectorAll('[data-counts]')) expect(l).toHaveClass('ceo-counts');
  });

  it('prints no phone number and no rupees', async () => {
    renderEight();
    const tile = await screen.findByTestId('h8-leads-box');
    expect(tile.textContent).not.toMatch(/₹|\+91|\b\d{10}\b/);
  });

  it('Tap for the full picture opens the box under the tile, and its Answered / Not answered agree with the tile', async () => {
    const detail = {
      total: 3411,
      touched: 902,
      notTouched: 2509,
      needsUsNow: { count: 2509, oldestWaitingSince: '2026-12-18T04:30:00.000Z' },
      byAge: [
        { group: 'today', total: 170, touched: 0, notTouched: 170 },
        { group: 'yesterday', total: 0, touched: 0, notTouched: 0 },
        { group: 'days_2_7', total: 0, touched: 0, notTouched: 0 },
        { group: 'older', total: 3241, touched: 902, notTouched: 2339 },
      ],
      bySource: [
        { source: 'chat', count: 2485 },
        { source: 'missed_call', count: 890 },
        { source: 'answered_call', count: 36 },
      ],
      byType: { jobSeeker: 100, business: 20, notKnown: 3291 },
      byTrade: { trades: [], notKnown: 3411 },
    };
    renderEight({ leadsDetail: detail });
    const tile = await screen.findByTestId('h8-leads-box');
    await userEvent.click(within(tile).getByTestId('h8-leads-detail'));
    const open = await screen.findByTestId('h8-detail-leads');
    expect(within(open).getByRole('img', { name: 'Answered and not answered' })).toHaveAttribute('data-touched', '902');
    expect(within(open).getByRole('img', { name: 'Answered and not answered' })).toHaveAttribute('data-not-touched', '2509');
    expect(open).toHaveTextContent('Leads · 1–27 Dec');
    expect(within(open).getByTestId('ld-open-list')).toHaveAttribute('href', `/ceo/contacted?${FROM_TO}`);
  });
});

describe('Home: the Needs us now strip', () => {
  it('sits above Leads, says all days, and writes the sum with the real numbers', async () => {
    renderEight();
    const strip = await screen.findByTestId('h8-needs');
    expect(strip).toHaveTextContent('Needs us now · all days');
    expect(within(strip).getByTestId('h8-needs-total')).toHaveTextContent('2,509');
    expect(within(strip).getByTestId('h8-needs-sum')).toHaveTextContent('1,696 chats waiting + 1,011 missed calls not called back − 198 in both');
    expect(needs.chats + needs.missedCalls - needs.both).toBe(needs.total);
    const tile = screen.getByTestId('h8-leads-box');
    expect(strip.compareDocumentPosition(tile) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('every number opens its list, and the list ignores the days chosen (all days)', async () => {
    renderEight();
    const strip = await screen.findByTestId('h8-needs');
    const href = (id: string) => within(strip).getByTestId(id).getAttribute('href');
    expect(href('h8-needs-total')).toBe(`/ceo/contacted?${FROM_TO}&needs=all`);
    expect(href('h8-needs-chats')).toBe(`/ceo/contacted?${FROM_TO}&needs=chat`);
    expect(href('h8-needs-missed')).toBe(`/ceo/contacted?${FROM_TO}&needs=missed`);
    expect(href('h8-needs-both')).toBe(`/ceo/contacted?${FROM_TO}&needs=both`);
  });

  it('names the longest wait, carries its grey line, and says so plainly when nobody waits', async () => {
    renderEight();
    const strip = await screen.findByTestId('h8-needs');
    expect(strip).toHaveTextContent('The longest wait is 9 days');
    expect(strip.querySelector('[data-counts]')).toHaveTextContent(HOME_COUNTS.needsNow);
  });

  it('nobody waiting', async () => {
    renderEight({ needsUsNow: { total: 0, chats: 0, missedCalls: 0, both: 0, oldestSince: null } });
    const strip = await screen.findByTestId('h8-needs');
    expect(strip).toHaveTextContent('Nobody is waiting on us.');
    expect(within(strip).getByTestId('h8-needs-sum')).toHaveTextContent('0 chats waiting + 0 missed calls not called back − 0 in both');
  });
});

describe('Home: an older server', () => {
  it('without leadsBox and needsUsNow: the plain Leads tile shows, no strip, no new tile', async () => {
    renderEight({ leadsBox: undefined, needsUsNow: undefined });
    await waitFor(() => expect(screen.getByTestId('h8-leads')).toHaveTextContent('3411'));
    expect(screen.getByTestId('h8-leads')).toHaveTextContent('Leads');
    expect(screen.queryByTestId('h8-needs')).toBeNull();
    expect(screen.queryByTestId('h8-leads-check')).toBeNull();
  });
});
