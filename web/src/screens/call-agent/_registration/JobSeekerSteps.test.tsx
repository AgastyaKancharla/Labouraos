import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderScreen, signInAs } from '../../../test/utils';
import { JobSeekerSteps, stepOnLink } from './JobSeekerSteps';
import type { JobSeekerStatus } from './api';

const step = (state: string, time: string | null = null) => ({ state, time, reason: null });
const status = (over: Partial<JobSeekerStatus> = {}): JobSeekerStatus =>
  ({
    id: 'js-uuid', code: 'JS-01042', name: 'Kavya Reddy', age: 28, gender: 'female', phone: '9876502345', phoneVerifiedAt: null, locality: null, travelDistanceKm: null,
    shiftPreference: null, salaryPeriod: null, trades: [], status: 'consented', stage: 'in_progress', nextStep: 'payment',
    steps: { phone: step('done'), consent: step('done'), selfie: step('not_started'), idCheck: step('not_started'), payment: step('not_started') },
    consent: { requiredGiven: 5, requiredTotal: 5, promotions: false }, registrationLinkExpiresAt: null, paymentOnlyLink: null, paymentConfirmedAt: null,
    paymentReceivedAt: null, guaranteeEndsAt: null, latestLink: null,
    ...over,
  }) as JobSeekerStatus;

const render = (s: JobSeekerStatus) => renderScreen(<JobSeekerSteps s={s} />, { portal: 'call-agent', path: '/call-agent/x' });

describe('JobSeekerSteps (owner, 21 Dec 2026)', () => {
  it('with the selfie and ID check asked: four numbered rows, as before', () => {
    signInAs('call_agent');
    render(status());
    const list = screen.getByTestId('job-seeker-steps');
    expect(within(list).getByText(/^1 · /)).toBeInTheDocument();
    expect(within(list).getByText(/^2 · Selfie/)).toBeInTheDocument();
    expect(within(list).getByText(/^3 · /)).toBeInTheDocument();
    expect(within(list).getByText(/^4 · /)).toBeInTheDocument();
  });

  it('consent only: the selfie and ID rows are hidden and the rows are numbered 1, 2', () => {
    signInAs('call_agent');
    render(status({ selfieIdRequired: false }));
    const list = screen.getByTestId('job-seeker-steps');
    expect(within(list).queryByText(/Selfie/)).not.toBeInTheDocument();
    expect(within(list).queryByText(/^3 · /)).not.toBeInTheDocument();
    expect(within(list).getByText(/^1 · /)).toBeInTheDocument();
    expect(within(list).getByText(/^2 · /)).toBeInTheDocument();
  });

  it('stepOnLink: a consent-only link is on consent, then the payment; nothing else', () => {
    const open = status({ selfieIdRequired: false, steps: { ...status().steps, consent: step('not_started') } as JobSeekerStatus['steps'] });
    expect(stepOnLink(open)).toBe('consent');
    const link = (kind: 'registration' | 'payment') => ({ kind, sentAt: 'x', openedAt: null, lastSeenAt: null, expiresAt: 'y', live: true });
    expect(stepOnLink(status({ selfieIdRequired: false, latestLink: link('payment') }))).toBe('payment');
    expect(stepOnLink(status({ selfieIdRequired: false, latestLink: link('registration') }))).toBeNull();
    // Default (absent) is the old order.
    expect(stepOnLink(status())).toBe('selfie');
  });
});
