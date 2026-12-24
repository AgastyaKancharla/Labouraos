import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { ceoScreens, managerScreens, teamLeadScreens } from '../../../portals/screens';
import { AssignmentLine } from './assign';

const people = {
  rows: [
    { id: 'ca-1', code: 'CA-0042', name: 'Deepa Nair', role: 'call_agent', me: false, canHoldBusiness: true },
    { id: 'fa-1', code: 'FA-0007', name: 'Kiran Kumar', role: 'field_agent', me: false, canHoldBusiness: true },
  ],
};

describe('The CEO Assign button (21 Dec 2026)', () => {
  it('shows an Assign button on a record with no section, and gives it to any agent', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /ceo/assignees': people,
      'POST /ceo/assign': { ok: true, to: { id: 'ca-1', name: 'Deepa Nair' } },
    });
    signInAs('ceo');
    renderScreen(<AssignmentLine kind="job_seeker" id="js-1" name="Ravi" />, { portal: 'ceo', path: '/ceo/job-seekers/js-1' });
    await user.click(await screen.findByRole('button', { name: 'Assign Ravi' }));
    await user.click(await screen.findByLabelText(/Deepa Nair/));
    await user.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(api.calls('POST /ceo/assign')).toHaveLength(1));
    expect(api.calls('POST /ceo/assign')[0].body).toEqual({ kind: 'job_seeker', id: 'js-1', toStaffId: 'ca-1' });
  });

  it('a business can go to a call agent as well as a field agent', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /ceo/assignees': people });
    signInAs('ceo');
    renderScreen(<AssignmentLine kind="business" id="b-1" name="Shop" />, { portal: 'ceo', path: '/ceo/businesses/b-1' });
    await user.click(await screen.findByRole('button', { name: 'Assign Shop' }));
    expect(await screen.findByLabelText(/Deepa Nair/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Kiran Kumar/)).toBeInTheDocument();
  });

  it('the CEO, Manager and Team Lead portals all have the registration forms and the vacancy form', () => {
    for (const screens of [ceoScreens, managerScreens, teamLeadScreens]) {
      const ids = screens.map((s) => s.id);
      for (const id of ['CA08-Register', 'CA08c-InProgress', 'CA13-BusinessLead', 'CA13b-BusinessSaved', 'CA15-RegisterReferral', 'CA15b-ReferralSaved', 'CA09-AddVacancy']) {
        expect(ids).toContain(id);
      }
    }
  });
});
