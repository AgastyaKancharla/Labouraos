import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { portalByKey } from '../../../portals';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import PPBusiness from '../PP-Business/index';
import PPPerson from '../PP-Person/index';
import PPPhone from '../PP-Phone/index';
import type { TimelineEvent, TimelineHeader, TimelinePage } from './api';
import { lineOf } from './Timeline';
import { businessLinks, off } from '../PayLinks/testData';

const header = (over: Partial<TimelineHeader> = {}): TimelineHeader => ({
  kind: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar', phone: '98765 43210', trade: 'cook', area: 'JP Nagar', status: 'consented',
  stage: { label: 'Paid ₹99', consented: true, paid99: true, paid499: false, agreementSigned: null }, owner: { id: 's1', name: 'Asha Rao' },
  lastContactAt: '2026-12-22T05:00:00Z', lastContactVia: 'call', chat: { id: 'w1', with: 'Asha Rao', readable: true }, registeredAs: null,
  details: [{ label: 'Trades', value: 'cook (3 y)' }, { label: 'Registered by', value: 'Asha Rao' }], seesMoney: false, ...over,
});

const events: TimelineEvent[] = [
  { kind: 'call_request', id: 'r1', at: '2026-12-22T09:00:00Z', status: 'open', note: 'Wants a call', staffName: 'Sana', reachedAt: null },
  { kind: 'link', id: 'l1', at: '2026-12-22T08:00:00Z', purpose: 'registration', label: 'Consent link', staffName: 'Asha Rao', copied: false, state: 'finished', opened: true, openedAt: '2026-12-22T08:05:00Z', finished: true, finishedAt: '2026-12-22T08:10:00Z' },
  { kind: 'payment', id: 'p1', at: '2026-12-22T07:00:00Z', type: 'activation', label: '₹99 payment', state: 'received' },
  { kind: 'message', id: 'm1', at: '2026-12-22T06:00:00Z', direction: 'out', by: 'automatic', staffName: null, text: 'Please register', templateName: 'consent_link', media: null, status: 'delivered', failed: false },
  { kind: 'call', id: 'c1', at: '2026-12-22T05:00:00Z', direction: 'out', answered: true, durationSec: 250, staffName: 'Asha Rao', recording: true, outcome: 'Registered / link sent', ownPhone: false },
  { kind: 'missed', id: 'x1', at: '2026-12-21T05:00:00Z', rings: 3, firstAt: '2026-12-21T04:50:00Z', status: 'completed', staffName: 'Asha Rao', calledBackAt: '2026-12-21T05:20:00Z' },
];
const page = (over: Partial<TimelinePage> = {}): TimelinePage => ({ header: header(), filter: 'all', events, hasMore: false, nextCursor: null, ...over });

describe('Person page', () => {
  it('shows the top block in words, one row of buttons and the timeline, with no rupee amount', async () => {
    mockApi({ 'GET /person-timeline/job-seekers/js1': page(), 'GET /profile-stuck': { kind: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar', owner: null, step: 'payment', state: 'not_started', reason: null, waitingForTeamLead: false, actions: [] } });
    signInAs('call_agent');
    renderScreen(<PPPerson />, { portal: 'call-agent', path: '/call-agent/person/js1', route: '/call-agent/person/:id' });
    const top = await screen.findByTestId('person-top');
    expect(within(top).getByText('Ravi Kumar')).toBeInTheDocument();
    expect(within(top).getByText('JS-00012')).toBeInTheDocument();
    expect(within(top).getByText('Consented')).toBeInTheDocument();
    expect(within(top).getByText('₹99 paid')).toBeInTheDocument();
    expect(within(top).getByText('₹499 not paid')).toBeInTheDocument();
    expect(within(top).getByTestId('fact-phone')).toHaveTextContent('98765 43210');
    expect(within(top).getByText('cook')).toBeInTheDocument();
    expect(within(top).getByText('JP Nagar')).toBeInTheDocument();
    expect(within(top).getByText('Asha Rao', { selector: 'dd' })).toBeInTheDocument();
    const row = screen.getByTestId('person-buttons');
    expect(within(row).getByTestId('person-call')).toBeInTheDocument();
    expect(within(row).getByTestId('person-whatsapp')).toHaveAttribute('href', expect.stringContaining('c=w1'));
    expect(within(row).getByTestId('person-ask-call-team')).toBeInTheDocument();
    expect(await screen.findByTestId('manual-hit')).toBeInTheDocument(); // 26 Dec 2026: "Add hit" on a job seeker's page
    const list = await screen.findByTestId('timeline');
    expect(within(list).getAllByTestId(/^event-/).map((e) => e.getAttribute('data-testid'))).toEqual(['event-call_request', 'event-link', 'event-payment', 'event-message', 'event-call', 'event-missed']);
    expect(within(list).getByText('Consent link sent by Asha Rao')).toBeInTheDocument();
    expect(within(list).getByText(/finished, /)).toBeInTheDocument();
    expect(within(list).getByText('Missed call, rang 3 times')).toBeInTheDocument();
    expect(within(list).getByText(/4 min 10 s · recording: yes · outcome: Registered/)).toBeInTheDocument();
    // The payment says received; there is no amount line for this login.
    expect(within(within(list).getByTestId('event-payment')).queryByText(/^₹[\d,]+$/)).toBeNull();
    expect(within(list).getByTestId('event-payment')).toHaveTextContent('₹99 payment: received');
    expect(screen.getByTestId('person-details')).toHaveTextContent('cook (3 y)');
    expect(screen.getByTestId('open-full-profile')).toHaveAttribute('href', expect.stringContaining('/call-agent/people/js1'));
  });

  it('asks the call team to ring from the page', async () => {
    const api = mockApi({
      'GET /person-timeline/job-seekers/js1': page(),
      'GET /profile-stuck': { kind: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar', owner: null, step: 'complete', state: 'done', reason: null, waitingForTeamLead: false, actions: [] },
      'POST /call-requests': { id: 'cr1', alreadyAsked: false, requestedAt: '2026-12-22T09:00:00Z' },
    });
    signInAs('call_agent');
    renderScreen(<PPPerson />, { portal: 'call-agent', path: '/call-agent/person/js1', route: '/call-agent/person/:id' });
    await userEvent.click(await screen.findByTestId('person-ask-call-team'));
    await waitFor(() => expect(api.calls('POST /call-requests')[0]!.body).toEqual({ conversationId: 'w1' }));
  });

  it('the filters ask the server for Calls, Chats, Links and Payments', async () => {
    const api = mockApi({
      'GET /person-timeline/job-seekers/js1': ({ url }: { url: URL }) => page({ filter: url.searchParams.get('filter') as 'all', events: url.searchParams.get('filter') === 'links' ? [events[1]!] : events }),
      'GET /profile-stuck': { kind: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar', owner: null, step: 'complete', state: 'done', reason: null, waitingForTeamLead: false, actions: [] },
    });
    signInAs('call_agent');
    renderScreen(<PPPerson />, { portal: 'call-agent', path: '/call-agent/person/js1', route: '/call-agent/person/:id' });
    await screen.findByTestId('timeline');
    for (const id of ['calls', 'chats', 'links', 'payments']) expect(screen.getByTestId(`filter-${id}`)).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('filter-links'));
    await waitFor(() => expect(screen.getAllByTestId(/^event-/)).toHaveLength(1));
    expect(api.calls('GET /person-timeline/job-seekers/js1').some((c) => c.query.get('filter') === 'links')).toBe(true);
  });

  it('pages older rows with Show older', async () => {
    const api = mockApi({
      'GET /person-timeline/job-seekers/js1': ({ url }: { url: URL }) => (url.searchParams.get('cursor') ? page({ events: [events[5]!], hasMore: false }) : page({ events: [events[0]!], hasMore: true, nextCursor: '1_x' })),
      'GET /profile-stuck': { kind: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar', owner: null, step: 'complete', state: 'done', reason: null, waitingForTeamLead: false, actions: [] },
    });
    signInAs('call_agent');
    renderScreen(<PPPerson />, { portal: 'call-agent', path: '/call-agent/person/js1', route: '/call-agent/person/:id' });
    await userEvent.click(await screen.findByTestId('timeline-more'));
    await waitFor(() => expect(screen.getAllByTestId(/^event-/)).toHaveLength(2));
    expect(api.calls('GET /person-timeline/job-seekers/js1').some((c) => c.query.get('cursor') === '1_x')).toBe(true);
  });

  it('a chat with another agent has no WhatsApp button, only who has it; the CEO sees amounts', async () => {
    mockApi({
      'GET /person-timeline/job-seekers/js1': page({ header: header({ chat: { id: null, with: 'Sathya', readable: false }, seesMoney: true }), events: [{ kind: 'payment', id: 'p2', at: '2026-12-22T07:00:00Z', type: 'activation', label: '₹499 payment', state: 'received', amountPaise: 49900 }] }),
      'GET /profile-stuck': { kind: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar', owner: null, step: 'complete', state: 'done', reason: null, waitingForTeamLead: false, actions: [] },
    });
    signInAs('ceo');
    renderScreen(<PPPerson />, { portal: 'ceo', path: '/ceo/person/js1', route: '/ceo/person/:id' });
    expect(await screen.findByTestId('chat-with')).toHaveTextContent('Chat is with Sathya');
    expect(screen.queryByTestId('person-whatsapp')).toBeNull();
    expect(screen.queryByTestId('person-ask-call-team')).toBeNull();
    expect(screen.queryByTestId('person-call')).toBeNull();
    expect(screen.getByTestId('event-payment')).toHaveTextContent('₹499');
    expect(screen.getByTestId('open-full-profile')).toHaveAttribute('href', expect.stringContaining('/ceo/job-seekers/js1'));
  });

  it('App sign-in help is a button for the CEO, Manager and Team Lead, with no number in its address; a call agent has none', async () => {
    const stuck = { kind: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar', owner: null, step: 'complete', state: 'done', reason: null, waitingForTeamLead: false, actions: [] };
    const cases = [['ceo', 'ceo'], ['manager', 'manager'], ['team_lead', 'team-lead'], ['call_agent', 'call-agent']] as const;
    for (const [role, portal] of cases) {
      mockApi({ 'GET /person-timeline/job-seekers/js1': page(), 'GET /profile-stuck': stuck });
      signInAs(role);
      const view = renderScreen(<PPPerson />, { portal, path: `/${portal}/person/js1`, route: `/${portal}/person/:id` });
      await screen.findByTestId('person-buttons');
      if (role === 'call_agent') expect(screen.queryByTestId('person-app-sign-in')).toBeNull();
      else expect(screen.getByTestId('person-app-sign-in')).toHaveAttribute('href', `/${portal}/app-sign-in-help`);
      view.unmount();
    }
  });
});

describe('Business page', () => {
  it('shows the agreement and ₹499 stage, the business link buttons and the timeline', async () => {
    mockApi({
      'GET /person-timeline/businesses/b1': page({ header: header({ kind: 'business', id: 'b1', code: 'BZ-00003', name: 'Sri Sai Tea', trade: 'cook', stage: { label: 'Agreement signed', consented: null, paid99: null, paid499: false, agreementSigned: true } }), events: [events[1]!] }),
      'GET /businesses/b1/pay-links': businessLinks({ firstHire: off, atSelection: [], guaranteeUpgrade: null }),
      'GET /profile-stuck': { kind: 'business', id: 'b1', code: 'BZ-00003', name: 'Sri Sai Tea', owner: null, step: 'complete', state: 'done', reason: null, waitingForTeamLead: false, actions: [] },
      'GET /businesses/b1/journey': { businessId: 'b1', active: true, done: false, current: 'pay', index: 3, total: 4, ownerIsOn: 'Pay ₹499', stepLabel: 'Pay', canResend: true, linkState: 'live', linkSentAt: '2026-12-22T05:00:00Z', coveredVacancyIds: [], hidesFirstHireLink: false },
    });
    signInAs('call_agent');
    renderScreen(<PPBusiness />, { portal: 'call-agent', path: '/call-agent/business-page/b1', route: '/call-agent/business-page/:id' });
    const top = await screen.findByTestId('person-top');
    expect(within(top).getByText('Agreement signed')).toBeInTheDocument();
    expect(within(top).getByText('₹499 not paid')).toBeInTheDocument();
    expect(await screen.findByTestId('pay-link-agreement')).toHaveTextContent('Send agreement link');
    expect(screen.queryByRole('button', { name: /copy link/i })).not.toBeInTheDocument();
    expect(screen.getByTestId('open-full-profile')).toHaveAttribute('href', expect.stringContaining('/call-agent/people/b1'));
    expect(screen.queryByTestId('manual-hit')).toBeNull(); // no hit button on a business
  });
});

describe('Caller page (a number nobody registered)', () => {
  it('shows the timeline of the number and a note when the number is saved now', async () => {
    const api = mockApi({
      'GET /person-timeline/phone': page({ header: header({ kind: 'phone', id: null, code: null, name: null, stage: null, owner: null, chat: null, details: [], registeredAs: { kind: 'job_seeker', id: 'js9', code: 'JS-00090', name: 'Mohan' } }), events: [events[5]!] }),
    });
    signInAs('call_agent');
    renderScreen(<PPPhone />, { portal: 'call-agent', path: '/call-agent/caller?phone=%2B919876543210', route: '/call-agent/caller' });
    const note = await screen.findByTestId('registered-as');
    expect(note).toHaveTextContent('Mohan (JS-00090)');
    expect(within(note).getByRole('link', { name: 'Open their page' })).toHaveAttribute('href', expect.stringContaining('/call-agent/person/js9'));
    expect(api.calls('GET /person-timeline/phone')[0]!.query.get('phone')).toBe('+919876543210');
  });
});

describe('Timeline wording', () => {
  it('says who sent a message, a failed one and an unanswered call in plain words', () => {
    expect(lineOf({ kind: 'message', id: 'a', at: '2026-12-22T06:00:00Z', direction: 'in', by: 'customer', staffName: null, text: 'Hi', templateName: null, media: null, status: 'received', failed: false }).title).toBe('Person: Hi');
    expect(lineOf({ kind: 'message', id: 'a', at: '2026-12-22T06:00:00Z', direction: 'out', by: 'bot', staffName: null, text: 'Name?', templateName: null, media: null, status: 'failed', failed: true })).toMatchObject({ title: 'Bot: Name?', detail: 'not delivered', tone: 'bad' });
    expect(lineOf({ kind: 'call', id: 'a', at: '2026-12-22T06:00:00Z', direction: 'in', answered: false, durationSec: 0, staffName: null, recording: false, outcome: null, ownPhone: false }).title).toBe('Incoming call: not answered');
    expect(lineOf({ kind: 'link', id: 'a', at: '2026-12-22T06:00:00Z', purpose: 'registration', label: '₹99 payment link', staffName: null, copied: false, state: 'opened', opened: true, openedAt: null, finished: false, finishedAt: null })).toMatchObject({ title: '₹99 payment link sent (automatic)', detail: 'opened, not finished', tone: 'warn' });
  });
});

describe('Delete profile on the person and business pages', () => {
  const stuck = { kind: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar', owner: null, step: 'complete', state: 'done', reason: null, waitingForTeamLead: false, actions: [] };

  it('the CEO and Manager get "Delete profile", a call agent and Team Lead get "Ask to delete", in the row of buttons', async () => {
    for (const [role, portal, label] of [['ceo', 'ceo', 'Delete profile'], ['manager', 'manager', 'Delete profile'], ['call_agent', 'call-agent', 'Ask to delete'], ['team_lead', 'team-lead', 'Ask to delete']] as const) {
      mockApi({ 'GET /person-timeline/job-seekers/js1': page(), 'GET /profile-stuck': stuck });
      signInAs(role);
      const view = renderScreen(<PPPerson />, { portal, path: `/${portal}/person/js1`, route: `/${portal}/person/:id` });
      const row = await screen.findByTestId('person-buttons');
      expect(within(row).getByRole('button', { name: label })).toBeInTheDocument();
      view.unmount();
    }
  });

  it('a business page has it too, with the business code', async () => {
    mockApi({
      'GET /person-timeline/businesses/b1': page({ header: header({ kind: 'business', id: 'b1', code: 'BZ-00031', name: 'Sri Sai Tea Stall', chat: null }) }),
      'GET /profile-stuck': { ...stuck, kind: 'business', id: 'b1', code: 'BZ-00031' },
      'GET /businesses/b1/journey': { businessId: 'b1', active: false, done: true, current: null, index: 0, total: 0, ownerIsOn: '', stepLabel: '', canResend: false, linkState: 'none', linkSentAt: null, coveredVacancyIds: [], hidesFirstHireLink: false, steps: [] },
    });
    signInAs('ceo');
    renderScreen(<PPBusiness />, { portal: 'ceo', path: '/ceo/business-page/b1', route: '/ceo/business-page/:id' });
    const row = await screen.findByTestId('person-buttons');
    await userEvent.click(within(row).getByRole('button', { name: 'Delete profile' }));
    expect(await screen.findByLabelText('Type BZ-00031 to confirm')).toBeInTheDocument();
  });

  it('HR, Finance and Quality have no customer profile page at all, so there is no button for them; a number nobody registered has nothing to delete', async () => {
    for (const key of ['hr', 'finance', 'quality'] as const) {
      const ids = portalByKey(key).screens.map((x) => x.id);
      for (const id of ['PP-Person', 'PP-Business', 'C-JobSeeker', 'C-Business', 'CA04-Profile']) expect(ids).not.toContain(id);
    }
    mockApi({ 'GET /person-timeline/phone': page({ header: header({ kind: 'phone', id: null, code: null, name: null, stage: null, owner: null, chat: null, details: [], registeredAs: null }), events: [] }) });
    signInAs('ceo');
    renderScreen(<PPPhone />, { portal: 'ceo', path: '/ceo/caller?phone=%2B919876543210', route: '/ceo/caller' });
    await screen.findByTestId('person-buttons');
    expect(screen.queryByRole('button', { name: /Delete profile|Ask to delete/ })).toBeNull();
  });
});
