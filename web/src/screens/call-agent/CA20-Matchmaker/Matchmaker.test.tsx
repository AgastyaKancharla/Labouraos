import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { NOW } from '../_lib/fixtures';
import type { MatchmakerLists } from './api';
import Matchmaker from './index';
import { businessLinks, off } from '../../shared/PayLinks/testData';

const path = { portal: 'call-agent' as const, path: '/call-agent/matchmaker', now: NOW };

const task = { taskId: 't1', code: 'FU-00001', assignedStaffId: 'me', nextCallAt: '2026-11-11T09:00:00Z', note: 'Owner in a meeting' };
const lists = (over: Partial<MatchmakerLists> = {}): MatchmakerLists => ({
  now: NOW.toISOString(),
  lane: 'matchmaker',
  interviewsToday: [{
    interviewId: 'i0', interviewCode: 'IV-0', businessId: 'b0', businessCode: 'BZ-0', businessName: 'Today Tiffins', ownerPhoneMasked: '******1111',
    candidateName: 'Ravi K', candidateCode: 'JS-1', jobTitle: 'Cook', slotStartsAt: '2026-11-11T05:00:00Z', slotEndsAt: '2026-11-11T06:00:00Z', state: 'upcoming',
  }],
  waitingForResult: [{
    interviewId: 'i1', interviewCode: 'IV-1', businessId: 'b1', businessCode: 'BZ-1', businessName: 'Green Leaf Café', ownerPhoneMasked: '******0539',
    candidateName: 'Imran Shaikh', candidateCode: 'JS-2', jobTitle: 'Waiter', slotEndsAt: '2026-11-09T06:00:00Z', hoursSinceSlot: 52, ageDays: 2,
    chaseFrom: '2026-11-10T05:00:00Z', chaseDue: true, candidateAnswer: 'offered_yes', resultLinkSentAt: null, task,
  }],
  feeUnpaid: [{
    placementId: 'p1', placementCode: 'PL-1', businessId: 'b2', businessCode: 'BZ-2', businessName: 'Sri Sai Hotel', ownerPhoneMasked: '******2222',
    candidateName: 'Manju S', candidateCode: 'JS-3', selectedAt: '2026-10-30T06:00:00Z', hoursSinceSelected: 288, ageDays: 12, pastWindow: true, linkLastSentAt: null, task: null,
  }],
  counts: { interviewsToday: 1, resultsWaiting: { count: 1, chaseDueCount: 1, oldestDays: 2 }, feeUnpaid: { count: 1, pastWindowCount: 1, oldestDays: 12 } },
  ...over,
});

describe('Matchmaker console (CA20, 12 Dec 2026)', () => {
  it('shows the three lists with masked phones, ages and the candidate answer, and no rupee text', async () => {
    mockApi({ 'GET /call-work/matchmaker': lists() });
    signInAs('call_agent');
    const { container } = renderScreen(<Matchmaker />, path);
    const waiting = await screen.findByTestId('mm-waiting');
    expect(within(waiting).getByText('Green Leaf Café')).toBeInTheDocument();
    expect(within(waiting).getByText(/Over 2 days ago · Owner phone \*{6}0539/)).toBeInTheDocument();
    expect(within(waiting).getByText(/Candidate says: offered the job/)).toBeInTheDocument();
    expect(within(waiting).getByText('Chase now')).toBeInTheDocument();
    expect(within(waiting).getByText('Note: Owner in a meeting')).toBeInTheDocument();
    expect(within(screen.getByTestId('mm-today')).getByText('Today Tiffins')).toBeInTheDocument();
    const fee = screen.getByTestId('mm-fee');
    expect(within(fee).getByText(/Selected 12 days ago/)).toBeInTheDocument();
    expect(within(fee).getByText('Past 24 hours')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/₹|\brupee/i);
  });

  it('explains a 403 for the supply lane', async () => {
    mockApi({ 'GET /call-work/matchmaker': { status: 403, body: { statusCode: 403, message: 'The matchmaker lists are for the matchmaker lane' } } });
    signInAs('call_agent');
    renderScreen(<Matchmaker />, path);
    expect(await screen.findByText(/This page is for matchmakers/)).toBeInTheDocument();
  });

  it('says so when nothing is waiting', async () => {
    mockApi({ 'GET /call-work/matchmaker': lists({ interviewsToday: [], waitingForResult: [], feeUnpaid: [] }) });
    signInAs('call_agent');
    renderScreen(<Matchmaker />, path);
    expect(await screen.findByText('No interview is waiting for a result.')).toBeInTheDocument();
    expect(screen.getByText('No selection is waiting for its fee.')).toBeInTheDocument();
    expect(screen.getByText('No interviews today.')).toBeInTheDocument();
  });

  it('resends the payment link on an unpaid row', async () => {
    const api = mockApi({
      'GET /call-work/matchmaker': lists(),
      'GET /businesses/BZ-2/pay-links': businessLinks({ agreement: off, firstHire: off, guaranteeUpgrade: null }),
      'POST /placements/p1/resend-payment': { paymentId: 'x', sentBy: 'whatsapp' },
    });
    signInAs('call_agent');
    renderScreen(<Matchmaker />, path);
    const fee = await screen.findByTestId('mm-fee');
    await userEvent.click(within(fee).getByTestId('mm-open-PL-1'));
    await userEvent.click(within(await within(fee).findByTestId('pay-link-atSelection-PL-1')).getByRole('button', { name: /WhatsApp/i }));
    await waitFor(() => expect(api.calls('POST /placements/p1/resend-payment')).toHaveLength(1));
    expect(api.calls('POST /placements/p1/resend-payment')[0]!.body).toEqual({ channel: 'whatsapp' });
  });

  it('records "Selected" with a code the owner read out (code bound to the details, salary sent as paise)', async () => {
    const api = mockApi({
      'GET /call-work/matchmaker': lists(),
      'POST /interviews/i1/staff-result/otp': { otpRequestId: 'otp1', sentToLast4: '0539', sentToPhone: '98450 10539', contactName: 'Owner', contactRole: 'owner' },
      'POST /interviews/i1/staff-result': { interviewId: 'i1', decision: 'selected', source: 'agent_otp', placementCode: 'PL-9', paymentLinkSent: true },
    });
    signInAs('call_agent');
    renderScreen(<Matchmaker />, path);
    await userEvent.click(await screen.findByRole('button', { name: 'Record result' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Selected'));
    await userEvent.type(within(dialog).getByLabelText(/Monthly salary agreed/), '18000');
    await userEvent.type(within(dialog).getByLabelText('Joining date'), '2026-11-20');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send the code to the owner' }));
    // 18 Dec 2026: the whole number the code went to (owner, 17 Dec: no stars for staff).
    expect(await within(dialog).findByText('Code sent to 98450 10539. Ask the owner to read it out.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Code the owner reads out'), '123456');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record result' }));
    await waitFor(() => expect(api.calls('POST /interviews/i1/staff-result')).toHaveLength(1));
    expect(api.calls('POST /interviews/i1/staff-result/otp')[0]!.body).toEqual({ decision: 'selected', salaryPaise: 1800000, joiningDate: '2026-11-20' });
    expect(api.calls('POST /interviews/i1/staff-result')[0]!.body).toEqual({ decision: 'selected', salaryPaise: 1800000, joiningDate: '2026-11-20', otpRequestId: 'otp1', code: '123456' });
  });

  it('records "Not selected" with a fixed reason and no code, with a note (own call)', async () => {
    const api = mockApi({
      'GET /call-work/matchmaker': lists(),
      'POST /interviews/i1/staff-result': { interviewId: 'i1', decision: 'not_selected', source: 'agent_call', placementCode: null, paymentLinkSent: false },
    });
    signInAs('call_agent');
    renderScreen(<Matchmaker />, path);
    await userEvent.click(await screen.findByRole('button', { name: 'Record result' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Not selected'));
    await userEvent.selectOptions(within(dialog).getByLabelText('Reason'), 'communication');
    await userEvent.click(within(dialog).getByLabelText(/No code: my own call/));
    const save = within(dialog).getByRole('button', { name: 'Record result' });
    expect(save).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Note about the call/), 'Owner said no on call');
    await userEvent.click(save);
    await waitFor(() => expect(api.calls('POST /interviews/i1/staff-result')).toHaveLength(1));
    expect(api.calls('POST /interviews/i1/staff-result')[0]!.body).toEqual({ decision: 'not_selected', reason: 'communication', note: 'Owner said no on call' });
  });

  it('records "Did not come" and shows the server\'s refusal when the candidate was marked arrived', async () => {
    const api = mockApi({
      'GET /call-work/matchmaker': lists(),
      'POST /interviews/i1/staff-result': { status: 409, body: { statusCode: 409, message: 'The candidate was marked as arrived' } },
    });
    signInAs('call_agent');
    renderScreen(<Matchmaker />, path);
    await userEvent.click(await screen.findByRole('button', { name: 'Record result' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Did not come'));
    await userEvent.click(within(dialog).getByLabelText(/No code: my own call/));
    await userEvent.type(within(dialog).getByLabelText(/Note about the call/), 'Owner says he never came');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record result' }));
    await waitFor(() => expect(api.calls('POST /interviews/i1/staff-result')).toHaveLength(1));
    expect(await within(dialog).findByText('The candidate was marked as arrived')).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
  });

  it('Mark chasing saves the note and the next call time', async () => {
    const api = mockApi({ 'GET /call-work/matchmaker': lists(), 'POST /call-work/matchmaker/chases/t1/mark': { taskId: 't1' } });
    signInAs('call_agent');
    renderScreen(<Matchmaker />, path);
    await userEvent.click(await screen.findByRole('button', { name: 'Mark chasing' }));
    const dialog = await screen.findByRole('dialog');
    const note = within(dialog).getByLabelText('Note');
    await userEvent.clear(note);
    await userEvent.type(note, 'Call after lunch');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls('POST /call-work/matchmaker/chases/t1/mark')).toHaveLength(1));
    expect(api.calls('POST /call-work/matchmaker/chases/t1/mark')[0]!.body).toEqual({ note: 'Call after lunch' });
  });
});
