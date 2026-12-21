import { render as rtlRender, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppProviders, createQueryClient } from '../../../App';
import { AppShell } from '../../../components/AppShell';
import { portalByKey } from '../../../portals';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { NOW } from '../_lib/fixtures';
import { outcomeOptionsFixture } from '../../shared/ContactOutcome/fixtures';
import Inbox from './index';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'i1', phone: '9000000001', name: 'Ravi Kumar', state: 'waiting_us', kind: 'job', needsReply: true, needsCall: false, waitingSince: '2026-12-21T05:00:00Z',
  lastEventAt: '2026-12-21T05:00:00Z', missedRings: 3, subjectType: 'job_seeker', business: false, paid: true, answeredOnWhatsApp: false, owner: { id: 's1', name: 'Me' }, ...over,
});
const page = (rows: unknown[], counts = { todo: 1, waiting: 1, done: 0, pile: 2 }) => ({ rows, nextCursor: null, counts });
const detail = {
  item: { ...row(), conversationId: 'c1', subjectId: 'js1', windowOpen: true, openCallbackTaskId: null },
  timeline: [
    { kind: 'call', id: 'k1', at: '2026-12-21T03:00:00Z', direction: 'outbound', answered: true, durationSec: 75, staffName: 'Me', callRecordId: 'cr1', hasRecording: true },
    { kind: 'message', id: 'm1', at: '2026-12-21T04:00:00Z', direction: 'in', by: 'customer', staffName: null, text: 'Hello first', media: null, status: 'received', failed: false },
    { kind: 'message', id: 'm2', at: '2026-12-21T05:00:00Z', direction: 'in', by: 'customer', staffName: null, text: 'Hello last', media: null, status: 'received', failed: false },
  ],
  hasMore: false, olderBefore: null, others: [{ staffId: 's2', name: 'Asha' }],
};

const render = (extra: Record<string, unknown> = {}, path = '/call-agent/inbox') => {
  const api = mockApi({
    'GET /inbox/config': { screen: true, items: 'shadow' },
    'GET /inbox/my': page([row()]),
    'GET /inbox/items/i1': detail,
    'POST /inbox/items/i1/presence': { others: [] },
    'GET /contact-outcomes/options': outcomeOptionsFixture,
    ...extra,
  });
  signInAs('call_agent');
  renderScreen(<Inbox />, { portal: 'call-agent', path, route: '/call-agent/inbox', now: NOW });
  return api;
};

describe('Inbox screen', () => {
  it('lists the tabs with counts and a row with state, what we owe, rings and badges', async () => {
    const api = render();
    expect(await screen.findByRole('tab', { name: 'To do (1)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Pile (2)' })).toBeInTheDocument();
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByText('Waiting for us')).toBeInTheDocument();
    expect(screen.getByText('Rang 3 times')).toBeInTheDocument();
    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(api.calls('GET /inbox/my')[0]).toBeTruthy();
  });

  it('switching tab asks the server for that tab', async () => {
    const api = render({ 'GET /inbox/my': page([]) });
    await userEvent.click(await screen.findByRole('tab', { name: /Pile/ }));
    await waitFor(() => expect(api.calls('GET /inbox/my').some((c) => c.query.get('tab') === 'pile')).toBe(true));
    expect(await screen.findByText('The pile is empty.')).toBeInTheDocument();
  });

  it('opens an item: timeline oldest first, newest last, looking marker, reply box', async () => {
    render();
    await userEvent.click(await screen.findByText('Ravi Kumar'));
    const last = await screen.findByText('Hello last');
    const first = screen.getByText('Hello first');
    expect(first.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Asha is also looking at this.')).toBeInTheDocument();
    expect(screen.getByLabelText('Your reply')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /▶ Play/ })).toBeInTheDocument();
  });

  it('reply goes through the existing chat reply route', async () => {
    const api = render({ 'POST /whatsapp/conversations/c1/reply': { ok: true } });
    await userEvent.click(await screen.findByText('Ravi Kumar'));
    await userEvent.type(await screen.findByLabelText('Your reply'), 'Hi there');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/c1/reply')[0]!.body).toEqual({ text: 'Hi there' }));
  });

  it('a pile item shows Take; Take calls the item route', async () => {
    const api = render({
      'GET /inbox/my': page([row({ owner: null })]),
      'GET /inbox/items/i1': { ...detail, item: { ...detail.item, owner: null } },
      'POST /inbox/items/i1/take': { taken: true },
    });
    await userEvent.click(await screen.findByText('Ravi Kumar'));
    await userEvent.click(await screen.findByRole('button', { name: 'Take' }));
    await waitFor(() => expect(api.calls('POST /inbox/items/i1/take')).toHaveLength(1));
  });

  it('with the switch off the screen says so and loads no list', async () => {
    const api = render({ 'GET /inbox/config': { screen: false, items: 'off' } });
    expect(await screen.findByText(/not switched on for you/)).toBeInTheDocument();
    expect(api.calls('GET /inbox/my')).toHaveLength(0);
  });
});

const shell = () =>
  rtlRender(
    <AppProviders queryClient={createQueryClient()}>
      <MemoryRouter initialEntries={['/call-agent']}>
        <AppShell portal={portalByKey('call-agent')}>
          <div />
        </AppShell>
      </MemoryRouter>
    </AppProviders>,
  );

describe('Inbox menu item', () => {
  it('is hidden while the switch is off', async () => {
    mockApi({ 'GET /runtime-switches/mine': { outcomeGate: true, inboxScreen: false, floodMode: false } });
    signInAs('call_agent');
    shell();
    expect((await screen.findAllByText('WhatsApp')).length).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryAllByText('Inbox')).toHaveLength(0);
  });

  it('is shown when the switch is on', async () => {
    mockApi({ 'GET /runtime-switches/mine': { outcomeGate: true, inboxScreen: true, floodMode: false } });
    signInAs('call_agent');
    shell();
    expect((await screen.findAllByText('Inbox')).length).toBeGreaterThan(0);
  });
});
