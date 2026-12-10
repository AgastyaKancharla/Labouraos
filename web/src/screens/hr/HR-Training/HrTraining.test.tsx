import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrTraining from './index';

const record = (over: Record<string, unknown> = {}) => ({ id: 'r1', staffId: 's1', staffName: 'Asha K', staffCode: 'CA-1', role: 'call_agent', courseId: 'c1', course: 'Orientation day', assignedOn: '2026-12-01', dueOn: '2026-12-08', completedOn: null, scorePercent: null, passed: null, validUntil: null, note: null, status: 'overdue', ...over });

describe('HR-Training', () => {
  it('shows the board, lists records with their state, and records a result for a course without a pass mark', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/training/summary': { assigned: 1, overdue: 2, failed: 0, expired: 1, expiringSoon: 3, completed: 7 },
      'GET /hr/training/courses': { rows: [{ id: 'c1', key: 'orientation', title: 'Orientation day', summary: null, kind: 'orientation', roles: ['call_agent'], validForMonths: null, passMarkPercent: null, active: true }] },
      'GET /hr/training/records': { rows: [record(), record({ id: 'r2', staffName: 'Ravi', status: 'expired', completedOn: '2025-01-01', passed: true, validUntil: '2025-12-01' })] },
      'PUT /hr/training/records/r1/complete': record({ status: 'completed' }),
    });
    renderScreen(<HrTraining />, { portal: 'hr', path: '/hr/training' });
    expect(await screen.findByText(/2 overdue/)).toBeInTheDocument();
    expect(screen.getAllByText('Expired, renew').length).toBeGreaterThan(1);
    await userEvent.click(screen.getByRole('button', { name: 'Record result for Asha K Orientation day' }));
    expect(api.calls('PUT /hr/training/records/r1/complete')).toHaveLength(1);
  });

  it('adds a course', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/training/summary': { assigned: 0, overdue: 0, failed: 0, expired: 0, expiringSoon: 0, completed: 0 },
      'GET /hr/training/courses': { rows: [] },
      'GET /hr/training/records': { rows: [] },
      'POST /hr/training/courses': { id: 'c9' },
    });
    renderScreen(<HrTraining />, { portal: 'hr', path: '/hr/training' });
    await userEvent.type(await screen.findByLabelText('Short key (letters and dashes)'), 'call-script');
    await userEvent.type(screen.getByLabelText('Course name'), 'Call script');
    await userEvent.click(screen.getByRole('button', { name: 'Add course' }));
    expect(api.calls('POST /hr/training/courses')[0]?.body).toMatchObject({ key: 'call-script', title: 'Call script', kind: 'orientation', roles: [] });
  });
});
