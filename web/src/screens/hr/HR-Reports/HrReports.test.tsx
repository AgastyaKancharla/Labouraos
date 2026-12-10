import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { ROLE_HOME } from '../../../auth/roles';
import { portalByKey } from '../../../portals';
import { hrSidebar } from '../../../portals/sidebars';
import HrReports from './index';
import type { HrReportsSummary } from '../_kit/reports';

const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map((month, i) => ({
  month,
  joiners: i === 11 ? 2 : 1,
  leavers: i === 11 ? 1 : 0,
  headcountStart: 10,
  headcountEnd: 11,
  averageHeadcount: i === 11 ? 12.5 : 10.5,
  attritionPercent: i === 11 ? 8 : 0,
}));

const summary: HrReportsSummary = {
  month: '2026-12',
  headcount: {
    asOf: '2026-12-10',
    rows: [
      { role: 'call_agent', active: 7, notSignedInYet: 1, deactivated: 2 },
      { role: 'field_agent', active: 4, notSignedInYet: 0, deactivated: 1 },
    ],
    total: { active: 11, notSignedInYet: 1, deactivated: 3 },
  },
  movement: { month: '2026-12', months, byRole: [{ role: 'call_agent', joiners: 2, leavers: 1 }] },
  absenteeism: {
    month: '2026-12',
    byRole: [{ role: 'call_agent', people: 7, workingDays: 100, absentDays: 5, leaveDays: 4, absenteeismPercent: 5 }],
    total: { role: 'all', people: 7, workingDays: 100, absentDays: 5, leaveDays: 4, absenteeismPercent: 5 },
  },
  leave: {
    month: '2026-12',
    byKind: [{ kind: 'casual', requests: 3, days: 4.5, paidDays: 4, unpaidDays: 0.5 }],
    total: { requests: 3, days: 4.5, paidDays: 4, unpaidDays: 0.5 },
  },
  documents: {
    people: 12,
    complete: 5,
    incomplete: 7,
    missingItems: 31,
    byRole: [{ role: 'call_agent', people: 8, complete: 3, incomplete: 5, missingItems: 20 }],
    byItem: [{ key: 'pan_card', label: 'PAN card copy', missing: 6 }],
  },
  tenure: {
    asOf: '2026-12-10',
    bands: [
      { band: 'under_3_months', label: 'Under 3 months', total: 6, byRole: { call_agent: 6 } },
      { band: '3_to_6_months', label: '3 to 6 months', total: 3, byRole: { call_agent: 3 } },
    ],
  },
};

const NOW = new Date('2026-12-10T08:00:00Z');

afterEach(() => vi.unstubAllGlobals());

describe('HR-Reports', () => {
  it('shows the month\'s figures from /hr/reports/summary, and no name, salary or money', async () => {
    const api = mockApi({ 'GET /hr/reports/summary': summary });
    signInAs('hr');
    renderScreen(<HrReports />, { portal: 'hr', path: '/hr/reports', now: NOW });
    expect(await screen.findByText('Joined in December 2026')).toBeInTheDocument();
    expect(screen.getByText('Left in December 2026')).toBeInTheDocument();
    expect((await screen.findAllByText('8%')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Absenteeism').length).toBeGreaterThan(0);
    const absent = await screen.findByRole('table', { name: 'Absenteeism by role, December 2026' });
    expect(within(absent).getByText('Call agent')).toBeInTheDocument();
    expect(within(absent).getAllByText('5%').length).toBeGreaterThan(0);
    expect(within(absent).getByText('Everyone')).toBeInTheDocument();
    const movement = screen.getByRole('table', { name: 'Joiners, leavers and attrition by month' });
    expect(within(movement).getByText('December 2026')).toBeInTheDocument();
    expect(screen.getByText('Casual leave')).toBeInTheDocument();
    expect(screen.getByText('PAN card copy')).toBeInTheDocument();
    expect(screen.getByText('Under 3 months')).toBeInTheDocument();
    expect(screen.queryByText(/₹|salary|phone/i)).toBeNull();
    expect(api.calls('GET /hr/reports/summary')[0].query.get('month')).toBe('2026-12');
  });

  it('asks the server for the month picked, and does not let a future month be picked', async () => {
    const api = mockApi({ 'GET /hr/reports/summary': summary });
    signInAs('hr');
    renderScreen(<HrReports />, { portal: 'hr', path: '/hr/reports', now: NOW });
    const picker = await screen.findByLabelText('Month');
    expect(picker).toHaveAttribute('max', '2026-12');
    fireEvent.change(picker, { target: { value: '2026-09' } });
    await waitFor(() => expect(api.calls('GET /hr/reports/summary').at(-1)?.query.get('month')).toBe('2026-09'));
  });

  it('downloads a table through the server CSV route for that month', async () => {
    const api = mockApi({ 'GET /hr/reports/summary': summary, 'GET /hr/reports/csv/movement': 'Month,Joiners\n2026-12,2\n' });
    const create = vi.fn(() => 'blob:x');
    const saved = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = create;
    URL.revokeObjectURL = vi.fn();
    try {
      signInAs('hr');
      renderScreen(<HrReports />, { portal: 'hr', path: '/hr/reports', now: NOW });
      await userEvent.click(await screen.findByRole('button', { name: 'Joiners, leavers and attrition (Excel)' }));
      await waitFor(() => expect(api.calls('GET /hr/reports/csv/movement')).toHaveLength(1));
      expect(api.calls('GET /hr/reports/csv/movement')[0].query.get('month')).toBe('2026-12');
      await waitFor(() => expect(create).toHaveBeenCalled());
    } finally {
      URL.createObjectURL = saved.create;
      URL.revokeObjectURL = saved.revoke;
    }
  });

  it('shows the server\'s error with a retry', async () => {
    mockApi({ 'GET /hr/reports/summary': { status: 500, body: { statusCode: 500, message: 'Something broke', requestId: 'r1', timestamp: '' } } });
    signInAs('hr');
    renderScreen(<HrReports />, { portal: 'hr', path: '/hr/reports', now: NOW });
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
  });

  it('is on the HR sidebar as "HR numbers" and belongs to the hr portal only', () => {
    const items = hrSidebar.sections.flatMap((s) => s.items.map((i) => i.screen));
    expect(items).toContain('HR-Reports');
    const portal = portalByKey('hr');
    expect(portal.screens.map((s) => s.id)).toContain('HR-Reports');
    expect(portal.roles).toEqual(['hr']);
    expect(ROLE_HOME.hr).toBe('/hr');
  });
});
