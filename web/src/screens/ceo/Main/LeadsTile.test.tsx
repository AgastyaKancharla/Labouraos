import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { periodFor } from '../../../lib/period';
import { HOME_COUNTS } from '../../../i18n/tileWords';
import { HomeEight } from './HomeEight';
import type { LeadsBox, NeedsUsNow, Section1 } from './scoreboardTypes';

/**
 * Section 1 of the CEO Home, locked by the owner on 27 Dec 2026: the "Needs us now" strip and seven tiles. The numbers are the
 * ones on his design (1 to 27 Dec). The words, rows and check lines are asserted word for word.
 */
const NOW = new Date('2026-12-27T13:00:00Z');
const box = (over: Partial<LeadsBox> = {}): LeadsBox => ({
  leads: 3423,
  answered: 902,
  notAnswered: 2521,
  whatsapp: { total: 2497, answered: 784, notAnswered: 1713 },
  calls: { total: 1327, answered: 313, missed: 1274, calledBack: 260, notCalledBack: 1014, pickedUp: 53 },
  both: 401,
  contactedBefore: 0,
  funnel: { leads: 3423, registered: 250, paid: 15, meeting: 0, selected: 0, joined: 0 },
  ...over,
});
const section1: Section1 = {
  jobSeekers: { registered: 250, paid: 12, paid99: 12, paid400: 0, paid499: 0, consentNotDone: 172, paymentNotPaid: 60, banned: 6 },
  businesses: { registered: 30, paid: 4, notPaid: 26, confirmed: 16, notConfirmed: 5, noVacancy: 9, workerJoined: 0, agreementSigned: 8, openVacancies: 22, peopleNeeded: 56 },
};
const needs: NeedsUsNow = { total: 2509, chats: 1696, missedCalls: 1011, both: 198, oldestSince: '2026-12-18T04:30:00.000Z' };
const board = (over: Record<string, unknown> = {}) => ({
  date: '2026-12-01',
  from: '2026-12-01',
  to: '2026-12-27',
  leads: 3423,
  newLeads: 3423,
  closed: 12,
  closedDefinition: 'job_seeker_paid_499',
  couldNotClose: 3411,
  couldNotCloseReasons: [],
  couldNotCloseNoReason: 3411,
  businessesOnboarded: 2,
  businessesStaffed: 0,
  revenueTodayPaise: 318400,
  leadsBox: box(),
  needsUsNow: needs,
  section1,
  ...over,
});
const q = <T,>(data: T) => ({ data, isPending: false, isError: false });
const verticals = q({ callCenter: { callsMade: 1279, madePickedUp: 647, connectPercent: 51, incomingPickedUp: 143, missedPeople: 1274, missedRings: 3241, missedWaiting: 1014, missedWaitingRings: 2000 }, staffStarted: { started: 7, expected: 8 } } as never);
const today = { hr: q({ attendance: { signedIn: 7, onLeave: 0, notIn: 1 } } as never) };
const money = q({ bankNotLinked: { count: 29, paise: 527100 } } as never);

function renderEight(over: Record<string, unknown> = {}, moneyData: unknown = money) {
  const api = mockApi({ 'GET /ceo/scoreboard': board(over) });
  signInAs('ceo');
  renderScreen(<HomeEight verticals={verticals as never} today={today as never} money={moneyData as never} period={periodFor('month', NOW)} />, { portal: 'ceo', path: '/ceo', now: NOW });
  return api;
}
const FROM_TO = 'from=2026-12-01&to=2026-12-27';
const tile = async (id: string) => {
  const t = await screen.findByTestId(`h8-${id}-box`);
  await screen.findByTestId('h8-needs');
  return t;
};
/** Every row and line of a tile, top to bottom, without the title button. */
const lines = (t: HTMLElement) => Array.from(t.children).flatMap((c) => (c.classList.contains('s1-split') ? Array.from(c.children) : [c])).map((c) => Array.from(c.children).filter((x) => x.tagName === 'SPAN' || x.tagName === 'STRONG').length === 2 ? `${c.children[0].textContent} | ${c.children[1].textContent}` : (c.textContent ?? ''));

describe('Home section 1: the seven tiles, word for word', () => {
  it('two rows of tiles in the locked order, and nothing of the old tiles', async () => {
    renderEight();
    await tile('leads');
    const ids = Array.from(screen.getByTestId('h8-grid').children).map((c) => c.getAttribute('data-testid'));
    expect(ids).toEqual(['h8-leads-box', 'h8-job-seekers-box', 'h8-businesses-box', 'h8-money-box', 'h8-chats-box', 'h8-calls-box', 'h8-staff-box', 'h8-inyora-box']);
    const text = screen.getByTestId('h8-grid').textContent ?? '';
    for (const gone of ['Job seekers who paid', 'Not paid yet', 'Businesses with a confirmed vacancy', 'Businesses that got a worker', 'Calls we made', 'Calls to us', 'Missed calls waiting', 'Registered 250', 'Meeting', 'Selected', 'Tap for the full picture', 'Called back (tried)']) {
      expect(text).not.toContain(gone);
    }
    // the grey "what this counts" sentences are in the box a tile opens, never on the tile
    expect(screen.getByTestId('h8-grid').querySelector('[data-counts]')).toBeNull();
  });

  it('Leads', async () => {
    renderEight();
    const t = await tile('leads');
    expect(lines(t)).toEqual([
      'Leads', '3,423',
      'WhatsApp | 2,497', 'Answered | 784', 'Not answered | 1,713',
      'Calls | 1,327', 'Answered | 313', 'Not answered | 1,014',
      'WhatsApp and call | 401',
      '2,497 + 1,327 − 401 = 3,423',
      'All leads, each person once | 3,423', 'Answered | 902', 'Not answered | 2,521',
      'Calls answered = we picked up or called back',
    ]);
    expect(2497 + 1327 - 401).toBe(3423);
    expect(313 + 1014).toBe(1327);
  });

  it('Job seekers: the lines add up to registered', async () => {
    renderEight();
    const t = await tile('job-seekers');
    expect(lines(t)).toEqual(['Job seekers', '250', 'registered', 'Paid | 12', 'Paid ₹99 (first part) | 12', 'Paid ₹400 (rest, after job) | 0', 'Paid full ₹499 at once | 0', 'Stuck at', 'Consent link not done | 172', 'Payment link not paid | 60', 'Banned | 6', '12 + 172 + 60 + 6 = 250']);
  });

  it('Businesses: the fee and the vacancy are two splits, each adding up to registered', async () => {
    renderEight();
    const t = await tile('businesses');
    expect(lines(t)).toEqual([
      'Businesses', '30', 'registered',
      'Fee (₹499 first hire)', 'Paid | 4', 'Not paid | 26', '4 + 26 = 30',
      'Vacancy', 'Confirmed | 16', 'Saved, owner not confirmed | 5', 'No vacancy yet | 9', '16 + 5 + 9 = 30',
      'Worker joined 0',
      'Agreement signed 8 of 30 · open vacancies 22 · people needed 56',
    ]);
  });

  it('Money: the same two figures as before, regrouped', async () => {
    renderEight();
    const t = await tile('money');
    expect(lines(t)).toEqual(['Money', 'Money received', '₹3,184', 'Bank money not linked yet', '₹5,271', '29 bank credits not tied to a person yet']);
  });

  it('Money: no bank figure from the server means no bank lines (nothing is invented)', async () => {
    renderEight({}, q({}));
    const t = await tile('money');
    expect(lines(t)).toEqual(['Money', 'Money received', '₹3,184']);
  });

  it('Chats', async () => {
    renderEight();
    const t = await tile('chats');
    expect(lines(t)).toEqual(['Chats · WhatsApp', '2,497', 'people who wrote to us', 'Answered | 784', 'Waiting for our reply | 1,713', '784 + 1,713 = 2,497', 'Tap to see who holds the waiting chats and for how long']);
  });

  it('Calls: the same numbers as the Leads tile, and what we rang', async () => {
    renderEight();
    const t = await tile('calls');
    expect(lines(t)).toEqual([
      'Calls', 'Incoming · they called us | 1,327', 'people · they rang 3,384 times', 'Answered | 313', '53 picked up + 260 called back', 'Waiting for our call back | 1,014',
      '313 + 1,014 = 1,327', 'Outgoing · we called them | 1,279', 'Picked up | 647', 'Not picked up | 632',
    ]);
    expect(53 + 260).toBe(313);
    expect(647 + 632).toBe(1279);
  });

  it('Staff', async () => {
    renderEight();
    const t = await tile('staff');
    expect(lines(t)).toEqual(['Staff', '7 of 8', 'started their day']);
  });

  it('every number opens the list behind it, for the same days', async () => {
    renderEight();
    await tile('leads');
    const href = (id: string) => screen.getByTestId(id).getAttribute('href');
    const list = (f: string) => `/ceo/contacted?${FROM_TO}${f}`;
    const expected: Record<string, string> = {
      'h8-leads-total': '', 'h8-leads-whatsapp': '&line=whatsapp', 'h8-leads-wa-answered': '&line=wa_answered', 'h8-leads-wa-waiting': '&line=wa_waiting',
      'h8-leads-calls': '&line=calls', 'h8-leads-calls-answered': '&line=calls_answered', 'h8-leads-calls-waiting': '&line=not_called_back', 'h8-leads-both': '&line=both',
      'h8-leads-all': '', 'h8-leads-answered': '&state=answered', 'h8-leads-not-answered': '&state=waiting',
      'h8-js-total': '&box=job_seekers', 'h8-js-paid': '&box=job_seekers&line=paid', 'h8-js-paid99': '&box=job_seekers&line=paid_99', 'h8-js-paid400': '&box=job_seekers&line=paid_400', 'h8-js-paid499': '&box=job_seekers&line=paid_499', 'h8-js-consent': '&box=job_seekers&line=consent', 'h8-js-payment': '&box=job_seekers&line=payment', 'h8-js-banned': '&box=job_seekers&line=banned',
      'h8-bz-total': '&box=businesses', 'h8-bz-paid': '&box=businesses&line=paid', 'h8-bz-joined': '&box=businesses&line=worker_joined', 'h8-bz-not-paid': '&box=businesses&line=not_paid', 'h8-bz-confirmed': '&box=businesses&line=confirmed',
      'h8-bz-not-confirmed': '&box=businesses&line=not_confirmed', 'h8-bz-no-vacancy': '&box=businesses&line=no_vacancy', 'h8-bz-signed': '&box=businesses&line=signed', 'h8-bz-open': '&box=open_vacancies', 'h8-bz-needed': '&box=open_vacancies',
      'h8-chats-total': '&line=whatsapp', 'h8-chats-answered': '&line=wa_answered', 'h8-chats-waiting': '&line=wa_waiting',
      'h8-calls-incoming': '&line=calls', 'h8-calls-rings': '&box=rings', 'h8-calls-answered': '&line=calls_answered', 'h8-calls-picked': '&line=picked_up', 'h8-calls-called-back': '&line=called_back', 'h8-calls-waiting': '&line=not_called_back',
      'h8-calls-made': '&box=calls_made', 'h8-calls-made-picked': '&box=calls_made&line=picked_up', 'h8-calls-made-not-picked': '&box=calls_made&line=not_picked_up',
    };
    for (const [id, filter] of Object.entries(expected)) expect({ id, href: href(id) }).toEqual({ id, href: list(filter) });
    expect(href('h8-money-received')).toBe('/ceo/reports');
    expect(href('h8-bank-not-linked')).toBe('/ceo/payments');
    expect(href('h8-staff')).toBe('/ceo/attendance/live');
    expect(href('h8-chats-holders')).toBe('/ceo/whatsapp?f=waiting');
    // no number on any tile is left as plain text: take the links out and no digit remains
    const grid = screen.getByTestId('h8-grid').cloneNode(true) as HTMLElement;
    // (the two headings of the Businesses tile are words, and "₹499" in one of them is a price, not a count)
    grid.querySelectorAll('a, .s1-sub--strong').forEach((a) => a.remove());
    expect(grid.textContent).not.toMatch(/\d/);
  });

  it('no phone number on the tiles', async () => {
    renderEight();
    await tile('leads');
    expect(screen.getByTestId('h8-grid').textContent).not.toMatch(/\+91|\b\d{10}\b/);
  });

  it('tapping a tile opens its box with the grey "what this counts" lines; tapping again shuts it', async () => {
    renderEight();
    const t = await tile('job-seekers');
    await userEvent.click(within(t).getByRole('button', { name: 'Job seekers' }));
    const open = screen.getByTestId('h8-tile-box');
    expect(Array.from(open.querySelectorAll('[data-counts]')).map((l) => l.textContent)).toEqual([HOME_COUNTS.s1JobSeekers]);
    await userEvent.click(within(t).getByText('registered'));
    expect(screen.queryByTestId('h8-tile-box')).toBeNull();
  });

  it('tapping Leads opens the full picture, and "contacted us before" only when it is not 0', async () => {
    const detail = {
      total: 3423, touched: 902, notTouched: 2521, needsUsNow: { count: 2521, oldestWaitingSince: '2026-12-18T04:30:00.000Z' },
      byAge: [{ group: 'today', total: 3423, touched: 902, notTouched: 2521 }],
      bySource: [{ source: 'chat', count: 3423 }], byType: { jobSeeker: 0, business: 0, notKnown: 3423 }, byTrade: { trades: [], notKnown: 3423 },
    };
    renderEight({ leadsDetail: detail, leadsBox: box({ contactedBefore: 29 }) });
    const t = await tile('leads');
    expect(screen.queryByTestId('h8-leads-before')).toBeNull();
    await userEvent.click(within(t).getByRole('button', { name: 'Leads' }));
    const open = await screen.findByTestId('h8-detail-leads');
    expect(within(open).getByRole('img', { name: 'Answered and not answered' })).toHaveAttribute('data-touched', '902');
    expect(within(open).getByTestId('ld-open-list')).toHaveAttribute('href', `/ceo/contacted?${FROM_TO}`);
    expect(screen.getByTestId('h8-leads-before')).toHaveTextContent('contacted us before 29');
  });
});

describe('Home: the Needs us now strip', () => {
  it('sits above the tiles, says all days, and writes the sum with the real numbers', async () => {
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
  it('without the new figures the tiles show a dash, never an invented number', async () => {
    renderEight({ leadsBox: undefined, needsUsNow: undefined, section1: undefined });
    await screen.findByText('₹3,184');
    expect(screen.getByTestId('h8-leads-total')).toHaveTextContent('—');
    expect(screen.getByTestId('h8-js-total')).toHaveTextContent('—');
    expect(screen.queryByTestId('h8-needs')).toBeNull();
    expect(screen.queryByTestId('h8-leads-check')).toBeNull();
  });
});
