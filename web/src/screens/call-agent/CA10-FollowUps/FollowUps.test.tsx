import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { NOW } from '../_lib/fixtures';
import FollowUpAnswer from '../CA10b-FollowUpAnswer/index';
import FollowUps from './index';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'f1',
  code: 'FU-00001',
  kind: 'not_selected_day_30',
  status: 'pending',
  answer: null,
  subjectType: 'job_seeker',
  subjectId: 'js5',
  personCode: 'JS-00172',
  name: 'Imran Shaikh',
  maskedPhone: '******0539',
  businessName: 'Green Leaf Café',
  dueAt: '2026-11-11T04:00:00Z',
  missed: false,
  call: { purpose: 'follow_up', relatedType: 'follow_up_task', relatedId: 'f1' },
  ...over,
});

describe('My follow-up calls (CA10)', () => {
  it('lists why and when, marks missed ones, and calls with the follow-up attached', async () => {
    const api = mockApi({
      'GET /call-work/follow-ups': {
        now: NOW.toISOString(),
        rows: [
          row(),
          row({ id: 'f2', kind: 'refund_check', name: 'Asha Kumari', businessName: null, call: { purpose: 'refund_check', relatedType: 'follow_up_task', relatedId: 'f2' } }),
          row({ id: 'f3', kind: 'not_selected_day_90', name: 'Manju S', businessName: 'Sri Sai Hotel', dueAt: '2026-11-10T04:00:00Z', missed: true }),
        ],
      },
      'POST /calls': { callRecordId: 'c7' },
    });
    signInAs('call_agent');
    renderScreen(<FollowUps />, { portal: 'call-agent', path: '/call-agent/follow-ups', now: NOW });
    expect(await screen.findByText('Not selected at Green Leaf Café · day-30 check')).toBeInTheDocument();
    expect(screen.getByText('Refund check before the ₹499 refund')).toBeInTheDocument();
    expect(screen.getByText('Missed yesterday')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Call' })[0]!);
    await waitFor(() => expect(api.calls('POST /calls')).toHaveLength(1));
    expect(api.calls('POST /calls')[0]!.body).toEqual({ subjectType: 'job_seeker', subjectId: 'js5', purpose: 'follow_up', relatedType: 'follow_up_task', relatedId: 'f1' });
  });

  it('says when nothing is due', async () => {
    mockApi({ 'GET /call-work/follow-ups': { now: NOW.toISOString(), rows: [] } });
    signInAs('call_agent');
    renderScreen(<FollowUps />, { portal: 'call-agent', path: '/call-agent/follow-ups', now: NOW });
    expect(await screen.findByText('No follow-up calls due.')).toBeInTheDocument();
  });
});

describe('Follow-up answer (CA10b)', () => {
  it('saves the answer with the live call attached and warns about bypass', async () => {
    const api = mockApi({
      'GET /call-work/follow-ups/f1': {
        ...row(),
        introducedBusinesses: [{ businessId: 'b1', name: 'Green Leaf Café', introducedAt: '2026-10-08T05:00:00Z', result: 'not_selected', resultAt: '2026-10-10T13:00:00Z', feePaid: false }],
      },
      'GET /call-work/calls/c7': {
        id: 'c7', code: 'CR-7', subjectType: 'job_seeker', subjectId: 'js5', purpose: 'follow_up', relatedType: 'follow_up_task', relatedId: 'f1',
        status: 'answered', answered: true, final: false, startedAt: '2026-11-11T05:58:00Z', answeredAt: '2026-11-11T05:58:20Z', endedAt: null,
        durationSec: null, recorded: true, agentOutcome: null, noAnswer: null, next: null,
      },
      'POST /follow-up-tasks/f1/complete': { ok: true },
    });
    signInAs('call_agent');
    renderScreen(<FollowUpAnswer />, { portal: 'call-agent', path: '/call-agent/follow-ups/f1?call=c7', route: '/call-agent/follow-ups/:id', now: NOW });
    await userEvent.click(await screen.findByLabelText('Working at the business we introduced'));
    expect(screen.getByText(/Green Leaf Café never paid a fee for Imran/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save answer' }));
    await waitFor(() => expect(api.calls('POST /follow-up-tasks/f1/complete')).toHaveLength(1));
    expect(api.calls('POST /follow-up-tasks/f1/complete')[0]!.body).toEqual({ callRecordId: 'c7', answer: 'working_at_introduced_business', answerBusinessId: 'b1' });
  });
});

describe('Follow-up answer (CA10b): a request to change an interview time, 4 Dec 2026', () => {
  it('shows their words with Change time / Cancel, and after the call offers only "Nothing to change"', async () => {
    const api = mockApi({
      'GET /call-work/follow-ups/f9': {
        ...row({ id: 'f9', kind: 'interview_time_change', businessName: null, call: { purpose: 'follow_up', relatedType: 'follow_up_task', relatedId: 'f9' } }),
        introducedBusinesses: [],
        interviewId: 'iv-9',
        note: 'Any day after 2 PM',
      },
      'GET /call-work/calls/c9': {
        id: 'c9', code: 'CR-9', subjectType: 'job_seeker', subjectId: 'js5', purpose: 'follow_up', relatedType: 'follow_up_task', relatedId: 'f9',
        status: 'answered', answered: true, final: false, startedAt: '2026-11-11T05:58:00Z', answeredAt: '2026-11-11T05:58:20Z', endedAt: null,
        durationSec: null, recorded: true, agentOutcome: null, noAnswer: null, next: null,
      },
      'POST /follow-up-tasks/f9/complete': { ok: true },
    });
    signInAs('call_agent');
    renderScreen(<FollowUpAnswer />, { portal: 'call-agent', path: '/call-agent/follow-ups/f9?call=c9', route: '/call-agent/follow-ups/:id', now: NOW });
    expect(await screen.findByTestId('fua-time-change')).toHaveTextContent(/asked to change the interview time/);
    expect(screen.getByTestId('fua-time-change-note')).toHaveTextContent('Any day after 2 PM');
    expect(screen.getByTestId('iv-change-iv-9')).toBeInTheDocument();
    expect(screen.getByTestId('iv-cancel-iv-9')).toBeInTheDocument();
    expect(screen.queryByLabelText('Working at the business we introduced')).toBeNull();
    await userEvent.click(await screen.findByLabelText('Nothing to change'));
    await userEvent.click(screen.getByRole('button', { name: 'Save answer' }));
    await waitFor(() => expect(api.calls('POST /follow-up-tasks/f9/complete')).toHaveLength(1));
    expect(api.calls('POST /follow-up-tasks/f9/complete')[0]!.body).toEqual({ callRecordId: 'c9', answer: 'no_change_needed' });
  });
});

describe('Follow-up answer (CA10b): the joining date passed before the fee was paid, 10 Dec 2026', () => {
  it('asks for the agreed new day, needs it before saving, and sends it with the answer', async () => {
    const api = mockApi({
      'GET /call-work/follow-ups/f11': {
        ...row({ id: 'f11', kind: 'joining_date_agree', businessName: 'Green Leaf Café', call: { purpose: 'follow_up', relatedType: 'follow_up_task', relatedId: 'f11' } }),
        introducedBusinesses: [],
      },
      'GET /call-work/calls/c11': {
        id: 'c11', code: 'CR-11', subjectType: 'job_seeker', subjectId: 'js5', purpose: 'follow_up', relatedType: 'follow_up_task', relatedId: 'f11',
        status: 'answered', answered: true, final: false, startedAt: '2026-11-11T05:58:00Z', answeredAt: '2026-11-11T05:58:20Z', endedAt: null,
        durationSec: null, recorded: true, agentOutcome: null, noAnswer: null, next: null,
      },
      'POST /follow-up-tasks/f11/complete': { ok: true },
    });
    signInAs('call_agent');
    renderScreen(<FollowUpAnswer />, { portal: 'call-agent', path: '/call-agent/follow-ups/f11?call=c11', route: '/call-agent/follow-ups/:id', now: NOW });
    await userEvent.click(await screen.findByLabelText('New joining date agreed'));
    await userEvent.click(screen.getByRole('button', { name: 'Save answer' }));
    expect(await screen.findByText('Pick the new joining day you agreed on the call.')).toBeInTheDocument();
    expect(api.calls('POST /follow-up-tasks/f11/complete')).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/The new joining day/), { target: { value: '2026-11-16' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save answer' }));
    await waitFor(() => expect(api.calls('POST /follow-up-tasks/f11/complete')).toHaveLength(1));
    expect(api.calls('POST /follow-up-tasks/f11/complete')[0]!.body).toEqual({ callRecordId: 'c11', answer: 'new_date_agreed', newJoiningDate: '2026-11-16' });
  });
});

describe('Shop check of a new business in the Laboura app', () => {
  it('shows why, offers two answers, and "not OK" needs a note', async () => {
    const task = row({ id: 'f13', kind: 'app_shop_check', subjectType: 'business', subjectId: 'b9', call: { purpose: 'follow_up', relatedType: 'follow_up_task', relatedId: 'f13' } });
    const api = mockApi({
      'GET /call-work/follow-ups/f13': { ...task, introducedBusinesses: [], interviewId: null, note: 'Shop check in the app: there is no Google Maps place for this shop (it can be a home).' },
      'GET /call-work/calls/c13': {
        id: 'c13', code: 'CR-13', subjectType: 'business', subjectId: 'b9', purpose: 'follow_up', relatedType: 'follow_up_task', relatedId: 'f13',
        status: 'answered', answered: true, final: false, startedAt: '2026-11-11T05:58:00Z', answeredAt: '2026-11-11T05:58:20Z', endedAt: null,
        durationSec: null, recorded: true, agentOutcome: null, noAnswer: null, next: null,
      },
      'POST /follow-up-tasks/f13/complete': { ok: true },
    });
    signInAs('call_agent');
    renderScreen(<FollowUpAnswer />, { portal: 'call-agent', path: '/call-agent/follow-ups/f13?call=c13', route: '/call-agent/follow-ups/:id', now: NOW });
    expect(await screen.findByTestId('fua-shop-check-note')).toHaveTextContent('no Google Maps place');
    await userEvent.click(await screen.findByLabelText('Not OK: do not show its jobs in the app'));
    expect(screen.queryByLabelText('Not working')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Save answer' }));
    expect(await screen.findByText('Write in the note why this shop is not OK.')).toBeInTheDocument();
    expect(api.calls('POST /follow-up-tasks/f13/complete')).toHaveLength(0);
    await userEvent.click(screen.getByLabelText('The shop is real: confirm it'));
    await userEvent.click(screen.getByRole('button', { name: 'Save answer' }));
    await waitFor(() => expect(api.calls('POST /follow-up-tasks/f13/complete')).toHaveLength(1));
    expect(api.calls('POST /follow-up-tasks/f13/complete')[0]!.body).toEqual({ callRecordId: 'c13', answer: 'shop_ok' });
  });
});

describe('Both said Interested in the Laboura app', () => {
  const task = row({ id: 'f12', kind: 'mutual_interest', businessName: 'Green Leaf Café', call: { purpose: 'follow_up', relatedType: 'follow_up_task', relatedId: 'f12' } });

  it('the list says what to do', async () => {
    mockApi({ 'GET /call-work/follow-ups': { now: NOW.toISOString(), rows: [task] } });
    signInAs('call_agent');
    renderScreen(<FollowUps />, { portal: 'call-agent', path: '/call-agent/follow-ups', now: NOW });
    expect(await screen.findByText('Green Leaf Café · Both said Interested: call both and fix the interview')).toBeInTheDocument();
  });

  it('the answer screen shows the vacancy and offers only "Interview booked" and "Not going ahead"', async () => {
    const api = mockApi({
      'GET /call-work/follow-ups/f12': { ...task, introducedBusinesses: [], interviewId: null, note: 'Both said Interested in the app: VC-00018, Cook. Call both and fix the interview.' },
      'GET /call-work/calls/c12': {
        id: 'c12', code: 'CR-12', subjectType: 'job_seeker', subjectId: 'js5', purpose: 'follow_up', relatedType: 'follow_up_task', relatedId: 'f12',
        status: 'answered', answered: true, final: false, startedAt: '2026-11-11T05:58:00Z', answeredAt: '2026-11-11T05:58:20Z', endedAt: null,
        durationSec: null, recorded: true, agentOutcome: null, noAnswer: null, next: null,
      },
      'POST /follow-up-tasks/f12/complete': { ok: true },
    });
    signInAs('call_agent');
    renderScreen(<FollowUpAnswer />, { portal: 'call-agent', path: '/call-agent/follow-ups/f12?call=c12', route: '/call-agent/follow-ups/:id', now: NOW });
    expect(await screen.findByTestId('fua-mutual-interest')).toHaveTextContent(/Green Leaf Café/);
    expect(screen.getByTestId('fua-mutual-interest-note')).toHaveTextContent('VC-00018');
    await userEvent.click(await screen.findByLabelText('Interview booked'));
    expect(screen.getByLabelText('Not going ahead')).toBeInTheDocument();
    expect(screen.queryByLabelText('Not working')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Save answer' }));
    await waitFor(() => expect(api.calls('POST /follow-up-tasks/f12/complete')).toHaveLength(1));
    expect(api.calls('POST /follow-up-tasks/f12/complete')[0]!.body).toEqual({ callRecordId: 'c12', answer: 'interview_booked' });
  });
});
