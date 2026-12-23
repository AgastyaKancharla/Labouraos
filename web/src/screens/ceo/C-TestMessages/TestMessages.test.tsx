import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import TestMessages from '.';
import Interviews from '../C-Interviews';
import { History } from '../../call-agent/_lib/ProfileParts';

const ROW = {
  id: 'o1', at: '2026-12-04T12:30:00.000Z', channel: 'whatsapp', template: 'interview_result_request', recipientLast4: '1234',
  subject: { type: 'business', id: 'bz1', code: 'BZ-00007' }, related: { type: 'interview', id: 'iv1', code: 'IV-00003' },
  variables: { link: 'https://app.laboura.example/p/result/tok', interviewTime: '4 Dec 2026, 5:30 pm' },
  links: [{ name: 'link', url: 'https://app.laboura.example/p/result/tok' }],
};

describe('C-TestMessages (test site only, 4 Dec 2026)', () => {
  it('lists the messages newest first with "Open link", filters by template and record code, and is a tab under System in the CEO menu in test mode', async () => {
    signInAs('ceo');
    const api = mockApi({
      'GET /ceo/test-messages': { templates: ['interview_result_request', 'interview_offer'], rows: [ROW] },
      'GET /ceo/test-messages/status': { enabled: true },
    });
    renderScreen(<TestMessages />, { portal: 'ceo', path: '/ceo/test-messages' });
    expect(await screen.findByText('••••1234')).toBeInTheDocument();
    expect(screen.getByText('BZ-00007 · IV-00003')).toBeInTheDocument();
    expect(screen.getByTestId('test-message-link')).toHaveAttribute('href', 'https://app.laboura.example/p/result/tok');
    expect(screen.getByTestId('test-message-link')).toHaveTextContent('Open link');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Message template' }), 'interview_offer');
    await waitFor(() => expect(api.calls('GET /ceo/test-messages').at(-1)!.query.get('template')).toBe('interview_offer'));
    await userEvent.type(screen.getByRole('textbox', { name: 'Record code' }), 'JS-00001');
    await waitFor(() => expect(api.calls('GET /ceo/test-messages').at(-1)!.query.get('code')).toBe('JS-00001'));
    const tabs = await screen.findByTestId('ceo-hub-tabs');
    expect(await within(tabs).findByRole('link', { name: 'Test messages' })).toHaveAttribute('href', '/ceo/test-messages');
  });

  it('shows the safety list and marks a message it held back (5 Dec 2026)', async () => {
    signInAs('ceo');
    mockApi({
      'GET /ceo/test-messages': {
        safetyList: { on: true, numbers: 2 },
        templates: ['verification_code'],
        rows: [{ ...ROW, id: 'o2', template: 'verification_code', channel: 'whatsapp', variables: { code: '(not kept)' }, links: [], held: 'held: not on the safety list' },
          { ...ROW, id: 'o3', template: 'click_to_call', channel: 'call', variables: {}, links: [], held: 'held: not on the safety list' }],
      },
      'GET /ceo/test-messages/status': { enabled: true, safetyList: { on: true, numbers: 2 } },
    });
    renderScreen(<TestMessages />, { portal: 'ceo', path: '/ceo/test-messages' });
    expect(await screen.findByTestId('safety-list-on')).toHaveTextContent('Safety list on: 2 numbers');
    expect(screen.getAllByTestId('test-message-held')).toHaveLength(2);
    expect(screen.getAllByTestId('test-message-held')[0]).toHaveTextContent('held: not on the safety list');
    expect(within(screen.getByRole('main')).getByText('Call')).toBeInTheDocument();
    expect(screen.queryByTestId('test-message-link')).toBeNull();
  });

  it('is hidden from the CEO menu and says so when the server is not in test mode (404)', async () => {
    signInAs('ceo');
    mockApi({
      'GET /ceo/test-messages': { status: 404, body: { statusCode: 404, message: 'Not found' } },
      'GET /ceo/test-messages/status': { enabled: false },
    });
    renderScreen(<TestMessages />, { portal: 'ceo', path: '/ceo/test-messages' });
    expect(await screen.findByTestId('not-test-mode')).toBeInTheDocument();
    const tabs = await screen.findByTestId('ceo-hub-tabs');
    expect(within(tabs).queryByRole('link', { name: 'Test messages' })).toBeNull();
  });
});

describe('Resend the result link to the owner (web, 4 Dec 2026)', () => {
  const pending = {
    id: 'iv1', code: 'IV-00003', slotStartsAt: '2026-12-04T10:00:00.000Z', slotEndsAt: '2026-12-04T11:00:00.000Z',
    jobSeeker: { id: 'js1', code: 'JS-00011', name: 'Test Candidate' }, trade: 'Cook', vacancy: { id: 'vc1', code: 'VC-00001' },
    business: { id: 'bz1', code: 'BZ-00007', name: 'Test Shop' }, owner: 'Owner', type: 'walk_in', fieldAgent: null,
    status: 'confirmed', result: null, resultDueAt: '2026-12-04T14:30:00.000Z', overdue: false, offerSentAt: '2026-12-03T10:00:00.000Z',
    replyDueAt: '2026-12-05T10:00:00.000Z', candidateCheckAnswer: null, resultRequestSentAt: '2026-12-04T11:00:00.000Z', resultRecordedAt: null,
  };

  it('C-Interviews: a result still awaited after the request went has the button, which sends a fresh link', async () => {
    signInAs('ceo');
    const api = mockApi({
      'GET /ceo/interviews': {
        summary: { today: 1, inRange: 1, resultsDueToday: 1, resultsOverdue: 0, mismatches: 0, awaitingReply: 0, noShowsThisWeek: 0 },
        rows: [pending], resultsPending: [pending, { ...pending, id: 'iv2', resultRequestSentAt: null, jobSeeker: { ...pending.jobSeeker, name: 'Other Candidate' } }],
        mismatches: [], awaitingReply: [],
      },
      'POST /interviews/iv1/resend-result-link': { interviewId: 'iv1', sent: true, nextAllowedAt: '2026-12-04T13:00:00.000Z', testModeLink: 'https://app.laboura.example/p/result/new' },
    });
    renderScreen(<Interviews />, { portal: 'ceo', path: '/ceo/interviews' });
    const buttons = await screen.findAllByTestId('resend-result-link');
    expect(buttons).toHaveLength(1);
    await userEvent.click(buttons[0]);
    expect(await screen.findByTestId('resend-result-done')).toHaveTextContent('Result link sent to the owner');
    expect(api.calls('POST /interviews/iv1/resend-result-link')).toHaveLength(1);
  });

  it("the call agent's profile history shows it only on an offer marked resendable, and shows the server's refusal", async () => {
    signInAs('call_agent');
    mockApi({
      'POST /interviews/iv1/resend-result-link': { status: 429, body: { statusCode: 429, code: 'RESEND_TOO_SOON', message: 'The result link was sent less than 30 minutes ago' } },
    });
    renderScreen(
      <History rows={[
        { kind: 'offer', at: '2026-12-04T10:00:00.000Z', businessName: 'Test Shop', status: 'confirmed', result: null, interviewId: 'iv1', resultLinkResendable: true },
        { kind: 'offer', at: '2026-12-03T10:00:00.000Z', businessName: 'Other Shop', status: 'confirmed', result: null, interviewId: 'iv2', resultLinkResendable: false },
      ]} />,
    );
    const buttons = screen.getAllByTestId('resend-result-link');
    expect(buttons).toHaveLength(1);
    await userEvent.click(buttons[0]);
    expect(await screen.findByRole('alert')).toHaveTextContent('less than 30 minutes ago');
  });
});
