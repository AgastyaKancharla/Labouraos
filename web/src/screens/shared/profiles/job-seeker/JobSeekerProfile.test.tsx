import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../../test/utils';
import C from '../../../ceo/C-JobSeeker';
import { JobSeekerProfile as Page } from './JobSeekerProfile';
import PPPerson from '../../PP-Person';
import { profileFixture, interview, timelineFixture } from './fixture';
import type { JobSeekerProfile } from './api';

const NOW = new Date('2026-12-28T06:00:00Z');
type Role = 'ceo' | 'manager' | 'team_lead' | 'call_agent';
const PORTAL = { ceo: 'ceo', manager: 'manager', team_lead: 'team-lead', call_agent: 'call-agent' } as const;

function open(role: Role, over: Partial<JobSeekerProfile> = {}, routes: Record<string, unknown> = {}) {
  const profile = profileFixture(role, over);
  const api = mockApi({
    'GET /profiles/job-seekers/js96': profile,
    'GET /person-timeline/job-seekers/js96': timelineFixture,
    'GET /matches/job-seekers/js96/vacancies': { jobs: [] },
    'GET /areas': { areas: [{ name: 'Hebbal' }, { name: 'Kodigehalli' }, { name: 'Yelahanka' }] },
    'GET /trades': [{ name: 'IT Field' }],
    ...routes,
  });
  signInAs(role);
  const base = PORTAL[role];
  renderScreen(<Page id="js96" />, { portal: base, path: `/${base}/job-seekers/js96`, route: `/${base}/job-seekers/:id`, now: NOW });
  return api;
}

describe('One-page job seeker profile', () => {
  it('draws every box in the design’s order, with no "Open full profile" link', async () => {
    open('ceo');
    await screen.findByTestId('job-seeker-profile');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Chandu', 'Links and payments · step by step', 'ID check', 'Trying to reach him', 'Job matching', 'Interviews and joining · step by step', 'Hits', 'Everything that happened']);
    for (const col of ['Contact', 'What he wants', 'About him', 'Where he is now']) expect(screen.getByRole('heading', { level: 3, name: col })).toBeInTheDocument();
    expect(screen.getByText('Day 7 of 30 · ends 21 Jan')).toBeInTheDocument();
    expect(screen.getByText('₹22,000 – 35,000 a month')).toBeInTheDocument();
    expect(screen.getByTestId('profile-note')).toHaveTextContent('Wants IT support');
    expect(within(screen.getByTestId('do-now')).getByText(/Reply to 3 WhatsApp messages · waiting since 23 Dec/)).toBeInTheDocument();
    expect(screen.queryByText(/full profile/i)).toBeNull();
    expect(await screen.findByText(/Preferred areas: none → Hebbal · Name: changed/)).toBeInTheDocument();
  }, 20_000);

  it('a Manager sees no rupee figure anywhere', async () => {
    open('manager');
    await screen.findByTestId('job-seeker-profile');
    await screen.findByText(/Preferred areas: none/);
    expect(document.body.textContent).not.toContain('₹');
    expect(screen.getByText('22,000 – 35,000 a month')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Approve refund/ })).toBeNull();
  });

  it('link buttons follow the state: Send, Resend, Send again, and Copy beside each', async () => {
    const base = profileFixture('call_agent');
    const links = base.links.map((l) =>
      l.kind === 'consent'
        ? { ...l, state: 'waiting' as const, button: 'resend' as const, opened: null, finished: null }
        : l.kind === 'first'
          ? { ...l, state: 'expired' as const, button: 'send_again' as const, finished: null }
          : l.kind === 'full'
            ? { ...l, state: 'not_sent' as const, button: 'send' as const, canSend: false, reason: 'do_not_call' }
            : l,
    );
    const api = open('call_agent', { links }, { 'POST /consent/links': { sentBy: 'whatsapp' }, 'POST /consent/links/copy': { text: 'https://x/p/abc' }, 'POST /two-part-fee/balance-link': { sentBy: 'whatsapp' } });
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const consent = await screen.findByTestId('link-consent');
    await user.click(within(consent).getByRole('button', { name: 'Resend link' }));
    await waitFor(() => expect(api.calls('POST /consent/links')[0]?.body).toEqual({ jobSeekerId: 'js96', channel: 'whatsapp', kind: 'registration', to: 'main' }));
    const first = screen.getByTestId('link-first');
    expect(within(first).getByText('✕ Expired')).toBeInTheDocument();
    expect(within(first).getByRole('button', { name: 'Send again' })).toBeInTheDocument();
    await user.click(within(first).getByRole('button', { name: /Copy/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://x/p/abc'));
    expect(api.calls('POST /consent/links/copy')[0].body).toEqual({ jobSeekerId: 'js96', kind: 'first_payment', to: 'main' });
    const full = screen.getByTestId('link-full');
    expect(within(full).getByRole('button', { name: 'Send link' })).toBeDisabled();
    expect(within(full).getByRole('button', { name: /Copy/ })).toBeDisabled();
    const balance = screen.getByTestId('link-balance');
    await user.click(within(balance).getByRole('button', { name: 'Send ₹400 balance link' }));
    await waitFor(() => expect(api.calls('POST /two-part-fee/balance-link')[0]?.body).toEqual({ jobSeekerId: 'js96', channel: 'whatsapp', to: 'main' }));
  });

  it('Edit details turns the four columns into boxes and saves only what changed, at once', async () => {
    const saved = profileFixture('call_agent');
    saved.wants = { ...saved.wants, preferredLocalities: ['Hebbal'] };
    let current = profileFixture('call_agent');
    const api = open('call_agent', {}, {
      'GET /profiles/job-seekers/js96': () => current,
      'PATCH /profiles/job-seekers/js96/details': () => (current = saved),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: '✎ Edit details' }));
    const form = screen.getByRole('form', { name: 'Edit details' });
    await within(form).findAllByRole('option', { name: 'Hebbal' });
    await user.selectOptions(within(form).getByLabelText('Preferred area 1'), 'Hebbal');
    await user.clear(within(form).getByLabelText('Salary to'));
    await user.type(within(form).getByLabelText('Salary to'), '36,000');
    await user.type(within(form).getByLabelText('Note (optional)'), 'told on the call');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.calls('PATCH /profiles/job-seekers/js96/details')[0]?.body).toEqual({ preferredLocalities: ['Hebbal'], maxSalary: 3600000, note: 'told on the call' }));
    expect(await screen.findByTestId('profile-columns')).toHaveTextContent('Hebbal');
  });

  it('Add hit has the four reasons and warns at 2 of 3', async () => {
    const api = open('team_lead', { hits: { count: 2, maxHits: 3, list: [] } }, { 'POST /job-seekers/js96/manual-hit': {} });
    const user = userEvent.setup();
    await screen.findByTestId('hits');
    expect(screen.getByText('2 of 3 · one more forfeits his account')).toBeInTheDocument();
    await user.click(within(screen.getByTestId('hits')).getByRole('button', { name: 'Add hit' }));
    const form = screen.getByTestId('add-hit');
    for (const reason of ['Did not pick up our call', 'Said no to a job that fits what he asked', 'No reply to a job offer in 48 h', 'Did not come to the interview']) {
      expect(within(form).getByRole('button', { name: reason })).toBeInTheDocument();
    }
    expect(within(form).getByRole('alert')).toHaveTextContent('this hit forfeits his account');
    await user.click(within(form).getByRole('button', { name: 'No reply to a job offer in 48 h' }));
    await user.selectOptions(within(form).getByLabelText('Which call'), 'call1');
    await user.type(within(form).getByLabelText('Note (needed)'), 'no answer to the offer');
    await user.click(within(form).getByRole('button', { name: 'Add this hit' }));
    await waitFor(() => expect(api.calls('POST /job-seekers/js96/manual-hit')[0]?.body).toEqual({ reason: 'offer_no_reply', note: 'no answer to the offer', callRecordId: 'call1' }));
  });

  it('Undo shows only where the server allows it and sends the reason', async () => {
    const hit = { id: 'h1', reason: 'no_pickup', note: 'two calls', manual: true, recordedAt: '2026-12-27T05:00:00Z', recordedByName: 'Sathya C', reversedAt: null, reversalReason: null, supersededAt: null, canUndo: true };
    const api = open('team_lead', { hits: { count: 1, maxHits: 3, list: [hit] } }, { 'POST /job-seeker-hits/h1/reverse': {} });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await user.type(screen.getByLabelText('Why'), 'wrong person');
    await user.click(screen.getByRole('button', { name: 'Remove the hit' }));
    await waitFor(() => expect(api.calls('POST /job-seeker-hits/h1/reverse')[0]?.body).toEqual({ reversalReason: 'wrong person' }));
  });

  it('an interview is one row of seven steps, and the yes on a call goes with the answered call', async () => {
    const api = open('call_agent', { interviews: [interview] }, { 'POST /interviews/iv1/call-reply': {} });
    const user = userEvent.setup();
    const row = await screen.findByTestId('interview-iv1');
    expect(within(row).getAllByRole('listitem')).toHaveLength(7);
    await user.click(within(row).getByRole('button', { name: 'He said yes' }));
    await waitFor(() => expect(api.calls('POST /interviews/iv1/call-reply')[0]?.body).toEqual({ callRecordId: 'call2', answer: 'accepted_offer' }));
  });

  it('the refund button is there only when the server offers it, and a refund outside the rules needs a reason', async () => {
    const api = open('ceo', {}, { 'POST /job-seekers/js96/refund': {} });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Approve refund early' }));
    const approve = screen.getByRole('button', { name: 'Approve refund · ₹99' });
    expect(approve).toBeDisabled();
    await user.type(screen.getByLabelText('Why (needed)'), 'no work in the trade');
    await user.click(approve);
    await waitFor(() => expect(api.calls('POST /job-seekers/js96/refund')[0]?.body).toEqual({ reason: 'no work in the trade', goodwill: true }));
  });

  it('shows an error with a retry', async () => {
    open('ceo', {}, { 'GET /profiles/job-seekers/js96': () => ({ status: 404, body: { statusCode: 404, message: 'Job seeker not found' } }) });
    expect(await screen.findByRole('button', { name: /retry|try again/i })).toBeInTheDocument();
  });

  it('is mounted in the CEO console and on the call agent’s Person page', async () => {
    for (const [role, portal, Screen, path] of [['ceo', 'ceo', C, 'job-seekers'], ['ceo', 'ceo', PPPerson, 'person'], ['call_agent', 'call-agent', PPPerson, 'person']] as const) {
      mockApi({ 'GET /profiles/job-seekers/js96': profileFixture(role), 'GET /person-timeline/job-seekers/js96': timelineFixture });
      signInAs(role);
      const view = renderScreen(<Screen />, { portal, path: `/${portal}/${path}/js96`, route: `/${portal}/${path}/:id`, now: NOW });
      expect(await screen.findByTestId('job-seeker-profile')).toBeInTheDocument();
      view.unmount();
    }
  }, 30_000);

  it('the Manager and Team Lead consoles keep the pages they had', async () => {
    for (const [role, portal, Screen, path] of [['manager', 'manager', C, 'job-seekers'], ['team_lead', 'team-lead', C, 'job-seekers'], ['manager', 'manager', PPPerson, 'person'], ['team_lead', 'team-lead', PPPerson, 'person']] as const) {
      const api = mockApi({});
      signInAs(role);
      const view = renderScreen(<Screen />, { portal, path: `/${portal}/${path}/js96`, route: `/${portal}/${path}/:id`, now: NOW });
      await waitFor(() => expect(api.fetch).toHaveBeenCalled());
      expect(screen.queryByTestId('job-seeker-profile')).toBeNull();
      expect(api.calls('GET /profiles/job-seekers/js96')).toHaveLength(0);
      view.unmount();
    }
  }, 30_000);
});
