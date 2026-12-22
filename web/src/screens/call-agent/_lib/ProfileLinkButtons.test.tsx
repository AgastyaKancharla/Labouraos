import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { ProfileLinkButtons } from './ProfileLinkButtons';

const at = (step: string) => {
  mockApi({ 'GET /profile-stuck': { kind: 'job_seeker', id: 'js1', code: 'JS-1', name: 'Kusuma', owner: null, step, state: 'in_progress', reason: null, waitingForTeamLead: false, actions: [] } });
  signInAs('call_agent');
  renderScreen(<ProfileLinkButtons jobSeekerId="js1" />, { portal: 'call-agent', path: '/call-agent' });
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
