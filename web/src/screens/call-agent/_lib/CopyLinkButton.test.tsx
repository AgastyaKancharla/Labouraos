import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import type { SeekerProfile } from './api';
import { CopyLinkButton } from './CopyLinkButton';
import { TermsUpdateBox } from './TermsUpdateBox';

// Copy link stays for links that are not a person's consent or payment link. A copy sends nothing and says "Copied", never "sent".
describe('Copy link beside Send (23 Dec 2026)', () => {
  it('the generic button posts to the copy route, shows Copied and the link, sends nothing', async () => {
    const user = userEvent.setup();
    const api = mockApi({ 'POST /placements/p-1/resend-payment/copy': { link: 'https://x/pay/abc', text: 'Pay here https://x/pay/abc' } });
    signInAs('call_agent');
    renderScreen(<CopyLinkButton copyPath="/placements/p-1/resend-payment/copy" testId="c" />, { portal: 'call-agent', path: '/call-agent' });
    await user.click(screen.getByTestId('c'));
    await waitFor(() => expect(screen.getByTestId('c')).toHaveTextContent('Copied'));
    expect(api.calls('POST /placements/p-1/resend-payment/copy')).toHaveLength(1);
    expect(screen.getByText(/Nothing was sent/)).toBeInTheDocument();
    expect(screen.getByText('Pay here https://x/pay/abc')).toBeInTheDocument();
  });

  it('the quiet button keeps rows tidy: no hint', async () => {
    const user = userEvent.setup();
    mockApi({ 'POST /x/copy': { text: 'https://x/l' } });
    signInAs('call_agent');
    renderScreen(<CopyLinkButton quiet copyPath="/x/copy" testId="q" />, { portal: 'call-agent', path: '/call-agent' });
    await user.click(screen.getByTestId('q'));
    await waitFor(() => expect(screen.getByTestId('q')).toHaveTextContent('Copied'));
    expect(screen.queryByText(/Nothing was sent/)).toBeNull();
  });

  it('the terms box sends only: a consent link is never copied (28 Dec 2026)', () => {
    mockApi({});
    signInAs('call_agent');
    const profile = { id: 'js-1', name: 'Lakshmi Devi', terms: { currentVersion: '1.3', acceptedVersion: '1.2', needsReconsent: true } } as unknown as SeekerProfile;
    renderScreen(<TermsUpdateBox profile={profile} />, { portal: 'call-agent', path: '/call-agent/people/JS-00011' });
    expect(screen.getByRole('button', { name: 'Send terms link' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /copy/i })).not.toBeInTheDocument();
  });
});
