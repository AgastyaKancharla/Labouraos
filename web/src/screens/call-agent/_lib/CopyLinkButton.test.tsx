import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import type { SeekerProfile } from './api';
import { CopyLinkButton } from './CopyLinkButton';
import { TermsUpdateBox } from './TermsUpdateBox';

// A Copy link button sits beside every Send-link button (owner, 28 Dec 2026). A copy sends nothing and says "Copied", never "sent".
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

  it('shows Copy link next to Send terms link in the terms box', () => {
    mockApi({});
    signInAs('call_agent');
    const profile = { id: 'js-1', name: 'Lakshmi Devi', terms: { currentVersion: '1.3', acceptedVersion: '1.2', needsReconsent: true } } as unknown as SeekerProfile;
    renderScreen(<TermsUpdateBox profile={profile} />, { portal: 'call-agent', path: '/call-agent/people/JS-00011' });
    expect(screen.getByRole('button', { name: 'Send terms link' })).toBeInTheDocument();
    expect(screen.getByTestId('terms-copy-link')).toBeInTheDocument();
  });
});

describe('Copy says "Copied" only when it was (28 Dec 2026)', () => {
  it('puts the text on the clipboard; if the browser refuses, says so and shows the text', async () => {
    const user = userEvent.setup();
    mockApi({ 'POST /x/copy': { text: 'Open https://x/l' } });
    signInAs('call_agent');
    const write = vi.spyOn(navigator.clipboard, 'writeText');
    renderScreen(<CopyLinkButton quiet copyPath="/x/copy" testId="q" />, { portal: 'call-agent', path: '/call-agent' });
    await user.click(screen.getByTestId('q'));
    await waitFor(() => expect(screen.getByTestId('q')).toHaveTextContent('Copied'));
    expect(write).toHaveBeenCalledWith('Open https://x/l');
    write.mockRejectedValue(new Error('refused'));
    await user.click(screen.getByTestId('q'));
    await waitFor(() => expect(screen.getByTestId('q')).toHaveTextContent('Not copied'));
    expect(screen.getByText('Open https://x/l')).toBeInTheDocument();
  });
});
