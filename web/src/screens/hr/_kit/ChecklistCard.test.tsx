import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { ChecklistCard } from './ChecklistCard';
import type { HrChecklist, HrChecklistStep } from './people';

const step = (over: Partial<HrChecklistStep>): HrChecklistStep => ({ key: 'esi_enrolment', label: 'ESI enrolment', help: null, kind: 'auto', required: true, allowNotNeeded: true, needsDate: false, state: 'open', note: null, onDate: null, dueOn: '2026-12-22', daysLeft: 2, late: false, doneAt: null, detail: null, ...over });
const list = (steps: HrChecklistStep[]): HrChecklist => ({ list: 'onboarding', started: true, lastWorkingOn: null, steps, requiredCount: steps.length, requiredDone: 0, openCount: steps.length, lateCount: 0, complete: false });

describe('ChecklistCard days left', () => {
  it('shows N days left on an open step with a due date, red at 3 or fewer', async () => {
    mockApi({ 'GET /hr/people/p1/checklist/onboarding': list([step({ daysLeft: 2 }), step({ key: 'x', label: 'Other', daysLeft: 8, dueOn: '2026-12-28' })]) });
    signInAs('hr');
    renderScreen(<ChecklistCard personId="p1" list="onboarding" />, { portal: 'hr', path: '/hr/people/p1' });
    const two = await screen.findByText(/2 days left/);
    expect(two).toHaveStyle({ fontWeight: 600 });
    const eight = await screen.findByText(/8 days left/);
    expect(eight).not.toHaveStyle({ fontWeight: 600 });
  });
});

describe('ChecklistCard final pay', () => {
  it('shows the final pay as "Finance marks this", with no Done or Undo button for HR, whether it is open or done', async () => {
    const pay = (state: 'open' | 'done') => step({ key: 'final_pay_done', label: 'Final pay paid', kind: 'auto', financeMarks: true, state, dueOn: null, daysLeft: null });
    const exit = (state: 'open' | 'done'): HrChecklist => ({ ...list([pay(state), step({ key: 'assets_returned', label: 'Assets returned', kind: 'manual', dueOn: null, daysLeft: null })]), list: 'exit', started: true });
    mockApi({ 'GET /hr/people/p1/checklist/exit': exit('open') });
    signInAs('hr');
    const { unmount } = renderScreen(<ChecklistCard personId="p1" list="exit" />, { portal: 'hr', path: '/hr/people/p1' });
    const row = (await screen.findByText(/Final pay paid/)).closest('tr') as HTMLElement;
    expect(within(row).getByText('Finance marks this')).toBeInTheDocument();
    expect(within(row).queryByRole('button')).toBeNull();
    // A manual step beside it still has its button.
    expect(screen.getByRole('button', { name: 'Mark Assets returned done' })).toBeInTheDocument();
    unmount();
    mockApi({ 'GET /hr/people/p1/checklist/exit': exit('done') });
    renderScreen(<ChecklistCard personId="p1" list="exit" />, { portal: 'hr', path: '/hr/people/p1' });
    const done = (await screen.findByText(/Final pay paid/)).closest('tr') as HTMLElement;
    expect(within(done).getByText('Finance marks this')).toBeInTheDocument();
    expect(within(done).queryByRole('button', { name: /Undo/ })).toBeNull();
  });
});
