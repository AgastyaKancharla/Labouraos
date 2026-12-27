import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import { NOW } from '../_lib/fixtures';
import { draftKey, readDraft } from '../_registration/useDraft';
import WhatsAppTab from './index';

// 21 Dec 2026: the two registration screens open in the side panel; here they are stand-ins that show what they were
// seeded with and report a save to the host (their own behaviour is tested in Register.test.tsx / BusinessLead.test.tsx).
vi.mock('../CA08-Register', async () => {
  const { useRegistrationHost } = await import('../_registration/RegistrationHost');
  const { readDraft, draftKey } = await import('../_registration/useDraft');
  return {
    default: function RegisterStub() {
      const host = useRegistrationHost();
      const d = readDraft<Record<string, string>>(draftKey('job-seeker', 'staff-ca')) ?? {};
      return (
        <div>
          <p>Form: job seeker · {d.name} · {d.mobile} · {d.heardFrom}</p>
          <button type="button" onClick={() => host?.onSaved({ kind: 'job_seeker', id: 'js9', code: 'JS-00099' })}>Stub save</button>
        </div>
      );
    },
  };
});
vi.mock('../CA13-BusinessLead', async () => {
  const { useRegistrationHost } = await import('../_registration/RegistrationHost');
  const { readDraft, draftKey } = await import('../_registration/useDraft');
  return {
    default: function BusinessStub() {
      const host = useRegistrationHost();
      const d = readDraft<Record<string, string>>(draftKey('business', 'staff-ca')) ?? {};
      return (
        <div>
          <p>Form: business · {d.contactName} · {d.boardName} · {d.mobile}</p>
          <button type="button" onClick={() => host?.onSaved({ kind: 'business', id: 'bz9', code: 'BZ-00099' })}>Stub save</button>
        </div>
      );
    },
  };
});

import { jobSeekerLinks } from '../../shared/PayLinks/testData';
const row = (over: Record<string, unknown> = {}) => ({
  id: 'w1',
  name: 'Ravi Kumar',
  subjectType: 'job_seeker',
  subjectId: 'js1',
  subjectCode: 'JS-00012',
  isNew: false,
  phone: '******3210',
  status: 'open',
  outcome: null,
  lastMessage: { text: 'Any update on my job?', direction: 'in', at: '2026-11-11T05:00:00Z' },
  lastInboundAt: '2026-11-11T05:00:00Z',
  waitingSince: '2026-11-11T05:00:00Z',
  waitingWorkMinutes: 18,
  windowOpen: true,
  windowEndsAt: '2026-11-12T05:00:00Z',
  assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' },
  autoReplied: false,
  ...over,
});

const thread = (over: Record<string, unknown> = {}) => ({
  id: 'w1',
  name: 'Ravi Kumar',
  profileName: 'Ravi',
  phone: '******3210',
  person: { type: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar' },
  status: 'open',
  outcome: null,
  outcomeNote: null,
  waitingSince: '2026-11-11T05:00:00Z',
  waitingWorkMinutes: 18,
  windowOpen: true,
  windowEndsAt: '2026-11-12T05:00:00Z',
  assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' },
  canAct: true,
  canTake: false,
  links: { registration: true, agreement: false, referral_terms: false },
  templates: [{ name: 'whatsapp_follow_up', label: 'Continue the conversation (after 24 hours)', text: 'Hi Ravi, this is Laboura replying…' }],
  outcomes: ['registered', 'call_booked', 'answered_question', 'not_interested', 'wrong_number', 'spam'],
  messages: [
    { id: 'm1', direction: 'in', kind: 'text', text: 'Any update on my job?', templateName: null, status: 'received', at: '2026-11-11T05:00:00Z', by: null },
  ],
  ...over,
});

const openActions = async () => userEvent.click(await screen.findByRole('button', { name: 'Actions' }));

const render = (path = '/call-agent/whatsapp') => renderScreen(<WhatsAppTab />, { portal: 'call-agent', path, route: '/call-agent/whatsapp', now: NOW });

describe('WhatsApp tab (CA18, rev 202)', () => {
  it('lists my conversations with how long they waited, opens the thread and replies inside the window', async () => {
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [row(), row({ id: 'w2', name: null, subjectCode: null, isNew: true, phone: '******9911', waitingSince: null, autoReplied: false })] },
      'GET /whatsapp/conversations/w1': thread(),
      'POST /whatsapp/conversations/w1/reply': { sent: true },
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
      'POST /whatsapp/conversations/w1/send-link': { sent: true, sentBy: 'whatsapp' },
      'POST /calls': { callRecordId: 'c9' },
      'GET /job-seekers/js1/pay-links': jobSeekerLinks(),
    });
    signInAs('call_agent');
    render();
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    // C2-25: from the last unanswered message (05:00 UTC) to now (06:00 UTC), in clock time.
    expect(screen.getByText('Waiting 1 h')).toBeInTheDocument();
    expect(screen.getByText('New contact ···9911')).toBeInTheDocument();
    expect(screen.getByText('Answered')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Ravi Kumar/ }));
    expect(await screen.findByRole('link', { name: 'Open JS-00012' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Your reply'), 'I will call you in 10 minutes');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/reply')).toHaveLength(1));
    expect(api.calls('POST /whatsapp/conversations/w1/reply')[0]!.body).toEqual({ text: 'I will call you in 10 minutes' });

    await openActions();
    expect(await screen.findByRole('button', { name: 'Send ₹499 full payment' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send consent link (free)' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/send-link')[0]!.body).toEqual({ kind: 'registration' }));
    await userEvent.click(screen.getByRole('button', { name: /Call now/ }));
    await waitFor(() => expect(api.calls('POST /calls')[0]!.body).toEqual({ subjectType: 'job_seeker', subjectId: 'js1', purpose: 'general' }));
  });

  it('item 37 (3 Dec 2026): plays a voice note fetched through the API; a file Meta no longer has says so', async () => {
    const created: string[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => { created.push('blob:1'); return 'blob:1'; }, revokeObjectURL: () => undefined }));
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [row()] },
      'GET /whatsapp/conversations/w1': thread({ messages: [
        { id: 'm1', direction: 'in', kind: 'other', text: '[audio]', media: { type: 'audio' }, templateName: null, status: 'received', at: '2026-11-11T05:00:00Z', by: null },
        { id: 'm2', direction: 'in', kind: 'other', text: '[image]', media: { type: 'image' }, templateName: null, status: 'received', at: '2026-11-11T05:01:00Z', by: null },
      ] }),
      'GET /whatsapp/messages/m1/media': 'voice',
      'GET /whatsapp/messages/m2/media': apiError(410, 'WhatsApp no longer has this file'),
    });
    signInAs('call_agent');
    render();
    await userEvent.click(await screen.findByRole('button', { name: /Ravi Kumar/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Play voice note' }));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(api.calls('GET /whatsapp/messages/m1/media')).toHaveLength(1);
    expect(document.querySelector('audio.wa-media')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByText('WhatsApp no longer has this file (kept 30 days).')).toBeInTheDocument();
  });

  it('after 24 hours offers only templates, and closes with an outcome', async () => {
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [row({ windowOpen: false })] },
      'GET /whatsapp/conversations/w1': thread({ windowOpen: false }),
      'POST /whatsapp/conversations/w1/template': { sent: true },
      'POST /whatsapp/conversations/w1/outcome': { closed: true },
    });
    signInAs('call_agent');
    render('/call-agent/whatsapp?c=w1');
    expect(await screen.findByText('24-hour window closed — send a template')).toBeInTheDocument();
    expect(screen.queryByLabelText('Your reply')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Send a template'), 'whatsapp_follow_up');
    await userEvent.click(screen.getByRole('button', { name: 'Send template' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/template')[0]!.body).toEqual({ template: 'whatsapp_follow_up' }));

    await openActions();
    await userEvent.selectOptions(screen.getByLabelText('Close with an outcome'), 'call_booked');
    await userEvent.type(screen.getByLabelText('Note (optional)'), 'Call at 4 PM');
    await userEvent.click(screen.getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/outcome')[0]!.body).toEqual({ outcome: 'call_booked', note: 'Call at 4 PM' }));
  });

  it('a new person: Call now by conversation id; "Register as… Job seeker" starts the form from the server prefill (never the number)', async () => {
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [row({ id: 'w2', name: 'Sender', subjectCode: null, isNew: true })] },
      'GET /whatsapp/conversations/w2': thread({ id: 'w2', person: null, name: 'Sender', profileName: 'Sender Name', links: { registration: false, agreement: false, referral_terms: false } }),
      'POST /whatsapp/conversations/w2/call': { callRecordId: 'c1', callCode: 'CL-00001' },
      'POST /whatsapp/conversations/w2/registration-prefill': { name: 'Sender Name', heardFrom: 'whatsapp', maskedPhone: '98765 43210', prefillRef: 'ref-abc' },
      'POST /whatsapp/conversations/w2/link': { linked: true },
      'POST /whatsapp/conversations/w2/send-link': apiError(409, 'Register them first: this link needs their record.'),
    });
    const staff = signInAs('call_agent');
    localStorage.removeItem(draftKey('job-seeker', staff.id));
    render('/call-agent/whatsapp?c=w2');
    await openActions();
    await userEvent.click(await screen.findByRole('button', { name: /Call now/ }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w2/call')).toHaveLength(1));
    expect(await screen.findByText('Calling: your phone rings first')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Job seeker' }));
    // The form opens in a panel NEXT to the chat (the chat stays), seeded with the name, "whatsapp" and the whole number.
    expect(await screen.findByText('Form: job seeker · Sender Name · 9876543210 · whatsapp')).toBeInTheDocument();
    expect(screen.getByLabelText('Your reply')).toBeInTheDocument();
    expect(screen.queryByTestId('navigated-away')).not.toBeInTheDocument();
    expect(readDraft<Record<string, unknown>>(draftKey('job-seeker', staff.id))).toEqual({ name: 'Sender Name', heardFrom: 'whatsapp', mobile: '9876543210', prefillRef: 'ref-abc' });
    // Saved: the new record is linked to this chat with its code, and the panel says so.
    await userEvent.click(screen.getByRole('button', { name: 'Stub save' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w2/link')[0]!.body).toEqual({ code: 'JS-00099' }));
    expect(await screen.findByText('Saved JS-00099 · linked to this chat')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open registration page' })).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('complementary', { name: 'Register job seeker' })).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('complementary', { name: 'Register job seeker' })).not.toBeInTheDocument();
  });

  it('21 Dec 2026: "Register as job seeker" / "Register as business" sit in the chat header of an unlinked chat; a linked chat has neither', async () => {
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [row({ id: 'w2', name: 'Sender', subjectCode: null, isNew: true })] },
      'GET /whatsapp/conversations/w2': thread({ id: 'w2', person: null, name: 'Sender', profileName: 'Sender Name', links: { registration: false, agreement: false, referral_terms: false } }),
      'POST /whatsapp/conversations/w2/registration-prefill': { name: 'Meena', businessName: 'Sri Sai Restaurant', heardFrom: 'whatsapp', maskedPhone: '98765 43210', prefillRef: 'ref-b' },
      'POST /whatsapp/conversations/w2/link': { linked: true },
    });
    const staff = signInAs('call_agent');
    localStorage.removeItem(draftKey('business', staff.id));
    const first = render('/call-agent/whatsapp?c=w2');
    expect(await screen.findByRole('button', { name: 'Register as job seeker' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Register as business' }));
    expect(await screen.findByText('Form: business · Meena · Sri Sai Restaurant · 9876543210')).toBeInTheDocument();
    expect(screen.getByLabelText('Your reply')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Stub save' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w2/link')[0]!.body).toEqual({ code: 'BZ-00099' }));
    expect(await screen.findByText('Saved BZ-00099 · linked to this chat')).toBeInTheDocument();
    first.unmount();

    mockApi({
      'GET /whatsapp/conversations': { rows: [row()] },
      'GET /whatsapp/conversations/w1': thread(),
    });
    render('/call-agent/whatsapp?c=w1');
    expect(await screen.findByLabelText('Your reply')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register as job seeker' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register as business' })).not.toBeInTheDocument();
  });

  it('21 Dec 2026: a failed link keeps the saved code visible and offers to link again', async () => {
    let attempts = 0;
    mockApi({
      'GET /whatsapp/conversations': { rows: [row({ id: 'w2', name: 'Sender', subjectCode: null, isNew: true })] },
      'GET /whatsapp/conversations/w2': thread({ id: 'w2', person: null, name: 'Sender', links: { registration: false, agreement: false, referral_terms: false } }),
      'POST /whatsapp/conversations/w2/registration-prefill': { name: 'Sender', heardFrom: 'whatsapp', maskedPhone: '98765 43210', prefillRef: 'r' },
      'POST /whatsapp/conversations/w2/link': () => {
        attempts += 1;
        if (attempts === 1) return apiError(409, 'That record has another number');
        return { linked: true };
      },
    });
    signInAs('call_agent');
    render('/call-agent/whatsapp?c=w2&reg=job');
    await userEvent.click(await screen.findByRole('button', { name: 'Stub save' }));
    expect(await screen.findByText('Saved JS-00099, but it is not linked to this chat yet')).toBeInTheDocument();
    expect(screen.getByText('That record has another number')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Link to this chat' }));
    expect(await screen.findByText('Saved JS-00099 · linked to this chat')).toBeInTheDocument();
  });

  it('16 Dec 2026: a new person who answered the details bot shows a "Details from the bot" card, the bot\'s messages are marked, and Register as Business uses the business name', async () => {
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [row({ id: 'w3', name: 'Sender', subjectCode: null, isNew: true })] },
      'GET /whatsapp/conversations/w3': thread({
        id: 'w3', person: null, name: 'Sender', profileName: 'Sender Name', links: { registration: false, agreement: false, referral_terms: false },
        botDetails: { lookingFor: 'staff', name: 'Meena Rao', workOrBusiness: 'Sri Sai Restaurant', staffNeeded: '3 cooks', area: 'Jayanagar', finished: true },
        messages: [
          { id: 'b1', direction: 'out', kind: 'bot', text: 'Welcome to Laboura! Are you looking for a job or looking for staff? Reply 1 for a job, 2 for staff.', templateName: 'bot', status: 'sent', at: '2026-11-11T05:00:00Z', by: 'Laboura' },
          { id: 'm1', direction: 'in', kind: 'text', text: '2', templateName: null, status: 'received', at: '2026-11-11T05:01:00Z', by: null },
        ],
      }),
      'POST /whatsapp/conversations/w3/registration-prefill': { name: 'Meena Rao', businessName: 'Sri Sai Restaurant', heardFrom: 'whatsapp', maskedPhone: '98765 43210', prefillRef: 'ref-bot' },
    });
    const staff = signInAs('call_agent');
    localStorage.removeItem(draftKey('business', staff.id));
    render('/call-agent/whatsapp?c=w3');
    const card = await screen.findByRole('region', { name: 'Details from the bot' });
    expect(within(card).getByText('Staff')).toBeInTheDocument();
    expect(within(card).getByText('Meena Rao')).toBeInTheDocument();
    expect(within(card).getByText('Business')).toBeInTheDocument();
    expect(within(card).getByText('Sri Sai Restaurant')).toBeInTheDocument();
    expect(within(card).getByText('3 cooks')).toBeInTheDocument();
    expect(within(card).getByText('Jayanagar')).toBeInTheDocument();
    expect(within(card).queryByText('The bot is still asking its questions.')).not.toBeInTheDocument();
    expect(screen.getByText(/Details bot/)).toBeInTheDocument();
    await openActions();
    await userEvent.click(screen.getByRole('button', { name: 'Business' }));
    expect(await screen.findByText('Form: business · Meena Rao · Sri Sai Restaurant · 9876543210')).toBeInTheDocument();
    expect(api.calls('POST /whatsapp/conversations/w3/registration-prefill')).toHaveLength(1);
    expect(readDraft<Record<string, unknown>>(draftKey('business', staff.id))).toEqual({
      contactName: 'Meena Rao', boardName: 'Sri Sai Restaurant', heardFrom: 'whatsapp', mobile: '9876543210', prefillRef: 'ref-bot',
    });
  });

  it('no card when the bot asked nothing, and a card that says the bot is still asking while it is', async () => {
    mockApi({
      'GET /whatsapp/conversations': { rows: [row()] },
      'GET /whatsapp/conversations/w1': thread({ botDetails: null }),
    });
    signInAs('call_agent');
    const first = render('/call-agent/whatsapp?c=w1');
    expect(await screen.findByRole('link', { name: 'Open JS-00012' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Details from the bot' })).not.toBeInTheDocument();
    first.unmount();
    mockApi({
      'GET /whatsapp/conversations': { rows: [row()] },
      'GET /whatsapp/conversations/w1': thread({ botDetails: { lookingFor: 'job', name: 'Ravi', workOrBusiness: null, staffNeeded: null, area: null, finished: false } }),
    });
    render('/call-agent/whatsapp?c=w1');
    const card = await screen.findByRole('region', { name: 'Details from the bot' });
    expect(within(card).getByText('A job')).toBeInTheDocument();
    expect(within(card).getByText('The bot is still asking its questions.')).toBeInTheDocument();
  });

  it('partner leads: register fills "referred by" with the partner, then close with an outcome', async () => {
    const api = mockApi({
      'GET /referral-leads': {
        rows: [{
          id: 'l1', name: 'Manju Nath', phone: '******4455', lookingFor: 'job', area: 'JP Nagar', note: null, source: 'link', status: 'open', outcome: null,
          createdAt: '2026-11-11T04:00:00Z', partner: { id: 'rf1', code: 'RF-00007', name: 'Suresh Babu' }, assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' }, alreadyRegistered: null,
        }],
      },
      'POST /referral-leads/l1/outcome': { closed: true },
      'POST /referral-leads/l1/call': { callRecordId: 'c2', callCode: 'CL-00002' },
      'POST /referral-leads/l1/registration-prefill': { name: 'Manju Nath', heardFrom: 'referral_partner', maskedPhone: '******4455', prefillRef: 'ref-lead', referredBy: { id: 'rf1', code: 'RF-00007', name: 'Suresh Babu' }, lookingFor: 'job' },
    });
    const staff = signInAs('call_agent');
    localStorage.removeItem(draftKey('job-seeker', staff.id));
    render('/call-agent/whatsapp?tab=leads');
    expect(await screen.findByText('Manju Nath')).toBeInTheDocument();
    expect(screen.getByText('From partner RF-00007 · Suresh Babu')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Close lead'), 'not_interested');
    await userEvent.click(screen.getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(api.calls('POST /referral-leads/l1/outcome')[0]!.body).toEqual({ outcome: 'not_interested' }));
    await userEvent.click(screen.getByRole('button', { name: /Call/ }));
    await waitFor(() => expect(api.calls('POST /referral-leads/l1/call')).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Register job seeker' }));
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
    expect(readDraft<Record<string, unknown>>(draftKey('job-seeker', staff.id))).toEqual({
      name: 'Manju Nath', heardFrom: 'referral_partner', prefillRef: 'ref-lead', referredBy: { id: 'rf1', code: 'RF-00007', name: 'Suresh Babu' },
    });
  });

  describe('seniors (owner decision 1 Dec)', () => {
    const overview = {
      waiting: 3,
      agents: [
        { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair', onShift: true, open: 4, waiting: 1 },
        { id: 'staff-off', code: 'CA-0050', name: 'Arun Gowda', onShift: false, open: 0, waiting: 0 },
        { id: 'staff-on', code: 'CA-0051', name: 'Kavya Rao', onShift: true, open: 2, waiting: 0 },
      ],
    };

    it('a Team Lead sees whose chat it is, replies with no Take or Call, opens the profile in his portal, and reassigns to an on-shift agent first', async () => {
      const api = mockApi({
        'GET /whatsapp/conversations': { rows: [row(), row({ id: 'w2', name: 'Lakshmi', assignedTo: null, waitingSince: null })] },
        'GET /whatsapp/conversations/w1': thread({ messages: [
          ...thread().messages,
          { id: 'm2', direction: 'out', kind: 'text', text: 'Calling you soon', templateName: null, status: 'sent', at: '2026-11-11T05:05:00Z', by: 'Ravi Shankar' },
        ] }),
        'GET /whatsapp/overview': overview,
        'POST /whatsapp/conversations/w1/reply': { sent: true },
        'POST /whatsapp/conversations/w1/assign': { assigned: true, staffCode: 'CA-0051' },
      });
      signInAs('team_lead');
      renderScreen(<WhatsAppTab />, { portal: 'team-lead', path: '/team-lead/whatsapp', now: NOW });

      expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
      expect(screen.getByText('With Deepa Nair')).toBeInTheDocument();
      expect(screen.getByText('Not assigned')).toBeInTheDocument();
      // 5 Dec: seniors see Partner leads too (the "partner lead waiting" bell opens it).
      expect(screen.getByRole('tab', { name: 'Partner leads' })).toBeInTheDocument();
      // The sidebar shows how many chats are waiting.
      // 21 Dec 2026: the Team Lead portal also has a phone bottom bar with a WhatsApp link; this is the menu's item.
      const navItem = await within(screen.getByRole('navigation', { name: 'Main' })).findByRole('link', { name: /WhatsApp/ });
      await waitFor(() => expect(navItem).toHaveTextContent('3'));

      await userEvent.click(screen.getByRole('button', { name: /Ravi Kumar/ }));
      expect(await screen.findByRole('link', { name: 'Open JS-00012' })).toHaveAttribute('href', '/team-lead/job-seekers/js1');
      expect(within(screen.getByRole('list', { name: 'Ravi Kumar' })).getByText(/Ravi Shankar/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Take it' })).not.toBeInTheDocument();

      await userEvent.type(screen.getByLabelText('Your reply'), 'Your agent will call you');
      await userEvent.click(screen.getByRole('button', { name: 'Send' }));
      await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/reply')[0]!.body).toEqual({ text: 'Your agent will call you' }));

      await openActions();
      expect(screen.queryByRole('button', { name: /Call now/ })).not.toBeInTheDocument();
      const picker = screen.getByLabelText('Give this chat to');
      const options = Array.from(picker.querySelectorAll('option')).map((o) => o.textContent).filter((x) => x && !/choose|select/i.test(x));
      // Deepa already has it; on-shift agents come first, the one with fewer open chats on top.
      expect(options.filter((o) => /CA-/.test(o!))).toEqual(['Kavya Rao (CA-0051) · on shift · 2 open', 'Arun Gowda (CA-0050) · off shift · 0 open']);
      await userEvent.selectOptions(picker, 'staff-on');
      await userEvent.click(screen.getByRole('button', { name: 'Reassign' }));
      await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/assign')[0]!.body).toEqual({ staffId: 'staff-on' }));
      expect(await screen.findByText('Given to Kavya Rao')).toBeInTheDocument();
    });

    it('says the only call agent already has the chat, not "no call agents" (B6, 5 Dec)', async () => {
      mockApi({
        'GET /whatsapp/conversations': { rows: [row()] },
        'GET /whatsapp/conversations/w1': thread(),
        'GET /whatsapp/overview': { waiting: 1, agents: [overview.agents[0]] },
      });
      signInAs('team_lead');
      renderScreen(<WhatsAppTab />, { portal: 'team-lead', path: '/team-lead/whatsapp?c=w1', route: '/team-lead/whatsapp', now: NOW });
      await openActions();
      expect(await screen.findByText('Deepa Nair already has this chat and is the only call agent who can take it.')).toBeInTheDocument();
      expect(screen.queryByText('No call agents to give it to.')).not.toBeInTheDocument();
    });

    it('the CEO opens a business chat\'s profile in the CEO portal', async () => {
      mockApi({
        'GET /whatsapp/conversations': { rows: [row({ subjectType: 'business', subjectCode: 'BZ-00003', name: 'Hotel Sagar' }), row({ id: 'w2', name: null, subjectCode: null, isNew: true })] },
        'GET /whatsapp/conversations/w1': thread({ name: 'Hotel Sagar', person: { type: 'business', id: 'bz3', code: 'BZ-00003', name: 'Hotel Sagar' } }),
        'GET /whatsapp/overview': overview,
      });
      signInAs('ceo');
      renderScreen(<WhatsAppTab />, { portal: 'ceo', path: '/ceo/whatsapp?c=w1', route: '/ceo/whatsapp', now: NOW });
      expect(await screen.findByRole('link', { name: 'Open BZ-00003' })).toHaveAttribute('href', '/ceo/businesses/bz3');
    });

    it('a new contact: a senior links a record, replies and registers the person (the form asks who will handle it), but has no Call button', async () => {
      mockApi({
        'GET /whatsapp/conversations': { rows: [row({ id: 'w2', name: null, subjectCode: null, isNew: true })] },
        'GET /whatsapp/conversations/w2': thread({ id: 'w2', person: null, name: null, profileName: 'Manoj', links: { registration: false, agreement: false, referral_terms: false } }),
        'GET /whatsapp/overview': overview,
      });
      signInAs('manager');
      renderScreen(<WhatsAppTab />, { portal: 'manager', path: '/manager/whatsapp?c=w2', route: '/manager/whatsapp', now: NOW });
      expect(await screen.findByLabelText('Your reply')).toBeInTheDocument();
      await openActions();
      expect(screen.queryByRole('button', { name: /Call now/ })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Job seeker' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Business' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Link' })).toBeInTheDocument();
    });
  });
});

describe('22 Dec 2026: next steps beside a linked chat', () => {
  it('the heading of a business chat lists its vacancies with the pay; one with none says so', async () => {
    const vac = (over: object) => ({ id: 'v1', code: 'VC-1', tradeSkill: 'Cook', headcount: 1, salaryMinPaise: 2500000, salaryMaxPaise: 3500000, salaryPeriod: 'monthly', status: 'open', ...over });
    const show = (vacancies: object[]) => {
      mockApi({
        'GET /whatsapp/conversations': { rows: [row({ subjectType: 'business', subjectCode: 'BZ-00003', name: 'Hotel Sagar' })] },
        'GET /whatsapp/conversations/w1': thread({ name: 'Hotel Sagar', person: { type: 'business', id: 'bz3', code: 'BZ-00003', name: 'Hotel Sagar' }, vacancies }),
        'GET /whatsapp/overview': { waiting: 0, agents: [] },
      });
      signInAs('ceo');
      return renderScreen(<WhatsAppTab />, { portal: 'ceo', path: '/ceo/whatsapp?c=w1', route: '/ceo/whatsapp', now: NOW });
    };
    const first = show([vac({}), vac({ id: 'v2', tradeSkill: 'Helper', headcount: 2, salaryMinPaise: null, salaryMaxPaise: null, status: 'draft' })]);
    const list = await screen.findByTestId('chat-vacancies');
    expect(list).toHaveTextContent('1 Cook · ₹25,000–35,000 a month Open');
    expect(list).toHaveTextContent('2 Helper · salary not given Not open yet');
    expect(screen.getByRole('link', { name: /1 Cook/ })).toHaveAttribute('href', '/ceo/vacancies/v1');
    first.unmount();
    show([]);
    expect(await screen.findByTestId('chat-vacancies')).toHaveTextContent('No vacancy saved for this business yet');
  });

  it.each([['ceo', 'ceo'], ['team_lead', 'team-lead'], ['call_agent', 'call-agent']] as const)('%s: a job seeker chat opens the consent and payment links beside it', async (role, portal) => {
    mockApi({
      'GET /whatsapp/conversations': { rows: [row()] },
      'GET /whatsapp/conversations/w1': thread({ person: { type: 'job_seeker', id: 'js1', code: 'JS-00001', name: 'Ravi' } }),
      'GET /whatsapp/overview': { waiting: 0, agents: [] },
      'GET /job-seekers/js1/pay-links': jobSeekerLinks(),
    });
    signInAs(role);
    renderScreen(<WhatsAppTab />, { portal, path: `/${portal}/whatsapp?c=w1`, route: `/${portal}/whatsapp`, now: NOW });
    await userEvent.click(await screen.findByRole('button', { name: 'Consent and payment links' }));
    expect(await screen.findByTestId('pay-link-first')).toBeInTheDocument();
    expect(screen.getByTestId('pay-link-consent')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /copy/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add vacancy' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Your reply')).toBeInTheDocument();
  });

  it('the CEO adds a vacancy beside a business chat: that business is filled in and he picks the agent', async () => {
    mockApi({
      'GET /whatsapp/conversations': { rows: [row({ subjectType: 'business', subjectCode: 'BZ-00003', name: 'Hotel Sagar' })] },
      'GET /whatsapp/conversations/w1': thread({ name: 'Hotel Sagar', person: { type: 'business', id: 'bz3', code: 'BZ-00003', name: 'Hotel Sagar' } }),
      'GET /whatsapp/overview': { waiting: 0, agents: [] },
      'GET /register-for-agent/agents': { rows: [{ id: 'a1', code: 'E1', name: 'Asha', role: 'call_agent' }] },
      'GET /screens/call-registration/businesses': [{ id: 'bz3', code: 'BZ-00003', name: 'Hotel Sagar', locality: 'JP Nagar', verificationStatus: 'verified', canShowCandidates: true, contactName: null, contactRole: null, branches: [] }],
      'GET /businesses/bz3/shifts': [],
      'GET /trades': [],
    });
    signInAs('ceo');
    renderScreen(<WhatsAppTab />, { portal: 'ceo', path: '/ceo/whatsapp?c=w1', route: '/ceo/whatsapp', now: NOW });
    await userEvent.click(await screen.findByRole('button', { name: 'Add vacancy' }));
    expect(await screen.findByText(/Hotel Sagar · JP Nagar/)).toBeInTheDocument();
    expect(screen.getByTestId('handled-by')).toBeInTheDocument();
    expect(screen.getByLabelText('Your reply')).toBeInTheDocument();
  });
});

describe('C2-25: chat dates and waiting time (CEO check 5 Dec 2026)', () => {
  it('an older message shows its date; the wait counts from the last unanswered message', async () => {
    const { chatTime, waitedText } = await import('./index');
    const now = new Date('2026-12-05T10:00:00Z');
    expect(chatTime('2026-11-30T18:45:00Z', now)).toBe('1 Dec 12:15 AM');
    expect(chatTime('2026-12-05T09:00:00Z', now)).toBe('2:30 PM');
    expect(waitedText('2026-11-30T18:45:00Z', now)).toBe('4 days');
    expect(waitedText('2026-12-05T09:48:00Z', now)).toBe('12 min');
    expect(waitedText('2026-12-05T06:55:00Z', now)).toBe('3 h 5 min');
    expect(waitedText(null, now)).toBeNull();
  });

  it('owner, 22 Dec 2026: a second reply typed while the first is still going is not lost: it goes right after', async () => {
    const waiting: Array<(v: unknown) => void> = [];
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [row()] },
      'GET /whatsapp/conversations/w1': thread(),
      'POST /whatsapp/conversations/w1/reply': () => new Promise((done) => { waiting.push(done); }),
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
    });
    signInAs('call_agent');
    render('/call-agent/whatsapp?c=w1');
    const box = await screen.findByLabelText('Your reply');
    await userEvent.type(box, 'First{Enter}');
    await waitFor(() => expect(waiting).toHaveLength(1));
    await userEvent.clear(box);
    await userEvent.type(box, 'Second{Enter}');
    expect(waiting).toHaveLength(1);
    waiting[0]({ sent: true });
    await waitFor(() => expect(waiting).toHaveLength(2));
    expect(api.calls('POST /whatsapp/conversations/w1/reply').map((c) => (c.body as { text: string }).text)).toEqual(['First', 'Second']);
    waiting[1]({ sent: true });
    await waitFor(() => expect(box).toHaveValue(''));
    expect(waiting).toHaveLength(2);
  });
});
