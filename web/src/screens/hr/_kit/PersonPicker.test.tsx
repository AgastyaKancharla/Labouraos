import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { PersonPicker } from './PersonPicker';

const person = (id: string, name: string, status: string) => ({ id, code: `CA-${id}`, name, role: 'call_agent', status, isIntern: false, joinedOn: null, joiningFile: { required: 1, done: 1 } });

describe('PersonPicker (shared with HR Letters)', () => {
  it('keeps people who have left selectable, because letters are issued to former staff, and marks new joiners', async () => {
    mockApi({ 'GET /hr/people': { total: 3, rows: [person('1', 'Asha Working', 'active'), person('2', 'Zed Joiner', 'pending_invite'), person('3', 'Old Left', 'deactivated')] } });
    signInAs('hr');
    renderScreen(<PersonPicker value="" onChange={() => undefined} />, { portal: 'hr', path: '/hr/letters' });
    const select = await screen.findByLabelText('Person');
    expect(await within(select).findByRole('option', { name: /Old Left/ })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: /Zed Joiner.*Not signed in yet/ })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: /Asha Working/ })).toBeInTheDocument();
  });
});
