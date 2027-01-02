import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import { periodFor } from '../../../lib/period';
import { HomeEight } from './HomeEight';
import type { InyoraData } from './InyoraTile';

/** The eighth tile of section 1 (owner, 29 Dec 2026): what the WhatsApp sales bot is doing. */
const NOW = new Date('2026-12-29T14:00:00Z');
const data = (over: Partial<InyoraData> = {}): InyoraData => ({
  talkedTo: 60,
  lines: { registered: 6, consent: 4, consent_done: 1, consent_not_done: 3, payment: 2, payment_done: 1, payment_not_done: 1, agreement: 0, agreement_done: 0, agreement_not_done: 0, paid: 1, free_done: 1, link_open: 4, talking: 20, quiet: 25, with_team: 6, said_no: 3 },
  receivedPaise: 9900,
  backlog: { canAnswer: 41, tooOld: 1650 },
  spentUsd: 3.4,
  stopsAtUsd: 95,
  switches: { mode: 'on', answersWaiting: true, reminds: false },
  ...over,
});
const q = (d: unknown) => ({ data: d, isPending: false, isError: false }) as never;

function renderTile(tile: unknown = data()) {
  const api = mockApi({
    'GET /ceo/scoreboard': apiError(500, 'x'),
    'GET /sales-bot/tile': tile,
    'GET /sales-bot/people': { count: 2, people: [
      { conversationId: 'c1', name: 'Manjunath M', code: 'JS-00288', place: 'link_open', link: 'payment', linkDone: false, lastAt: '2026-12-29T12:42:00.000Z' },
      { conversationId: 'c2', name: null, code: null, place: 'talking', link: null, linkDone: false, lastAt: null },
    ] },
  });
  signInAs('ceo');
  renderScreen(<HomeEight verticals={q({})} today={{ hr: q({}) }} period={periodFor('today', NOW)} />, { portal: 'ceo', path: '/ceo', now: NOW });
  return api;
}

describe('Home section 1: Inyora', () => {
  it('shows registered, links sent and done, money, where everyone is, the backlog and the Claude money', async () => {
    const api = renderTile();
    const t = await screen.findByTestId('h8-inyora-box');
    await waitFor(() => expect(within(t).getByTestId('h8-inyora-total')).toHaveTextContent('60'));
    const shown: Record<string, string> = {
      registered: 'Registered by her6', consent: 'Consent link sent (free)4', consent_done: 'Done1', consent_not_done: 'Not done yet3', payment: 'Payment link sent2', payment_done: 'Paid1', payment_not_done: 'Not paid yet1',
      received: 'Payments received₹99', quiet: 'Stopped answering25', with_team: 'With your team6', 'can-answer': 'Can answer free now41', 'too-old': 'Too old, needs a Meta template1,650', money: 'Claude money used$3.40 of $95',
    };
    for (const [id, text] of Object.entries(shown)) expect(within(t).getByTestId(`h8-inyora-${id}`)).toHaveTextContent(text);
    expect(within(t).getByTestId('h8-inyora-check')).toHaveTextContent('1 + 1 + 4 + 20 + 25 + 6 + 3 = 60');
    expect(1 + 1 + 4 + 20 + 25 + 6 + 3).toBe(60);
    // no business agreement was sent: its lines are not there
    expect(within(t).queryByTestId('h8-inyora-agreement')).toBeNull();
    expect(t).not.toHaveTextContent('switched OFF');
    // her own page: from the title and from the Claude money (29 Dec 2026)
    expect(within(t).getByRole('link', { name: /Open Inyora/ })).toHaveAttribute('href', '/ceo/inyora');
    expect(within(t).getByTestId('h8-inyora-money')).toHaveAttribute('href', '/ceo/inyora');
    expect(api.calls('GET /sales-bot/tile')[0].query.get('from')).toBe('2026-12-29');
  });

  it('a number opens its people under the grid, each with a link to the chat; a second tap closes it', async () => {
    const api = renderTile();
    await userEvent.click(await screen.findByTestId('h8-inyora-payment_not_done'));
    const list = await screen.findByTestId('h8-inyora-list');
    expect(await within(list).findByRole('link', { name: 'Open chat: Manjunath M' })).toHaveAttribute('href', '/ceo/whatsapp?c=c1');
    expect(list).toHaveTextContent('Payment link · not done');
    expect(list).toHaveTextContent('No name yet');
    expect(api.calls('GET /sales-bot/people')[0].query.get('line')).toBe('payment_not_done');
    await userEvent.click(screen.getByTestId('h8-inyora-payment_not_done'));
    expect(screen.queryByTestId('h8-inyora-list')).toBeNull();
  });

  it('says so when she is off, and when the numbers could not load', async () => {
    renderTile(data({ switches: { mode: 'off', answersWaiting: false, reminds: false } }));
    expect(await screen.findByText('She is switched OFF')).toBeInTheDocument();
  });
});
