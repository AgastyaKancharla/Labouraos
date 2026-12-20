import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderScreen } from '../test/utils';
import { SendLinkButtons } from './SendLinkButtons';

/** Owner, 17 Dec 2026: after a link is sent on WhatsApp the buttons are grey for 1 minute with a timer, then work again. */
describe('Send on WhatsApp rests for 1 minute', () => {
  afterEach(() => vi.useRealTimers());

  it('greys out both buttons with a countdown, then lets the link be sent again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const run = vi.fn().mockResolvedValue({ sentBy: 'whatsapp' });
    renderScreen(<SendLinkButtons run={run} />);
    await user.click(screen.getByRole('button', { name: 'Send on WhatsApp' }));
    expect(run).toHaveBeenCalledTimes(1);
    // Owner, 20 Dec 2026: the button itself says it went and counts down.
    expect(screen.getByRole('button', { name: '✓ Sent · resend in 1:00' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send by SMS' })).toBeDisabled();
    expect(screen.getByTestId('send-result')).toHaveTextContent('✓ Link sent.');
    expect(screen.getByTestId('send-wait')).toHaveTextContent('You can send it again in 1:00');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(screen.getByTestId('send-wait')).toHaveTextContent('0:30');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });
    expect(screen.queryByTestId('send-wait')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send on WhatsApp' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Send on WhatsApp' }));
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('a send that went nowhere does not make them wait', async () => {
    const user = userEvent.setup();
    renderScreen(<SendLinkButtons run={vi.fn().mockResolvedValue({ sentBy: null })} />);
    await user.click(screen.getByRole('button', { name: 'Send on WhatsApp' }));
    expect(screen.getByRole('button', { name: 'Send on WhatsApp' })).toBeEnabled();
  });
});
