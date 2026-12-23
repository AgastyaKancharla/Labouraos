import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../test/utils';
import { MissedCallsBoard, statusLine, whoLine, type MissedRowDetail } from './MissedCallsBoard';
import type { MissedSummary } from './MissedSummaryStrip';

const NOW = new Date('2026-12-22T10:00:00Z');
const path = { portal: 'team-lead' as const, path: '/team-lead/missed-calls', now: NOW };

const day = (over: Partial<MissedSummary['today']>): MissedSummary['today'] => ({
  day: '2026-12-22',
  people: 0,
  inOfficeHours: 0,
  outsideOfficeHours: 0,
  reachedByCall: 0,
  reachedByWhatsApp: 0,
  waitingForReply: 0,
  triedNoAnswer: 0,
  notTouchedYet: 0,
  inChatWaitingForUs: 0,
  messagedNoReplyOver24h: 0,
  oldestUntouchedHours: null,
  stages: { reached: 0, waiting: 0, noReply24h: 0, triedNoAnswer: 0, notTouched: 0 },
  ...over,
});
const summary: MissedSummary = {
  now: NOW.toISOString(),
  officeHours: 'Mon–Sat, 9 AM–7 PM',
  today: day({ people: 8, inOfficeHours: 5, outsideOfficeHours: 3, reachedByCall: 1, reachedByWhatsApp: 1, waitingForReply: 1, triedNoAnswer: 1, notTouchedYet: 4, inChatWaitingForUs: 1, oldestUntouchedHours: 15.5, stages: { reached: 2, waiting: 1, noReply24h: 0, triedNoAnswer: 1, notTouched: 4 } }),
  yesterday: day({ day: '2026-12-21', people: 4, inOfficeHours: 3, outsideOfficeHours: 1, reachedByCall: 2, messagedNoReplyOver24h: 1, notTouchedYet: 1, oldestUntouchedHours: 20, stages: { reached: 2, waiting: 0, noReply24h: 1, triedNoAnswer: 0, notTouched: 1 } }),
};

const detail: MissedRowDetail = {
  kind: 'job_seeker',
  registered: true,
  payment: 'paid_99',
  trade: 'Painter',
  area: 'JP Nagar',
  chat: { id: 'conv1', lastLine: { from: 'them', at: '2026-12-22T09:30:00Z', text: 'Sir when can I come for the interview' } },
  tries: 2,
};
const list = {
  now: NOW.toISOString(),
  rows: [
    {
      id: 't1',
      ids: ['t1', 't2'],
      count: 2,
      rangAt: ['2026-12-22T06:00:00Z', '2026-12-22T08:00:00Z'],
      firstCalledAt: '2026-12-22T06:00:00Z',
      lastCalledAt: '2026-12-22T08:00:00Z',
      maskedPhone: '98869 34821',
      caller: { type: 'job_seeker', id: 'js1', code: 'JS-1', name: 'Ravi Painter' },
      holder: { id: 's1', code: 'CA-1', name: 'Asha' },
      state: 'with_agent',
      detail,
    },
    {
      id: 't3',
      ids: ['t3'],
      count: 1,
      firstCalledAt: '2026-12-22T07:00:00Z',
      lastCalledAt: '2026-12-22T07:00:00Z',
      maskedPhone: '90000 11111',
      caller: null,
      holder: null,
      state: 'nobody',
      detail: { kind: null, registered: false, payment: null, trade: null, area: null, chat: null, tries: 0 },
    },
  ],
  counts: { nobody: 1, with_agent: 1, called_back: 0 },
  rings: { nobody: 1, with_agent: 2, called_back: 0 },
  agents: [],
};

describe('Missed calls board: summary strip and standard row', () => {
  it('the summary shows Today and Yesterday as two cards: the big number, the five stages and the "Needs us now" box', async () => {
    mockApi({ 'GET /telephony/missed-calls/summary': summary, 'GET /telephony/missed-calls': list, 'GET /messages/health': { sent: 0, failed: 0 } });
    signInAs('team_lead');
    renderScreen(<MissedCallsBoard now={NOW} />, path);
    const strip = await screen.findByTestId('missed-summary');
    const today = await within(strip).findByTestId('strip-card-today');
    const yesterday = within(strip).getByTestId('strip-card-yesterday');
    expect(within(today).getByText('Today')).toBeInTheDocument();
    expect(within(yesterday).getByText('Yesterday')).toBeInTheDocument();
    expect(within(today).getByTestId('strip-people')).toHaveTextContent('8');
    expect(within(yesterday).getByTestId('strip-people')).toHaveTextContent('4');
    expect(within(today).getByTestId('strip-office')).toHaveTextContent('5 in office hours (Mon–Sat, 9 AM–7 PM), 3 outside');
    expect(within(today).getByTestId('strip-stage-notTouched')).toHaveTextContent('4');
    expect(within(today).getByTestId('strip-untouched')).toHaveTextContent('Not touched yet4');
    expect(within(today).getByTestId('strip-inChat')).toHaveTextContent('1');
    expect(within(today).getByTestId('strip-oldest')).toHaveTextContent('15.5 h');
    expect(within(yesterday).getByTestId('strip-oldest')).toHaveTextContent('20 h');
    expect(strip.textContent).not.toMatch(/₹|\+91|\d{10}/);
  });

  it('the row says who it is, paid status in words, last chat line, tries and who has it; Call and WhatsApp are there; old columns stay', async () => {
    mockApi({ 'GET /telephony/missed-calls/summary': summary, 'GET /telephony/missed-calls': list, 'GET /messages/health': { sent: 0, failed: 0 } });
    signInAs('team_lead');
    renderScreen(<MissedCallsBoard now={NOW} />, path);
    const rows = await screen.findAllByTestId('missed-row');
    expect(rows).toHaveLength(2);
    const first = within(rows[0]!);
    expect(first.getByText('Ravi Painter · JS-1')).toBeInTheDocument();
    expect(first.getByTestId('row-who').textContent).toBe('Job seeker · Painter · JP Nagar');
    expect(first.getByTestId('row-status').textContent).toBe('Registered · ₹99 paid, ₹400 not paid yet');
    expect(first.getByText(/2 times/)).toBeInTheDocument();
    expect(first.getByTestId('row-chat').textContent).toContain('They');
    expect(first.getByTestId('row-chat').textContent).toContain('Sir when can I come for the interview');
    expect(first.getByTestId('row-tries').textContent).toContain('2 of 3');
    expect(first.getByTestId('row-tries').textContent).toContain('with Asha');
    expect(first.getByRole('button', { name: 'Call Ravi Painter' })).toBeInTheDocument();
    const chat = first.getByRole('link', { name: 'WhatsApp Ravi Painter' });
    expect(chat.getAttribute('href')).toContain('?c=conv1');
    expect(first.getByRole('button', { name: /Give to another/ })).toBeInTheDocument();
    for (const h of ['Last rang', 'Number', 'Who it is', 'Rang', 'Status', 'Same person']) expect(screen.getAllByText(h).length).toBeGreaterThan(0);
    // A new number with no chat: nothing invented, no WhatsApp button, 0 of 3 tries, nobody has it.
    const second = within(rows[1]!);
    expect(second.getByTestId('row-who').textContent).toBe('New number');
    expect(second.getByTestId('row-chat').textContent).toBe('No chat');
    expect(second.getByTestId('row-tries').textContent).toContain('0 of 3');
    expect(second.getByTestId('row-tries').textContent).toContain('nobody has it');
    expect(second.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
    // No rupee TOTALS: only the words "₹99" and "₹499" with paid / not paid.
    expect(rows[0]!.textContent).not.toMatch(/₹\s?\d{3,}\d/);
  });

  it('Call on a person on a record places the call the same way as on a profile', async () => {
    const api = mockApi({ 'GET /telephony/missed-calls/summary': summary, 'GET /telephony/missed-calls': list, 'GET /messages/health': { sent: 0, failed: 0 }, 'POST /calls': { callRecordId: 'c1' } });
    signInAs('team_lead');
    renderScreen(<MissedCallsBoard now={NOW} />, path);
    await userEvent.click(await screen.findByRole('button', { name: 'Call Ravi Painter' }));
    expect(await screen.findByText('Calling now')).toBeInTheDocument();
    expect(api.calls('POST /calls')[0]!.body).toMatchObject({ subjectType: 'job_seeker', subjectId: 'js1', purpose: 'general' });
  });

  it('the wording helpers: words only, never an amount', () => {
    expect(whoLine({ ...detail, kind: 'business', trade: 'Restaurant', area: null })).toBe('Business · Restaurant');
    expect(statusLine({ ...detail, payment: 'paid_499' })).toBe('Registered · fully paid');
    expect(statusLine({ ...detail, payment: 'not_paid', registered: false })).toBe('Not registered yet · not paid (₹99 now + ₹400 later)');
    expect(statusLine({ ...detail, kind: 'referral', payment: null })).toBe('Registered');
    expect(statusLine(null)).toBe('Not registered');
  });
});
