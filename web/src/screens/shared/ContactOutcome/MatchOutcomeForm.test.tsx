import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { callQuestions, cooks, NOW } from '../matchmaker-desk/fixtures';
import { CallOutcomeForm } from './CallOutcomeForm';
import { outcomeOptionsFixture } from './fixtures';

const call = (over: Record<string, unknown> = {}) => ({
  id: 'c1', code: 'CR-00001', subjectType: 'job_seeker', subjectId: 'js79', direction: 'outbound', purpose: 'match_call', relatedType: 'vacancy-match', relatedId: 'cook',
  status: 'answered', answered: true, final: true, agentOutcome: null, ...over,
});
const routes = (c: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  'GET /call-work/calls/c1': c,
  'GET /contact-outcomes/options': outcomeOptionsFixture,
  'GET /matchmaking/call-questions/c1': callQuestions,
  'GET /matches/desk/by-work/cook/people': cooks,
  ...extra,
});
const show = (onSaved = vi.fn()) => {
  signInAs('call_agent');
  renderScreen(<CallOutcomeForm callId="c1" profileCode="JS-00079" onSaved={onSaved} />, { portal: 'call-agent', path: '/call-agent/calls/c1', now: NOW });
  return onSaved;
};

describe('The one outcome box, for a match call (owner, 28 Dec 2026)', () => {
  it('shows the job questions and saves every answer of the one call once', async () => {
    const api = mockApi(routes(call(), { 'POST /matchmaking/seeker-answers': { ok: true } }));
    const onSaved = show();
    const form = await screen.findByRole('form', { name: 'Job questions' });
    const cart = within(form).getByRole('group', { name: 'The Food Cart · Cook' });
    await userEvent.click(within(cart).getByLabelText('Yes'));
    await userEvent.click(within(cart).getByLabelText('Yes, OK'));
    const rc = within(form).getByRole('group', { name: 'Royal classic · Cook' });
    await userEvent.click(within(rc).getByLabelText('No'));
    await userEvent.click(within(rc).getByLabelText('Too far'));
    expect(within(form).getByRole('button', { name: /send ₹99|on whatsapp/i })).toBeInTheDocument();
    expect(within(form).getByTestId('mo-copy-99')).toBeInTheDocument();
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(true));
    expect(api.calls('POST /matchmaking/seeker-answers')).toHaveLength(1);
    expect(api.calls('POST /matchmaking/seeker-answers')[0]!.body).toEqual({
      callRecordId: 'c1',
      jobSeekerId: 'js79',
      answers: [
        { vacancyId: 'v26', answer: 'yes', acceptsSalaryPaise: 1_600_000 },
        { vacancyId: 'v6', answer: 'no', reason: 'too_far' },
      ],
      next: { type: 'ask_owner' },
    });
    expect(api.calls('POST /calls/c1/outcome')).toHaveLength(0);
  });

  it('asks for the reason before it saves a "no"', async () => {
    const api = mockApi(routes(call()));
    show();
    const cart = within(await screen.findByRole('form', { name: 'Job questions' })).getByRole('group', { name: 'The Food Cart · Cook' });
    await userEvent.click(within(cart).getByLabelText('No'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Pick the reason for "no" (The Food Cart · Cook).');
    expect(api.calls('POST /matchmaking/seeker-answers')).toHaveLength(0);
  });

  it('an owner call asks about each person waiting and saves once', async () => {
    const api = mockApi(
      routes(call({ subjectType: 'business', subjectId: 'b32' }), {
        'GET /matchmaking/call-questions/c1': { matchCall: true, subjectId: 'b32', fits: [], waiting: [{ vacancyId: 'v26', vacancyCode: 'VC-00026', trade: 'Cook', people: [{ jobSeekerId: 'js79', code: 'JS-00079', name: 'NASEEMA' }] }] },
        'POST /matchmaking/owner-answers': { ok: true },
      }),
    );
    const onSaved = show();
    const one = await screen.findByRole('group', { name: 'NASEEMA' });
    await userEvent.click(within(one).getByLabelText('Yes, wants to meet'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.calls('POST /matchmaking/owner-answers').map((c) => c.body)).toEqual([{ callRecordId: 'c1', businessId: 'b32', answers: [{ vacancyId: 'v26', answer: 'yes', jobSeekerId: 'js79' }] }]);
  });

  it('a new-lead call has no job questions', async () => {
    const api = mockApi(routes(call({ purpose: 'general', relatedType: null, subjectType: 'lead', subjectId: 'l1' })));
    show();
    await screen.findByLabelText('Interested – call back');
    expect(screen.queryByRole('form', { name: 'Job questions' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('fits-line')).not.toBeInTheDocument();
    expect(api.calls('GET /matchmaking/call-questions/c1')).toHaveLength(0);
  });

  it('an inbound call keeps the normal list; one line offers the questions', async () => {
    mockApi(routes(call({ purpose: 'general', relatedType: null, direction: 'inbound' })));
    show();
    await screen.findByLabelText('Interested – call back');
    expect(screen.queryByRole('form', { name: 'Job questions' })).not.toBeInTheDocument();
    expect(await screen.findByTestId('fits-line')).toHaveTextContent('Fits 2 open jobs: ask now?');
  });
});
