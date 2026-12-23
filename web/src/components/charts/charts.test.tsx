import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { I18nProvider } from '../../i18n/I18nProvider';
import { DayBars, niceScale } from './DayBars';
import { StackedBars } from './StackedBars';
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
    expect(all[13].querySelector('title')?.textContent).toBe('23 Dec (today so far): 12 registered');
    expect(all.every((g) => g.getAttribute('tabindex') === '0')).toBe(true);
    const svg = screen.getByRole('img');
    expect(svg.getAttribute('aria-label')).toContain('New job seekers per day');
    expect(svg.getAttribute('aria-label')).toContain('12 Dec: 2 registered');
    // the hidden table carries the same numbers
    const table = screen.getByRole('table', { name: 'New job seekers per day' });
    expect(within(table).getAllByRole('row')).toHaveLength(15);
    expect(within(table).getByRole('rowheader', { name: '23 Dec (today so far)' })).toBeInTheDocument();
    expect(table).toHaveClass('sr-only');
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
    expect(screen.getByRole('table', { name: 'Job seekers by trade' })).toHaveClass('sr-only');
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
