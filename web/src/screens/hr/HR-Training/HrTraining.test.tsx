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

  // BUG-HR-02: a course that was just added must show up somewhere other than the toast, including one added
  // with no role (so it never reached the old "everyone in its role" picker at all).
  it('BUG-HR-02: every course shows in a visible list, including one with no role', async () => {
    signInAs('hr');
    mockApi({
      'GET /hr/training/summary': { assigned: 0, overdue: 0, failed: 0, expired: 0, expiringSoon: 0, completed: 0 },
      'GET /hr/training/courses': {
        rows: [
          { id: 'c1', key: 'orientation', title: 'Orientation day', summary: null, kind: 'orientation', roles: ['call_agent'], validForMonths: null, passMarkPercent: null, active: true },
          { id: 'c2', key: 'leadership-basics', title: 'Leadership basics', summary: null, kind: 'skill', roles: [], validForMonths: 12, passMarkPercent: 70, active: true },
        ],
      },
      'GET /hr/training/records': { rows: [] },
    });
    renderScreen(<HrTraining />, { portal: 'hr', path: '/hr/training' });
    const table = await screen.findByRole('table', { name: 'Courses' });
    expect(await within(table).findByText('Orientation day')).toBeInTheDocument();
    expect(within(table).getByText('Leadership basics')).toBeInTheDocument();
    expect(within(table).getByText('Anyone (assign by name)')).toBeInTheDocument();
    // A roleless course can never be picked in the "everyone in its role" assign box.
    const everyoneCard = (await screen.findByText('Assign a course to everyone in its role')).closest('section') as HTMLElement;
    const everyonePicker = within(everyoneCard).getByRole('combobox', { name: 'Course' });
    expect(within(everyonePicker).queryByRole('option', { name: 'Leadership basics' })).toBeNull();
    expect(within(everyonePicker).getByRole('option', { name: 'Orientation day' })).toBeInTheDocument();
  });

  // BUG-HR-02: a roleless course (or any course) can be assigned to one named person, not only "everyone in its role".
  it('BUG-HR-02: assigns a course to one named person', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/training/summary': { assigned: 0, overdue: 0, failed: 0, expired: 0, expiringSoon: 0, completed: 0 },
      'GET /hr/training/courses': { rows: [{ id: 'c2', key: 'leadership-basics', title: 'Leadership basics', summary: null, kind: 'skill', roles: [], validForMonths: null, passMarkPercent: null, active: true }] },
      'GET /hr/training/records': { rows: [] },
      'GET /hr/people': { total: 1, rows: [{ id: 'p1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent', status: 'active', isIntern: false, joinedOn: '2026-08-01', joiningFile: { required: 3, done: 3 } }] },
      'POST /hr/training/assign': { assigned: 1, skipped: 0 },
    });
    renderScreen(<HrTraining />, { portal: 'hr', path: '/hr/training' });
    const card = (await screen.findByText('Assign a course to one person')).closest('section') ?? document.body;
    const coursePicker = within(card as HTMLElement).getByRole('combobox', { name: 'Course' });
    await within(coursePicker).findByRole('option', { name: 'Leadership basics' });
    await userEvent.selectOptions(coursePicker, 'c2');
    const personPicker = within(card as HTMLElement).getByRole('combobox', { name: 'Person' });
    await userEvent.selectOptions(personPicker, await within(personPicker).findByRole('option', { name: /Deepa Nair/ }));
    await userEvent.click(within(card as HTMLElement).getByRole('button', { name: 'Assign to this person' }));
    expect(api.calls('POST /hr/training/assign')[0]?.body).toMatchObject({ courseId: 'c2', staffIds: ['p1'] });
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
