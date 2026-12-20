import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { NOW } from '../../call-agent/_lib/fixtures';
import { outcomeOptionsFixture } from './fixtures';
import { useSweepBeforeLogout } from './EndOfDaySweep';

function Harness({ enabled, finish }: { enabled: boolean; finish: () => void }) {
  const sweep = useSweepBeforeLogout(enabled, finish);
  return (
    <>
      <button onClick={() => void sweep.start()}>Log out now</button>
      {sweep.modal}
    </>
  );
}
const chat = { conversationId: 'w1', name: 'Ravi Kumar', preview: 'Thanks', lastReplyAt: '2026-11-11T05:00:00Z' };
const opts = { portal: 'call-agent' as const, path: '/call-agent', route: '/call-agent', now: NOW };

describe('End-of-day sweep before Log out', () => {
  it('logs out straight away when every chat has an outcome', async () => {
    mockApi({ 'GET /contact-outcomes/sweep': { chats: [] } });
    signInAs('call_agent');
    const finish = vi.fn();
    renderScreen(<Harness enabled finish={finish} />, opts);
    await userEvent.click(screen.getByText('Log out now'));
    await waitFor(() => expect(finish).toHaveBeenCalled());
  });

  it('lists the chats, saves an outcome, and "Later" still lets him leave', async () => {
    const api = mockApi({
      'GET /contact-outcomes/sweep': { chats: [chat] },
      'GET /contact-outcomes/options': outcomeOptionsFixture,
      'POST /whatsapp/conversations/w1/outcome': { ok: true },
    });
    signInAs('call_agent');
    const finish = vi.fn();
    renderScreen(<Harness enabled finish={finish} />, opts);
    await userEvent.click(screen.getByText('Log out now'));
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(finish).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByLabelText('Question answered'));
    await userEvent.click(screen.getByRole('button', { name: 'Save outcome' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/outcome')[0]!.body).toEqual({ outcome: 'question_answered' }));
    await userEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Continue to log out' }));
    expect(finish).toHaveBeenCalled();
  });

  it('does nothing extra for people who are not call agents', async () => {
    const api = mockApi({});
    signInAs('team_lead');
    const finish = vi.fn();
    renderScreen(<Harness enabled={false} finish={finish} />, opts);
    await userEvent.click(screen.getByText('Log out now'));
    expect(finish).toHaveBeenCalled();
    expect(api.calls('GET /contact-outcomes/sweep')).toHaveLength(0);
  });
});
