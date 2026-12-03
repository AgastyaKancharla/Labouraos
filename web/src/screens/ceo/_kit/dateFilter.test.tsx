import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderScreen } from '../../../test/utils';
import { periodFor } from '../../../lib/period';
import { DateFilter, type ListPeriod } from './kit';

const BEFORE_MIDNIGHT = new Date('2026-12-03T18:25:00Z'); // 23:55 IST, 3 Dec
const AFTER_MIDNIGHT = new Date('2026-12-03T18:40:00Z'); // 00:10 IST, 4 Dec (UTC still 3 Dec)

function Harness({ start }: { start: ListPeriod }) {
  const [period, setPeriod] = useState<ListPeriod>(start);
  return (
    <>
      <DateFilter value={period} onChange={setPeriod} />
      <output data-testid="range">{period ? `${period.from}..${period.to}` : 'any'}</output>
    </>
  );
}

describe('CEO list date filter just after midnight IST', () => {
  afterEach(() => vi.useRealTimers());

  it('"This week" picked after midnight uses the IST day of the click, not of page load', async () => {
    let now = BEFORE_MIDNIGHT;
    renderScreen(<Harness start={null} />, { now: () => now });
    now = AFTER_MIDNIGHT;
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Date' }), 'week');
    expect(screen.getByTestId('range')).toHaveTextContent('2026-11-28..2026-12-04');
  });

  it('a preset left open past midnight rolls on to the new IST day', async () => {
    let now = BEFORE_MIDNIGHT;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderScreen(<Harness start={periodFor('today', BEFORE_MIDNIGHT)} />, { now: () => now });
    expect(screen.getByTestId('range')).toHaveTextContent('2026-12-03..2026-12-03');
    now = AFTER_MIDNIGHT;
    await act(async () => {
      vi.advanceTimersByTime(61_000);
    });
    expect(screen.getByTestId('range')).toHaveTextContent('2026-12-04..2026-12-04');
  });
});
