import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { jobs, NOW, seekerProfile } from '../_lib/fixtures';
import { outcomeOptionsFixture } from '../../shared/ContactOutcome/fixtures';
import NoAnswer from '../CA05n-NoAnswer/index';
import OnCall from './index';
import { callQuestions, cooks } from '../../shared/matchmaker-desk/fixtures';

const call = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  code: 'CR-00001',
  subjectType: 'job_seeker',
  subjectId: 'js1',
  purpose: 'general',
  relatedType: null,
  relatedId: null,
  status: 'answered',
  answered: true,
  final: false,
  startedAt: '2026-11-11T05:56:00Z',
  answeredAt: '2026-11-11T05:56:48Z',
  endedAt: null,
  durationSec: null,
  recorded: true,
  agentOutcome: null,
  noAnswer: null,
  next: null,
  ...over,
});

const opts = { portal: 'call-agent' as const, path: '/call-agent/calls/c1', route: '/call-agent/calls/:id', now: NOW };
const base = { 'GET /call-work/people/js1': seekerProfile(), 'GET /call-work/people/JS-00198/jobs': jobs, 'GET /contact-outcomes/options': outcomeOptionsFixture };

describe('On a call (CA05)', () => {
  it('28 Dec: after Save on a call from Matches it goes back to Matches, with no "call next"', async () => {
    mockApi({
      ...base,
      'GET /call-work/calls/c1': call({ purpose: 'match_call', relatedType: 'vacancy-match', subjectId: 'js79', final: true }),
      'GET /call-work/people/js79': seekerProfile(),
      'GET /matchmaking/call-questions/c1': callQuestions,
      'GET /matches/desk/by-work/cook/people': cooks,
      'POST /matchmaking/seeker-answers': { ok: true },
    });
    signInAs('call_agent');
    renderScreen(<OnCall />, opts);
    const cart = await screen.findByRole('group', { name: 'The Food Cart · Cook' });
    expect(screen.queryByRole('button', { name: /call next/i })).not.toBeInTheDocument();
    await userEvent.click(within(cart).getByLabelText('Yes'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
  });

  it('9 Dec: an outgoing call shows "Say first: This call is recorded…"; an incoming one and an ended call do not', async () => {
    mockApi({ ...base, 'GET /call-work/calls/c1': call({ direction: 'outbound' }) });
    signInAs('call_agent');
    const first = renderScreen(<OnCall />, opts);
    expect(await screen.findByText('Say first: This call is recorded for quality and service.')).toBeInTheDocument();
    first.unmount();
    mockApi({ ...base, 'GET /call-work/calls/c1': call({ direction: 'inbound' }) });
    const second = renderScreen(<OnCall />, opts);
    await screen.findByLabelText('Interested – call back');
    expect(screen.queryByText(/Say first/)).not.toBeInTheDocument();
    second.unmount();
    mockApi({ ...base, 'GET /call-work/calls/c1': call({ direction: 'outbound', endedAt: '2026-11-11T05:58:00Z', final: true }) });
    renderScreen(<OnCall />, opts);
    await screen.findByLabelText('Interested – call back');
    expect(screen.queryByText(/Say first/)).not.toBeInTheDocument();
  });

  it('shows no answer form until the calling system says the call was answered', async () => {
    mockApi({ ...base, 'GET /call-work/calls/c1': call({ status: 'ringing', answered: false, answeredAt: null }) });
    signInAs('call_agent');
    renderScreen(<OnCall />, opts);
    expect(await screen.findByText(/your phone rings first/)).toBeInTheDocument();
    expect(screen.queryByText('What did he say?')).not.toBeInTheDocument();
    expect(screen.queryByText('Pretend they answered')).not.toBeInTheDocument(); // real calling: no test buttons
  });

  it('29 Nov: on the test server, "Pretend they answered" / "didn\'t answer" tell the server what the phone system would', async () => {
    const api = mockApi({
      ...base,
      'GET /call-work/calls/c1': call({ status: 'ringing', answered: false, answeredAt: null, testMode: true }),
      'POST /calls/c1/test-mode': { id: 'c1', unchanged: false },
    });
    signInAs('call_agent');
    renderScreen(<OnCall />, opts);
    await userEvent.click(await screen.findByRole('button', { name: 'Pretend they answered' }));
    await waitFor(() => expect(api.calls('POST /calls/c1/test-mode')[0]!.body).toEqual({ outcome: 'answered' }));
    expect(screen.getByRole('button', { name: 'Pretend they didn’t answer' })).toBeInTheDocument();
  });

  it('29 Nov: once answered in test mode, only "Pretend the call ended" is left', async () => {
    const api = mockApi({ ...base, 'GET /call-work/calls/c1': call({ testMode: true }), 'POST /calls/c1/test-mode': { id: 'c1', unchanged: false } });
    signInAs('call_agent');
    renderScreen(<OnCall />, opts);
    await userEvent.click(await screen.findByRole('button', { name: 'Pretend the call ended' }));
    await waitFor(() => expect(api.calls('POST /calls/c1/test-mode')[0]!.body).toEqual({ outcome: 'ended' }));
    expect(screen.queryByRole('button', { name: 'Pretend they answered' })).not.toBeInTheDocument();
  });

  it('29 Nov: "He wants to withdraw consent" opens the withdraw screen for him (?jobSeeker=JS-…)', async () => {
    mockApi({ ...base, 'GET /call-work/calls/c1': call() });
    signInAs('call_agent');
    renderScreen(<OnCall />, opts);
    const link = await screen.findByRole('link', { name: 'They want to withdraw consent' });
    expect(link.getAttribute('href')).toBe('/call-agent/consent/withdraw?jobSeeker=JS-00198&call=c1');
  });

  it('"Interested – call back" needs a date and time and sends them with the outcome', async () => {
    const api = mockApi({ ...base, 'GET /call-work/calls/c1': call(), 'POST /calls/c1/outcome': { callRecordId: 'c1' }, 'GET /call-work/home': { work: { items: [] } } });
    signInAs('call_agent');
    renderScreen(<OnCall />, opts);
    expect(await screen.findByText('Answered — confirmed by the calling system')).toBeInTheDocument();
    await userEvent.click(await screen.findByLabelText('Interested – call back'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('needs a date and a time');
    await userEvent.type(screen.getByLabelText('Time'), '15:30');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls('POST /calls/c1/outcome')).toHaveLength(1));
    expect(api.calls('POST /calls/c1/outcome')[0]!.body).toEqual({ outcome: 'call_back', followUpAt: '2026-11-11T10:00:00.000Z' });
  });

  it('21 Dec: the outcome box also appears for a call to a person with no record', async () => {
    const api = mockApi({
      'GET /contact-outcomes/options': outcomeOptionsFixture,
      'GET /call-work/calls/c1': call({ subjectType: null, subjectId: null }),
      'POST /calls/c1/outcome': { callRecordId: 'c1' },
      'GET /call-work/home': { work: { items: [] } },
    });
    signInAs('call_agent');
    renderScreen(<OnCall />, opts);
    await userEvent.click(await screen.findByLabelText('Question answered'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls('POST /calls/c1/outcome')).toHaveLength(1));
    expect(api.calls('POST /calls/c1/outcome')[0]!.body).toEqual({ outcome: 'question_answered' });
    // No record: no "Book interview" or "withdraw consent" for him.
    expect(screen.queryByRole('link', { name: 'They want to withdraw consent' })).not.toBeInTheDocument();
  });

  it('"Not interested" needs a reason, and "Other" needs a typed note of 3 to 200 characters', async () => {
    const api = mockApi({ ...base, 'GET /call-work/calls/c1': call(), 'POST /calls/c1/outcome': { callRecordId: 'c1' }, 'GET /call-work/home': { work: { items: [] } } });
    signInAs('call_agent');
    renderScreen(<OnCall />, opts);
    await userEvent.click(await screen.findByLabelText('Not interested'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Pick at least one reason');
    await userEvent.click(screen.getByLabelText('Other'));
    await userEvent.type(screen.getByLabelText('Type the reason (3 to 200 characters)'), 'ab');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('3 to 200');
    await userEvent.type(screen.getByLabelText('Type the reason (3 to 200 characters)'), 'c wants a friend');
    await userEvent.click(screen.getByLabelText('Fee too high'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls('POST /calls/c1/outcome')).toHaveLength(1));
    expect(api.calls('POST /calls/c1/outcome')[0]!.body).toEqual({ outcome: 'not_interested', reasons: ['other', 'fee_too_high'], note: 'abc wants a friend' });
  });

  it('21 Dec: the main Save button (and Enter) only saves and never dials the next call; "Save & call next" is a separate button', async () => {
    const api = mockApi({ ...base, 'GET /call-work/calls/c1': call(), 'POST /calls/c1/outcome': { callRecordId: 'c1' }, 'GET /call-work/home': { work: { items: [] } }, 'POST /call-work/call-next': { placed: false } });
    signInAs('call_agent');
    renderScreen(<OnCall />, opts);
    await userEvent.click(await screen.findByLabelText('Question answered'));
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toHaveAttribute('type', 'submit');
    expect(screen.getByRole('button', { name: 'Save & call next →' })).toHaveAttribute('type', 'button');
    await userEvent.click(save);
    await waitFor(() => expect(api.calls('POST /calls/c1/outcome')).toHaveLength(1));
    expect(api.calls('POST /call-work/call-next')).toHaveLength(0);
  });

  it('"Future" needs a month and sends it', async () => {
    const api = mockApi({ ...base, 'GET /call-work/calls/c1': call(), 'POST /calls/c1/outcome': { callRecordId: 'c1' }, 'GET /call-work/home': { work: { items: [] } } });
    signInAs('call_agent');
    renderScreen(<OnCall />, opts);
    await userEvent.click(await screen.findByLabelText('Future'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Future needs a month');
    await userEvent.selectOptions(screen.getByLabelText('Contact them in'), '2027-01');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls('POST /calls/c1/outcome')).toHaveLength(1));
    expect(api.calls('POST /calls/c1/outcome')[0]!.body).toEqual({ outcome: 'future', month: '2027-01' });
  });

  it('records an offer reply on the interview, with the reason when he turns it down', async () => {
    const api = mockApi({
      ...base,
      'GET /call-work/calls/c1': call({ purpose: 'offer', relatedType: 'interview', relatedId: 'i1' }),
      'POST /interviews/i1/call-reply': { ok: true },
    });
    signInAs('call_agent');
    renderScreen(<OnCall />, opts);
    await userEvent.click(await screen.findByLabelText('Turned down the offer'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('reason');
    await userEvent.type(screen.getByLabelText('Reason they turned it down (required)'), 'Night shift');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls('POST /interviews/i1/call-reply')).toHaveLength(1));
    expect(api.calls('POST /interviews/i1/call-reply')[0]!.body).toEqual({ callRecordId: 'c1', answer: 'rejected_offer', reason: 'Night shift' });
  });

  it('28 Dec: an unanswered call is said here, with Call next: nothing moves the agent on', async () => {
    mockApi({
      ...base,
      'GET /call-work/calls/c1': call({ status: 'no_answer', answered: false, answeredAt: null, final: true, next: { name: 'Suresh Patil', subjectId: 'js2' } }),
    });
    signInAs('call_agent');
    renderScreen(<OnCall />, opts);
    expect(await screen.findByText('No answer — logged.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '☎ Call next · Suresh Patil' })).toBeInTheDocument();
    expect(screen.queryByTestId('navigated-away')).not.toBeInTheDocument();
  });
});

describe('No answer (CA05n)', () => {
  it('shows what was done automatically and offers Call next', async () => {
    mockApi({
      'GET /call-work/people/js1': seekerProfile(),
      'GET /call-work/calls/c1': call({
        status: 'no_answer',
        answered: false,
        answeredAt: null,
        final: true,
        startedAt: '2026-11-11T06:11:30Z',
        endedAt: '2026-11-11T06:12:00Z',
        noAnswer: { endedAt: '2026-11-11T06:12:00Z', whatsapp: { status: 'sent', at: '2026-11-11T06:12:01Z' }, nextTryAt: '2026-11-11T12:45:00Z', missedToday: 1, missedForHit: 2 },
        next: { name: 'Suresh Patil', subjectId: 'js2' },
      }),
    });
    signInAs('call_agent');
    renderScreen(<NoAnswer />, { ...opts, path: '/call-agent/calls/c1/no-answer', route: '/call-agent/calls/:id/no-answer' });
    expect(await screen.findByText('No answer · rang 30 seconds · logged by the calling system at 11:42 AM')).toBeInTheDocument();
    expect(screen.getByText('Sent')).toBeInTheDocument();
    expect(screen.getByText('Today 6:15 PM')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 · the 2nd plus WhatsApp counts as one hit')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '☎ Call next · Suresh Patil' })).toBeInTheDocument();
  });

  it('says which halves of the day missed: two evening misses are not a hit (test round 2 Dec)', async () => {
    mockApi({
      'GET /call-work/people/js1': seekerProfile(),
      'GET /call-work/calls/c1': call({
        status: 'no_answer',
        answered: false,
        answeredAt: null,
        final: true,
        startedAt: '2026-11-11T11:11:30Z',
        endedAt: '2026-11-11T11:12:00Z',
        noAnswer: { endedAt: '2026-11-11T11:12:00Z', whatsapp: null, nextTryAt: null, missedToday: 2, missedMorning: false, missedEvening: true, missedForHit: 2 },
        next: null,
      }),
    });
    signInAs('call_agent');
    renderScreen(<NoAnswer />, { ...opts, path: '/call-agent/calls/c1/no-answer', route: '/call-agent/calls/:id/no-answer' });
    expect(
      await screen.findByText('Morning not missed yet · evening missed · a missed morning call and a missed evening call plus WhatsApp count as one hit'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/counts as one hit$/)).not.toBeInTheDocument();
  });

  // 3 Dec (Codex on #248): "one hit (recorded tonight)" only when the notice went out and he is Active.
  it('both halves missed: one hit only with the notice sent and an Active profile, otherwise pending', async () => {
    const noAnswer = (whatsapp: { status: string; at: string } | null) =>
      call({
        status: 'no_answer',
        answered: false,
        answeredAt: null,
        final: true,
        startedAt: '2026-11-11T11:11:30Z',
        endedAt: '2026-11-11T11:12:00Z',
        noAnswer: { endedAt: '2026-11-11T11:12:00Z', whatsapp, nextTryAt: null, missedToday: 2, missedMorning: true, missedEvening: true, missedForHit: 2 },
        next: null,
      });
    mockApi({ 'GET /call-work/people/js1': seekerProfile({ status: 'active' }), 'GET /call-work/calls/c1': noAnswer({ status: 'sent', at: '2026-11-11T11:12:05Z' }) });
    signInAs('call_agent');
    const first = renderScreen(<NoAnswer />, { ...opts, path: '/call-agent/calls/c1/no-answer', route: '/call-agent/calls/:id/no-answer' });
    expect(await screen.findByText('Morning missed · evening missed · with the WhatsApp this is one hit (recorded tonight)')).toBeInTheDocument();
    first.unmount();

    mockApi({ 'GET /call-work/people/js1': seekerProfile({ status: 'active' }), 'GET /call-work/calls/c1': noAnswer({ status: 'failed', at: '2026-11-11T11:12:05Z' }) });
    const second = renderScreen(<NoAnswer />, { ...opts, path: '/call-agent/calls/c1/no-answer', route: '/call-agent/calls/:id/no-answer' });
    expect(await screen.findByText(/the hit is pending/)).toBeInTheDocument();
    expect(screen.queryByText(/recorded tonight/)).not.toBeInTheDocument();
    second.unmount();

    mockApi({ 'GET /call-work/people/js1': seekerProfile({ status: 'active' }), 'GET /call-work/calls/c1': noAnswer({ status: 'queued', at: '2026-11-11T11:12:05Z' }) });
    const third = renderScreen(<NoAnswer />, { ...opts, path: '/call-agent/calls/c1/no-answer', route: '/call-agent/calls/:id/no-answer' });
    expect(await screen.findByText(/the hit is pending/)).toBeInTheDocument();
    third.unmount();

    mockApi({ 'GET /call-work/people/js1': seekerProfile({ status: 'paid_waiting_id' }), 'GET /call-work/calls/c1': noAnswer({ status: 'sent', at: '2026-11-11T11:12:05Z' }) });
    renderScreen(<NoAnswer />, { ...opts, path: '/call-agent/calls/c1/no-answer', route: '/call-agent/calls/:id/no-answer' });
    expect(await screen.findByText(/the hit is pending/)).toBeInTheDocument();
  });
});
