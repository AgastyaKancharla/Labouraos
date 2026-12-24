import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { QueueChip } from '../../shared/QueueChip';
import Queues from '.';

const agent = (id: string, name: string, workQueue: string, extra: Record<string, unknown> = {}) => ({
  id,
  code: `AG-${id}`,
  name,
  workQueue,
  workQueueChangedAt: null,
  callLane: null,
  teamLeadName: 'Lata TL',
  loggedIn: true,
  status: 'available',
  ...extra,
});
const summary = (over: Record<string, Partial<{ people: number; loggedIn: number; available: number }>> = {}) => ({
  chats: { people: 1, loggedIn: 1, available: 1, ...over.chats },
  calls: { people: 1, loggedIn: 1, available: 1, ...over.calls },
  calls_and_chats: { people: 0, loggedIn: 0, available: 0, ...over.calls_and_chats },
  outbound: { people: 1, loggedIn: 1, available: 0, ...over.outbound },
});

describe('C-Queues (owner decision 21 Dec 2026)', () => {
  it('lists every agent with his queue, counts per queue, and is a tab under Staff and access in the CEO menu', async () => {
    signInAs('ceo');
    mockApi({
      'GET /staff/work-queues': {
        agents: [agent('1', 'Asha Rao', 'chats'), agent('2', 'Bala K', 'calls'), agent('3', 'Chitra P', 'outbound', { status: 'short_break' })],
        summary: summary(),
        nobodyInCalls: false,
        nobodyInChats: false,
      },
    });
    renderScreen(<Queues />, { portal: 'ceo', path: '/ceo/queues' });
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument();
    expect(screen.getByLabelText('Queue for Asha Rao')).toHaveValue('chats');
    expect(screen.getByLabelText('Queue for Bala K')).toHaveValue('calls');
    expect(screen.getByLabelText('Queue for Chitra P')).toHaveValue('outbound');
    expect(screen.getAllByText('Short break').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('nobody-calls')).toBeNull();
    expect(document.querySelector('.lb-page')?.textContent).not.toMatch(/₹|rupee|salary/i);
    const tabs = await screen.findByTestId('ceo-hub-tabs');
    expect(within(tabs).getByRole('link', { name: 'Queues' })).toHaveAttribute('href', '/ceo/queues');
  });

  it('changing the dropdown saves at once with PUT and says so', async () => {
    signInAs('ceo');
    const api = mockApi({
      'GET /staff/work-queues': { agents: [agent('1', 'Asha Rao', 'calls_and_chats')], summary: summary(), nobodyInCalls: false, nobodyInChats: false },
      'PUT /staff/1/work-queue': { id: '1', workQueue: 'chats' },
    });
    renderScreen(<Queues />, { portal: 'ceo', path: '/ceo/queues' });
    await userEvent.selectOptions(await screen.findByLabelText('Queue for Asha Rao'), 'chats');
    await waitFor(() => expect(api.calls('PUT /staff/1/work-queue')).toHaveLength(1));
    expect(api.calls('PUT /staff/1/work-queue')[0].body).toEqual({ workQueue: 'chats' });
    expect(await screen.findByText(/Asha Rao is now in the Chats queue/)).toBeInTheDocument();
  });

  it('a queue with nobody working shows a red "nobody here" tile and a warning that its work waits', async () => {
    signInAs('ceo');
    mockApi({
      'GET /staff/work-queues': {
        agents: [agent('1', 'Asha Rao', 'outbound')],
        summary: summary({ chats: { people: 0, loggedIn: 0, available: 0 }, calls: { people: 0, loggedIn: 0, available: 0 }, outbound: { people: 1, loggedIn: 1, available: 1 } }),
        nobodyInCalls: true,
        nobodyInChats: true,
      },
    });
    renderScreen(<Queues />, { portal: 'ceo', path: '/ceo/queues' });
    expect(await screen.findByTestId('nobody-calls')).toHaveTextContent('Nobody is in the Calls queue now');
    expect(screen.getByTestId('nobody-chats')).toHaveTextContent('Nobody is in the Chats queue now');
    expect(screen.getAllByText(/nobody here/).length).toBeGreaterThanOrEqual(2);
  });

  it('a Manager has the same screen in his menu', async () => {
    signInAs('manager');
    mockApi({ 'GET /staff/work-queues': { agents: [agent('1', 'Asha Rao', 'calls')], summary: summary(), nobodyInCalls: false, nobodyInChats: false } });
    renderScreen(<Queues />, { portal: 'manager', path: '/manager/queues' });
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument();
    const nav = screen.getAllByRole('navigation')[0];
    expect(await within(nav).findByRole('link', { name: /Queues/ })).toHaveAttribute('href', '/manager/queues');
  });
});

describe('QueueChip', () => {
  it('names the queue, and shows nothing for a person with no queue', () => {
    const { container, rerender } = renderScreen(<QueueChip queue="calls_and_chats" />);
    expect(container.textContent).toContain('Queue: Calls and chats');
    rerender(<QueueChip queue={null} />);
    expect(container.textContent).not.toContain('Queue:');
  });
});
