import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../test/utils';
import { PaymentProofBox } from './PaymentProofBox';

const row = (extra: Record<string, unknown> = {}) => ({
  id: 'p1', status: 'hint', utr: '431212008877', utrLast4: '8877', payerNameShown: 'RAVI K', amountPaise: 9900, paidAtShown: null,
  source: 'agent_form', capturedAt: '2026-12-28T05:00:00.000Z', ...extra,
});

describe('Payment proof on a person page (owner, 28 Dec 2026, money build 1)', () => {
  it('saves the 12 digits, the name, the amount and the time as a note, and says in words that it does not mark anyone paid', async () => {
    const user = userEvent.setup();
    signInAs('call_agent');
    const api = mockApi({
      'GET /job-seekers/js-1/payment-proofs': { proofs: [] },
      'POST /job-seekers/js-1/payment-proofs': {
        proof: row(), message: 'Saved. Waiting for the bank. This does not mark anyone paid: the payment counts when the bank line arrives.', alreadySaved: false,
      },
    });
    renderScreen(<PaymentProofBox subjectType="job_seeker" subjectId="js-1" />);
    // Closed to begin with: no request is made until it is opened.
    expect(api.calls('GET /job-seekers/js-1/payment-proofs')).toHaveLength(0);
    await user.click(await screen.findByRole('button', { name: 'Customer says they paid' }));
    const panel = await screen.findByTestId('payment-proof-panel');
    expect(within(panel).getByText(/does not mark anyone paid/)).toBeInTheDocument();
    expect(await within(panel).findByText('No payment proof saved yet.')).toBeInTheDocument();

    const save = within(panel).getByRole('button', { name: 'Save proof' });
    expect(save).toBeDisabled();
    await user.type(within(panel).getByLabelText(/Name shown on the payer's app/), '  RAVI K ');
    await user.type(within(panel).getByLabelText(/UPI transaction number \(12 digits\)/), '4312 1200 887');
    expect(save).toBeDisabled();
    await user.type(within(panel).getByLabelText(/UPI transaction number \(12 digits\)/), '7');
    expect(save).toBeEnabled();
    await user.click(within(panel).getByRole('button', { name: '₹99' }));
    await user.type(within(panel).getByLabelText(/Time shown on the screenshot/), '2026-12-28T10:30');
    await user.click(save);

    await waitFor(() => expect(api.calls('POST /job-seekers/js-1/payment-proofs')).toHaveLength(1));
    expect(api.calls('POST /job-seekers/js-1/payment-proofs')[0].body).toEqual({
      utr: '431212008877', payerNameShown: 'RAVI K', amountPaise: 9900, paidAtShown: '2026-12-28T05:00:00.000Z',
    });
  });

  it('with only the last 4 digits it sends utrLast4 and warns that the bank line cannot be found by itself', async () => {
    const user = userEvent.setup();
    signInAs('team_lead');
    const api = mockApi({
      'GET /businesses/biz-1/payment-proofs': { proofs: [] },
      'POST /businesses/biz-1/payment-proofs': { proof: row({ utr: null }), message: 'Saved the last 4 digits.', alreadySaved: false },
    });
    renderScreen(<PaymentProofBox subjectType="business" subjectId="biz-1" />);
    await user.click(await screen.findByRole('button', { name: 'Customer says they paid' }));
    const panel = await screen.findByTestId('payment-proof-panel');
    await user.click(within(panel).getByLabelText('I can read only the last 4 digits'));
    expect(within(panel).getByText(/cannot find the bank line by itself/)).toBeInTheDocument();
    await user.type(within(panel).getByLabelText(/Last 4 digits of the UPI transaction number/), '88777');
    await user.click(within(panel).getByRole('button', { name: 'Save proof' }));
    await waitFor(() => expect(api.calls('POST /businesses/biz-1/payment-proofs')).toHaveLength(1));
    expect(api.calls('POST /businesses/biz-1/payment-proofs')[0].body).toEqual({ utrLast4: '8877' });
  });

  it('lists what is saved with a plain status, never a bank figure; shows a refusal from the server', async () => {
    const user = userEvent.setup();
    signInAs('finance');
    mockApi({
      'GET /job-seekers/js-1/payment-proofs': {
        proofs: [row(), row({ id: 'p2', status: 'linked', utr: '512345678901', payerNameShown: null, amountPaise: null, source: 'chat_text' }), row({ id: 'p3', status: 'conflict', utr: null, utrLast4: '1234' })],
      },
      'POST /job-seekers/js-1/payment-proofs': { status: 400, body: { statusCode: 400, message: 'A UPI transaction number has exactly 12 digits.' } },
    });
    renderScreen(<PaymentProofBox subjectType="job_seeker" subjectId="js-1" />);
    await user.click(await screen.findByRole('button', { name: 'Customer says they paid' }));
    const rows = await screen.findAllByTestId('payment-proof-row');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('431212008877 · ₹99 · RAVI K · Waiting for the bank');
    expect(rows[1]).toHaveTextContent('512345678901 · Found in the bank. Paid');
    expect(rows[1]).toHaveTextContent('Typed by the customer in the chat');
    expect(rows[2]).toHaveTextContent('ending 1234 · ₹99 · RAVI K · Finance will look at it');
    await user.type(screen.getByLabelText(/UPI transaction number \(12 digits\)/), '431212008877');
    await user.click(screen.getByRole('button', { name: 'Save proof' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A UPI transaction number has exactly 12 digits.');
  });

  it('is not shown to a Manager, a field agent or HR (the server refuses them too)', async () => {
    mockApi({});
    for (const role of ['manager', 'field_agent', 'hr'] as const) {
      signInAs(role);
      const { unmount } = renderScreen(<PaymentProofBox subjectType="job_seeker" subjectId="js-1" />);
      expect(screen.queryByTestId('payment-proof')).toBeNull();
      unmount();
    }
  });
});
