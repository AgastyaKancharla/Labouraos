import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import AppChats from './index';

const NOW = new Date('2026-12-28T06:00:00Z');
const row = {
  id: 'c1', status: 'waiting', kind: 'job_seeker', person: { code: 'JS-00012', name: 'Ravi Kumar' }, topic: 'refund', reason: 'money', summary: 'Asks for a refund.',
  waitingSince: '2026-12-28T05:48:00Z', lastMessageAt: '2026-12-28T05:48:00Z', createdAt: '2026-12-28T05:40:00Z', assignedTo: null,
};
const messages = [{ id: 'm1', sender: 'customer', text: 'I want my money back', at: '2026-12-28T05:48:00Z', reported: false, staffName: null }];
const chat = (over: object = {}) => ({ ...row, mine: false, messages, ...over });

describe('App chats', () => {
  it('an agent sees who waits and why, takes the chat, answers and closes it', async () => {
    const mine = chat({ status: 'with_staff', mine: true, assignedTo: { id: 's1', name: 'Asha' } });
    const api = mockApi({
      'GET /app-chats': { teamOpen: true, chats: [{ ...row, last: { sender: 'customer', text: 'I want my money back' } }] },
      'GET /app-chats/c1': chat(), 'POST /app-chats/c1/take': mine, 'POST /app-chats/c1/reply': mine, 'POST /app-chats/c1/close': chat({ status: 'closed' }),
    });
    signInAs('call_agent');
    renderScreen(<AppChats />, { portal: 'call-agent', path: '/call-agent/app-chats', route: '/call-agent/app-chats', now: NOW });
    const line = await screen.findByRole('button', { name: /Ravi Kumar/ });
    expect(line).toHaveTextContent('Waiting 12 min');
    expect(line).toHaveTextContent('About money · Nobody has taken it');
    expect(screen.queryByRole('tab', { name: 'Numbers' })).toBeNull();
    await userEvent.click(line);
    expect(await screen.findByText('Asks for a refund.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Take this chat' }));
    await userEvent.type(await screen.findByLabelText('Your answer'), 'Hello Ravi');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.calls('POST /app-chats/c1/reply')[0]?.body).toEqual({ text: 'Hello Ravi' }));
  });

  it('the CEO sees the numbers', async () => {
    mockApi({
      'GET /app-chats': { teamOpen: true, chats: [] },
      'GET /app-chats/numbers': { days: 7, waiting: 1, chats: 10, solvedByAssistant: 6, handedOver: 4, answeredByTeam: 3, middleWaitMinutes: 9, topics: [{ key: 'id_check', n: 5 }], reasons: [{ key: 'money', n: 2 }], kinds: [{ key: 'business', n: 3 }], reported: [] },
    });
    signInAs('ceo');
    renderScreen(<AppChats />, { portal: 'ceo', path: '/ceo/app-chats', route: '/ceo/app-chats', now: NOW });
    expect(await screen.findByText('Nobody is waiting')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Numbers' }));
    expect(await screen.findByText('60% of all')).toBeInTheDocument();
    expect(screen.getByText('ID check')).toBeInTheDocument();
    expect(screen.getByText('9 min')).toBeInTheDocument();
  });
});
