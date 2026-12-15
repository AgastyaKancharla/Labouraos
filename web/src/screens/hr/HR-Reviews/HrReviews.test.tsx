import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrReviews from './index';

const row = (over: Record<string, unknown>) => ({ id: 'p1', code: 'CA-0001', name: 'Deepa Nair', role: 'call_agent', status: 'active', daysWorked: 10, absent: 0, leave: 0, lateMinutes: 0, audits: 0, qualityAverage: null, ...over });

describe('HR-Reviews', () => {
  it('lists a new joiner who has not signed in yet, and each name opens that person\'s review page', async () => {
    signInAs('hr');
    mockApi({ 'GET /hr/performance/scorecards': { year: 2026, month: 12, total: 2, rows: [row({}), row({ id: 'new1', code: 'CA-0009', name: 'Zed New Joiner', status: 'pending_invite', daysWorked: 0 })] } });
    renderScreen(<HrReviews />, { portal: 'hr', path: '/hr/reviews' });
    const joiner = await screen.findByRole('link', { name: 'Zed New Joiner' });
    expect(joiner).toHaveAttribute('href', '/hr/performance/new1');
    expect(screen.getByText(/Not signed in yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Deepa Nair' })).toHaveAttribute('href', '/hr/performance/p1');
  });
});
