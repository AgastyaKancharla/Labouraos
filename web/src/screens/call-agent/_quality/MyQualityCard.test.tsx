import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { summary } from './fixtures';
import { MyQualityCard } from './MyQualityCard';

const path = { portal: 'call-agent' as const, path: '/call-agent' };
const bell = { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: '2026-12-09T06:00:00.000Z' };

describe('My quality card on the call agent Home', () => {
  it('shows this week, what is new and what needs him, and opens My quality', async () => {
    const api = mockApi({ 'GET /me/quality': { summary: summary() }, 'GET /notifications/bell': bell });
    signInAs('call_agent');
    renderScreen(<MyQualityCard />, path);
    const card = await screen.findByTestId('my-quality-card');
    expect(card).toHaveTextContent('This week 84 · 3 reviews');
    expect(card).toHaveTextContent('1 new');
    expect(card).toHaveTextContent('2 unread messages');
    expect(card).toHaveTextContent('1 to read and confirm');
    expect(card).toHaveAttribute('href', '/call-agent/quality');
    expect(api.calls('GET /me/quality')[0].query.get('summary')).toBe('1');
  });

  it('stays hidden when he has no reviews, and when the request fails (Home never breaks)', async () => {
    mockApi({ 'GET /me/quality': { summary: summary({ week: { from: '2026-12-07', average: null, count: 0, criticalFails: 0, passMark: 80, byType: [] }, counts: { new: 0, read: 0, under_review: 0, final: 0 }, newCount: 0, unreadMessages: 0, needsAttention: 0 }) }, 'GET /notifications/bell': bell });
    signInAs('call_agent');
    const first = renderScreen(<MyQualityCard />, path);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId('my-quality-card')).toBeNull();
    first.unmount();
    mockApi({ 'GET /notifications/bell': bell });
    renderScreen(<MyQualityCard />, path);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId('my-quality-card')).toBeNull();
  });
});
