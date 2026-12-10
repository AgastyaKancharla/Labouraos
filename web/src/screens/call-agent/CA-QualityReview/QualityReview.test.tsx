import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { detail, thread } from '../_quality/fixtures';
import QualityReview from './index';

const path = { portal: 'call-agent' as const, path: '/call-agent/quality/a1', route: '/call-agent/quality/:id' };
const bell = { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: '2026-12-09T06:00:00.000Z' };

describe('One review of my call (call agent, audit feedback 9 Dec 2026)', () => {
  it('shows the score, who reviewed, the form with every answer, the comments and the coaching step', async () => {
    mockApi({
      'GET /me/quality/a1': detail({ coachingNotes: [{ id: 'n1', text: 'We talked it through', by: 'Ravi Shankar', at: '2026-12-08T09:00:00.000Z' }], revisions: [{ revision: 1, score: 80, source: 'edit', at: '2026-12-08T07:00:00.000Z' }, { revision: 2, score: 88, source: 'edit', at: '2026-12-08T09:00:00.000Z' }] }),
      'GET /notifications/bell': bell,
    });
    signInAs('call_agent');
    renderScreen(<QualityReview />, path);
    expect(await screen.findByTestId('review-score')).toHaveTextContent('88 / 100');
    expect(screen.getByText('Good')).toBeInTheDocument();
    expect(screen.getByText(/Reviewed by Ravi Shankar · Team Lead audit/)).toBeInTheDocument();
    expect(screen.getByText(/••3210/)).toBeInTheDocument();
    expect(screen.getByTestId('my-note')).toHaveTextContent('He asked about the fee');
    expect(within(screen.getByTestId('answer-A1')).getByText('Partly')).toBeInTheDocument();
    expect(within(screen.getByTestId('answer-A2')).getByText('Yes')).toBeInTheDocument();
    expect(screen.getAllByTestId('group-total').map((g) => g.textContent)).toEqual(['Opening15 / 20', 'Listening80 / 80']);
    expect(screen.getByText('Calm and clear.')).toBeInTheDocument();
    expect(screen.getAllByText('Say your name first.').length).toBeGreaterThan(0);
    expect(screen.getByText('Talk 1:1')).toBeInTheDocument();
    expect(within(screen.getByTestId('coaching-notes')).getByText(/We talked it through · Ravi Shankar/)).toBeInTheDocument();
    expect(within(screen.getByTestId('score-history')).getAllByText(/Version/)).toHaveLength(2);
  });

  it('a critical fail shows FAIL, the items broken, and needs "I have read this", which posts the acknowledgement', async () => {
    const api = mockApi({
      'GET /me/quality/a1': detail({ score: 0, band: 'fail', criticalFail: true, status: 'new', needsAcknowledge: true, criticalFails: [{ key: 'X2', label: 'Promise beyond the terms', note: 'Promised a job' }] }),
      'POST /me/quality/a1/acknowledge': { id: 'a1', acknowledgedAt: '2026-12-09T06:00:00.000Z', already: false },
      'GET /notifications/bell': bell,
    });
    signInAs('call_agent');
    renderScreen(<QualityReview />, path);
    expect(await screen.findByTestId('review-score')).toHaveTextContent('FAIL');
    const critical = screen.getByTestId('critical-items');
    expect(within(critical).getByText('Promise beyond the terms', { exact: false })).toBeInTheDocument();
    expect(within(critical).getByText('Promised a job')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'I have read this' }));
    await waitFor(() => expect(api.calls('POST /me/quality/a1/acknowledge')).toHaveLength(1));
  });

  it('once read, it says when and offers no button', async () => {
    mockApi({ 'GET /me/quality/a1': detail({ acknowledgedAt: '2026-12-08T10:00:00.000Z' }), 'GET /notifications/bell': bell });
    signInAs('call_agent');
    renderScreen(<QualityReview />, path);
    expect(await screen.findByTestId('read-done')).toHaveTextContent('You read this on');
    expect(screen.queryByRole('button', { name: 'I have read this' })).toBeNull();
  });

  it('asks for the recording only when ▶ is pressed, and plays the link it gets', async () => {
    const api = mockApi({
      'GET /me/quality/a1': detail(),
      'GET /calls/call-1/recording': { url: 'https://files.example.test/rec.mp3' },
      'GET /notifications/bell': bell,
    });
    signInAs('call_agent');
    renderScreen(<QualityReview />, path);
    const play = await screen.findByRole('button', { name: '▶ Play my call' });
    expect(api.calls('GET /calls/call-1/recording')).toHaveLength(0);
    await userEvent.click(play);
    const audio = await screen.findByLabelText('My call recording');
    expect(audio).toHaveAttribute('src', 'https://files.example.test/rec.mp3');
    expect(audio).toHaveAttribute('controlslist', 'nodownload');
    expect(api.calls('GET /calls/call-1/recording')).toHaveLength(1);
  });

  it('with no recording it says why instead of a player', async () => {
    const d = detail();
    d.call = { ...d.call, hasRecording: false, canPlay: false, noRecordingReason: 'Recording deleted after 1 year' };
    mockApi({ 'GET /me/quality/a1': d, 'GET /notifications/bell': bell });
    signInAs('call_agent');
    renderScreen(<QualityReview />, path);
    expect(await screen.findByText('Recording deleted after 1 year')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '▶ Play my call' })).toBeNull();
  });

  it('an old six-tick review says it has no question-by-question answers', async () => {
    mockApi({ 'GET /me/quality/a1': detail({ formVersion: null, answers: null, groups: null }), 'GET /notifications/bell': bell });
    signInAs('call_agent');
    renderScreen(<QualityReview />, path);
    expect(await screen.findByText(/old six-tick checklist/)).toBeInTheDocument();
  });

  it('someone else\'s or unknown review is just "not available to you"', async () => {
    mockApi({ 'GET /me/quality/a1': { status: 404, body: { statusCode: 404, message: 'That review is not yours' } }, 'GET /notifications/bell': bell });
    signInAs('call_agent');
    renderScreen(<QualityReview />, path);
    expect(await screen.findByText('This review is not available to you.')).toBeInTheDocument();
    expect(screen.queryByTestId('review-score')).toBeNull();
  });

  describe('the chat', () => {
    it('shows the reviewer\'s note first, then the messages (new ones marked), and sends a reply', async () => {
      const api = mockApi({
        'GET /me/quality/a1': detail({}, {
          thread: thread({
            unread: 1,
            messages: [
              { id: 'm1', kind: 'message', text: 'He hung up before the notice', by: { name: 'Deepa Nair', role: 'call_agent' }, mine: true, at: '2026-12-08T08:00:00.000Z' },
              { id: 'm2', kind: 'message', text: 'Thanks, I will listen again', by: { name: 'Ravi Shankar', role: 'team_lead' }, mine: false, at: '2026-12-08T09:00:00.000Z' },
            ],
          }),
        }),
        'POST /me/quality/a1/messages': { id: 'm3', auditId: 'a1', at: '2026-12-09T06:00:00.000Z' },
        'GET /notifications/bell': bell,
      });
      signInAs('call_agent');
      renderScreen(<QualityReview />, path);
      const chat = await screen.findByTestId('audit-thread');
      expect(within(chat).getByTestId('thread-note')).toHaveTextContent('Say your name first.');
      const messages = within(chat).getAllByTestId('thread-message');
      expect(messages).toHaveLength(2);
      expect(messages[0]).toHaveTextContent('You');
      expect(messages[1]).toHaveTextContent('Ravi Shankar');
      expect(messages[1]).toHaveTextContent('new');
      expect(messages[0]).not.toHaveTextContent(/· new/);
      const send = within(chat).getByRole('button', { name: 'Send' });
      expect(send).toBeDisabled();
      await userEvent.type(within(chat).getByLabelText('Write a short message'), 'Understood, thank you');
      expect(within(chat).getByText(/21 \/ 500/)).toBeInTheDocument();
      await userEvent.click(send);
      await waitFor(() => expect(api.calls('POST /me/quality/a1/messages')).toHaveLength(1));
      expect(api.calls('POST /me/quality/a1/messages')[0].body).toEqual({ text: 'Understood, thank you' });
    });

    it('a closed chat is read-only with the date it closed, and has no box', async () => {
      mockApi({
        'GET /me/quality/a1': detail({}, { thread: thread({ open: false, canPost: false, openUntil: '2026-12-15T07:00:00.000Z', messages: [{ id: 'm1', kind: 'message', text: 'Old message', by: { name: 'Ravi Shankar', role: 'team_lead' }, mine: false, at: '2026-12-08T09:00:00.000Z' }] }) }),
        'GET /notifications/bell': bell,
      });
      signInAs('call_agent');
      renderScreen(<QualityReview />, path);
      expect(await screen.findByTestId('thread-closed')).toHaveTextContent('closed on');
      expect(screen.getByText('Old message')).toBeInTheDocument();
      expect(screen.queryByLabelText('Write a short message')).toBeNull();
    });

    it('shows the server\'s words when a message is refused (a phone number, or the chat just closed)', async () => {
      mockApi({
        'GET /me/quality/a1': detail(),
        'POST /me/quality/a1/messages': { status: 400, body: { statusCode: 400, message: 'Do not write a phone number in a message' } },
        'GET /notifications/bell': bell,
      });
      signInAs('call_agent');
      renderScreen(<QualityReview />, path);
      await userEvent.type(await screen.findByLabelText('Write a short message'), 'call me');
      await userEvent.click(screen.getByRole('button', { name: 'Send' }));
      expect(await screen.findByText('Do not write a phone number in a message')).toBeInTheDocument();
    });

    it('says the chat stays open while a review of the score is open', async () => {
      mockApi({
        'GET /me/quality/a1': detail({ status: 'under_review', review: { status: 'open', reason: 'x', auditorDecision: null, auditorReason: null, managerDecision: null, managerReason: null, createdAt: '2026-12-08T10:00:00.000Z' } }, { thread: thread({ heldOpenByReview: true }) }),
        'GET /notifications/bell': bell,
      });
      signInAs('call_agent');
      renderScreen(<QualityReview />, path);
      expect(await screen.findByText('This chat stays open while the review of the score is open.')).toBeInTheDocument();
      expect(screen.getByTestId('review-state')).toHaveTextContent('Your request to check this score is open.');
    });
  });

  describe('"I think this score is wrong"', () => {
    it('opens a box, needs a real reason, and posts it once', async () => {
      const api = mockApi({
        'GET /me/quality/a1': detail(),
        'POST /me/quality/a1/review': { id: 'r1', auditId: 'a1', status: 'open', decidedBy: 'x', createdAt: '2026-12-09T06:00:00.000Z' },
        'GET /notifications/bell': bell,
      });
      signInAs('call_agent');
      renderScreen(<QualityReview />, path);
      await userEvent.click(await screen.findByRole('button', { name: 'I think this score is wrong — ask for a review' }));
      const send = screen.getByRole('button', { name: 'Send my request' });
      expect(send).toBeDisabled();
      await userEvent.type(screen.getByLabelText('Why do you think the score is wrong?'), 'I did say the notice');
      await userEvent.click(send);
      await waitFor(() => expect(api.calls('POST /me/quality/a1/review')).toHaveLength(1));
      expect(api.calls('POST /me/quality/a1/review')[0].body).toEqual({ reason: 'I did say the notice' });
    });

    it('shows the server’s words when the time has ended, and hides the button once the window is over', async () => {
      mockApi({ 'GET /me/quality/a1': detail({ reviewWindowOpen: false }), 'GET /notifications/bell': bell });
      signInAs('call_agent');
      renderScreen(<QualityReview />, path);
      expect(await screen.findByTestId('review-ended')).toHaveTextContent('The time to ask for a review of this call has ended.');
      expect(screen.queryByRole('button', { name: 'I think this score is wrong — ask for a review' })).toBeNull();
    });

    it('once asked, there is no button, only the state and his own reason', async () => {
      mockApi({
        'GET /me/quality/a1': detail({ reviewWindowOpen: false, review: { status: 'open', reason: 'I did say the notice', auditorDecision: null, auditorReason: null, managerDecision: null, managerReason: null, createdAt: '2026-12-08T10:00:00.000Z' } }),
        'GET /notifications/bell': bell,
      });
      signInAs('call_agent');
      renderScreen(<QualityReview />, path);
      expect(await screen.findByTestId('review-state')).toHaveTextContent('You asked: I did say the notice');
      expect(screen.queryByTestId('ask-review')).toBeNull();
      expect(screen.queryByTestId('review-ended')).toBeNull();
    });
  });
});
