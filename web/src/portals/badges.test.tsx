import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../test/utils';

const bell = { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: '2026-11-16T06:00:00.000Z' };

async function navLink(name: RegExp) {
  return screen.findByRole('link', { name });
}

describe('sidebar counts for Interviews and Call Center', () => {
  it('CEO: interviews today and missed calls waiting come from GET /ceo/nav-counts', async () => {
    const api = mockApi({ 'GET /ceo/nav-counts': { interviewsToday: 4, callbacksWaiting: 3 }, 'GET /notifications/bell': bell });
    signInAs('ceo');
    renderScreen(<p>Home</p>, { portal: 'ceo', path: '/ceo' });
    expect(await within(await navLink(/Interviews and placements/)).findByText('4')).toBeInTheDocument();
    // In the CEO's menu the Call Center is the item "Calls".
    const mainNav = screen.getByRole('navigation', { name: 'Main' });
    expect(await within(within(mainNav).getByRole('link', { name: /^Calls/ })).findByText('3')).toBeInTheDocument();
    expect(api.calls('GET /manager/nav-counts')).toHaveLength(0);
  });

  it('Manager: missed calls waiting in their own tree come from GET /manager/nav-counts', async () => {
    const api = mockApi({ 'GET /manager/nav-counts': { callbacksWaiting: 2 }, 'GET /notifications/bell': bell });
    signInAs('manager');
    renderScreen(<p>Home</p>, { portal: 'manager', path: '/manager' });
    expect(await within(await navLink(/Call Center/i)).findByText('2')).toBeInTheDocument();
    expect(api.calls('GET /ceo/nav-counts')).toHaveLength(0);
  });

  it('shows no badge when nothing is waiting', async () => {
    mockApi({ 'GET /ceo/nav-counts': { interviewsToday: 0, callbacksWaiting: 0 }, 'GET /notifications/bell': bell });
    signInAs('ceo');
    renderScreen(<p>Home</p>, { portal: 'ceo', path: '/ceo' });
    const link = await navLink(/Interviews and placements/);
    expect(link.querySelector('.nbadge')).toBeNull();
  });
});

describe('sidebar count for My quality (call agent)', () => {
  it('adds the reviews he has not opened and the unread chat messages from GET /me/quality?summary=1', async () => {
    const api = mockApi({ 'GET /me/quality': { summary: { newCount: 2, unreadMessages: 3 } }, 'GET /notifications/bell': bell });
    signInAs('call_agent');
    renderScreen(<p>Home</p>, { portal: 'call-agent', path: '/call-agent' });
    expect(await within(await navLink(/My quality/)).findByText('5')).toBeInTheDocument();
    expect(api.calls('GET /me/quality')[0].query.get('summary')).toBe('1');
  });

  it('shows no badge when there is nothing new', async () => {
    mockApi({ 'GET /me/quality': { summary: { newCount: 0, unreadMessages: 0 } }, 'GET /notifications/bell': bell });
    signInAs('call_agent');
    renderScreen(<p>Home</p>, { portal: 'call-agent', path: '/call-agent' });
    const link = await navLink(/My quality/);
    expect(link.querySelector('.nbadge')).toBeNull();
  });
});

describe('sidebar count for WhatsApp', () => {
  it('shows the people (chats) with unread messages from GET /whatsapp/unread, not the message total', async () => {
    const api = mockApi({ 'GET /whatsapp/unread': { conversations: 2, messages: 7 }, 'GET /notifications/bell': bell });
    signInAs('call_agent');
    renderScreen(<p>Home</p>, { portal: 'call-agent', path: '/call-agent' });
    expect(await within(await navLink(/WhatsApp/)).findByText('2')).toBeInTheDocument();
    expect(api.calls('GET /whatsapp/conversations')).toHaveLength(0);
  });

  it('falls back to the waiting chats when the unread endpoint is not there (404)', async () => {
    mockApi({
      'GET /whatsapp/unread': apiError(404, 'Not found'),
      'GET /whatsapp/conversations': { rows: [{ waitingSince: 'x' }, { waitingSince: null }, { waitingSince: 'y' }] },
      'GET /notifications/bell': bell,
    });
    signInAs('call_agent');
    renderScreen(<p>Home</p>, { portal: 'call-agent', path: '/call-agent' });
    expect(await within(await navLink(/WhatsApp/)).findByText('2')).toBeInTheDocument();
  });

  it('falls back to the senior total when the unread endpoint is not there', async () => {
    mockApi({ 'GET /whatsapp/unread': apiError(404, 'Not found'), 'GET /whatsapp/overview': { waiting: 5 }, 'GET /notifications/bell': bell });
    signInAs('manager');
    renderScreen(<p>Home</p>, { portal: 'manager', path: '/manager' });
    expect(await within(await navLink(/WhatsApp/)).findByText('5')).toBeInTheDocument();
  });
});
