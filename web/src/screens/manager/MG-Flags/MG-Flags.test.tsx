import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import ManagerFlags from './index';

/**
 * BUG-MGR-04 (14 Dec 2026, QA): the three summary tiles on MG-Flags used to do nothing when
 * clicked. They are now filters on the list below — "Open", "Money-related" (nothing to show,
 * by design: money and bypass flags never reach a Manager) and "Resolved this month".
 */
const openFlag = {
  id: 'flag-open-1',
  code: 'RF-00001',
  kind: 'name_check',
  title: 'Name check needed',
  subjectType: 'job_seeker',
  subjectId: 'js-1',
  details: null,
  raisedAt: '2026-12-10T05:00:00Z',
  staff: { id: 'ca-1', code: 'CA-0001', name: 'Deepa Nair', role: 'call_agent' },
  about: { type: 'job_seeker' as const, code: 'JS-00001', name: 'Kavya Reddy' },
  summary: 'Name does not match the ID',
  team: 'Team A',
  isIntern: false,
  ownerRole: 'manager' as const,
  goesToCeo: false,
  escalated: null,
  canResolve: true,
  canEscalate: true,
};
const resolvedFlag = {
  ...openFlag,
  id: 'flag-resolved-1',
  code: 'RF-00002',
  kind: 'visit_short',
  title: 'Visit too short',
  about: { type: 'business' as const, code: 'BZ-00001', name: 'Shree Stores' },
  summary: 'Visit lasted under 2 minutes',
  canResolve: false,
  canEscalate: false,
  resolvedAt: '2026-12-12T06:00:00Z',
  resolution: 'Called the field agent — the visit was logged twice by mistake',
};
const response = (over: Record<string, unknown> = {}) => ({
  summary: { open: 1, forCeo: 2, resolvedThisMonth: 1 },
  rows: [openFlag],
  resolvedRows: [resolvedFlag],
  ...over,
});

describe('MG-Flags tiles filter the list (BUG-MGR-04)', () => {
  it('shows the open flags by default', async () => {
    mockApi({ 'GET /manager/flags': response() });
    signInAs('manager');
    renderScreen(<ManagerFlags />, { portal: 'manager', path: '/manager/flags' });
    expect(await screen.findByText('Name does not match the ID')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open for your teams/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('clicking "Resolved this month" switches the table to the resolved rows', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /manager/flags': response() });
    signInAs('manager');
    renderScreen(<ManagerFlags />, { portal: 'manager', path: '/manager/flags' });
    await screen.findByText('Name does not match the ID');
    await user.click(screen.getByRole('button', { name: /Resolved this month/ }));
    expect(await screen.findByText('Visit lasted under 2 minutes')).toBeInTheDocument();
    expect(screen.queryByText('Name does not match the ID')).toBeNull();
    expect(screen.getByRole('button', { name: /Resolved this month/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Open for your teams/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('clicking "Money-related" explains why nothing shows, instead of doing nothing', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /manager/flags': response() });
    signInAs('manager');
    renderScreen(<ManagerFlags />, { portal: 'manager', path: '/manager/flags' });
    await screen.findByText('Name does not match the ID');
    await user.click(screen.getByRole('button', { name: /Money-related/ }));
    expect(await screen.findByText(/go straight to the CEO/)).toBeInTheDocument();
    expect(screen.queryByText('Name does not match the ID')).toBeNull();
    expect(screen.queryByText('Visit lasted under 2 minutes')).toBeNull();
  });

  it('clicking the active tile again goes back to the open, default view', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /manager/flags': response() });
    signInAs('manager');
    renderScreen(<ManagerFlags />, { portal: 'manager', path: '/manager/flags' });
    await screen.findByText('Name does not match the ID');
    await user.click(screen.getByRole('button', { name: /Resolved this month/ }));
    await screen.findByText('Visit lasted under 2 minutes');
    await user.click(screen.getByRole('button', { name: /Resolved this month/ }));
    expect(await screen.findByText('Name does not match the ID')).toBeInTheDocument();
  });

  it('says plainly when there is nothing resolved this month', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /manager/flags': response({ rows: [openFlag], resolvedRows: [], summary: { open: 1, forCeo: 0, resolvedThisMonth: 0 } }) });
    signInAs('manager');
    renderScreen(<ManagerFlags />, { portal: 'manager', path: '/manager/flags' });
    await screen.findByText('Name does not match the ID');
    await user.click(screen.getByRole('button', { name: /Resolved this month/ }));
    expect(await screen.findByText('Nothing resolved for your teams this month.')).toBeInTheDocument();
  });

  it('a resolved row shows no Resolve/Escalate actions', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /manager/flags': response() });
    signInAs('manager');
    renderScreen(<ManagerFlags />, { portal: 'manager', path: '/manager/flags' });
    await screen.findByText('Name does not match the ID');
    await user.click(screen.getByRole('button', { name: /Resolved this month/ }));
    const row = (await screen.findByText('Visit lasted under 2 minutes')).closest('tr')!;
    expect(within(row).queryByRole('button', { name: 'Resolve' })).toBeNull();
    expect(within(row).queryByRole('button', { name: 'Send to CEO' })).toBeNull();
  });
});
