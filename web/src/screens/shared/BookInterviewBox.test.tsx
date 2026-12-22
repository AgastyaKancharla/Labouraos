import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../test/utils';
import { BookInterviewBox } from './BookInterviewBox';

const options = (over: Record<string, unknown> = {}) => ({
  vacancy: { id: 'v1', code: 'VC-00007', trade: 'Cook', roleTitle: null, area: 'JP Nagar', business: { name: 'Art of brass', code: 'BZ-00008' } },
  jobSeeker: { id: 's1', code: 'JS-00010', firstName: 'Ravi' },
  interviewType: 'scheduled',
  slots: [{ id: 'slot1', startsAt: '2099-01-05T05:00:00Z', endsAt: '2099-01-05T06:00:00Z', placesLeft: 2 }],
  walkIn: { start: '10:30', end: '18:00' },
  firstInterviewAtOffice: false,
  warning: null,
  canPickAgent: true,
  ...over,
});
const agents = [
  { id: 'a1', code: 'AG-1', name: 'Asha', role: 'call_agent' },
  { id: 'a2', code: 'AG-2', name: 'Bhaskar', role: 'field_agent' },
];
const routes = (opts: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  'GET /matches/book-options/v1/JS-00010': opts,
  'GET /matches/follow-up-agents': agents,
  ...extra,
});
const render = () => renderScreen(<BookInterviewBox vacancyId="v1" jobSeekerId="JS-00010" onClose={() => undefined} />, { portal: 'ceo', path: '/ceo/matches' });

describe('Book interview box (owner, 21 Dec 2026)', () => {
  it('a senior must pick the agent who follows up; the picked agent is sent as onBehalfOfStaffId', async () => {
    const api = mockApi(routes(options(), { 'POST /interviews': { id: 'i1', replyDueAt: '2099-01-03T05:00:00Z' } }));
    signInAs('ceo');
    render();
    const send = await screen.findByRole('button', { name: 'Send the offer' });
    expect(send).toBeDisabled();
    fireEvent.change(await screen.findByLabelText('Agent who follows up'), { target: { value: 'a2' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send the offer' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Send the offer' }));
    expect(await screen.findByText(/Offer sent to Ravi/)).toBeInTheDocument();
    expect(screen.getByText(/Bhaskar follows up with him/)).toBeInTheDocument();
    expect(api.calls('POST /interviews')[0]?.body).toEqual({ vacancyId: 'v1', jobSeekerId: 's1', slotId: 'slot1', onBehalfOfStaffId: 'a2' });
  });

  it('an agent has no picker and books for himself', async () => {
    const api = mockApi({
      'GET /matches/book-options/v1/JS-00010': options({ canPickAgent: false }),
      'POST /interviews': { id: 'i1' },
    });
    signInAs('call_agent');
    render();
    fireEvent.click(await screen.findByRole('button', { name: 'Send the offer' }));
    await screen.findByText(/Offer sent to Ravi/);
    expect(screen.queryByLabelText('Agent who follows up')).not.toBeInTheDocument();
    expect(api.calls('POST /interviews')[0]?.body).toEqual({ vacancyId: 'v1', jobSeekerId: 's1', slotId: 'slot1' });
  });

  it('a shop that is not field-checked shows the warning and cannot be booked until the tick is on; the tick is sent', async () => {
    const api = mockApi(routes(options({ warning: { code: 'NOT_FIELD_CHECKED', message: 'The field visit is not done yet.' }, canPickAgent: false }), { 'POST /interviews': { id: 'i1' } }));
    signInAs('call_agent');
    render();
    expect(await screen.findByTestId('book-warning')).toHaveTextContent('The field visit is not done yet.');
    expect(screen.getByRole('button', { name: 'Send the offer' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /I understand, book anyway/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Send the offer' }));
    await screen.findByText(/Offer sent to Ravi/);
    expect(api.calls('POST /interviews')[0]?.body).toMatchObject({ acknowledgeNotFieldChecked: true });
  });

  it('with no slot on a walk-in job, he is booked for a picked day', async () => {
    const api = mockApi(routes(options({ interviewType: 'walk_in', slots: [], canPickAgent: false }), { 'POST /interviews': { id: 'i1' } }));
    signInAs('call_agent');
    render();
    expect(await screen.findByText(/Walk-in, 10:30 AM to 6:00 PM/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send the offer' }));
    await screen.findByText(/Offer sent to Ravi/);
    expect(api.calls('POST /interviews')[0]?.body).toMatchObject({ walkInDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });

  it('a shop inside the owner\'s home: only the Laboura office booking is offered', async () => {
    const api = mockApi(routes(options({ firstInterviewAtOffice: true, canPickAgent: false }), { 'POST /interviews': { id: 'i1' } }));
    signInAs('call_agent');
    render();
    expect(screen.queryByRole('button', { name: 'Send the offer' })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByTestId('book-at-office'));
    await screen.findByText(/Offer sent to Ravi/);
    expect(api.calls('POST /interviews')[0]?.body).toMatchObject({ interviewType: 'laboura_office' });
  });

  it('shows the server\'s refusal and keeps the box open', async () => {
    mockApi(routes(options({ canPickAgent: false }), { 'POST /interviews': { status: 400, body: { statusCode: 400, message: 'The job seeker does not pass current matching rules for this vacancy' } } }));
    signInAs('call_agent');
    render();
    fireEvent.click(await screen.findByRole('button', { name: 'Send the offer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('does not pass current matching rules');
    expect(screen.getByRole('button', { name: 'Send the offer' })).toBeInTheDocument();
  });
});
