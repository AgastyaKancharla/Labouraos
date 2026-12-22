import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { NOW } from '../_lib/fixtures';
import type { ContactSummary } from '../../../components/SamePersonStrip';
import WhatsAppTab from '../CA18-WhatsApp/index';
import CallRequests from './index';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'cr1', conversationId: 'w1', subjectType: 'job_seeker', subjectId: 'js1', code: 'JS-00012', name: 'Ravi Kumar',
  stage: 'Registered and paid', maskedPhone: '98765 43210', note: 'Asked by Asha Rao. Last chat line: "please call me"',
  askedBy: { id: 'st1', name: 'Asha Rao' }, requestedAt: '2026-11-11T05:00:00Z', waitingMinutes: 50, rings: 2,
  lastChatLine: 'please call me', lastContactAt: '2026-11-11T05:00:00Z', ...over,
});

describe('Call requests list', () => {
  it('shows who, stage, last chat line, note, who asked, waiting, rings and Call / Open for each person; no rupees', async () => {
    mockApi({
      'GET /call-requests': {
        total: 2,
        rows: [
          row(),
          row({ id: 'cr2', conversationId: 'w2', subjectType: null, subjectId: null, code: null, name: 'Mohan (new)', stage: 'New person, not registered', rings: 0, lastChatLine: 'call me after 5' }),
        ],
      },
    });
    signInAs('call_agent');
    renderScreen(<CallRequests />, { portal: 'call-agent', path: '/call-agent/call-requests', route: '/call-agent/call-requests', now: NOW });
    const rows = await screen.findAllByTestId('call-request-row');
    expect(rows).toHaveLength(2);
    const first = within(rows[0]!);
    expect(first.getByText('Ravi Kumar')).toBeInTheDocument();
    expect(first.getByText('Registered and paid')).toBeInTheDocument();
    expect(first.getByText(/Last chat line: "please call me"/)).toBeInTheDocument();
    expect(first.getByText('Asked by Asha Rao')).toBeInTheDocument();
    expect(first.getByText('Rung 2×')).toBeInTheDocument();
    expect(first.getByText(/^Waiting /)).toBeInTheDocument();
    expect(first.getByRole('button', { name: /Call/ })).toBeInTheDocument();
    expect(first.getByRole('link', { name: 'Open' })).toHaveAttribute('href', expect.stringContaining('JS-00012'));
    const second = within(rows[1]!);
    // A newer line than the one in the note is shown on its own.
    expect(second.getByText(/call me after 5/)).toBeInTheDocument();
    expect(second.getByText('Not rung yet')).toBeInTheDocument();
    expect(second.getByText('New person, not registered')).toBeInTheDocument();
    expect(screen.getByTestId('call-requests').textContent).not.toMatch(/₹/);
  });

  it('says so when nobody is waiting', async () => {
    mockApi({ 'GET /call-requests': { total: 0, rows: [] } });
    signInAs('call_agent');
    renderScreen(<CallRequests />, { portal: 'call-agent', path: '/call-agent/call-requests', route: '/call-agent/call-requests', now: NOW });
    expect(await screen.findByText('No call requests waiting.')).toBeInTheDocument();
  });

  it('Call on a new person rings through the server; on a person with a record it calls through the record', async () => {
    const api = mockApi({
      'GET /call-requests': { total: 2, rows: [row({ id: 'cr2', conversationId: 'w2', subjectType: null, subjectId: null, code: null, name: 'Mohan (new)' }), row()] },
      'POST /call-requests/cr2/call': { known: false, callRecordId: 'c9', callCode: 'CALL-9', prefill: 'x' },
      'POST /call-requests/cr1/call': { known: true, subjectType: 'job_seeker', subjectId: 'js1', matches: 1 },
      'POST /calls': { callRecordId: 'c10' },
    });
    signInAs('call_agent');
    renderScreen(<CallRequests />, { portal: 'call-agent', path: '/call-agent/call-requests', route: '/call-agent/call-requests', now: NOW });
    const rows = await screen.findAllByTestId('call-request-row');
    await userEvent.click(within(rows[0]!).getByRole('button', { name: /Call/ }));
    await waitFor(() => expect(api.calls('POST /call-requests/cr2/call')).toHaveLength(1));
    await userEvent.click(within(rows[1]!).getByRole('button', { name: /Call/ }));
    await waitFor(() => expect(api.calls('POST /calls')[0]!.body).toEqual({ subjectType: 'job_seeker', subjectId: 'js1', purpose: 'general' }));
  });
});

const summary: ContactSummary = {
  person: null, owner: null, chat: null,
  missedCalls: { total: 0, waiting: 0, latestAt: null, holder: null, calledBack: false, calledBackAt: null, answeredOnWhatsApp: false, answeredOnWhatsAppAt: null, latestId: null },
  calls: { total: 0, outbound: 0, answered: 0, latestAt: null, latestDirection: null, latestAnswered: null, latestOutcome: null, latestBy: null },
  days: 14,
};
const thread = {
  id: 'w1', name: 'Ravi Kumar', profileName: 'Ravi', phone: '******3210',
  person: { type: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar' },
  status: 'open', outcome: null, outcomeNote: null, waitingSince: null, waitingWorkMinutes: 0, windowOpen: true, windowEndsAt: '2026-11-12T05:00:00Z',
  assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' }, canAct: true, canTake: false, links: { registration: true, agreement: false, referral_terms: false }, templates: [], outcomes: [],
  messages: [{ id: 'm1', direction: 'in', kind: 'text', text: 'please call me', templateName: null, status: 'received', at: '2026-11-11T05:00:00Z', by: null }],
};
const listRow = { id: 'w1', name: 'Ravi Kumar', subjectType: 'job_seeker', subjectId: 'js1', subjectCode: 'JS-00012', isNew: false, phone: '******3210', status: 'open', outcome: null, lastMessage: { text: 'please call me', direction: 'in', at: '2026-11-11T05:00:00Z' }, lastInboundAt: '2026-11-11T05:00:00Z', waitingSince: null, waitingWorkMinutes: 0, windowOpen: true, windowEndsAt: '2026-11-12T05:00:00Z', assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' }, autoReplied: false };

describe('"Ask call team to ring" in the chat header', () => {
  it('shows the button; pressing it sends the chat id once and says nothing was sent to the person; a repeat says it was already asked', async () => {
    let n = 0;
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [listRow] },
      'GET /whatsapp/conversations/w1': thread,
      'GET /contact-summary': summary,
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
      'POST /call-requests': () => ({ id: 'cr1', alreadyAsked: (n += 1) > 1, requestedAt: '2026-11-11T05:10:00Z' }),
    });
    signInAs('call_agent');
    renderScreen(<WhatsAppTab />, { portal: 'call-agent', path: '/call-agent/whatsapp', route: '/call-agent/whatsapp', now: NOW });
    await userEvent.click(await screen.findByRole('button', { name: /Ravi Kumar/ }));
    const button = await screen.findByRole('button', { name: 'Ask call team to ring' });
    await userEvent.click(button);
    await waitFor(() => expect(api.calls('POST /call-requests')[0]!.body).toEqual({ conversationId: 'w1' }));
    expect(await screen.findByText(/Nothing was sent to the person/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ask call team to ring' }));
    expect(await screen.findByText(/already asked/)).toBeInTheDocument();
    expect(api.calls('POST /call-requests')).toHaveLength(2);
  });
});
