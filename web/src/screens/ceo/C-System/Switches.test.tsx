import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { SwitchesCard, type SwitchRow } from './Switches';

const row = (over: Partial<SwitchRow>): SwitchRow => ({
  key: 'flood_mode',
  label: 'Flood mode',
  description: 'For a day with far more leads than usual.',
  allowed: ['on', 'off'],
  allowsCodes: false,
  default: 'off',
  value: 'off',
  forcedOff: false,
  changedAt: null,
  changedBy: null,
  ...over,
});

describe('Switches card (owner, 21 Dec 2026)', () => {
  it('shows each switch in plain words with its value and last change', async () => {
    signInAs('ceo');
    mockApi({
      'GET /runtime-switches': {
        switches: [
          row({ key: 'outcome_gate', label: 'Outcome screen after a call', value: 'on', default: 'on', changedAt: '2026-12-21T10:00:00.000Z', changedBy: 'Asha' }),
          row({ key: 'flood_mode' }),
        ],
      },
    });
    renderScreen(<SwitchesCard />);
    const gate = await screen.findByTestId('switch-outcome_gate');
    expect(within(gate).getByText('Outcome screen after a call')).toBeInTheDocument();
    expect(gate).toHaveTextContent('Last changed by Asha');
    expect(within(gate).getByRole('button', { name: 'Turn off' })).toBeInTheDocument();
    const flood = screen.getByTestId('switch-flood_mode');
    expect(flood).toHaveTextContent('Never changed');
    expect(within(flood).getByRole('button', { name: 'Turn on' })).toBeInTheDocument();
  });

  it('turning a switch on asks for a reason and sends it with the new value', async () => {
    const user = userEvent.setup();
    signInAs('ceo');
    const api = mockApi({
      'GET /runtime-switches': { switches: [row({})] },
      'PUT /runtime-switches/flood_mode': { key: 'flood_mode', value: 'on' },
    });
    renderScreen(<SwitchesCard />);
    const line = await screen.findByTestId('switch-flood_mode');
    await user.click(within(line).getByRole('button', { name: 'Turn on' }));
    const box = await screen.findByLabelText(/Why are you changing this/);
    await user.type(box, 'Many leads today');
    await user.click(screen.getByRole('button', { name: 'Turn on: Flood mode' }));
    await waitFor(() => expect(api.calls('PUT /runtime-switches/flood_mode')).toHaveLength(1));
    expect(api.calls('PUT /runtime-switches/flood_mode')[0].body).toEqual({ value: 'on', reason: 'Many leads today' });
  });

  it('the sales bot goes to test numbers first: "test" and "real people" are two buttons, and there is no plain Turn on', async () => {
    const user = userEvent.setup();
    signInAs('ceo');
    const api = mockApi({
      'GET /runtime-switches': {
        switches: [
          row({ key: 'sales_bot', label: 'WhatsApp sales bot', allowed: ['off', 'test', 'on'] }),
          row({ key: 'sales_bot_ask', label: 'When they pay', allowed: ['both', 'at_registration', 'at_interview'], default: 'both', value: 'both' }),
        ],
      },
      'PUT /runtime-switches/sales_bot': { key: 'sales_bot', value: 'test' },
    });
    renderScreen(<SwitchesCard />);
    const line = await screen.findByTestId('switch-sales_bot');
    expect(within(line).queryByRole('button', { name: 'Turn on' })).toBeNull();
    expect(within(line).getByRole('button', { name: 'Change to: On for real people' })).toBeInTheDocument();
    await user.click(within(line).getByRole('button', { name: 'Change to: Test numbers only' }));
    await user.type(await screen.findByLabelText(/Why are you changing this/), 'My own test');
    await user.click(screen.getByRole('button', { name: 'Change to: Test numbers only: WhatsApp sales bot' }));
    await waitFor(() => expect(api.calls('PUT /runtime-switches/sales_bot')).toHaveLength(1));
    expect(api.calls('PUT /runtime-switches/sales_bot')[0].body).toEqual({ value: 'test', reason: 'My own test' });
    const ask = screen.getByTestId('switch-sales_bot_ask');
    expect(ask).toHaveTextContent('Half and half');
    expect(within(ask).queryByRole('button', { name: 'Turn off' })).toBeNull();
    expect(within(ask).getAllByRole('button')).toHaveLength(2);
  });

  it('a switch that is only watching shows "Watching only" and offers Turn off', async () => {
    signInAs('ceo');
    mockApi({
      'GET /runtime-switches': { switches: [row({ key: 'inbox_items', label: 'Inbox items', allowed: ['off', 'shadow'], value: 'shadow' })] },
    });
    renderScreen(<SwitchesCard />);
    const line = await screen.findByTestId('switch-inbox_items');
    expect(line).toHaveTextContent('Watching only');
    expect(within(line).getByRole('button', { name: 'Turn off' })).toBeInTheDocument();
  });

  it('the Inbox screen switch can be limited to staff codes', async () => {
    signInAs('ceo');
    mockApi({
      'GET /runtime-switches': { switches: [row({ key: 'inbox_screen', label: 'Inbox screen', allowsCodes: true, value: 'CA-0001,CA-0002' })] },
    });
    renderScreen(<SwitchesCard />);
    const line = await screen.findByTestId('switch-inbox_screen');
    expect(line).toHaveTextContent('CA-0001, CA-0002');
    expect(within(line).getByLabelText(/Only these people/)).toBeInTheDocument();
  });
});
