import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '../../../i18n/I18nProvider';
import { History } from './ProfileParts';
import type { HistoryRow } from './api';

function at(minutesAgo: number): string {
  return new Date(Date.now() - minutesAgo * 60_000).toISOString();
}

describe('History timeline', () => {
  it('shows one timeline: the notices sit under the missed call that caused them, and real talk time shows', () => {
    const rows: HistoryRow[] = [
      { kind: 'call', at: at(5), direction: 'outbound', answered: true, durationSec: 28, by: 'you' },
      { kind: 'message', at: at(20), channel: 'sms', template: 'call_attempt_notice' },
      { kind: 'message', at: at(21), channel: 'whatsapp', template: 'call_attempt_notice' },
      { kind: 'call', at: at(22), direction: 'outbound', answered: false },
      { kind: 'payment_confirmed', at: at(300) },
    ];
    render(
      <I18nProvider>
        <History rows={rows} />
      </I18nProvider>,
    );
    const tl = screen.getByTestId('activity-timeline');
    expect(within(tl).getByText('2 calls · 1 answered · 2 messages')).toBeInTheDocument();
    expect(within(tl).getByText('Call answered')).toBeInTheDocument();
    expect(within(tl).getByText(/28 s · you/)).toBeInTheDocument();
    expect(within(tl).getByText('Call — no answer')).toBeInTheDocument();
    // Both notices nested under the missed call, not listed on their own.
    expect(within(tl).getAllByText(/we tried to call you/)).toHaveLength(2);
    expect(within(tl).queryByText(/call attempt notice/)).not.toBeInTheDocument();
    expect(within(tl).getByText('₹499 confirmed by the bank')).toBeInTheDocument();
  });

  it('shows the last 8 and lets the agent open the rest', async () => {
    const rows: HistoryRow[] = Array.from({ length: 12 }, (_, i) => ({ kind: 'call', at: at(i + 1), direction: 'outbound', answered: false }));
    render(
      <I18nProvider>
        <History rows={rows} />
      </I18nProvider>,
    );
    expect(screen.getAllByText('Call — no answer')).toHaveLength(8);
    await userEvent.click(screen.getByRole('button', { name: 'Show earlier (4)' }));
    expect(screen.getAllByText('Call — no answer')).toHaveLength(12);
  });
});
