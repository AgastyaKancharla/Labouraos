import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { AgentScriptBox } from './AgentScriptBox';

// A box whose lines lack Kannada shows no language switch (it stays English).
vi.mock('../../../i18n/kn', () => ({ kn: {}, KANNADA_NAME: 'ಕನ್ನಡ' }));

describe('AgentScriptBox without Kannada', () => {
  it('hides the "English | ಕನ್ನಡ" switch', async () => {
    mockApi({
      'GET /screens/call-registration/options': {
        city: 'Bengaluru', areas: [],
        scriptTerms: { activationFeePaise: 49900, placementFeePercent: 15, gstPercent: 0, jobSeekerGuaranteeDays: 30, replacementWindowDays: 60, maxFreeReplacements: 2, noBypassMonths: 12, noBypassPenaltyPercent: 50 },
      },
    });
    signInAs('call_agent');
    renderScreen(<AgentScriptBox kind="job_seeker" code="JS-1" />, { portal: 'call-agent', path: '/x' });
    expect(await screen.findByText('Your details are saved with Laboura. Your ID is JS-1.')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Language of this box' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'ಕನ್ನಡ' })).toBeNull();
  });
});
