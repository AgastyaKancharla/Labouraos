import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../test/utils';
import { StartWhatsAppButton } from '../call-agent/_lib/StartWhatsApp';

const one = (useFor: string | null) => ({
  max: 3,
  relations: ['manager', 'partner', 'staff', 'other'],
  numbers: [{ id: 'x1', name: 'Ravi', relation: 'manager', useFor, phone: '98765 43210', phoneLast4: '3210' }],
});

describe('The number picker (owner, 21 Dec 2026)', () => {
  it('does not show with no extra number: Start WhatsApp sends no number choice', async () => {
    const user = userEvent.setup();
    signInAs('call_agent');
    const api = mockApi({
      'GET /businesses/biz-1/extra-numbers': { ...one(null), numbers: [] },
      'POST /whatsapp/start': { conversationId: 'c1', sent: false, windowOpen: true },
    });
    renderScreen(<StartWhatsAppButton kind="business" id="biz-1" />, { portal: 'call-agent', path: '/call-agent/x' });
    await waitFor(() => expect(api.calls('GET /businesses/biz-1/extra-numbers')).toHaveLength(1));
    expect(screen.queryByTestId('number-picker')).toBeNull();
    await user.click(screen.getByRole('button', { name: /Message on WhatsApp/ }));
    await waitFor(() => expect(api.calls('POST /whatsapp/start')[0]?.body).toEqual({ subjectType: 'business', subjectId: 'biz-1' }));
  });

  it('shows with 2+ numbers, preselects the number marked WhatsApp and sends its id', async () => {
    const user = userEvent.setup();
    signInAs('call_agent');
    const api = mockApi({
      'GET /businesses/biz-1/extra-numbers': one('whatsapp'),
      'POST /whatsapp/start': { conversationId: 'c1', sent: false, windowOpen: true },
    });
    renderScreen(<StartWhatsAppButton kind="business" id="biz-1" />, { portal: 'call-agent', path: '/call-agent/x' });
    const picker = await screen.findByTestId('number-picker');
    expect(within(picker).getByRole('combobox')).toHaveValue('x1');
    await user.click(screen.getByRole('button', { name: /Message on WhatsApp/ }));
    await waitFor(() => expect(api.calls('POST /whatsapp/start')[0]?.body).toEqual({ subjectType: 'business', subjectId: 'biz-1', extraNumberId: 'x1' }));
  });

  it('with a number marked for calls only, WhatsApp still preselects the usual number and the agent can choose the other', async () => {
    const user = userEvent.setup();
    signInAs('call_agent');
    const api = mockApi({
      'GET /businesses/biz-1/extra-numbers': one('calls'),
      'POST /whatsapp/start': { conversationId: 'c1', sent: false, windowOpen: true },
    });
    renderScreen(<StartWhatsAppButton kind="business" id="biz-1" />, { portal: 'call-agent', path: '/call-agent/x' });
    const select = within(await screen.findByTestId('number-picker')).getByRole('combobox');
    expect(select).toHaveValue('main');
    await user.selectOptions(select, 'x1');
    await user.click(screen.getByRole('button', { name: /Message on WhatsApp/ }));
    await waitFor(() => expect(api.calls('POST /whatsapp/start')[0]?.body).toEqual({ subjectType: 'business', subjectId: 'biz-1', extraNumberId: 'x1' }));
  });
});
