import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import type { SeekerProfile } from './api';
import { TermsUpdateBox } from './TermsUpdateBox';

const seeker = (terms: SeekerProfile['terms']) => ({ id: 'js-1', name: 'Lakshmi Devi', terms }) as unknown as SeekerProfile;

describe('TermsUpdateBox (terms 1.3, 2 Dec 2026)', () => {
  it('says bookings wait for the new terms and sends his terms link', async () => {
    const user = userEvent.setup();
    const api = mockApi({ 'POST /consent/links': { success: true, linkId: 'l1', expiresAt: '2026-12-04T10:00:00Z', sentBy: 'whatsapp' } });
    signInAs('call_agent');
    renderScreen(<TermsUpdateBox profile={seeker({ currentVersion: '1.3', acceptedVersion: '1.2', needsReconsent: true })} />, { portal: 'call-agent', path: '/call-agent/people/JS-00011' });
    expect(screen.getByTestId('terms-update-box')).toHaveTextContent('Lakshmi accepted terms 1.2 · version 1.3 is new.');
    expect(screen.getByTestId('terms-update-box')).toHaveTextContent('No interview can be booked');
    await user.click(screen.getByRole('button', { name: 'Send terms link' }));
    await waitFor(() => expect(api.calls('POST /consent/links')[0]!.body).toEqual({ jobSeekerId: 'js-1', channel: 'whatsapp' }));
  });

  it('shows nothing when the terms are current', () => {
    signInAs('call_agent');
    renderScreen(<TermsUpdateBox profile={seeker({ currentVersion: '1.3', acceptedVersion: '1.3', needsReconsent: false })} />, { portal: 'call-agent', path: '/call-agent/people/JS-00011' });
    expect(screen.queryByTestId('terms-update-box')).toBeNull();
  });
});
