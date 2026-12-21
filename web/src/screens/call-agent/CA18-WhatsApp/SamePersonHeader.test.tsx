import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { NOW } from '../_lib/fixtures';
import type { ContactSummary } from '../../../components/SamePersonStrip';
import WhatsAppTab from './index';

const summary: ContactSummary = {
  person: null,
  owner: { id: 'staff-ca', name: 'Deepa Nair' },
  chat: { id: 'w1', status: 'open', owner: { id: 'staff-ca', name: 'Deepa Nair' }, lastMessageAt: '2026-11-11T05:00:00Z', lastMessageFrom: 'them', lastAgentReplyAt: null, lastAgentReplyBy: null, waitingSince: '2026-11-11T05:00:00Z' },
  missedCalls: { total: 2, waiting: 2, latestAt: '2026-11-11T04:00:00Z', holder: { id: 'staff-ca', name: 'Deepa Nair' }, calledBack: false, calledBackAt: null, answeredOnWhatsApp: false, answeredOnWhatsAppAt: null, latestId: 't1' },
  calls: { total: 1, outbound: 1, answered: 0, latestAt: '2026-11-11T03:00:00Z', latestDirection: 'outbound', latestAnswered: false, latestOutcome: null, latestBy: null },
  days: 14,
};
const thread = {
  id: 'w1', name: 'Ravi Kumar', profileName: 'Ravi', phone: '******3210',
  person: { type: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar' },
  status: 'open', outcome: null, outcomeNote: null, waitingSince: '2026-11-11T05:00:00Z', waitingWorkMinutes: 18, windowOpen: true, windowEndsAt: '2026-11-12T05:00:00Z',
  assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' }, canAct: true, canTake: false, links: { registration: true, agreement: false, referral_terms: false }, templates: [], outcomes: [],
  messages: [{ id: 'm1', direction: 'in', kind: 'text', text: 'Any update?', templateName: null, status: 'received', at: '2026-11-11T05:00:00Z', by: null }],
};
const listRow = { id: 'w1', name: 'Ravi Kumar', subjectType: 'job_seeker', subjectId: 'js1', subjectCode: 'JS-00012', isNew: false, phone: '******3210', status: 'open', outcome: null, lastMessage: { text: 'Any update?', direction: 'in', at: '2026-11-11T05:00:00Z' }, lastInboundAt: '2026-11-11T05:00:00Z', waitingSince: '2026-11-11T05:00:00Z', waitingWorkMinutes: 18, windowOpen: true, windowEndsAt: '2026-11-12T05:00:00Z', assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' }, autoReplied: false };

describe('chat header: same person strip and Call', () => {
  it('shows the missed calls and calls of this person in the header, and Call rings the person without copying a number', async () => {
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [listRow] },
      'GET /whatsapp/conversations/w1': thread,
      'GET /contact-summary': summary,
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
      'POST /calls': { callRecordId: 'c9' },
    });
    signInAs('call_agent');
    renderScreen(<WhatsAppTab />, { portal: 'call-agent', path: '/call-agent/whatsapp', route: '/call-agent/whatsapp', now: NOW });
    await userEvent.click(await screen.findByRole('button', { name: /Ravi Kumar/ }));
    const strip = await screen.findByTestId('same-person-strip');
    expect(strip.textContent).toContain('Rang 2 times');
    expect(strip.textContent).toContain('not called back');
    expect(strip.textContent).not.toMatch(/₹|\d{10}/);
    expect(api.calls('GET /contact-summary')[0]!.query.get('conversationId')).toBe('w1');
    await userEvent.click(screen.getByRole('button', { name: /^📞 Call$/ }));
    await waitFor(() => expect(api.calls('POST /calls')[0]!.body).toEqual({ subjectType: 'job_seeker', subjectId: 'js1', purpose: 'general' }));
  });

  it('a person we do not have yet is called by chat id (the server holds the number)', async () => {
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [{ ...listRow, subjectType: null, subjectId: null, subjectCode: null, isNew: true, name: null }] },
      'GET /whatsapp/conversations/w1': { ...thread, name: null, person: null },
      'GET /contact-summary': summary,
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
      'POST /whatsapp/conversations/w1/call': { callRecordId: 'c9', callCode: 'CALL-9' },
    });
    signInAs('call_agent');
    renderScreen(<WhatsAppTab />, { portal: 'call-agent', path: '/call-agent/whatsapp', route: '/call-agent/whatsapp', now: NOW });
    await userEvent.click(await screen.findByRole('button', { name: /New contact/ }));
    await userEvent.click(await screen.findByRole('button', { name: /^📞 Call$/ }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/call')).toHaveLength(1));
  });
});
