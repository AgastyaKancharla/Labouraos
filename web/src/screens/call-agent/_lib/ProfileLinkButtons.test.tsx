import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { ProfileLinkButtons } from './ProfileLinkButtons';

const at = (step: string, balanceDue = false) => {
  const api = mockApi({
    'GET /profile-stuck': { kind: 'job_seeker', id: 'js1', code: 'JS-1', name: 'Kusuma', owner: null, step, state: 'in_progress', reason: null, waitingForTeamLead: false, actions: [] },
    'GET /two-part-fee/balance': { balanceDue, reason: balanceDue ? null : 'switch_off' },
    'POST /two-part-fee/balance-link': { success: true, sentBy: 'whatsapp' },
    'POST /two-part-fee/balance-link/copy': { link: 'https://x/p/pay/abc', text: 'Laboura payment request: Rs 400 to LABOURA. Pay safely by UPI here: https://x/p/pay/abc' },
  });
  signInAs('call_agent');
  renderScreen(<ProfileLinkButtons jobSeekerId="js1" />, { portal: 'call-agent', path: '/call-agent' });
  return api;
};

describe('a job seeker’s links: only what is still open (22 Dec 2026)', () => {
  it('before consent: the consent link and one payment button, the ₹99 one', async () => {
    at('consent');
    expect(await screen.findByText('Send consent link')).toBeInTheDocument();
    expect(screen.getByText('Send ₹99 payment link')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Copy link' })).toHaveLength(2);
  });

  it('after consent: the ₹99 payment link alone', async () => {
    at('payment');
    expect(await screen.findByText('Send ₹99 payment link')).toBeInTheDocument();
    expect(screen.queryByText('Send consent link')).not.toBeInTheDocument();
  });

  it('paid: nothing to send', async () => {
    at('complete');
    expect(await screen.findByText('Paid. No link to send.')).toBeInTheDocument();
    expect(screen.queryByTestId('profile-links')).not.toBeInTheDocument();
  });
});

describe('the ₹400 balance (owner, 22 Dec 2026)', () => {
  it('paid the ₹99 and the ₹400 is due: the ₹400 balance button and its copy link show, not the ₹99 one', async () => {
    at('complete', true);
    expect(await screen.findByText('₹400 balance')).toBeInTheDocument();
    expect(screen.getByTestId('profile-copy-balance-link')).toBeInTheDocument();
    expect(screen.queryByText('Send ₹99 payment link')).not.toBeInTheDocument();
  });

  it('sends through the balance route, on WhatsApp first', async () => {
    const user = userEvent.setup();
    const api = at('complete', true);
    await screen.findByText('₹400 balance');
    await user.click(screen.getByRole('button', { name: 'Send on WhatsApp' }));
    await waitFor(() => expect(api.calls('POST /two-part-fee/balance-link')).toHaveLength(1));
    expect(api.calls('POST /two-part-fee/balance-link')[0]!.body).toMatchObject({ jobSeekerId: 'js1', channel: 'whatsapp' });
  });

  it('the copy link asks the balance route, not the ₹499 one', async () => {
    const user = userEvent.setup();
    const api = at('complete', true);
    await user.click(await screen.findByTestId('profile-copy-balance-link'));
    await waitFor(() => expect(api.calls('POST /two-part-fee/balance-link/copy')).toHaveLength(1));
    expect(api.calls('POST /consent/links/copy')).toHaveLength(0);
  });

  it('switch off or nothing due: no ₹400 button', async () => {
    at('complete', false);
    expect(await screen.findByText('Paid. No link to send.')).toBeInTheDocument();
    expect(screen.queryByText('₹400 balance')).not.toBeInTheDocument();
  });
});
