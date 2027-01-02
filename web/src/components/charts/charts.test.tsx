import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { I18nProvider } from '../../i18n/I18nProvider';
import { DayBars, niceScale } from './DayBars';
import { StackedBars } from './StackedBars';
import { ScrollBars } from './ScrollBars';
import { ChartTip, useChartTip } from './ChartTip';
import { GraphPanel, GraphStrip, useGraphStripState } from './GraphStrip';
import { formatINRCompact } from '../../lib/format/money';

/** 14 IST days ending 23 Dec 2026: 10 Dec .. 23 Dec. */
const DAYS = Array.from({ length: 14 }, (_, i) => `2026-12-${String(10 + i).padStart(2, '0')}`);
const DAYS30 = Array.from({ length: 30 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 11, 23 - (29 - i)));
  return d.toISOString().slice(0, 10);
});

describe('niceScale', () => {
  it('uses whole numbers from 0 and at most 3 grid lines', () => {
    for (const max of [1, 2, 3, 4, 5, 7, 9, 14, 23, 99, 101, 4500, 289100]) {
      const { top, ticks } = niceScale(max);
      expect(ticks.length).toBeGreaterThanOrEqual(1);
      expect(ticks.length).toBeLessThanOrEqual(3);
      expect(ticks.every((t) => Number.isInteger(t) && t > 0)).toBe(true);
      expect(top).toBe(ticks[ticks.length - 1]);
      expect(top).toBeGreaterThanOrEqual(max);
    }
    expect(niceScale(0).ticks).toEqual([1]);
    expect(niceScale(2).ticks).toEqual([1, 2]);
    expect(niceScale(14)).toEqual({ top: 15, ticks: [5, 10, 15] });
  });
});

describe('DayBars', () => {
  const values = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 3, 2, 1, 12];

  function bars(container: HTMLElement) {
    return Array.from(container.querySelectorAll('g.cbar'));
  }

  it('draws 14 bars with the right accessible text, today last', () => {
    const { container } = render(
      <DayBars days={DAYS} series={[{ name: 'Registered', values, tone: 'light' }]} label="New job seekers per day" empty="Nobody registered." />,
    );
    const all = bars(container);
    expect(all).toHaveLength(14);
    expect(all[0]).toHaveAttribute('aria-label', '10 Dec: 0 registered');
    expect(all[13]).toHaveAttribute('aria-label', '23 Dec (today so far): 12 registered');
    // the browser's own slow grey tooltip is gone: the shared hover box (ChartTip) shows the details instead
    expect(all[13].querySelector('title')).toBeNull();
    expect(all.every((g) => g.getAttribute('tabindex') === '0')).toBe(true);
    const svg = screen.getByRole('img');
    expect(svg.getAttribute('aria-label')).toContain('New job seekers per day');
    expect(svg.getAttribute('aria-label')).toContain('12 Dec: 2 registered');
    // the hidden table carries the same numbers
    const table = screen.getByRole('table', { name: 'New job seekers per day' });
    expect(within(table).getAllByRole('row')).toHaveLength(15);
    expect(within(table).getByRole('rowheader', { name: '23 Dec (today so far)' })).toBeInTheDocument();
    expect(table.closest('.sr-only')).not.toBeNull();
  });

  it('labels every 2nd day at 14 days with "today" last, and prints values above the bars', () => {
    const { container } = render(<DayBars days={DAYS} series={[{ name: 'Registered', values, tone: 'light' }]} label="L" empty="E" />);
    const axis = Array.from(container.querySelectorAll('text.chart-axis')).map((t) => t.textContent);
    expect(axis).toContain('today');
    expect(axis).toContain('21 Dec');
    expect(axis).toContain('11 Dec');
    expect(axis).not.toContain('22 Dec');
    expect(axis).not.toContain('10 Dec');
    expect(container.querySelectorAll('text.chart-val').length).toBe(13); // the zero day prints nothing
  });

  it('labels every 5th day at 30 days and prints no values', () => {
    const v30 = DAYS30.map((_, i) => i % 7);
    const { container } = render(<DayBars days={DAYS30} series={[{ name: 'Registered', values: v30, tone: 'light' }]} label="L" empty="E" />);
    expect(bars(container)).toHaveLength(30);
    expect(container.querySelectorAll('text.chart-val')).toHaveLength(0);
    const axis = Array.from(container.querySelectorAll('g.cbar text.chart-axis')).map((t) => t.textContent);
    expect(axis).toHaveLength(6);
    expect(axis[axis.length - 1]).toBe('today');
  });

  it('shows the empty text and no bars when every value is 0', () => {
    const { container } = render(
      <DayBars days={DAYS} series={[{ name: 'Registered', values: DAYS.map(() => 0), tone: 'light' }]} label="L" empty="Nobody registered in the last 14 days." />,
    );
    expect(screen.getByText('Nobody registered in the last 14 days.')).toBeInTheDocument();
    expect(bars(container)).toHaveLength(0);
    expect(container.querySelector('svg')).toBeNull();
  });

  it('draws two series, the second narrower, and the legend names both', () => {
    const paid = values.map((v) => Math.floor(v / 3));
    const { container } = render(
      <DayBars
        days={DAYS}
        series={[
          { name: 'Registered', values, tone: 'light' },
          { name: 'Paid that day', values: paid, tone: 'royal' },
        ]}
        label="New job seekers per day"
        empty="E"
      />,
    );
    const legend = container.querySelector('.chart-legend');
    expect(legend?.textContent).toContain('Registered');
    expect(legend?.textContent).toContain('Paid that day');
    const first = bars(container)[13];
    const fills = first.querySelectorAll('rect.cbar-fill');
    expect(fills).toHaveLength(2);
    expect(Number(fills[1].getAttribute('width'))).toBeLessThan(Number(fills[0].getAttribute('width')));
    expect(first.getAttribute('aria-label')).toBe('23 Dec (today so far): 12 registered, 4 paid that day');
    expect(fills[0]).toHaveClass('tone-light');
    expect(fills[1]).toHaveClass('tone-royal');
  });

  it('shows the line of a bar when it is tapped or focused', async () => {
    const user = userEvent.setup();
    const { container } = render(<DayBars days={DAYS} series={[{ name: 'Registered', values, tone: 'light' }]} label="L" empty="E" />);
    expect(screen.getByText('Tap a bar to see its numbers.')).toBeInTheDocument();
    await user.click(bars(container)[3]);
    expect(container.querySelector('.chart-pick')?.textContent).toBe('13 Dec: 3 registered');
    act(() => (bars(container)[5] as unknown as HTMLElement).focus());
    expect(container.querySelector('.chart-pick')?.textContent).toBe('15 Dec: 5 registered');
  });

  it('prints money with the format function', () => {
    const { container } = render(
      <DayBars
        days={DAYS}
        height={90}
        format={formatINRCompact}
        series={[{ name: 'Received', values: DAYS.map((_, i) => (i === 13 ? 289100 : 0)), tone: 'orange' }]}
        label="Received per day"
        empty="E"
      />,
    );
    expect(bars(container)[13]).toHaveAttribute('aria-label', '23 Dec (today so far): ₹2,891 received');
  });
});

describe('StackedBars', () => {
  const parts = [
    { name: 'Not paid yet', tone: 'light' as const },
    { name: 'Paid, looking', tone: 'royal' as const },
    { name: 'Placed', tone: 'green' as const },
  ];

  it('sizes the bars in proportion to the biggest row and names every part', () => {
    const { container } = render(
      <StackedBars
        label="Job seekers by trade"
        empty="No job seekers yet."
        parts={parts}
        rows={[
          { name: 'Electrician', parts: [10, 6, 4] },
          { name: 'Plumber', parts: [5, 0, 0], right: '5 people' },
        ]}
      />,
    );
    const rows = container.querySelectorAll('.sbars-row');
    expect(rows).toHaveLength(2);
    const widths = (row: Element) => Array.from(row.querySelectorAll('.sbars-seg')).map((s) => (s as HTMLElement).style.width);
    expect(widths(rows[0])).toEqual(['50%', '30%', '20%']);
    expect(widths(rows[1])).toEqual(['25%']); // a part of 0 draws nothing
    expect(rows[0].querySelector('.sbars-right')?.textContent).toBe('20');
    expect(rows[1].querySelector('.sbars-right')?.textContent).toBe('5 people');
    const legend = container.querySelector('.chart-legend');
    expect(legend?.textContent).toContain('Not paid yet');
    expect(legend?.textContent).toContain('Placed');
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('Electrician: 20 in all (10 not paid yet, 6 paid, looking, 4 placed)');
    expect(screen.getByRole('table', { name: 'Job seekers by trade' }).closest('.sr-only')).not.toBeNull();
  });

  it('makes a row with onClick a button reachable by keyboard; other rows are not buttons', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <StackedBars
        label="By trade"
        empty="E"
        parts={parts}
        rows={[
          { name: 'Electrician', parts: [1, 1, 1], onClick },
          { name: 'Other trades', parts: [2, 0, 0] },
        ]}
      />,
    );
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveAccessibleName(/^Electrician/);
    await user.tab();
    expect(buttons[0]).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(1);
    await user.keyboard(' ');
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('shows the empty text when there is nothing', () => {
    const { container, rerender } = render(<StackedBars label="L" empty="No job seekers yet." parts={parts} rows={[]} />);
    expect(screen.getByText('No job seekers yet.')).toBeInTheDocument();
    expect(container.querySelector('.sbars-row')).toBeNull();
    rerender(<StackedBars label="L" empty="No job seekers yet." parts={parts} rows={[{ name: 'X', parts: [0, 0, 0] }]} />);
    expect(screen.getByText('No job seekers yet.')).toBeInTheDocument();
  });
});

describe('GraphStrip', () => {
  type Props = Partial<Parameters<typeof GraphStrip>[0]>;

  function Harness(props: Props) {
    const state = useGraphStripState('job-seekers');
    return (
      <I18nProvider>
        <GraphStrip
          storageKey="job-seekers"
          summary={<>Last {state.days} days: <b>42</b> registered</>}
          days={state.days}
          onDays={state.setDays}
          open={state.open}
          onOpen={state.setOpen}
          loading={false}
          error={null}
          onRetry={() => undefined}
          {...props}
        >
          <GraphPanel title="One" aside="right now"><p>chart one</p></GraphPanel>
          <GraphPanel title="Two"><p>chart two</p></GraphPanel>
          <GraphPanel title="Three"><p>chart three</p></GraphPanel>
        </GraphStrip>
      </I18nProvider>
    );
  }

  it('shows the summary, the panels and a "1 of 3" dots line', () => {
    render(<Harness note="All job seekers you can see." asOf="2026-12-23T14:12:00.000Z" />);
    expect(screen.getByText(/Last 14 days/)).toBeInTheDocument();
    expect(screen.getByText('chart one')).toBeInTheDocument();
    expect(screen.getByText('right now')).toBeInTheDocument();
    expect(screen.getByText('1 of 3')).toBeInTheDocument();
    expect(screen.getByText('All job seekers you can see.')).toBeInTheDocument();
    expect(screen.getByText('As of 7:42 PM.')).toBeInTheDocument();
  });

  it('calls onDays from the 14 | 30 toggle', async () => {
    const user = userEvent.setup();
    const onDays = vi.fn();
    render(<Harness days={14} onDays={onDays} />);
    expect(screen.getByRole('button', { name: '14 days' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: '30 days' }));
    expect(onDays).toHaveBeenCalledWith(30);
  });

  it('remembers Hide after a reload (localStorage) and the days choice', async () => {
    const user = userEvent.setup();
    const first = render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Hide graphs' }));
    expect(screen.queryByText('chart one')).toBeNull();
    // the summary stays while hidden
    expect(screen.getByText(/Last 14 days/)).toBeInTheDocument();
    expect(localStorage.getItem('lb.graphs.job-seekers.open')).toBe('false');
    first.unmount();
    render(<Harness />);
    expect(screen.queryByText('chart one')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show graphs' }));
    expect(screen.getByText('chart one')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '30 days' }));
    expect(localStorage.getItem('lb.graphs.days')).toBe('30');
    expect(screen.getByText(/Last 30 days/)).toBeInTheDocument();
  });

  it('keeps working when localStorage throws', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { result } = renderHook(() => useGraphStripState('businesses'));
    expect(result.current).toMatchObject({ days: 14, open: true });
    act(() => result.current.setOpen(false));
    expect(result.current.open).toBe(false);
    get.mockRestore();
    set.mockRestore();
  });

  it('defaults to open, 14 days', () => {
    const { result } = renderHook(() => useGraphStripState('businesses'));
    expect(result.current).toMatchObject({ days: 14, open: true });
  });

  it('shows the error line and Retry calls onRetry; the panels are not drawn', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<Harness error={new Error('500')} onRetry={onRetry} />);
    expect(screen.getByText('The graphs could not load.')).toBeInTheDocument();
    expect(screen.queryByText('chart one')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows a loading placeholder instead of the panels', () => {
    render(<Harness loading />);
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByText('chart one')).toBeNull();
  });

  it('a dot scrolls to its chart on a phone', () => {
    render(<Harness />);
    const dot = screen.getByRole('button', { name: 'Show chart 2 of 3' });
    fireEvent.click(dot);
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    expect(dot).toHaveAttribute('aria-current', 'true');
  });

  it('a controlled hide/show works with plain state too', async () => {
    const user = userEvent.setup();
    function Plain() {
      const [open, setOpen] = useState(true);
      return (
        <I18nProvider>
          <GraphStrip storageKey="x" summary="s" days={14} onDays={() => undefined} open={open} onOpen={setOpen} loading={false} error={null} onRetry={() => undefined}>
            <GraphPanel title="Only"><p>only chart</p></GraphPanel>
          </GraphStrip>
        </I18nProvider>
      );
    }
    render(<Plain />);
    expect(screen.queryByText(/of 1/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Hide graphs' }));
    expect(screen.queryByText('only chart')).toBeNull();
  });
});

describe('ChartTip (the one hover and tap box)', () => {
  const values = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 3, 2, 1, 12];
  const series = [
    { name: 'Registered', values, tone: 'light' as const, meaning: 'Job seekers whose record was saved that day.' },
    { name: 'Paid that day', values: values.map((v) => Math.floor(v / 3)), tone: 'royal' as const, meaning: 'People whose first payment was received that day.' },
  ];
  const bar = (container: HTMLElement, i: number) => container.querySelectorAll('g.cbar')[i] as HTMLElement;

  it('shows nothing until a bar is hovered, then the exact day, each number and what it counts; hides on leaving', async () => {
    const user = userEvent.setup();
    const { container } = render(<DayBars days={DAYS} series={series} label="New job seekers per day" empty="E" />);
    expect(screen.queryByRole('tooltip')).toBeNull();
    await user.hover(bar(container, 13));
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('23 Dec (today so far)');
    expect(within(tip).getByText('Registered')).toBeInTheDocument();
    expect(within(tip).getByText('12')).toBeInTheDocument();
    expect(within(tip).getByText('Job seekers whose record was saved that day.')).toBeInTheDocument();
    expect(within(tip).getByText('Paid that day')).toBeInTheDocument();
    expect(within(tip).getByText('People whose first payment was received that day.')).toBeInTheDocument();
    await user.unhover(bar(container, 13));
    expect(screen.queryByRole('tooltip')).toBeNull();
    await user.hover(bar(container, 3));
    expect(screen.getByRole('tooltip')).toHaveTextContent('13 Dec');
    expect(screen.getByRole('tooltip')).not.toHaveTextContent('today so far');
  });

  it('a tap shows it and keeps it; a tap on the same bar, a tap elsewhere or Escape closes it', async () => {
    const { container } = render(
      <div>
        <button type="button">elsewhere</button>
        <DayBars days={DAYS} series={series} label="L" empty="E" />
      </div>,
    );
    fireEvent.click(bar(container, 5)); // a tap: a click with no mouse pointer before it
    expect(screen.getByRole('tooltip')).toHaveTextContent('15 Dec');
    // moving the "mouse" off does not close a tapped box
    fireEvent.mouseLeave(bar(container, 5));
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    fireEvent.click(bar(container, 5));
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.click(bar(container, 6));
    expect(screen.getByRole('tooltip')).toHaveTextContent('16 Dec');
    fireEvent.pointerDown(screen.getByRole('button', { name: 'elsewhere' }));
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.click(bar(container, 7));
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('a tap on another bar moves the box to it', () => {
    const { container } = render(<DayBars days={DAYS} series={series} label="L" empty="E" />);
    fireEvent.click(bar(container, 2));
    fireEvent.click(bar(container, 9));
    expect(screen.getAllByRole('tooltip')).toHaveLength(1);
    expect(screen.getByRole('tooltip')).toHaveTextContent('19 Dec');
  });

  it('keyboard focus shows it and leaving the bar hides it', () => {
    const { container } = render(<DayBars days={DAYS} series={series} label="L" empty="E" />);
    act(() => bar(container, 4).focus());
    expect(screen.getByRole('tooltip')).toHaveTextContent('14 Dec');
    act(() => bar(container, 4).blur());
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('scrolling the page closes it', async () => {
    const user = userEvent.setup();
    const { container } = render(<DayBars days={DAYS} series={series} label="L" empty="E" />);
    await user.hover(bar(container, 2));
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    fireEvent.scroll(window);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('works for any element through the hook: label, lines, a note and a hint', async () => {
    function Probe() {
      const tip = useChartTip();
      return (
        <div>
          <span {...tip.bind('a', { label: 'Plumber', lines: [{ name: 'People', value: '7', meaning: 'Job seekers who have this trade.' }], note: 'A person with two trades is counted in each.', hint: 'Tap to open the list' })}>bar</span>
          <ChartTip tip={tip.shown} />
        </div>
      );
    }
    const user = userEvent.setup();
    render(<Probe />);
    await user.hover(screen.getByText('bar'));
    const box = screen.getByRole('tooltip');
    expect(box).toHaveTextContent('Plumber');
    expect(box).toHaveTextContent('Job seekers who have this trade.');
    expect(box).toHaveTextContent('A person with two trades is counted in each.');
    expect(box).toHaveTextContent('Tap to open the list');
  });

  it('a stacked row shows its exact name, the total, every part and what they count', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <StackedBars
        label="Job seekers by trade"
        empty="E"
        totalName="People"
        totalMeaning="Job seekers who have this trade."
        parts={[
          { name: 'Not paid yet', tone: 'light', meaning: 'The first payment has not been received.' },
          { name: 'Paid, looking', tone: 'royal', meaning: 'Paid, and still looking for a job.' },
        ]}
        rows={[
          { name: 'Electrician with a very long name that is cut short on the screen', parts: [10, 6], lines: [{ name: 'Vacancies', value: '3' }] },
          { name: 'Plumber', parts: [2, 0] },
        ]}
      />,
    );
    await user.hover(container.querySelectorAll('.sbars-row')[0]);
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('Electrician with a very long name that is cut short on the screen');
    expect(within(tip).getByText('People')).toBeInTheDocument();
    expect(within(tip).getByText('16')).toBeInTheDocument();
    expect(within(tip).getByText('Job seekers who have this trade.')).toBeInTheDocument();
    expect(within(tip).getByText('Not paid yet')).toBeInTheDocument();
    expect(within(tip).getByText('10')).toBeInTheDocument();
    expect(within(tip).getByText('The first payment has not been received.')).toBeInTheDocument();
    expect(within(tip).getByText('Vacancies')).toBeInTheDocument();
    await user.hover(container.querySelectorAll('.sbars-row')[1]);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Plumber');
    expect(screen.getByRole('tooltip')).not.toHaveTextContent('Paid, looking'); // a part of 0 is left out
  });

  it('a row that is a button shows the box on hover and says it opens the list; a tap runs the button and does not pin the box', async () => {
    const onClick = vi.fn();
    const { container } = render(
      <StackedBars label="By trade" empty="E" parts={[{ name: 'People', tone: 'royal' }]} rows={[{ name: 'Cook', parts: [4], onClick }]} />,
    );
    const row = container.querySelector('.sbars-row') as HTMLElement;
    fireEvent.mouseEnter(row);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Tap to open the list');
    fireEvent.mouseLeave(row);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.click(row);
    expect(onClick).toHaveBeenCalledTimes(1);
    fireEvent.mouseLeave(row);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});

describe('ScrollBars (every row by name, a box that scrolls)', () => {
  const parts = [
    { name: 'Not paid yet', tone: 'light' as const },
    { name: 'Paid, looking', tone: 'royal' as const },
  ];
  const trades = Array.from({ length: 120 }, (_, i) => ({ name: `Trade ${String(i + 1).padStart(3, '0')}`, parts: [120 - i, 0] }));

  it('lists every one of 120 trades by name with its count, in the order given, and no "Other" row', () => {
    const { container } = render(<ScrollBars label="Job seekers by trade" empty="E" parts={parts} rows={trades} noun="trades" />);
    const rows = container.querySelectorAll('.sbars-row');
    expect(rows).toHaveLength(120);
    expect(rows[0].querySelector('.sbars-name')?.textContent).toBe('Trade 001');
    expect(rows[0].querySelector('.sbars-right')?.textContent).toBe('120');
    expect(rows[119].querySelector('.sbars-name')?.textContent).toBe('Trade 120');
    expect(rows[119].querySelector('.sbars-right')?.textContent).toBe('1');
    expect(screen.queryByText(/other trades/i)).toBeNull();
    // the screen-reader table has all of them too
    expect(within(screen.getByRole('table', { name: 'Job seekers by trade' })).getAllByRole('row')).toHaveLength(121);
  });

  it('puts the rows in one fixed-height box that scrolls, keyboard reachable, and says how many there are', () => {
    const { container } = render(<ScrollBars label="Job seekers by trade" empty="E" parts={parts} rows={trades} noun="trades" maxHeight={240} />);
    const box = container.querySelector('.sbars-scroll') as HTMLElement;
    expect(box).not.toBeNull();
    expect(box.style.getPropertyValue('--sbars-max')).toBe('240px');
    expect(box).toHaveAttribute('tabindex', '0');
    expect(box.querySelectorAll('.sbars-row')).toHaveLength(120);
    expect(screen.getByText('120 trades, biggest first. Scroll to see the rest.')).toBeInTheDocument();
    // the legend stays outside the scrolling box
    expect(box.querySelector('.chart-legend')).toBeNull();
    expect(container.querySelector('.chart-legend')).not.toBeNull();
  });

  it('has a default height when none is given, and a short list needs no scroll note', () => {
    const { container } = render(<ScrollBars label="L" empty="E" parts={parts} rows={trades.slice(0, 4)} noun="trades" />);
    expect((container.querySelector('.sbars-scroll') as HTMLElement).style.getPropertyValue('--sbars-max')).toBe('220px');
    expect(screen.queryByText(/Scroll to see the rest/)).toBeNull();
  });

  it('hovering a row far down the list still shows its exact name and number', async () => {
    const user = userEvent.setup();
    const { container } = render(<ScrollBars label="L" empty="E" parts={parts} rows={trades} noun="trades" totalName="People" totalMeaning="Job seekers who have this trade." />);
    await user.hover(container.querySelectorAll('.sbars-row')[99]);
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('Trade 100');
    expect(within(tip).getAllByText('21')).toHaveLength(2); // the total, and the one stage that has people
    expect(tip).toHaveTextContent('Job seekers who have this trade.');
  });

  it('scrolling the box closes the hover box', async () => {
    const user = userEvent.setup();
    const { container } = render(<ScrollBars label="L" empty="E" parts={parts} rows={trades} noun="trades" />);
    await user.hover(container.querySelectorAll('.sbars-row')[2]);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    fireEvent.scroll(container.querySelector('.sbars-scroll') as HTMLElement);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
