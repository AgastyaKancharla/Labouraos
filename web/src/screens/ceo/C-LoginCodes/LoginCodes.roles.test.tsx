import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import LoginCodes from './index';

const NOW = new Date('2026-12-13T06:30:00Z');
const common = { 'GET /password-resets/pending': [], 'GET /review-flags': [], 'GET /refunds/due': [], 'GET /payroll/corrections': { status: 'waiting', rows: [] }, 'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: NOW.toISOString() } };

describe('Login codes: role words', () => {
  it('shows HR and quality auditor as words, never the raw codes', async () => {
    mockApi({
      ...common,
      'GET /login-codes/pending': [{ id: 'r1', createdAt: '2026-12-13T03:34:00Z', expiresAt: '2026-12-13T03:44:00Z', status: 'pending', staff: { id: 'qa1', name: 'Quality Person', code: 'QA-0001', role: 'quality_auditor' }, staffDevice: { id: 'd', label: 'Office PC 1', platform: 'Windows' } }],
      'GET /ceo/access': {
        summary: { waiting: 1, codesToday: 0, locked: 0, invitesPending: 1 },
        locked: [],
        invites: [{ id: 'h1', code: 'HR-0002', name: 'New Hr Person', role: 'hr', invitedAt: '2026-12-13T01:00:00Z', expired: false }],
        codes: [],
      },
    });
    signInAs('ceo');
    renderScreen(<LoginCodes />, { portal: 'ceo', path: '/ceo/login-codes', now: NOW });
    expect(await screen.findByText('Quality Person')).toBeInTheDocument();
    expect(await screen.findByText(/Quality auditor/)).toBeInTheDocument();
    expect(await screen.findByText(/Not signed in yet · HR$/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/quality_auditor|\bhr\b(?!\w)/);
  });
});
