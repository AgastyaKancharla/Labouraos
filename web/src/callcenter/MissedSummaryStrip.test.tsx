import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../test/utils';
import { MissedSummaryStrip, STAGES, waitText, type MissedDayStrip, type MissedSummary } from './MissedSummaryStrip';

const NOW = new Date('2026-12-23T10:00:00Z');
const path = { portal: 'ceo' as const, path: '/ceo/call-center', now: NOW };

const day = (over: Partial<MissedDayStrip>): MissedDayStrip => ({
  day: '2026-12-23',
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

// The owner's photo of 23 Dec: today 168 people. The old rows overlapped (57+25+13+0+8+90 = 193); the stages add up to 168.
const today = day({
  people: 168,
  inOfficeHours: 137,
  outsideOfficeHours: 31,
  reachedByCall: 57,
  reachedByWhatsApp: 25,
  waitingForReply: 13,
  triedNoAnswer: 8,
  notTouchedYet: 90,
  inChatWaitingForUs: 33,
  oldestUntouchedHours: 20,
  stages: { reached: 60, waiting: 8, noReply24h: 0, triedNoAnswer: 10, notTouched: 90 },
});
const yesterday = day({
  day: '2026-12-22',
  people: 258,
  inOfficeHours: 203,
  outsideOfficeHours: 55,
  notTouchedYet: 184,
  inChatWaitingForUs: 34,
  oldestUntouchedHours: 43.7,
  stages: { reached: 50, waiting: 2, noReply24h: 2, triedNoAnswer: 20, notTouched: 184 },
});
const summary = (t: MissedDayStrip, y: MissedDayStrip): MissedSummary => ({ now: NOW.toISOString(), officeHours: 'Mon–Sat, 9 AM–7 PM', today: t, yesterday: y });

async function show(s: MissedSummary) {
  mockApi({ 'GET /telephony/missed-calls/summary': s });
  signInAs('ceo');
  renderScreen(<MissedSummaryStrip />, path);
  return screen.findByTestId('strip-card-today');
}

describe('Missed calls summary cards', () => {
  it('the stages in each card add up to the big number', async () => {
    const card = await show(summary(today, yesterday));
    expect(within(card).getByTestId('strip-people')).toHaveTextContent('168');
    const counts = STAGES.map((s) => Number(within(card).queryByTestId(`strip-stage-${s.key}`)?.querySelector('.mcb-legend-count')?.textContent ?? 0));
    expect(counts.reduce((a, b) => a + b, 0)).toBe(168);
    const y = screen.getByTestId('strip-card-yesterday');
    const ycounts = STAGES.map((s) => Number(within(y).queryByTestId(`strip-stage-${s.key}`)?.querySelector('.mcb-legend-count')?.textContent ?? 0));
    expect(ycounts.reduce((a, b) => a + b, 0)).toBe(258);
    expect(within(y).getByTestId('strip-people')).toHaveTextContent('258');
  });

  it('bar widths match the counts, in the five colours, and the bar has a text alternative', async () => {
    const card = await show(summary(today, yesterday));
    const bar = within(card).getByTestId('strip-bar');
    for (const s of STAGES) {
      const seg = within(bar).queryByTestId(`strip-seg-${s.key}`);
      const n = today.stages[s.key];
      if (n === 0) {
        expect(seg).toBeNull(); // no width, no element
        continue;
      }
      expect(seg).not.toBeNull();
      expect(parseFloat((seg as HTMLElement).style.width)).toBeCloseTo((n / 168) * 100, 5);
      expect((seg as HTMLElement).style.background).not.toBe('');
    }
    const widths = Array.from(bar.querySelectorAll<HTMLElement>('[data-testid^="strip-seg-"]')).map((e) => parseFloat(e.style.width));
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 5);
    // order and colours: reached green, waiting blue, no reply amber, tried orange, not touched red
    expect(STAGES.map((s) => s.color)).toEqual(['#15803d', '#1d4ed8', '#b45309', '#c2410c', '#b91c1c']);
    expect(bar).toHaveAttribute('role', 'img');
    const alt = bar.getAttribute('aria-label') ?? '';
    expect(alt).toContain('168 people');
    expect(alt).toContain('Reached 60');
    expect(alt).toContain('Waiting for reply 8');
    expect(alt).toContain('No reply after 24 hours 0');
    expect(alt).toContain('Not touched yet 90');
  });

  it('the one-line explanation of each stage is in the page, no hover needed; zero stages are hidden in the legend only', async () => {
    const card = await show(summary(today, yesterday));
    const legend = within(card).getByTestId('strip-legend');
    expect(legend).toHaveTextContent('Reached');
    expect(legend).toHaveTextContent('We spoke to them or they replied to our message');
    expect(legend).toHaveTextContent('We wrote in the last 24 hours');
    expect(legend).toHaveTextContent('We rang and nobody picked up');
    expect(legend).toHaveTextContent('No call and no message from us');
    // sub-line: how the reached people were reached
    expect(within(card).getByTestId('strip-reached-split')).toHaveTextContent('57 by call, 25 by WhatsApp (some people both)');
    // today has no "no reply after 24 hours": its line is gone from the legend, but the bar total still adds up
    expect(within(card).queryByTestId('strip-stage-noReply24h')).toBeNull();
    expect(legend).not.toHaveTextContent('No reply after 24 hours');
    // Nothing relies on the title attribute (a phone has no hover).
    expect(card.querySelectorAll('[title]')).toHaveLength(0);
    expect(within(card).getByTestId('strip-office')).toHaveTextContent('137 in office hours (Mon–Sat, 9 AM–7 PM), 31 outside');
    expect(within(card).getByText('people rang and were missed', { exact: false })).toBeInTheDocument();
  });

  it('"Needs us now" shows not touched yet, in chat waiting for us (and says they are counted above) and the oldest wait', async () => {
    const card = await show(summary(today, yesterday));
    const needs = within(card).getByTestId('strip-needs');
    expect(within(needs).getByText('Needs us now')).toBeInTheDocument();
    expect(within(needs).getByTestId('strip-untouched')).toHaveTextContent('Not touched yet90');
    expect(within(needs).getByTestId('strip-inChat')).toHaveTextContent('In chat, waiting for us');
    expect(within(needs).getByTestId('strip-inChat')).toHaveTextContent('33');
    expect(within(needs).getByTestId('strip-inChat')).toHaveTextContent('also counted above');
    expect(within(needs).getByTestId('strip-oldest')).toHaveTextContent('20 h');
    const y = within(screen.getByTestId('strip-card-yesterday')).getByTestId('strip-oldest');
    expect(y).toHaveTextContent('1 day 19 h');
  });

  it('nobody missed: "No missed calls that day", no bar and no needs box', async () => {
    const card = await show(summary(day({}), yesterday));
    expect(within(card).getByTestId('strip-empty')).toHaveTextContent('No missed calls that day');
    expect(within(card).queryByTestId('strip-bar')).toBeNull();
    expect(within(card).queryByTestId('strip-needs')).toBeNull();
    expect(within(screen.getByTestId('strip-card-yesterday')).queryByTestId('strip-empty')).toBeNull();
  });

  it('one person reads "1 person rang and was missed"; every stage with a count of one is shown', async () => {
    const one = day({ people: 1, inOfficeHours: 1, notTouchedYet: 1, oldestUntouchedHours: 2.5, stages: { reached: 0, waiting: 0, noReply24h: 0, triedNoAnswer: 0, notTouched: 1 } });
    const card = await show(summary(one, day({})));
    expect(card).toHaveTextContent('1 person rang and was missed');
    expect(parseFloat(within(card).getByTestId('strip-seg-notTouched').style.width)).toBe(100);
    expect(within(card).getByTestId('strip-oldest')).toHaveTextContent('2.5 h');
  });

  it('phone first: the cards sit in one stacked column (class mcb-days: one column, two only past 900px in missed.css)', async () => {
    const card = await show(summary(today, yesterday));
    expect(card.parentElement).toHaveClass('mcb-days');
    expect(card.parentElement?.children).toHaveLength(2);
  });

  it('shows no phone number or money', async () => {
    await show(summary(today, yesterday));
    expect(screen.getByTestId('missed-summary').textContent).not.toMatch(/₹|\+91|\d{10}/);
  });
});

describe('waitText', () => {
  it('under a day in hours, over a day in days and hours', () => {
    expect(waitText(null)).toBe('—');
    expect(waitText(20)).toBe('20 h');
    expect(waitText(15.5)).toBe('15.5 h');
    expect(waitText(24)).toBe('1 day');
    expect(waitText(43.7)).toBe('1 day 19 h');
    expect(waitText(50)).toBe('2 days 2 h');
  });
});
