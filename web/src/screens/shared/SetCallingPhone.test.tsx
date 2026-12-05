import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../test/utils';
import { SetCallingPhoneButton } from './staffAccess';

describe('Set calling phone (B13, 5 Dec)', () => {
  it('says "12345" is not a mobile as soon as the box is left, keeps the button grey, then saves a real one', async () => {
    signInAs('team_lead');
    const api = mockApi({ 'PUT /staff/ca1/call-routing-phone': { set: true } });
    renderScreen(<SetCallingPhoneButton id="ca1" name="can test" />);
    await userEvent.click(screen.getByRole('button'));
    const dialog = await screen.findByRole('dialog');
    const box = within(dialog).getByRole('textbox');
    await userEvent.type(box, '12345');
    await userEvent.tab();
    expect(within(dialog).getByText('Enter 10 digits starting with 6–9.')).toBeInTheDocument();
    const save = within(dialog).getAllByRole('button').at(-1)!;
    expect(save).toBeDisabled();
    await userEvent.clear(box);
    await userEvent.type(box, '+91 98123 45678');
    expect(within(dialog).queryByText('Enter 10 digits starting with 6–9.')).not.toBeInTheDocument();
    expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() => expect(api.calls('PUT /staff/ca1/call-routing-phone')[0]?.body).toEqual({ phone: '9812345678' }));
  });
});
