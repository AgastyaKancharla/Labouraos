import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { ReviewsPanel, type ReviewRow } from './Reviews';

const path = { portal: 'team-lead' as const, path: '/team-lead/quality', route: '/team-lead/quality' };
const bell = { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: '2026-12-09T06:00:00.000Z' };
const row = (over: Partial<ReviewRow> = {}): ReviewRow => ({
  id: 'r1', auditId: 'a1', status: 'decided', callCode: 'CR-00042', agent: { id: 's1', name: 'Deepa Nair' }, auditor: { id: 's2', name: 'Ravi Shankar', type: 'team_lead', label: 'Team Lead audit' },
  decider: { id: 's3', name: 'Asha Rao' }, score: 80, originalScore: 88, criticalFail: false, decision: 'changed', createdAt: '2026-12-08T07:00:00.000Z', decidedAt: '2026-12-08T09:00:00.000Z', mineToDecide: false, ...over,
});
const form = {
  questions: [{ key: 'A1', group: 'g', label: 'Said hello', points: 10, partlyAllowed: true }, { key: 'A2', group: 'g', label: 'Said the notice', points: 10, partlyAllowed: false }],
  groups: [{ key: 'g', label: 'Opening' }],
  criticalItems: [{ key: 'X1', label: 'No notice' }],
};
const detail = (can: Partial<{ decide: boolean; tieBreak: boolean; escalate: boolean; agree: boolean }> = {}, over: Record<string, unknown> = {}) => ({
  id: 'r1', auditId: 'a1', status: 'decided', reason: 'I did say the notice', createdAt: '2026-12-08T07:00:00.000Z',
  call: { code: 'CR-00042', direction: 'outbound', at: '2026-12-08T05:00:00.000Z' }, agent: { id: 's1', name: 'Deepa Nair' },
  auditor: { id: 's2', name: 'Ravi Shankar', role: 'team_lead', label: 'Team Lead audit' }, decider: { name: 'Asha Rao', role: 'quality_auditor' }, tieBreaker: { name: 'Anil Kumar', role: 'manager' },
  audit: { score: 80, originalScore: 88, band: 'good', criticalFails: [], criticalNotes: null, answers: { A1: 'yes', A2: 'no' }, note: 'Say the notice first', strengths: null, revision: 2 },
  outcome: { auditorDecision: 'changed', auditorReason: 'The notice came late', teamLeadAgrees: null, escalatedAt: null, managerDecision: null, managerReason: null },
  revisions: [{ revision: 1, score: 88, source: 'edit', reason: 'First audit', by: { name: 'Ravi Shankar', role: 'team_lead' }, at: '2026-12-08T05:30:00.000Z' }, { revision: 2, score: 80, source: 'review_auditor', reason: 'The notice came late', by: { name: 'Asha Rao', role: 'quality_auditor' }, at: '2026-12-08T09:00:00.000Z' }],
  form, can: { decide: false, tieBreak: false, escalate: false, agree: false, escalateUntil: null, ...can },
  thread: { auditId: 'a1', open: true, canPost: true, openUntil: '2026-12-16T07:00:00.000Z', heldOpenByReview: false, unread: 0, messages: [] },
  ...over,
});

describe('Reviews of audits (Team Lead, Manager and Quality Auditor consoles)', () => {
  it('lists the reviews, marks the ones to decide, and opens one with its history and the agent’s words', async () => {
    mockApi({
      'GET /quality/reviews': { status: 'open', counts: { open: 1, with_manager: 0, decided: 0, closed: 0 }, rows: [row({ status: 'open', mineToDecide: true, decision: null, originalScore: null, score: 88 })] },
      'GET /quality/reviews/r1': detail(),
      'GET /notifications/bell': bell,
    });
    signInAs('team_lead');
    renderScreen(<ReviewsPanel />, path);
    expect(await screen.findByText('Deepa Nair')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Reviews' });
    expect(within(table).getByText(/yours to decide/)).toBeInTheDocument();
    await userEvent.click(within(table).getByRole('button', { name: 'Open' }));
    expect(await screen.findByTestId('review-reason')).toHaveTextContent('I did say the notice');
    expect(within(screen.getByTestId('review-history')).getAllByText(/\/ 100/)).toHaveLength(2);
    expect(screen.getByTestId('review-outcome')).toHaveTextContent('score changed');
    expect(screen.queryByTestId('decide-form')).toBeNull();
    expect(screen.queryByTestId('team-lead-step')).toBeNull();
  });

  it('the decider keeps or changes the score with a reason (the server says he may)', async () => {
    const api = mockApi({
      'GET /quality/reviews': { status: 'open', counts: { open: 1, with_manager: 0, decided: 0, closed: 0 }, rows: [row({ status: 'open', mineToDecide: true })] },
      'GET /quality/reviews/r1': detail({ decide: true }, { status: 'open', outcome: { auditorDecision: null, auditorReason: null, teamLeadAgrees: null, escalatedAt: null, managerDecision: null, managerReason: null } }),
      'POST /quality/reviews/r1/decide': { id: 'r1', status: 'decided', decision: 'kept', score: 88, final: false },
      'GET /notifications/bell': bell,
    });
    signInAs('quality_auditor');
    renderScreen(<ReviewsPanel initialId="r1" />, path);
    const form = await screen.findByTestId('decide-form');
    const save = within(form).getByRole('button', { name: 'Save decision' });
    expect(save).toBeDisabled();
    await userEvent.type(within(form).getByLabelText(/Why \(at least 10/), 'I listened again, the score is right');
    await userEvent.click(save);
    await waitFor(() => expect(api.calls('POST /quality/reviews/r1/decide')).toHaveLength(1));
    expect(api.calls('POST /quality/reviews/r1/decide')[0].body).toEqual({ decision: 'kept', reason: 'I listened again, the score is right' });
  });

  it('changing the score sends the answers and the critical items', async () => {
    const api = mockApi({
      'GET /quality/reviews': { status: 'open', counts: { open: 0, with_manager: 0, decided: 0, closed: 0 }, rows: [] },
      'GET /quality/reviews/r1': detail({ decide: true }, { status: 'open' }),
      'POST /quality/reviews/r1/decide': { id: 'r1', status: 'decided', decision: 'changed', score: 100, final: false },
      'GET /notifications/bell': bell,
    });
    signInAs('quality_auditor');
    renderScreen(<ReviewsPanel initialId="r1" />, path);
    const form = await screen.findByTestId('decide-form');
    await userEvent.click(within(form).getByLabelText('Change the score'));
    await userEvent.selectOptions(within(form).getByLabelText('A2 Said the notice'), 'yes');
    await userEvent.type(within(form).getByLabelText(/Why \(at least 10/), 'He said the notice at 0:12');
    await userEvent.click(within(form).getByRole('button', { name: 'Save decision' }));
    await waitFor(() => expect(api.calls('POST /quality/reviews/r1/decide')).toHaveLength(1));
    expect(api.calls('POST /quality/reviews/r1/decide')[0].body).toEqual({ decision: 'changed', reason: 'He said the notice at 0:12', answers: { A1: 'yes', A2: 'yes' }, criticalFails: [], criticalNotes: {} });
  });

  it('the Team Lead agrees or asks the Manager to look again, with a reason; the tie-break goes to the Manager route', async () => {
    const api = mockApi({
      'GET /quality/reviews': { status: 'open', counts: { open: 0, with_manager: 0, decided: 0, closed: 0 }, rows: [] },
      'GET /quality/reviews/r1': detail({ agree: true, escalate: true }),
      'POST /quality/reviews/r1/escalate': { id: 'r1', status: 'with_manager' },
      'GET /notifications/bell': bell,
    });
    signInAs('team_lead');
    renderScreen(<ReviewsPanel initialId="r1" />, path);
    const step = await screen.findByTestId('team-lead-step');
    expect(within(step).getByRole('button', { name: 'I agree' })).toBeInTheDocument();
    await userEvent.click(within(step).getByRole('button', { name: 'Ask the Manager to look again' }));
    const send = within(step).getByRole('button', { name: 'Send to the Manager' });
    expect(send).toBeDisabled();
    await userEvent.type(within(step).getByLabelText('Why do you disagree?'), 'I listened too, he said it');
    await userEvent.click(send);
    await waitFor(() => expect(api.calls('POST /quality/reviews/r1/escalate')).toHaveLength(1));
    expect(api.calls('POST /quality/reviews/r1/escalate')[0].body).toEqual({ reason: 'I listened too, he said it' });
  });

  it('the Manager’s tie-break posts to the Manager route; a review that is not his is "not available"', async () => {
    const api = mockApi({
      'GET /quality/reviews': { status: 'open', counts: { open: 0, with_manager: 0, decided: 0, closed: 0 }, rows: [] },
      'GET /quality/reviews/r1': detail({ tieBreak: true }, { status: 'with_manager' }),
      'GET /quality/reviews/r2': { status: 404, body: { statusCode: 404, message: 'That review is not available to you' } },
      'POST /manager/quality/reviews/r1/decide': { id: 'r1', status: 'closed' },
      'GET /notifications/bell': bell,
    });
    signInAs('manager');
    const { unmount } = renderScreen(<ReviewsPanel initialId="r1" />, { portal: 'manager' as const, path: '/manager/quality', route: '/manager/quality' });
    const form = await screen.findByTestId('decide-form');
    await userEvent.type(within(form).getByLabelText(/Why \(at least 10/), 'The earlier score stands');
    await userEvent.click(within(form).getByRole('button', { name: 'Save decision' }));
    await waitFor(() => expect(api.calls('POST /manager/quality/reviews/r1/decide')).toHaveLength(1));
    unmount();
    renderScreen(<ReviewsPanel initialId="r2" />, { portal: 'manager' as const, path: '/manager/quality', route: '/manager/quality' });
    expect(await screen.findByText('This review is not available to you.')).toBeInTheDocument();
  });
});
