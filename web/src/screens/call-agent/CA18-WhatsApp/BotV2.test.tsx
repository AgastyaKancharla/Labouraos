import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { NOW } from '../_lib/fixtures';
import WhatsAppTab from './index';

// Details bot v2 (owner, 18 Dec 2026): "Wants a call" (red) on the list row and in the chat header,
// and the new answers on the "Details from the bot" card. NOW is Wed 11 Nov 2026, 11:30 IST.

const row = (over: Record<string, unknown> = {}) => ({
  id: 'w1',
  name: 'Ravi Kumar',
  displayName: 'Ravi Kumar',
  initials: 'RK',
  subjectType: 'job_seeker',
  subjectId: 'js1',
  subjectCode: 'JS-00012',
  isNew: false,
  phone: '98765 43210',
  status: 'open',
  outcome: null,
  unreadCount: 0,
  lastMessageAt: '2026-11-11T05:35:00Z',
  lastMessage: { text: 'Any update on my job?', direction: 'in', at: '2026-11-11T05:35:00Z', status: 'received', kind: 'text', mediaType: null },
  ad: null,
  lastInboundAt: '2026-11-11T05:35:00Z',
  waitingSince: null,
  waitingWorkMinutes: 0,
  windowOpen: true,
  windowEndsAt: '2026-11-12T05:00:00Z',
  assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' },
  autoReplied: false,
  ...over,
});

const msg = (over: Record<string, unknown> = {}) => ({
  id: 'm1', direction: 'in', kind: 'text', text: 'Any update on my job?', templateName: null, status: 'received', at: '2026-11-11T05:35:00Z', by: null,
  replyTo: null, reaction: null, location: null, forwarded: false, errorText: null,
  ...over,
});

const thread = (over: Record<string, unknown> = {}) => ({
  id: 'w1',
  name: 'Ravi Kumar',
  displayName: 'Ravi Kumar',
  initials: 'RK',
  profileName: 'Ravi',
  phone: '98765 43210',
  person: { type: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar' },
  status: 'open',
  outcome: null,
  outcomeNote: null,
  unreadCount: 0,
  ad: null,
  lastReadAt: null,
  hasMore: false,
  waitingSince: null,
  waitingWorkMinutes: 0,
  windowOpen: true,
  windowEndsAt: '2026-11-12T05:00:00Z',
  assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' },
  canAct: true,
  canTake: false,
  links: { registration: true, agreement: false, referral_terms: false },
  templates: [{ name: 'whatsapp_follow_up', label: 'Continue the conversation (after 24 hours)', text: 'Hi Ravi, this is Laboura replying…' }],
  outcomes: ['registered', 'call_booked'],
  messages: [msg()],
  ...over,
});

const render = (path = '/call-agent/whatsapp') => renderScreen(<WhatsAppTab />, { portal: 'call-agent', path, route: '/call-agent/whatsapp', now: NOW });

describe('WhatsApp details bot v2 on the agent screen', () => {
  it('a chat that asked for a call has a red "Wants a call" tag on its row; the others do not; the server order stays', async () => {
    mockApi({
      'GET /whatsapp/conversations': {
        rows: [
          row({ id: 'a', displayName: 'Quiet Person', initials: 'QP', urgentAt: null }),
          row({ id: 'b', displayName: 'Caller Person', initials: 'CP', subjectCode: null, isNew: true, urgentAt: '2026-11-11T05:20:00Z' }),
          row({ id: 'c', displayName: 'Older Server', initials: 'OS' }),
        ],
        nextCursor: null,
      },
    });
    signInAs('call_agent');
    render();
    expect(await screen.findByText('Caller Person')).toBeInTheDocument();
    const rows = Array.from(document.querySelectorAll('.wa-row')) as HTMLElement[];
    expect(rows.map((r) => within(r).getByText(/Person|Server/).textContent)).toEqual(['Quiet Person', 'Caller Person', 'Older Server']);
    const tag = within(rows[1]).getByText('Wants a call');
    expect(tag).toHaveClass('tag', 'tr');
    expect(within(rows[0]).queryByText('Wants a call')).not.toBeInTheDocument();
    expect(within(rows[2]).queryByText('Wants a call')).not.toBeInTheDocument();
  });

  it('the chat header shows "Wants a call", and the card shows age, where they stay and want work, when they can start, the ad and why the bot stopped', async () => {
    mockApi({
      'GET /whatsapp/conversations': { rows: [row({ id: 'w5', subjectCode: null, isNew: true, urgentAt: '2026-11-11T05:20:00Z' })] },
      'GET /whatsapp/conversations/w5': thread({
        id: 'w5', person: null, name: 'Sender', links: { registration: false, agreement: false, referral_terms: false }, urgentAt: '2026-11-11T05:20:00Z',
        botDetails: {
          lookingFor: 'job', name: 'Ravi', workOrBusiness: 'Cook', staffNeeded: null, area: null, finished: true,
          age: '24', stayArea: 'HSR Layout', workArea: 'Koramangala', startWhen: 'this_week', startText: null, fromAd: true, ended: 'call_me',
        },
      }),
    });
    signInAs('call_agent');
    render('/call-agent/whatsapp?c=w5');
    const card = await screen.findByRole('region', { name: 'Details from the bot' });
    const header = document.querySelector('.wa-chat-id') as HTMLElement;
    expect(within(header).getByText('Wants a call')).toHaveClass('tag', 'tr');
    for (const [label, value] of [['Age', '24'], ['Stays in', 'HSR Layout'], ['Wants work in', 'Koramangala'], ['Can start', 'This week'], ['Work', 'Cook']]) {
      const dt = within(card).getByText(label);
      expect(dt.tagName).toBe('DT');
      expect(dt.nextElementSibling).toHaveTextContent(value);
    }
    expect(within(card).getByText('The job is from the ad they came from.')).toBeInTheDocument();
    expect(within(card).getByText('They asked for a call: the bot stopped.')).toBeInTheDocument();
  });

  it('no tag without urgentAt (an older server too); their own words when the start was none of the three; under 18 is said', async () => {
    mockApi({
      'GET /whatsapp/conversations': { rows: [row({ id: 'w6', subjectCode: null, isNew: true })] },
      'GET /whatsapp/conversations/w6': thread({
        id: 'w6', person: null, name: 'Sender',
        botDetails: {
          lookingFor: 'job', name: 'Raju', workOrBusiness: null, staffNeeded: null, area: null, finished: true,
          age: '16', stayArea: null, workArea: null, startWhen: null, startText: 'after exams', fromAd: false, ended: 'under_age',
        },
      }),
    });
    signInAs('call_agent');
    render('/call-agent/whatsapp?c=w6');
    const card = await screen.findByRole('region', { name: 'Details from the bot' });
    expect(within(card).getByText('Under 18: the bot stopped politely.')).toBeInTheDocument();
    expect(within(card).getByText('Can start').nextElementSibling).toHaveTextContent('after exams');
    expect(within(card).queryByText('Stays in')).not.toBeInTheDocument();
    expect(within(card).queryByText('The job is from the ad they came from.')).not.toBeInTheDocument();
    expect(screen.queryByText('Wants a call')).not.toBeInTheDocument();
  });
});
