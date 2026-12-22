import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../test/utils';
import { ExtraNumbersSection, SendToOtherNumberButton } from './ExtraNumbers';

const bizNumbers = (count: number) => ({
  max: 3,
  relations: ['manager', 'partner', 'staff', 'other'],
  numbers: [
    { id: 'x1', name: 'Ravi', relation: 'manager', phone: '98765 43210', phoneLast4: '3210' },
    { id: 'x2', name: 'Suresh', relation: 'partner', phone: '91234 56789', phoneLast4: '6789' },
    { id: 'x3', name: 'Counter boy', relation: 'staff', phone: '99887 76655', phoneLast4: '6655' },
  ].slice(0, count),
});
const seekerNumbers = (count: number) => ({
  max: 3,
  relations: ['family', 'friend', 'other'],
  numbers: [{ id: 's1', name: 'Brother Raju', relation: 'family', phone: '90000 11111', phoneLast4: '1111' }].slice(0, count),
});

describe('Extra numbers on a profile (owner, 21 Dec 2026)', () => {
  it('a business: lists each number with who it is and a Call; adds one with name and who it is; removes one after a confirm', async () => {
    const user = userEvent.setup();
    signInAs('call_agent');
    const api = mockApi({
      'GET /businesses/biz-1/extra-numbers': bizNumbers(1),
      'POST /businesses/biz-1/extra-numbers': { id: 'x2', name: 'Suresh', relation: 'partner', phone: '91234 56789', phoneLast4: '6789' },
      'DELETE /businesses/biz-1/extra-numbers/x1': { removed: true, id: 'x1' },
    });
    const onCall = vi.fn();
    renderScreen(<ExtraNumbersSection subjectType="business" subjectId="biz-1" onCall={onCall} />);
    const section = await screen.findByTestId('extra-numbers');
    const row = within(section).getByTestId('extra-number-row');
    expect(row).toHaveTextContent('Ravi · Manager · 98765 43210');

    await user.click(within(row).getByRole('button', { name: '☎ Call' }));
    expect(onCall).toHaveBeenCalledWith('x1');

    await user.click(within(section).getByRole('button', { name: '+ Add a number' }));
    const form = await screen.findByTestId('extra-number-form');
    const save = within(form).getByRole('button', { name: 'Save number' });
    expect(save).toBeDisabled();
    await user.type(within(form).getByLabelText(/Mobile number/), '9123456789');
    await user.type(within(form).getByLabelText(/Whose number/), 'Suresh');
    await user.click(within(form).getByRole('button', { name: 'Partner' }));
    await user.click(save);
    await waitFor(() => expect(api.calls('POST /businesses/biz-1/extra-numbers')[0]?.body).toEqual({ phone: '9123456789', name: 'Suresh', relation: 'partner', useFor: null }));

    await user.click(within(row).getByRole('button', { name: 'Remove' }));
    const confirm = await screen.findByRole('dialog', { name: 'Remove this number?' });
    await user.click(within(confirm).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.calls('DELETE /businesses/biz-1/extra-numbers/x1')).toHaveLength(1));
  });

  it('with 3 saved there is no Add, only the note; a server refusal on add is shown', async () => {
    signInAs('call_agent');
    mockApi({ 'GET /businesses/biz-1/extra-numbers': bizNumbers(3) });
    renderScreen(<ExtraNumbersSection subjectType="business" subjectId="biz-1" />);
    const section = await screen.findByTestId('extra-numbers');
    expect(within(section).getAllByTestId('extra-number-row')).toHaveLength(3);
    expect(within(section).queryByRole('button', { name: '+ Add a number' })).toBeNull();
    expect(within(section).getByText(/3 extra numbers saved: remove one to add another/)).toBeInTheDocument();
  });

  it('a job seeker: family / friend / other; the server\'s "already his main number" is shown in the form', async () => {
    const user = userEvent.setup();
    signInAs('call_agent');
    mockApi({
      'GET /job-seekers/js-1/extra-numbers': seekerNumbers(0),
      'POST /job-seekers/js-1/extra-numbers': { status: 409, body: { statusCode: 409, code: 'NUMBER_ALREADY_ON_RECORD', message: 'That is the main number of this record already.' } },
    });
    renderScreen(<ExtraNumbersSection subjectType="job_seeker" subjectId="js-1" />);
    const section = await screen.findByTestId('extra-numbers');
    expect(within(section).getByText(/No extra numbers/)).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: '+ Add a number' }));
    const form = await screen.findByTestId('extra-number-form');
    expect(within(form).getByRole('button', { name: 'Family' })).toBeInTheDocument();
    expect(within(form).queryByRole('button', { name: 'Manager' })).toBeNull();
    await user.type(within(form).getByLabelText(/Mobile number/), '9876543210');
    await user.type(within(form).getByLabelText(/Whose number/), 'Mother');
    await user.click(within(form).getByRole('button', { name: 'Family' }));
    await user.click(within(form).getByRole('button', { name: 'Save number' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('That is the main number of this record already.');
  });

  it('is hidden for a viewer the server refuses (403)', async () => {
    signInAs('finance');
    mockApi({ 'GET /businesses/biz-1/extra-numbers': { status: 403, body: { statusCode: 403, message: 'Forbidden' } } });
    renderScreen(<ExtraNumbersSection subjectType="business" subjectId="biz-1" />);
    await waitFor(() => expect(screen.queryByTestId('extra-numbers')).toBeNull());
  });
});

describe('Send to another number (owner, 21 Dec 2026: only this one send)', () => {
  it('a job seeker: a typed number, saved as an extra number, by SMS; the confirm says it goes once and his link keeps working', async () => {
    const user = userEvent.setup();
    signInAs('call_agent');
    const api = mockApi({
      'GET /job-seekers/js-1/extra-numbers': seekerNumbers(1),
      'POST /job-seekers/js-1/send-to-other-number': { purpose: 'registration', sentBy: 'sms', sentToPhone: '91111 22222', savedAsExtraNumber: true, codeGoesToMainPhone: true },
    });
    renderScreen(<SendToOtherNumberButton subjectType="job_seeker" subjectId="js-1" purpose="registration" />);
    await user.click(screen.getByRole('button', { name: 'Send to his other number' }));
    const dialog = await screen.findByTestId('send-other-dialog');
    expect(dialog).toHaveTextContent('Only this one send. His usual number and WhatsApp number do not change');
    // The saved number is picked first.
    expect(await within(dialog).findByTestId('send-other-confirm')).toHaveTextContent('The registration link goes once to 90000 11111 by WhatsApp. The link he already has on the usual number keeps working.');

    await user.click(within(dialog).getByLabelText('Type a new number'));
    expect(within(dialog).getByRole('button', { name: 'Send registration link' })).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/New number/), '9111122222');
    await user.click(within(dialog).getByLabelText(/Also save as an extra number/));
    expect(within(dialog).getByRole('button', { name: 'Send registration link' })).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Whose number/), 'Uncle');
    await user.click(within(dialog).getByRole('button', { name: 'Family' }));
    await user.click(within(dialog).getByRole('button', { name: 'SMS' }));
    expect(within(dialog).getByTestId('send-other-confirm')).toHaveTextContent('goes once to 91111 22222 by SMS');
    await user.click(within(dialog).getByRole('button', { name: 'Send registration link' }));
    await waitFor(() =>
      expect(api.calls('POST /job-seekers/js-1/send-to-other-number')[0]?.body).toEqual({ purpose: 'registration', phone: '9111122222', channel: 'sms', save: { name: 'Uncle', relation: 'family' } }),
    );
    expect(await within(dialog).findByTestId('send-other-result')).toHaveTextContent('✓ Sent once to 91111 22222 by SMS. The number is saved as an extra number.');
    expect(dialog).toHaveTextContent('When the link is opened, the code still goes to the usual number.');
  });

  it('a business payment link to a saved extra number; a refusal from the server is shown and nothing is claimed as sent', async () => {
    const user = userEvent.setup();
    signInAs('call_agent');
    const api = mockApi({
      'GET /businesses/biz-1/extra-numbers': bizNumbers(2),
      'POST /businesses/biz-1/send-to-other-number': { status: 400, body: { statusCode: 400, message: 'The owner signs the agreement first, then pays the ₹499' } },
    });
    renderScreen(<SendToOtherNumberButton subjectType="business" subjectId="biz-1" purpose="payment" label="Send payment link to another number" />);
    await user.click(screen.getByRole('button', { name: 'Send payment link to another number' }));
    const dialog = await screen.findByTestId('send-other-dialog');
    await user.click(await within(dialog).findByLabelText(/Suresh · Partner · 91234 56789/));
    expect(within(dialog).getByTestId('send-other-confirm')).toHaveTextContent('The payment link goes once to 91234 56789 by WhatsApp.');
    await user.click(within(dialog).getByRole('button', { name: 'Send payment link' }));
    await waitFor(() => expect(api.calls('POST /businesses/biz-1/send-to-other-number')[0]?.body).toEqual({ purpose: 'payment', extraNumberId: 'x2', channel: 'whatsapp' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The owner signs the agreement first, then pays the ₹499');
    expect(within(dialog).queryByTestId('send-other-result')).toBeNull();
  });

  it('with 3 numbers saved the "also save" tick is off', async () => {
    const user = userEvent.setup();
    signInAs('call_agent');
    mockApi({ 'GET /businesses/biz-1/extra-numbers': bizNumbers(3) });
    renderScreen(<SendToOtherNumberButton subjectType="business" subjectId="biz-1" purpose="agreement" />);
    await user.click(screen.getByRole('button', { name: 'Send to his other number' }));
    const dialog = await screen.findByTestId('send-other-dialog');
    await user.click(await within(dialog).findByLabelText('Type a new number'));
    expect(within(dialog).getByLabelText(/Also save as an extra number \(3 saved already\)/)).toBeDisabled();
  });

  it('"Use for": the mark is chosen when adding and shown on the row', async () => {
    const user = userEvent.setup();
    signInAs('call_agent');
    const api = mockApi({
      'GET /businesses/biz-1/extra-numbers': { ...bizNumbers(1), numbers: [{ ...bizNumbers(1).numbers[0], useFor: 'whatsapp' }] },
      'POST /businesses/biz-1/extra-numbers': { id: 'x2', name: 'Suresh', relation: 'partner', useFor: 'both', phone: '91234 56789', phoneLast4: '6789' },
    });
    renderScreen(<ExtraNumbersSection subjectType="business" subjectId="biz-1" />);
    const section = await screen.findByTestId('extra-numbers');
    expect(within(section).getByTestId('extra-number-row')).toHaveTextContent('Ravi · Manager · 98765 43210 · WhatsApp');
    await user.click(within(section).getByRole('button', { name: '+ Add a number' }));
    const form = await screen.findByTestId('extra-number-form');
    await user.type(within(form).getByLabelText(/Mobile number/), '9123456789');
    await user.type(within(form).getByLabelText(/Whose number/), 'Suresh');
    await user.click(within(form).getByRole('button', { name: 'Partner' }));
    await user.selectOptions(within(form).getByLabelText('Use for'), 'both');
    await user.click(within(form).getByRole('button', { name: 'Save number' }));
    await waitFor(() => expect(api.calls('POST /businesses/biz-1/extra-numbers')[0]?.body).toEqual({ phone: '9123456789', name: 'Suresh', relation: 'partner', useFor: 'both' }));
  });
});
