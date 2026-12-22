import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import CallsAndChatsPerson from '../Calls-Chats-Person';
import CallsAndChats from './index';
import type { CallsAnswer, PersonAnswer } from './api';

const NOW = new Date('2026-12-22T14:00:00.000Z'); // 7:30 PM IST
const bell = { 'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: NOW.toISOString() } };

const calls: CallsAnswer = {
  from: '2026-12-22', to: '2026-12-22', summary: { calls: 2, answered: 1, talkSec: 242, missed: 3 }, agents: [{ id: 's1', name: 'Sathya' }, { id: 's2', name: 'Sahana' }],
  rows: [
    { id: 'c1', kind: 'in', at: '2026-12-22T05:00:00.000Z', answered: true, durationSec: 242, staff: { id: 's1', name: 'Sathya' }, name: 'Ramesh K', code: 'JS-00096', personKind: 'job_seeker', phone: '98765 43210', ref: 'js-1', outcome: null, canPlay: false, rings: 1 },
    { id: 'c2', kind: 'out', at: '2026-12-22T04:30:00.000Z', answered: false, durationSec: 0, staff: { id: 's2', name: 'Sahana' }, name: null, code: null, personKind: 'new', phone: '91234 56789', ref: 'ca-c2', outcome: null, canPlay: false, rings: 1 },
    { id: 'm1', kind: 'missed', at: '2026-12-22T04:00:00.000Z', answered: false, durationSec: null, staff: null, name: null, code: null, personKind: 'new', phone: '90000 11111', ref: 'mc-m1', outcome: 'not_called_back', canPlay: false, rings: 3 },
  ],
  hasMore: true, olderBefore: '2026-12-22T04:00:00.000Z',
};

const person: PersonAnswer = {
  person: { ref: 'js-1', kind: 'job_seeker', id: '1', code: 'JS-00096', name: 'Ramesh K', status: 'lead', phone: '98765 43210', otherPhones: [], registeredAt: '2026-12-21T05:00:00.000Z', registeredBy: 'Sathya', chat: { id: 'w1', with: 'Sathya', readable: true } },
  summary: { calls: 2, answered: 1, talkSec: 242, longestSec: 242, missed: 3, lastAt: null },
  events: [
    { kind: 'message', id: 'm1', at: '2026-12-22T06:00:00.000Z', direction: 'in', by: 'customer', staffName: null, text: 'Is this real?', media: null, failed: false },
    { kind: 'call', id: 'c1', at: '2026-12-22T05:00:00.000Z', direction: 'out', answered: true, durationSec: 242, staffName: 'Sathya', canPlay: true, noRecording: null, ownPhone: false },
    { kind: 'sent', id: 'l1', at: '2026-12-21T07:00:00.000Z', channel: 'whatsapp', template: 'consent_link', status: 'failed', times: 4 },
    { kind: 'link', id: 'k1', at: '2026-12-21T06:00:00.000Z', purpose: 'registration', staffName: 'Sathya', opened: true, done: false },
    { kind: 'payment', id: 'p1', at: '2026-12-21T05:30:00.000Z', type: 'activation', state: 'waiting' },
    { kind: 'missed', id: 'r1', at: '2026-12-21T04:10:00.000Z', rings: 3, firstAt: '2026-12-21T04:00:00.000Z', status: 'completed', staffName: 'Sathya', calledBackAt: '2026-12-21T04:20:00.000Z' },
  ],
  hasMore: false, olderBefore: null,
};
const list = () => renderScreen(<CallsAndChats />, { portal: 'ceo', path: '/ceo/calls-and-chats', now: NOW });
const one = (portal: 'ceo' | 'call-agent' = 'ceo') => renderScreen(<CallsAndChatsPerson />, { portal, path: `/${portal}/calls-and-chats/js-1`, route: `/${portal}/calls-and-chats/:ref`, now: NOW });

describe('Calls and chats', () => {
  it('lists every call with who took it and how long, and opens the person', async () => {
    const api = mockApi({ ...bell, 'GET /contact-history/calls': calls });
    signInAs('ceo');
    list();
    const rows = within(await screen.findByRole('list', { name: 'Calls' })).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Ramesh K');
    expect(rows[0]).toHaveTextContent('Incoming, 4 min 2 s · Taken by Sathya');
    expect(rows[1]).toHaveTextContent('Outgoing, not answered · Called by Sahana');
    expect(rows[2]).toHaveTextContent('Missed call, rang 3 times · Nobody has it yet');
    expect(within(rows[0]).getByRole('link')).toHaveAttribute('href', '/ceo/calls-and-chats/js-1');
    expect(api.calls('GET /contact-history/calls')[0].query.get('from')).toBe('2026-12-22');
    await userEvent.click(screen.getByRole('button', { name: 'Show older calls' }));
    expect(api.calls('GET /contact-history/calls').at(-1)!.query.get('before')).toBe('2026-12-22T04:00:00.000Z');
  });

  it('filters by agent, kind, length and yesterday', async () => {
    const api = mockApi({ ...bell, 'GET /contact-history/calls': calls });
    signInAs('ceo');
    list();
    await screen.findByText('Ramesh K');
    await userEvent.selectOptions(screen.getByLabelText('Agent'), 'Sathya');
    await userEvent.selectOptions(screen.getByLabelText('Calls', { selector: 'select' }), 'Incoming');
    await userEvent.selectOptions(screen.getByLabelText('Length'), 'Over 3 minutes');
    await userEvent.selectOptions(screen.getByLabelText('Days'), 'Yesterday');
    const last = api.calls('GET /contact-history/calls').at(-1)!.query;
    expect(Object.fromEntries(last)).toMatchObject({ staffId: 's1', direction: 'in', length: 'over3', from: '2026-12-21', to: '2026-12-21' });
  });

  it('finds a person, also one nobody registered', async () => {
    mockApi({
      ...bell, 'GET /contact-history/calls': calls,
      'GET /contact-history/people': { query: '5678', people: [{ ref: 'ca-c2', kind: 'new', name: null, code: null, phone: '91234 55678', calls: 1, missed: 2, hasChat: false, lastAt: '2026-12-22T04:30:00.000Z', handlers: ['Sahana'] }] },
    });
    signInAs('ceo');
    list();
    await userEvent.type(screen.getByRole('searchbox', { name: /Find a person/ }), '5678{Enter}');
    const row = within(await screen.findByRole('list', { name: 'People found' })).getByRole('listitem');
    expect(row).toHaveTextContent('91234 55678');
    expect(row).toHaveTextContent('Not registered');
    expect(row).toHaveTextContent('1 call · 2 missed');
    expect(row).toHaveTextContent('With Sahana');
  });

  it('shows one person: calls, chat, links and payments in one timeline', async () => {
    mockApi({ ...bell, 'GET /contact-history/person/js-1': person });
    signInAs('ceo');
    one();
    expect(await screen.findByText('Is this real?')).toBeInTheDocument();
    expect(screen.getByText('Outgoing call, 4 min 2 s')).toBeInTheDocument();
    expect(screen.getByText('Consent link message, failed 4 times')).toBeInTheDocument();
    expect(screen.getByText(/opened, not finished/)).toBeInTheDocument();
    expect(screen.getByText('Payment not confirmed yet')).toBeInTheDocument();
    expect(screen.getByText('Missed call, rang 3 times')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open profile' })).toHaveAttribute('href', '/ceo/job-seekers/JS-00096');
    expect(screen.getByRole('link', { name: 'Open WhatsApp chat' })).toHaveAttribute('href', '/ceo/whatsapp?c=w1');
    await userEvent.click(screen.getByRole('tab', { name: 'Calls' }));
    expect(screen.queryByText('Is this real?')).toBeNull();
    expect(screen.getByText('Outgoing call, 4 min 2 s')).toBeInTheDocument();
  });

  it('says when the chat is another agent\'s, and when the person cannot be opened', async () => {
    mockApi({ ...bell, 'GET /contact-history/person/js-1': { ...person, person: { ...person.person, chat: { id: null, with: 'Sathya', readable: false } } } });
    signInAs('call_agent');
    const view = one('call-agent');
    expect(await screen.findByText('Only Sathya and the seniors can read the chat messages.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open WhatsApp chat' })).toBeNull();
    view.unmount();
    mockApi({ ...bell, 'GET /contact-history/person/js-1': apiError(404, 'Not found') });
    one('call-agent');
    expect(await screen.findByRole('button', { name: 'Go back' })).toBeInTheDocument();
  });
});
