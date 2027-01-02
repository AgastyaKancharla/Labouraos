import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { RegistrationHostProvider } from './RegistrationHost';
import { useNumberGuard } from './NumberGuard';

function Form({ save }: { save: () => void }) {
  const guard = useNumberGuard();
  return (
    <>
      {guard.dialog}
      <button type="button" onClick={() => guard.ask({ mobile: '9845012346', name: 'Meena' }, save)}>Save</button>
    </>
  );
}

const PATH = 'POST /screens/call-registration/number-check';
function open(answer: unknown, chatMobile?: string) {
  const save = vi.fn();
  mockApi({ [PATH]: answer });
  signInAs('call_agent');
  renderScreen(<RegistrationHostProvider value={{ embedded: true, onSaved: () => undefined, chatMobile }}><Form save={save} /></RegistrationHostProvider>, { portal: 'call-agent' });
  return save;
}

describe('Number guard on the registration forms', () => {
  it('saves at once when nothing looks wrong, and when the check cannot run', async () => {
    const user = userEvent.setup();
    const save = open({ callLast4: null, similar: [] }, '9845012346');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks when almost the same number is saved; going back saves nothing', async () => {
    const user = userEvent.setup();
    const save = open({ callLast4: null, similar: [{ type: 'job_seeker', code: 'JS-00012', name: 'Meena Kumari', last4: '2345' }] });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Meena Kumari · JS-00012 · …2345');
    await user.click(screen.getByRole('button', { name: 'Go back and correct it' }));
    expect(save).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(await screen.findByRole('button', { name: 'The number is right, save' }));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('asks when the chat is on another number', async () => {
    const user = userEvent.setup();
    const save = open({ callLast4: null, similar: [] }, '9845012345');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('The WhatsApp chat is on a number ending 2345');
    await user.click(screen.getByRole('button', { name: 'Same person, second number' }));
    expect(save).toHaveBeenCalledTimes(1);
  });
});
