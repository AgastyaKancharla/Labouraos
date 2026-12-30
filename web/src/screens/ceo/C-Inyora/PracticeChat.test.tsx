import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { PracticeChatCard } from './PracticeChat';

describe('Practice chat with the sales bot (owner, 28 Dec 2026)', () => {
  it('sends the whole talk and what the bot understood, and shows the answer', async () => {
    const user = userEvent.setup();
    signInAs('ceo');
    const api = mockApi({ 'POST /sales-bot/practice': { messages: ['Car or goods vehicle?'], note: null, side: 'job_seeker', details: { work: 'driver' } } });
    renderScreen(<PracticeChatCard />);
    const box = screen.getByLabelText('Your message as the customer');
    await user.type(box, 'need driver job');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Car or goods vehicle?')).toBeInTheDocument();
    await user.type(box, 'Car{Enter}');
    await waitFor(() => expect(api.calls('POST /sales-bot/practice')).toHaveLength(2));
    expect(api.calls('POST /sales-bot/practice')[1].body).toEqual({
      turns: [{ from: 'person', text: 'need driver job' }, { from: 'us', text: 'Car or goods vehicle?' }, { from: 'person', text: 'Car' }],
      state: { side: 'job_seeker', details: { work: 'driver' }, group: 'at_registration' },
    });
  });

  it('closes the box when the bot hands over', async () => {
    const user = userEvent.setup();
    signInAs('ceo');
    mockApi({ 'POST /sales-bot/practice': { messages: ['Our team will take this from here.'], note: 'to_team' } });
    renderScreen(<PracticeChatCard />);
    await user.type(screen.getByLabelText('Your message as the customer'), 'give my money back');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/your team gets the chat/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Start again' }));
    expect(screen.getByLabelText('Your message as the customer')).toHaveValue('');
  });
});
