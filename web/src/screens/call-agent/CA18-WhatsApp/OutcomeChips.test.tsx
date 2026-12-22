import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { NOW } from '../_lib/fixtures';
import { outcomeOptionsFixture } from '../../shared/ContactOutcome/fixtures';
import WhatsAppTab from './index';

const row = { id: 'w1', name: 'Ravi Kumar', subjectType: 'job_seeker', subjectId: 'js1', subjectCode: 'JS-00012', isNew: false, phone: '******3210', status: 'open', outcome: null, noReply48h: true,
  lastMessage: { text: 'Any update?', direction: 'in', at: '2026-11-11T05:00:00Z' }, lastInboundAt: '2026-11-11T05:00:00Z', waitingSince: null, waitingWorkMinutes: 0, windowOpen: true,
  windowEndsAt: '2026-11-12T05:00:00Z', assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' }, autoReplied: false };
const thread = { ...row, profileName: 'Ravi', person: { type: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar' }, outcomeNote: null, canAct: true, canTake: false,
  links: { registration: true, agreement: false, referral_terms: false }, templates: [], outcomes: ['registered'], suggestedOutcome: 'question_answered', noReply48h: true,
  messages: [{ id: 'm1', direction: 'in', kind: 'text', text: 'Any update?', templateName: null, status: 'received', at: '2026-11-11T05:00:00Z', by: null }] };

const open = async (extra: Record<string, unknown> = {}) => {
  const api = mockApi({
    'GET /whatsapp/conversations': { rows: [row] },
    'GET /whatsapp/conversations/w1': thread,
    'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
    'GET /contact-outcomes/options': outcomeOptionsFixture,
    ...extra,
  });
  signInAs('call_agent');
  renderScreen(<WhatsAppTab />, { portal: 'call-agent', path: '/call-agent/whatsapp', route: '/call-agent/whatsapp', now: NOW });
  await userEvent.click(await screen.findByRole('button', { name: /Ravi Kumar/ }));
  return api;
};

describe('Outcome chips above the reply box (21 Dec 2026)', () => {
  it('shows the chips above the composer with the suggested one marked and the 48h label; one tap saves and the chat stays open', async () => {
    const api = await open({ 'POST /whatsapp/conversations/w1/outcome': { ok: true } });
    const group = await screen.findByRole('group', { name: 'Outcome of this chat' });
    const reply = screen.getByLabelText('Your reply');
    expect(group.compareDocumentPosition(reply) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(group).getByText('No reply 48h')).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: /Question answered · Suggested/ })).toBeInTheDocument();
    await userEvent.click(within(group).getByRole('button', { name: /Question answered/ }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/outcome')[0]!.body).toEqual({ outcome: 'question_answered' }));
    expect(screen.getByLabelText('Your reply')).toBeInTheDocument();
  });

  it('an outcome that needs more opens the short form and asks for it', async () => {
    const api = await open();
    const group = await screen.findByRole('group', { name: 'Outcome of this chat' });
    await userEvent.click(within(group).getByRole('button', { name: 'Interested – call back' }));
    await userEvent.click(within(group).getByRole('button', { name: 'Save outcome' }));
    expect(await within(group).findByRole('alert')).toBeInTheDocument();
    expect(api.calls('POST /whatsapp/conversations/w1/outcome')).toHaveLength(0);
  });

  it('when the outcome is already saved it shows one line, no chips; Change corrects the same row', async () => {
    const done = { id: 'o1', outcome: 'call_back', label: 'Interested – call back', at: '2026-11-11T06:00:00Z', channel: 'call', canChange: true };
    const api = await open({
      'GET /whatsapp/conversations/w1': { ...thread, outcomeDone: done },
      'POST /contact-outcomes/o1/correct': { id: 'o1', outcome: 'question_answered', corrected: true },
    });
    const group = await screen.findByRole('group', { name: 'Outcome of this chat' });
    expect(within(group).getByText(/Outcome saved: Interested – call back/)).toBeInTheDocument();
    expect(within(group).queryByRole('button', { name: /Question answered/ })).not.toBeInTheDocument();
    await userEvent.click(within(group).getByRole('button', { name: 'Change' }));
    await userEvent.click(within(group).getByRole('button', { name: /Question answered/ }));
    await waitFor(() => expect(api.calls('POST /contact-outcomes/o1/correct')[0]!.body).toEqual({ outcome: 'question_answered' }));
    expect(api.calls('POST /whatsapp/conversations/w1/outcome')).toHaveLength(0);
  });

  it('an outcome the agent may no longer change has no Change link', async () => {
    await open({ 'GET /whatsapp/conversations/w1': { ...thread, outcomeDone: { id: 'o2', outcome: 'no_reply', label: 'No reply', at: '2026-11-10T06:00:00Z', channel: 'call', canChange: false } } });
    const group = await screen.findByRole('group', { name: 'Outcome of this chat' });
    expect(within(group).getByText(/Outcome saved: No reply/)).toBeInTheDocument();
    expect(within(group).queryByRole('button', { name: 'Change' })).not.toBeInTheDocument();
  });
});
