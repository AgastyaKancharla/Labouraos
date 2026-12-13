import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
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

describe('HR-Training week 1 tab', () => {
  it('shows the Week 1 tab with who is in training and a Start week 1 button', async () => {
    mockApi({
      'GET /hr/training/summary': { overdue: 0, assigned: 0, failed: 0, expired: 0, expiringSoon: 0, completed: 0, behindCourses: [] },
      'GET /hr/training/courses': { rows: [] },
      'GET /hr/training/records': { rows: [] },
      'GET /hr/certifications': { rows: [{ id: 'c1', staffId: 's1', staffName: 'Asha K', staffCode: 'CA-1', track: 'call_agent', attempt: 1, status: 'open', phase: 'training', trainingStartsOn: '2026-12-14', trainingEndsOn: '2026-12-16', quiz: null, quizRecordId: 'q1', decidedAt: null, note: null }] },
    });
    signInAs('hr');
    renderScreen(<HrTraining />, { portal: 'hr', path: '/hr/training' });
    fireEvent.click(await screen.findByRole('tab', { name: 'Week 1' }));
    expect(await screen.findByText('Asha K (CA-1)')).toBeInTheDocument();
    expect(screen.getByText('In training')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start week 1' })).toBeInTheDocument();
  });

  it('the start-week-1 person list holds only call agents and field agents', async () => {
    mockApi({
      'GET /hr/training/summary': { overdue: 0, assigned: 0, failed: 0, expired: 0, expiringSoon: 0, completed: 0, behindCourses: [] },
      'GET /hr/training/courses': { rows: [] },
      'GET /hr/training/records': { rows: [] },
      'GET /hr/certifications': { rows: [] },
      'GET /hr/people': { total: 5, rows: [['p1', 'Asha Call', 'call_agent'], ['p2', 'Ravi Field', 'field_agent'], ['p3', 'Tara Lead', 'team_lead'], ['p4', 'Meera Manager', 'manager'], ['p5', 'Hari HR', 'hr']].map(([id, name, role]) => ({ id, code: id.toUpperCase(), name, role, status: 'active', isIntern: false, joinedOn: null, joiningFile: { required: 1, done: 0 } })) },
    });
    signInAs('hr');
    renderScreen(<HrTraining />, { portal: 'hr', path: '/hr/training' });
    fireEvent.click(await screen.findByRole('tab', { name: 'Week 1' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Start week 1' }));
    const picker = await screen.findByRole('combobox', { name: 'New call or field agent' });
    expect(await within(picker).findByRole('option', { name: /Asha Call/ })).toBeInTheDocument();
    expect(within(picker).getByRole('option', { name: /Ravi Field/ })).toBeInTheDocument();
    for (const name of [/Tara Lead/, /Meera Manager/, /Hari HR/]) expect(within(picker).queryByRole('option', { name })).toBeNull();
  });
});
