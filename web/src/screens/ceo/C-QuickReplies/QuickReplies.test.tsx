import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import QuickRepliesScreen from './index';

// C-QuickReplies (owner, 18 Dec 2026): the CEO and the Manager manage the WhatsApp quick replies.

const VIDEO = 'ದಯವಿಟ್ಟು ಒಂದು ಚಿಕ್ಕ ವೀಡಿಯೊ ಕಳುಹಿಸಿ.\nPlease send a short video.';
const rows = [
  { id: 'q1', shortcut: 'video', title: 'Ask for a short video', text: VIDEO, sortOrder: 1, active: true, updatedAt: '2026-11-11T05:00:00Z' },
  { id: 'q2', shortcut: 'paid', title: 'Registration fee', text: 'Registration is ₹499.', sortOrder: 2, active: true, updatedAt: '2026-11-11T05:00:00Z' },
  { id: 'q3', shortcut: 'old', title: 'Old answer', text: 'Not used now.', sortOrder: 3, active: false, updatedAt: '2026-11-11T05:00:00Z' },
];

const render = (portal: 'ceo' | 'manager' = 'ceo') => renderScreen(<QuickRepliesScreen />, { portal, path: `/${portal}/quick-replies` });
const item = (title: string) => screen.getByRole('listitem', { name: title });

describe('C-QuickReplies', () => {
  it('lists every quick reply in order with its shortcut, words (Kannada shown as typed) and whether it is on', async () => {
    mockApi({ 'GET /whatsapp/quick-replies/all': { rows } });
    signInAs('ceo');
    render();
    expect(await screen.findByRole('heading', { name: 'Quick replies', level: 1 })).toBeInTheDocument();
    await screen.findByText('Ask for a short video');
    expect(screen.getByText('2 switched on · 1 switched off')).toBeInTheDocument();
    expect(within(item('Ask for a short video')).getByText('/video')).toBeInTheDocument();
    expect(within(item('Ask for a short video')).getByText((_, el) => el?.textContent === VIDEO && el.classList.contains('qr-text'))).toBeInTheDocument();
    expect(within(item('Old answer')).getByText('Off')).toBeInTheDocument();
    expect(within(item('Old answer')).getByRole('button', { name: 'Switch on' })).toBeInTheDocument();
    expect(within(item('Ask for a short video')).getByRole('button', { name: 'Move Ask for a short video up' })).toBeDisabled();
    expect(within(item('Old answer')).getByRole('button', { name: 'Move Old answer down' })).toBeDisabled();
  });

  it('adds one (the shortcut cleaned to small letters) and checks the form before it goes', async () => {
    const api = mockApi({
      'GET /whatsapp/quick-replies/all': { rows },
      'POST /whatsapp/quick-replies': { ...rows[0], id: 'q9', shortcut: 'call-back' },
    });
    signInAs('manager');
    render('manager');
    await screen.findByText('Ask for a short video');
    await userEvent.click(screen.getByRole('button', { name: 'Add a quick reply' }));
    const form = screen.getByRole('region', { name: 'New quick reply' });
    const add = within(form).getByRole('button', { name: 'Add' });
    expect(add).toBeDisabled();
    await userEvent.type(within(form).getByLabelText('Shortcut'), 'bad word');
    expect(within(form).getByText(/Use small letters, numbers and dashes only/)).toBeInTheDocument();
    await userEvent.clear(within(form).getByLabelText('Shortcut'));
    await userEvent.type(within(form).getByLabelText('Shortcut'), '/Call-Back');
    await userEvent.type(within(form).getByLabelText('Button name'), 'Call back later');
    await userEvent.type(within(form).getByLabelText('Words'), 'ನಾವು ಕರೆ ಮಾಡುತ್ತೇವೆ.{Enter}We will call you.');
    expect(add).toBeEnabled();
    await userEvent.click(add);
    await waitFor(() => expect(api.calls('POST /whatsapp/quick-replies')).toHaveLength(1));
    expect(api.calls('POST /whatsapp/quick-replies')[0]!.body).toEqual({ shortcut: 'call-back', title: 'Call back later', text: 'ನಾವು ಕರೆ ಮಾಡುತ್ತೇವೆ.\nWe will call you.' });
    expect(await screen.findByText('Quick reply added')).toBeInTheDocument();
  });

  it('changes the words, switches one off and moves one up (the whole order goes to the server)', async () => {
    const api = mockApi({
      'GET /whatsapp/quick-replies/all': { rows },
      'PATCH /whatsapp/quick-replies/q2': ({ body }: { body: Record<string, unknown> }) => ({ ...rows[1], ...body }),
      'POST /whatsapp/quick-replies/order': { rows: [rows[1], rows[0], rows[2]] },
    });
    signInAs('ceo');
    render();
    await screen.findByText('Registration fee');
    await userEvent.click(within(item('Registration fee')).getByRole('button', { name: 'Change' }));
    const words = within(item('Registration fee')).getByLabelText('Words') as HTMLTextAreaElement;
    expect(words.value).toBe('Registration is ₹499.');
    await userEvent.clear(words);
    await userEvent.type(words, 'The fee is ₹499, one time.');
    await userEvent.click(within(item('Registration fee')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls('PATCH /whatsapp/quick-replies/q2')).toHaveLength(1));
    expect(api.calls('PATCH /whatsapp/quick-replies/q2')[0]!.body).toEqual({ shortcut: 'paid', title: 'Registration fee', text: 'The fee is ₹499, one time.' });

    await userEvent.click(await within(item('Registration fee')).findByRole('button', { name: 'Switch off' }));
    await waitFor(() => expect(api.calls('PATCH /whatsapp/quick-replies/q2')).toHaveLength(2));
    expect(api.calls('PATCH /whatsapp/quick-replies/q2')[1]!.body).toEqual({ active: false });
    expect(await screen.findByText('Switched off')).toBeInTheDocument();

    await userEvent.click(within(item('Registration fee')).getByRole('button', { name: 'Move Registration fee up' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/quick-replies/order')).toHaveLength(1));
    expect(api.calls('POST /whatsapp/quick-replies/order')[0]!.body).toEqual({ ids: ['q2', 'q1', 'q3'] });
  });

  it('shows the server\'s refusal (a shortcut in use) and keeps the form open', async () => {
    mockApi({
      'GET /whatsapp/quick-replies/all': { rows },
      'POST /whatsapp/quick-replies': { status: 409, body: { statusCode: 409, code: 'SHORTCUT_TAKEN', message: 'Another quick reply already has this shortcut.' } },
    });
    signInAs('ceo');
    render();
    await screen.findByText('Ask for a short video');
    await userEvent.click(screen.getByRole('button', { name: 'Add a quick reply' }));
    await userEvent.type(screen.getByLabelText('Shortcut'), 'video');
    await userEvent.type(screen.getByLabelText('Button name'), 'Again');
    await userEvent.type(screen.getByLabelText('Words'), 'Again');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Another quick reply already has this shortcut.')).toBeInTheDocument();
    expect(screen.getByLabelText('Shortcut')).toBeInTheDocument();
  });
});
