import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../test/utils';

/** CEO console regroup (owner, 23 Dec 2026): the switch ceo_new_menu decides which menu the CEO sees. */
const MINE = { outcomeGate: true, inboxScreen: false, floodMode: false };

function menuNames(): string[] {
  const nav = screen.getByRole('navigation', { name: 'Main' });
  return within(nav)
    .getAllByRole('link')
    .map((a) => a.textContent ?? '');
}

describe('CEO menu in the shell', () => {
  it('switch off: the menu from before, no tab strip, no bottom bar', async () => {
    signInAs('ceo');
    mockApi({ 'GET /runtime-switches/mine': { ...MINE, ceoNewMenu: false } });
    renderScreen(<div>page</div>, { portal: 'ceo', path: '/ceo/payments' });
    const names = menuNames();
    expect(names.length).toBeGreaterThanOrEqual(42);
    expect(names).toContain('Command Center');
    expect(names).toContain('Refund Approvals');
    expect(screen.queryByTestId('bottom-bar')).toBeNull();
  });

  it('switch on: 17 items in 7 groups and the Home / People / Calls / Team bottom bar', async () => {
    signInAs('ceo');
    mockApi({ 'GET /runtime-switches/mine': { ...MINE, ceoNewMenu: true } });
    renderScreen(<div>page</div>, { portal: 'ceo', path: '/ceo/payments' });
    expect(await screen.findByTestId('bottom-bar')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const groups = within(nav).getAllByRole('group');
    expect(groups.map((g) => g.querySelector('.nav-label')?.textContent)).toEqual(['Today', 'People and jobs', 'Calls and chats', 'Team', 'Quality', 'Money', 'Setup']);
    const names = menuNames();
    expect(names).toHaveLength(17);
    expect(names).toContain('Money');
    expect(names).not.toContain('Refund Approvals');
    const bar = within(screen.getByTestId('bottom-bar'));
    expect(bar.getAllByRole('link').map((a) => a.textContent)).toEqual(['Home', 'People', 'Calls', 'Team']);
    expect(bar.getByRole('button', { name: /More/ })).toBeInTheDocument();
  });

  it('switch on: only the Money item is lit on a Money page, and its tabs are one tap away', async () => {
    signInAs('ceo');
    mockApi({ 'GET /runtime-switches/mine': { ...MINE, ceoNewMenu: true } });
    renderScreen(<div>page</div>, { portal: 'ceo', path: '/ceo/team/settlements' });
    const strip = await screen.findByTestId('ceo-hub-tabs');
    expect(within(strip).getAllByRole('link').map((a) => a.textContent)).toEqual(['Payments', 'Refund approvals', 'Expenses', 'Settlements', 'Month-end review']);
    expect(within(strip).getByRole('link', { name: 'Settlements' })).toHaveAttribute('aria-current', 'page');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const lit = Array.from(nav.querySelectorAll('a.nav-item.active')).map((a) => a.textContent);
    expect(lit).toEqual(['Money']);
  });

  it('switch on: a manager is never given the CEO menu', async () => {
    signInAs('manager');
    const mock = mockApi({ 'GET /runtime-switches/mine': { ...MINE, ceoNewMenu: true } });
    renderScreen(<div>page</div>, { portal: 'manager', path: '/manager/reports' });
    expect(screen.queryByTestId('bottom-bar')).toBeNull();
    expect(mock.calls('GET /runtime-switches/mine')).toHaveLength(0);
  });
});
