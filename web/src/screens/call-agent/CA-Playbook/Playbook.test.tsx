import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import Playbook from './index';

const book = {
  sections: [
    { id: 'start', title: 'Start every call', items: [{ id: 'opening', title: 'The first 30 seconds', steps: ['Say your name and Laboura.', 'Say the call is recorded.'], never: ['Start with the pitch before the notice.'] }] },
    { id: 'faq', title: 'Questions people ask', items: [{ id: 'faq-scam', title: '"Is this a scam?"', answer: 'The ₹499 is refunded in full after a check.' }] },
  ],
  practice: [
    { id: 'p1', question: 'When must you say the call is recorded?', options: ['At the end', 'In the first 30 seconds'], correct: 1, why: 'No recording notice is a critical fail.' },
    { id: 'p2', question: 'He said do not call me again.', options: ['Call tomorrow', 'Mark do-not-call and stop'], correct: 1, why: 'Ignoring a do-not-call is a critical fail.' },
  ],
};

describe('Playbook', () => {
  it('shows the scripts, filters by a word, and runs the practice quiz with a result', async () => {
    mockApi({ 'GET /playbook': book });
    signInAs('call_agent');
    renderScreen(<Playbook />, { portal: 'call-agent', path: '/call-agent/playbook' });
    expect(await screen.findByText('The first 30 seconds')).toBeInTheDocument();
    expect(screen.getByText('Say the call is recorded.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Search/), 'refunded');
    expect(screen.queryByText('The first 30 seconds')).toBeNull();
    expect(screen.getByText(/refunded in full/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Practice quiz' }));
    await userEvent.click(await screen.findByRole('button', { name: 'In the first 30 seconds' }));
    expect(screen.getByText(/^Right\. No recording notice/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next question' }));
    await userEvent.click(screen.getByRole('button', { name: 'Call tomorrow' }));
    expect(screen.getByText(/^Not quite\. Ignoring a do-not-call/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'See my result' }));
    expect(screen.getByText(/You got 1 of 2 right/)).toBeInTheDocument();
  });
});
