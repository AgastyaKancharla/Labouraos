import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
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
