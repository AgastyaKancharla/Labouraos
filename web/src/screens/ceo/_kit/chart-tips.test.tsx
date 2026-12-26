import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Bars, HBar, weekBarItem } from './kit';
import { ProgressBar } from '../C-Quality';

/**
 * The small charts of the CEO console (Bars, HBar, the progress bars): each one shows the shared hover and tap box with
 * the exact label, the number and what it counts (owner, 27 Dec 2026). Weeks run Monday to Sunday and are labelled with
 * their real dates; the week that is not over is marked "running".
 */
describe('weekBarItem', () => {
  it('labels a finished week with its real Monday-to-Sunday dates', () => {
    expect(weekBarItem({ week: '2026-12-14', weekEnd: '2026-12-20', running: false }, 5)).toEqual({ label: '14–20 Dec', value: 5, sub: undefined, tipLabel: '14–20 Dec' });
  });

  it('marks the week that is not over as running', () => {
    expect(weekBarItem({ week: '2026-12-21', weekEnd: '2026-12-27', running: true }, 9)).toEqual({
      label: '21–27 Dec',
      value: 9,
      sub: 'running',
      tipLabel: '21–27 Dec (this week, still running)',
    });
  });

  it('an answer from an older server (only the first day) is still a seven-day week', () => {
    expect(weekBarItem({ week: '2026-12-14' }, 1).label).toBe('14–20 Dec');
  });

  it('a week that crosses a month shows both months', () => {
    expect(weekBarItem({ week: '2026-11-30', weekEnd: '2026-12-06' }, 1).label.replace(/\u00a0/g, ' ')).toBe('30 Nov – 6 Dec');
  });
});

describe('Bars', () => {
  const items = [
    weekBarItem({ week: '2026-12-14', weekEnd: '2026-12-20', running: false }, 120000),
    weekBarItem({ week: '2026-12-21', weekEnd: '2026-12-27', running: true }, 90000),
  ];

  it('draws the date of every week, a "running" line under the current one only, and keeps the bars level', () => {
    const { container } = render(<Bars weekly items={items} format={(n) => `₹${n}`} name="Net revenue" meaning="Money received." />);
    expect(screen.getByText('14–20 Dec')).toBeInTheDocument();
    expect(screen.getByText('21–27 Dec')).toBeInTheDocument();
    const subs = Array.from(container.querySelectorAll('.blabel-sub')).map((n) => n.textContent?.replace(/\u00a0/g, ''));
    expect(subs).toEqual(['', 'running']); // every column has the line, so the bars stay level
    expect(container.querySelector('.bars')).toHaveClass('weekly');
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('21–27 Dec (this week, still running): ₹90000');
  });

  it('hover shows the exact week, the number and what it counts; a tap pins it', async () => {
    const user = userEvent.setup();
    const { container } = render(<Bars weekly items={items} format={(n) => `₹${n}`} name="Net revenue" meaning="Money received, Monday to Sunday." />);
    const cols = container.querySelectorAll('.bar-col');
    await user.hover(cols[1]);
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('21–27 Dec (this week, still running)');
    expect(tip).toHaveTextContent('Net revenue');
    expect(tip).toHaveTextContent('₹90000');
    expect(tip).toHaveTextContent('Money received, Monday to Sunday.');
    await user.unhover(cols[1]);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.click(cols[0]);
    expect(screen.getByRole('tooltip')).toHaveTextContent('14–20 Dec');
    expect(screen.getByRole('tooltip')).not.toHaveTextContent('still running');
  });

  it('a plain list of months still works and shows its label and number', async () => {
    const user = userEvent.setup();
    const { container } = render(<Bars items={[{ label: 'Nov', tipLabel: 'November 2026', value: 4 }]} format={String} name="Joiners" meaning="Staff who joined in this month." />);
    expect(screen.getByText('Nov')).toBeInTheDocument();
    expect(container.querySelector('.blabel-sub')).toBeNull();
    await user.hover(container.querySelector('.bar-col') as HTMLElement);
    expect(screen.getByRole('tooltip')).toHaveTextContent('November 2026');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Joiners');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Staff who joined in this month.');
  });
});

describe('HBar', () => {
  it('hover shows the exact name, the number and what it counts', async () => {
    const user = userEvent.setup();
    const { container } = render(<HBar label="Koramangala" value={4} max={10} right={4} name="Open vacancies" meaning="One vacancy is one job at one business." />);
    await user.hover(container.querySelector('.hbar-row') as HTMLElement);
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('Koramangala');
    expect(tip).toHaveTextContent('Open vacancies');
    expect(tip).toHaveTextContent('4');
    expect(tip).toHaveTextContent('One vacancy is one job at one business.');
  });

  it('reads the number as the row prints it, or as `tipValue` when the row prints more', async () => {
    const user = userEvent.setup();
    const { container } = render(<HBar label="Cook" value={12} max={12} right="12 days" name="Days to fill" />);
    await user.hover(container.querySelector('.hbar-row') as HTMLElement);
    expect(screen.getByRole('tooltip')).toHaveTextContent('12 days');
    const second = render(<HBar label="Asha" value={3} max={3} right="3 joined" tipValue="3" name="Joined" />);
    await user.unhover(container.querySelector('.hbar-row') as HTMLElement);
    await user.hover(second.container.querySelector('.hbar-row') as HTMLElement);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Joined');
    expect(screen.getByRole('tooltip')).not.toHaveTextContent('joined 3');
  });
});

describe('ProgressBar (Quality)', () => {
  it('hover shows who, how many calls are scored of how many, and what that counts', async () => {
    const user = userEvent.setup();
    render(<ProgressBar done={3} target={5} name="Deepa Nair" label="Deepa Nair: 3 of 5 scored" />);
    await user.hover(screen.getByRole('progressbar'));
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('Deepa Nair');
    expect(tip).toHaveTextContent('3 of 5');
    expect(tip).toHaveTextContent('Calls picked for scoring this week that someone has listened to and scored.');
  });
});
