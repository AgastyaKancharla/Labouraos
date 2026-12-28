import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { CloseJobMenu } from './CloseJobMenu';

describe('Close this job', () => {
  it('sends only a reason of 3 to 200 characters', async () => {
    const api = mockApi({ 'POST /vacancies/vac-1/close': {} });
    signInAs('call_agent');
    renderScreen(<CloseJobMenu id="vac-1" status="open" name="Cook, VC-1" />, { portal: 'call-agent', path: '/call-agent/vacancies' });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Cook, VC-1/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Close this job' }));
    const dialog = within(screen.getByRole('dialog'));
    const box = dialog.getByLabelText(/Reason/);
    const confirm = dialog.getByRole('button', { name: 'Close this job' });

    await user.type(box, 'ok ');
    await user.tab();
    expect(confirm).toBeDisabled();
    expect(dialog.getByText('Write 3 to 200 characters')).toBeInTheDocument();
    await user.clear(box);
    await user.click(box);
    await user.paste('a'.repeat(201));
    expect(confirm).toBeDisabled();
    await user.clear(box);
    await user.paste('Filled');
    await user.click(confirm);
    expect(await screen.findByText('Job closed')).toBeInTheDocument();
    expect(api.calls('POST /vacancies/vac-1/close')[0]!.body).toEqual({ reason: 'Filled' });
  });
});
