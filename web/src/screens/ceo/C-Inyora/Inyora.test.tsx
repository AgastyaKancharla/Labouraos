import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import type { InyoraPersonRow, InyoraReport, LessonsData, PaymentCard, ReviewReport, ReviewRow } from './data';
import { waitingLeft } from './Overview';
import InyoraScreen from './index';

/** Inyora's own page (owner, 29 Dec 2026). All people here are made up. */
const NOW = new Date('2026-12-29T14:00:00Z');

const report = (over: Partial<InyoraReport> = {}): InyoraReport => ({
  talkedTo: 60,
  lines: { registered: 8, consent: 4, consent_done: 1, consent_not_done: 3, payment: 3, payment_done: 2, payment_not_done: 1, agreement: 1, agreement_done: 0, agreement_not_done: 1, paid: 2, free_done: 1, link_open: 5, talking: 18, quiet: 25, with_team: 6, said_no: 3 },
  receivedPaise: 19800,
  backlog: { canAnswer: 41, tooOld: 1650, startedLastHour: 10 },
  spentUsd: 3.4,
  spentTodayUsd: 1.12,
  stopsAtUsd: 95,
  switches: { mode: 'on', answersWaiting: true, reminds: false },
  messages: { in: 412, out: 388 },
  stoppedAt: [{ key: 'first', count: 4 }, { key: 'date_of_birth', count: 12 }, { key: 'charges', count: 9 }, { key: 'side', count: 0 }],
  flow: { by: 'hour', points: Array.from({ length: 24 }, (_, i) => ({ at: new Date(Date.parse('2026-12-28T18:30:00Z') + i * 3_600_000).toISOString(), newPeople: i === 9 ? 7 : 0, messagesOut: i === 9 ? 40 : 0 })) },
  needsTeam: 1,
  ...over,
});
const person = (over: Partial<InyoraPersonRow> = {}): InyoraPersonRow => ({
  conversationId: 'c1', name: 'Test Person One', code: 'JS-90001', place: 'quiet', link: null, linkDone: false, lastAt: '2026-12-29T12:42:00.000Z', stoppedAt: 'date_of_birth', handoverReason: null, waitingForTeam: false, startedAt: '2026-12-29T10:00:00.000Z', ...over,
});
const waiting = person({ conversationId: 'c9', name: 'Test Person Nine', code: null, place: 'with_team', stoppedAt: null, handoverReason: 'big_order', waitingForTeam: true });
const payment = (over: Partial<PaymentCard> = {}): PaymentCard => ({
  id: 'pp1', person: { type: 'job_seeker', id: 'j1', code: 'JS-90002', name: 'Test Payer' }, conversationId: 'c2', messageId: 'm2', amountPaise: 9900, expectedPaise: 9900, utr: '111122223333', utrLast4: '3333',
  payerName: 'TEST PAYER', payeeName: 'LABOURA PRIVATE LIMITED', paidAtShown: '2026-12-29T09:10:00.000Z', sentAt: '2026-12-29T09:14:00.000Z', status: 'to_check', inBank: false, warnings: [], ...over,
});
const sw = (key: string, value: string, allowed = ['off', 'on']) => ({ key, label: `Label ${key}`, description: '', allowed, allowsCodes: false, default: 'off', value, forcedOff: false, changedAt: null, changedBy: null });
const switches = { switches: [sw('flood_mode', 'off'), sw('sales_bot', 'on', ['off', 'test', 'on']), sw('sales_bot_people', '250', ['50', '250', '1000']), sw('sales_bot_waiting', 'on'), sw('sales_bot_photos', 'on'), sw('sales_bot_new_thing', 'off')] };

function open(routes: Record<string, unknown> = {}, path = '/ceo/inyora') {
  const api = mockApi({
    'GET /sales-bot/report': report(),
    'GET /sales-bot/payments': { toCheck: [], decided: [] },
    'GET /sales-bot/people': ({ url }: { url: URL }) => (url.searchParams.get('line') === 'needs_team' ? { count: 1, people: [waiting] } : { count: 2, people: [person(), person({ conversationId: 'c3', name: 'Test Person Three', code: 'JS-90003', stoppedAt: 'charges' })] }),
    'GET /runtime-switches': switches,
    'GET /whatsapp/messages/m2/media': { pretend: 'photo' },
    ...routes,
  });
  signInAs('ceo');
  renderScreen(<InyoraScreen />, { portal: 'ceo', path, now: NOW });
  return api;
}

beforeEach(() => {
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn(() => 'blob:photo') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() });
});

describe('Inyora: overview', () => {
  it('opens on today and says if she works, what she costs and what needs him', async () => {
    const api = open();
    const hero = await screen.findByTestId('inyora-hero');
    expect(screen.getByRole('heading', { level: 1, name: 'Inyora' })).toBeInTheDocument();
    expect(screen.getByText('ON for real people')).toBeInTheDocument();
    expect(within(hero).getByTestId('inyora-spent')).toHaveTextContent('$3.40 of $95');
    expect(within(hero).getByTestId('inyora-today')).toHaveTextContent('$1.12');
    await waitFor(() => expect(within(hero).getByTestId('inyora-need-team')).toHaveTextContent('1'));
    expect(within(hero).getByTestId('inyora-need-payments')).toHaveTextContent('0');
    const asked = api.calls('GET /sales-bot/report')[0].query;
    expect([asked.get('from'), asked.get('to')]).toEqual(['2026-12-29', '2026-12-29']);
  });

  it('shows the path, the links, the messages and the seven places that add up', async () => {
    open();
    const step = async (id: string) => (await screen.findByTestId(`inyora-step-${id}`)).textContent;
    expect(await step('all')).toContain('60');
    expect(await step('registered')).toContain('813% of all');
    expect(await step('link_sent')).toContain('8'); // 4 + 3 + 1
    expect(await step('link_finished')).toContain('3'); // 1 + 2 + 0
    expect(await step('paid')).toContain('2');
    expect(screen.getByRole('button', { name: 'Payment link: not paid yet: 1' })).toBeInTheDocument();
    expect(screen.getByTestId('inyora-received')).toHaveTextContent('₹198');
    expect(screen.getByTestId('inyora-messages-in')).toHaveTextContent('412');
    expect(screen.getByTestId('inyora-messages-out')).toHaveTextContent('388');
    expect(screen.getByTestId('inyora-check')).toHaveTextContent('2 + 1 + 5 + 18 + 25 + 6 + 3 = 60 people');
    expect(2 + 1 + 5 + 18 + 25 + 6 + 3).toBe(60);
  });

  it('stopped answering: by the question, biggest first, and a bar opens those people only', async () => {
    open();
    const bars = await screen.findByTestId('inyora-stopped');
    expect(within(bars).getAllByRole('button', { hidden: true }).map((b) => b.getAttribute('aria-label')?.split(':')[0])).toEqual(['Date of birth', 'After hearing the charges', 'After their first message']);
    await userEvent.click(bars.querySelector<HTMLElement>('button[aria-label^="Date of birth"]')!);
    const list = await screen.findByTestId('inyora-people');
    expect(within(list).getByText('Test Person One')).toBeInTheDocument();
    expect(within(list).queryByText('Test Person Three')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Show everyone' }));
    expect(await screen.findByText('Test Person Three')).toBeInTheDocument();
  });

  it('needs your team: why, and the chat; the list looks back 90 days whatever day is picked', async () => {
    const api = open();
    const team = await screen.findByTestId('inyora-team');
    expect(within(team).getByText('Business that needs 5 or more staff')).toBeInTheDocument();
    expect(within(team).getByRole('link', { name: 'Open chat: Test Person Nine' })).toHaveAttribute('href', '/ceo/whatsapp?c=c9');
    const asked = api.calls('GET /sales-bot/people')[0].query;
    expect([asked.get('line'), asked.get('from'), asked.get('to')]).toEqual(['needs_team', '2026-10-01', '2026-12-29']);
  });

  it('"We contacted them": one tap saves it, says so and the person leaves the list; the last call shows', async () => {
    let done = false;
    const row = { ...waiting, lastCall: { at: '2026-12-29T13:15:00.000Z', answered: false } };
    const api = open({
      'GET /sales-bot/people': () => (done ? { count: 0, people: [] } : { count: 1, people: [row] }),
      'POST /whatsapp/conversations/c9/contacted': () => {
        done = true;
        return { contacted: true };
      },
    });
    const team = await screen.findByTestId('inyora-team');
    expect(within(team).getByText(/^Called .*6:45.*, no answer$/i)).toBeInTheDocument();
    await userEvent.click(within(team).getByRole('button', { name: 'We contacted them: Test Person Nine' }));
    expect(await screen.findByText('Test Person Nine is off this list. They come back if they write again.')).toBeInTheDocument();
    expect(await screen.findByText('Nobody is waiting for your team.')).toBeInTheDocument();
    expect(api.calls('POST /whatsapp/conversations/c9/contacted')).toHaveLength(1);
  });

  it('"We contacted them" could not be saved: the person stays and it says why', async () => {
    open({ 'POST /whatsapp/conversations/c9/contacted': apiError(403, 'This conversation is with another agent.') });
    const team = await screen.findByTestId('inyora-team');
    await userEvent.click(within(team).getByRole('button', { name: 'We contacted them: Test Person Nine' }));
    expect(await screen.findByText('This conversation is with another agent.')).toBeInTheDocument();
    expect(within(screen.getByTestId('inyora-team')).getByText('Test Person Nine')).toBeInTheDocument();
  });

  it('her jobs: each with its state, its number and an honest speed', async () => {
    open();
    const job = (id: string) => screen.getByTestId(`inyora-job-${id}`);
    await screen.findByTestId('inyora-jobs');
    await waitFor(() => expect(job('new')).toHaveTextContent('She takes at most 250 people in all.'));
    expect(job('waiting')).toHaveTextContent('On41 can still be answered free');
    expect(job('waiting')).toHaveTextContent('She began with 10 people in the last hour. About 4 hours left at this speed.');
    expect(job('old')).toHaveTextContent('Not built yet1,650');
    expect(within(job('old')).queryByRole('button')).toBeNull();
    expect(job('quiet')).toHaveTextContent('Off25');
    expect(job('photos')).toHaveTextContent('On0 to check now');
  });

  it('gives no estimate when she began with nobody in the last hour', () => {
    expect(waitingLeft(41, 0)).toBeNull();
    expect(waitingLeft(0, 5)).toBeNull();
    expect(waitingLeft(5, 10)).toBe('Less than 1 hour left at this speed.');
    expect(waitingLeft(10, 10)).toBe('About 1 hour left at this speed.');
  });

  it('when she is off it says so, and no job of hers reads On', async () => {
    open({ 'GET /sales-bot/report': report({ switches: { mode: 'off', answersWaiting: true, reminds: true } }) });
    expect(await screen.findByText('She is switched off. Nobody gets an answer from her.')).toBeInTheDocument();
    expect(screen.getByText('OFF')).toBeInTheDocument();
    const jobs = screen.getByTestId('inyora-jobs');
    expect(within(jobs).queryByText('On')).toBeNull();
    expect(screen.getByTestId('inyora-job-waiting')).toHaveTextContent('It does not run while she is off.');
  });

  it('says it when the Claude money is used up', async () => {
    open({ 'GET /sales-bot/report': report({ spentUsd: 95 }) });
    expect(await screen.findByText('She has stopped: all the Claude money is used.')).toBeInTheDocument();
  });

  it('a day by day chart for more than one day, with hidden numbers for screen readers', async () => {
    open({ 'GET /sales-bot/report': report({ flow: { by: 'day', points: [{ at: '2026-12-27T18:30:00Z', newPeople: 5, messagesOut: 20 }, { at: '2026-12-28T18:30:00Z', newPeople: 6, messagesOut: 30 }] } }) }, '/ceo/inyora?p=week');
    const flow = await screen.findByTestId('inyora-flow');
    expect(screen.getByRole('heading', { name: 'Day by day' })).toBeInTheDocument();
    expect(within(flow).getAllByRole('rowheader', { name: '29 Dec (today so far)' })).toHaveLength(2);
    expect(within(flow).getAllByRole('rowheader', { name: '28 Dec' })).toHaveLength(2);
  });

  it('one failed answer does not blank the page', async () => {
    open({ 'GET /sales-bot/report': apiError(500, 'x'), 'GET /sales-bot/payments': { toCheck: [payment()], decided: [] } });
    expect(await screen.findByTestId('inyora-payment-pp1')).toBeInTheDocument();
    expect(await screen.findByText('Test Person Nine')).toBeInTheDocument();
    expect(screen.getAllByRole('alert').length).toBe(1);
  });

  it('payments failing leaves the numbers in place', async () => {
    open({ 'GET /sales-bot/payments': apiError(500, 'x') });
    expect(await screen.findByTestId('inyora-check')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Payments to check' })).toBeInTheDocument();
    expect(screen.getByTestId('inyora-need-payments')).toHaveTextContent('Could not load');
  });
});

describe('Inyora: payments to check', () => {
  it('shows what the photo says, the photo itself and each warning in plain words', async () => {
    open({ 'GET /sales-bot/payments': { toCheck: [payment({ amountPaise: 5000, warnings: ['amount_differs', 'utr_used_by_other'] })], decided: [payment({ id: 'pp0', status: 'not_received' })] } });
    const card = await screen.findByTestId('inyora-payment-pp1');
    for (const text of ['Test Payer', 'JS-90002', '₹50', '111122223333', 'TEST PAYER', '29 Dec 2:40 PM', 'This UTR is not in your bank list yet']) expect(card).toHaveTextContent(text);
    expect(card).toHaveTextContent('The amount is not what this person should pay. It should be ₹99.');
    expect(card).toHaveTextContent('Another person already used this same UTR number.');
    expect(await within(card).findByRole('img', { name: 'Payment photo from Test Payer' })).toHaveAttribute('src', 'blob:photo');
    expect(within(card).getByRole('link', { name: 'Open chat: Test Payer' })).toHaveAttribute('href', '/ceo/whatsapp?c=c2');
    const decided = screen.getByTestId('inyora-decided');
    expect(decided).not.toHaveAttribute('open');
    expect(decided).toHaveTextContent('Already checked (1)');
  });

  it('Money received: checks the UTR, sends what he confirmed and keeps the server\'s message on the page', async () => {
    let done = false;
    const api = open({
      'GET /sales-bot/payments': () => (done ? { toCheck: [], decided: [payment({ status: 'received' })] } : { toCheck: [payment()], decided: [] }),
      'POST /sales-bot/payments/pp1/received': () => {
        done = true;
        return { outcome: 'paid', message: 'Marked as paid. The receipt is on its way.' };
      },
    });
    const card = await screen.findByTestId('inyora-payment-pp1');
    await userEvent.click(within(card).getByRole('button', { name: 'Money received' }));
    const box = await screen.findByRole('dialog');
    expect(box).toHaveTextContent('Press this only after you see the money in your bank app.');
    const utr = within(box).getByLabelText(/UTR number/);
    expect(utr).toHaveValue('111122223333');
    expect(within(box).getByLabelText(/Amount that came/)).toHaveValue('99');
    expect(within(box).getByLabelText(/Day the money came/)).toHaveValue('2026-12-29');
    await userEvent.clear(utr);
    await userEvent.type(utr, '1234');
    expect(within(box).getByRole('button', { name: 'Yes, money received' })).toBeDisabled();
    await userEvent.clear(utr);
    await userEvent.type(utr, '4444 5555 6666');
    await userEvent.click(within(box).getByRole('button', { name: 'Yes, money received' }));
    await waitFor(() => expect(api.calls('POST /sales-bot/payments/pp1/received')).toHaveLength(1));
    expect(api.calls('POST /sales-bot/payments/pp1/received')[0].body).toEqual({ utr: '444455556666', amountPaise: 9900, receivedAt: '2026-12-29' });
    expect(await screen.findByText('Test Payer: Marked as paid. The receipt is on its way.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('inyora-payment-pp1')).toBeNull());
    expect(screen.getByTestId('inyora-decided')).toHaveTextContent('Money received');
  });

  it('a refusal from the server is shown in the box and nothing closes', async () => {
    open({ 'GET /sales-bot/payments': { toCheck: [payment()], decided: [] }, 'POST /sales-bot/payments/pp1/received': apiError(409, 'This UTR already belongs to another payment.') });
    await userEvent.click(within(await screen.findByTestId('inyora-payment-pp1')).getByRole('button', { name: 'Money received' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Yes, money received' }));
    expect(await within(screen.getByRole('dialog')).findByText('This UTR already belongs to another payment.')).toBeInTheDocument();
  });

  it('Not received: the reason can be left empty or sent', async () => {
    const api = open({ 'GET /sales-bot/payments': { toCheck: [payment()], decided: [] }, 'POST /sales-bot/payments/pp1/not-received': { outcome: 'not_received' } });
    const press = async (reason?: string) => {
      await userEvent.click(within(await screen.findByTestId('inyora-payment-pp1')).getByRole('button', { name: 'Not received' }));
      const box = await screen.findByRole('dialog');
      if (reason) await userEvent.type(within(box).getByLabelText(/Why/), reason);
      await userEvent.click(within(box).getByRole('button', { name: 'Yes, not received' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };
    await press();
    await press('Not in the bank');
    expect(api.calls('POST /sales-bot/payments/pp1/not-received').map((c) => c.body)).toEqual([{}, { reason: 'Not in the bank' }]);
    expect(screen.getByText('Test Payer: Marked as not received.')).toBeInTheDocument();
  });
});

describe('Inyora: everyone', () => {
  it('a number opens its people; search looks in the loaded names; each row opens the chat', async () => {
    const api = open();
    await userEvent.click(await screen.findByTestId('inyora-payment_not_done'));
    const list = await screen.findByTestId('inyora-people');
    expect(api.calls('GET /sales-bot/people').some((c) => c.query.get('line') === 'payment_not_done')).toBe(true);
    expect(within(list).getByRole('link', { name: 'Open chat: Test Person One' })).toHaveAttribute('href', '/ceo/whatsapp?c=c1');
    expect(within(list).getByText('Stopped at: date of birth')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Find by name or code'), 'three');
    expect(within(list).queryByText('Test Person One')).toBeNull();
    expect(within(list).getByText('Test Person Three')).toBeInTheDocument();
  });

  it('"Got a link" asks for the three kinds and adds them up', async () => {
    const api = open({ 'GET /sales-bot/people': ({ url }: { url: URL }) => ({ count: 1, people: [person({ conversationId: url.searchParams.get('line') ?? 'all', name: `Test ${url.searchParams.get('line')}` })] }) }, '/ceo/inyora?tab=people&line=link_sent');
    const list = await screen.findByTestId('inyora-people');
    expect(list).toHaveTextContent('3 of 3 people');
    expect(api.calls('GET /sales-bot/people').map((c) => c.query.get('line'))).toEqual(expect.arrayContaining(['consent', 'payment', 'agreement']));
  });
});

describe('Inyora: what to improve', () => {
  const found = (over: Partial<ReviewReport> = {}): ReviewReport => ({
    talkedTo: 60, reviewed: 48, notReviewed: 12,
    outcomes: [{ key: 'stopped_answering', count: 40 }, { key: 'registered_paid', count: 8 }],
    reasons: [{ key: 'does_not_trust', count: 22 }, { key: 'no_money_now', count: 17 }, { key: 'other', count: 1 }],
    doubts: [{ key: 'is_it_real', count: 19 }, { key: 'refund', count: 6 }],
    mistakes: [
      { kind: 'asked_what_was_told', count: 9, examples: ['a', 'b', 'c'].map((x) => ({ what: `She asked the area again (${x}).`, conversationId: `m-${x}`, name: `Test Mistake ${x}` })) },
      { kind: 'too_long', count: 1, examples: [{ what: 'She wrote six lines.', conversationId: 'm-d', name: null }] },
    ],
    suggestions: [{ text: 'Offer the office visit when they fear a cheat.', count: 3, conversationId: 's1', name: 'Test Suggestion' }],
    days: [{ day: '2026-12-28', talkedTo: 20, registered: 5 }, { day: '2026-12-29', talkedTo: 40, registered: 3 }],
    ...over,
  });
  const row: ReviewRow = {
    conversationId: 'r1', name: 'Test Reviewed', code: 'JS-90009', outcome: 'stopped_answering', reason: 'does_not_trust', wanted: 'A driver job', doubts: ['is_it_real', 'refund'], mistakes: [{ kind: 'too_long', what: 'She wrote six lines.' }],
    mood: 'upset', summary: 'He feared a cheat and stopped.', suggestion: 'Offer the office visit.',
  };
  const on = { switches: [sw('sales_bot', 'on', ['off', 'test', 'on']), sw('sales_bot_reviews', 'on')] };
  const steps = (replied: number, link: number, page: number) => ({ replied, link, page, paid: 0 });
  const learned = (over: Partial<LessonsData> = {}): LessonsData => ({
    on: true, chatsRead: 12, learnsAfter: 60,
    current: { version: 2, startedAt: '2026-12-31T06:00:00.000Z', chatsRead: 60, lessons: [{ id: '2-1', text: 'When they fear a cheat, first agree with them.', why: 'Many people were afraid.', since: 2 }], steps: steps(50, 20, 10), before: steps(200, 50, 20) },
    history: [{ version: 1, startedAt: '2026-12-30T06:00:00.000Z', endedAt: '2026-12-31T06:00:00.000Z', endReason: 'worse', added: ['Ask for the area twice.'] }],
    ...over,
  });
  const routes = { 'GET /sales-bot/lessons': learned(), 'GET /sales-bot/reviews/report': found(), 'GET /sales-bot/reviews': { count: 1, rows: [row] }, 'GET /runtime-switches': on };

  it('stands between People and Settings and says the main finding first, with how many chats were read', async () => {
    open(routes);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Overview', 'People', 'What to improve', 'Settings']);
    await userEvent.click(screen.getByRole('tab', { name: 'What to improve' }));
    const main = await screen.findByTestId('improve-main');
    expect(main).toHaveTextContent('The biggest reason people did not register: they do not trust us yet. That is 22 of 40 people.');
    expect(main).toHaveTextContent('Her most common mistake: she asks what they had already told. It is in 9 chats.');
    expect(within(main).getByTestId('improve-reviewed')).toHaveTextContent('48 of 60 chats read');
    expect(main).not.toHaveTextContent('Only a few chats');
    expect(screen.getByText('She uses these when she writes her own lessons, while "learn by herself" is on.')).toBeInTheDocument();
    expect(screen.queryByText('Reading her chats is switched off')).toBeNull();
  });

  it('what she taught herself: each lesson with why, if it helped, what was taken back, and one lesson out after a second tap', async () => {
    const api = open({ ...routes, 'POST /sales-bot/lessons/2-1/remove': learned() }, '/ceo/inyora?tab=improve');
    const card = await screen.findByTestId('inyora-lessons');
    for (const text of ['She uses 1 lesson now.', 'Next learning: 12 of 60 chats read.', 'Why: Many people were afraid.', '25% before, 40% now', '10% before, 20% now', 'Ask for the area twice.', 'She can never change prices']) expect(card).toHaveTextContent(text);
    await userEvent.click(within(card).getByRole('button', { name: /^Take it out:/ }));
    expect(api.calls('POST /sales-bot/lessons/2-1/remove')).toHaveLength(0);
    await userEvent.click(within(card).getByRole('button', { name: 'Yes, take it out' }));
    await waitFor(() => expect(api.calls('POST /sales-bot/lessons/2-1/remove')).toHaveLength(1));
  });

  it('learning is off, or too young: says so', async () => {
    open({ ...routes, 'GET /sales-bot/lessons': learned({ on: false }) }, '/ceo/inyora?tab=improve');
    expect(await screen.findByText(/^Turn this on, and she reads her own chats/)).toBeInTheDocument();
    expect(screen.getByText('The lessons below are kept, but she does not use them while this is off.')).toBeInTheDocument();
    expect(screen.queryByTestId('lessons-helped')).toBeNull();
  });

  it('a reason opens exactly those people, each with what was found and the chat, and back', async () => {
    const api = open(routes, '/ceo/inyora?tab=improve');
    const bars = await screen.findByTestId('improve-reasons');
    await userEvent.click(bars.querySelector<HTMLElement>('button[aria-label^="Does not trust us yet"]')!);
    const list = await screen.findByTestId('improve-people');
    const asked = api.calls('GET /sales-bot/reviews').at(-1)!.query;
    expect([asked.get('reason'), asked.get('from'), asked.get('to')]).toEqual(['does_not_trust', '2026-12-29', '2026-12-29']);
    for (const text of ['1 person', 'Test Reviewed', 'JS-90009', 'Stopped answering', 'He feared a cheat and stopped.', 'Asked or doubted: is it real or a cheat, will the money come back', 'She wrote six lines.', 'Better: Offer the office visit.', 'Upset at the end']) expect(list).toHaveTextContent(text);
    expect(within(list).getByRole('link', { name: 'Open chat: Test Reviewed' })).toHaveAttribute('href', '/ceo/whatsapp?c=r1');
    await userEvent.click(screen.getByRole('button', { name: 'Back to all' }));
    expect(await screen.findByTestId('improve-main')).toBeInTheDocument();
  });

  it('mistakes: two examples with their chats, and all of them on a tap; doubts open their people too', async () => {
    const api = open(routes, '/ceo/inyora?tab=improve');
    const told = await screen.findByTestId('improve-mistake-asked_what_was_told');
    expect(told).toHaveTextContent('in 9 chats');
    expect(within(told).getAllByRole('link')).toHaveLength(2);
    expect(within(told).getByRole('link', { name: 'Open chat: Test Mistake a' })).toHaveAttribute('href', '/ceo/whatsapp?c=m-a');
    expect(within(screen.getByTestId('improve-mistake-too_long')).queryByRole('button')).toBeNull();
    await userEvent.click(within(told).getByRole('button', { name: 'See all 9: Asked what they had already told' }));
    await screen.findByTestId('improve-people');
    expect(api.calls('GET /sales-bot/reviews').at(-1)!.query.get('mistake')).toBe('asked_what_was_told');
    await userEvent.click(screen.getByRole('button', { name: 'Back to all' }));
    await userEvent.click((await screen.findByTestId('improve-doubts')).querySelector<HTMLElement>('button[aria-label^="Will the money come back"]')!);
    await waitFor(() => expect(api.calls('GET /sales-bot/reviews').at(-1)!.query.get('doubt')).toBe('refund'));
  });

  it('switched off: says what it does and leads to Settings, where the switch has its own heading', async () => {
    open({ ...routes, 'GET /sales-bot/reviews/report': found({ reviewed: 0, notReviewed: 60, reasons: [], doubts: [], mistakes: [], suggestions: [] }), 'GET /runtime-switches': { switches: [sw('sales_bot', 'on', ['off', 'test', 'on']), sw('sales_bot_reviews', 'off')] } }, '/ceo/inyora?tab=improve');
    expect(await screen.findByText('Reading her chats is switched off')).toBeInTheDocument();
    await screen.findByRole('button', { name: 'Download all chats' });
    expect(screen.queryByTestId('improve-main')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Turn it on in Settings' }));
    expect(await screen.findByTestId('switch-sales_bot_reviews')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'How she gets better' })).toBeInTheDocument();
  });

  it('on, but nothing read yet; and only a few read: it says so instead of a finding', async () => {
    open({ ...routes, 'GET /sales-bot/reviews/report': found({ reviewed: 0, notReviewed: 60, reasons: [], doubts: [], mistakes: [], suggestions: [] }) }, '/ceo/inyora?tab=improve');
    expect(await screen.findByTestId('improve-main')).toHaveTextContent('No chat of these days has been read yet.');
    expect(screen.queryByTestId('improve-mistakes')).toBeNull();
  });

  it('few chats read: the finding is marked as one that can still change', async () => {
    open({ ...routes, 'GET /sales-bot/reviews/report': found({ talkedTo: 4, reviewed: 3, notReviewed: 1, reasons: [{ key: 'no_money_now', count: 2 }], mistakes: [] }) }, '/ceo/inyora?tab=improve');
    const main = await screen.findByTestId('improve-main');
    expect(main).toHaveTextContent('Only a few chats are read so far, so this can still change.');
    expect(main).toHaveTextContent('No mistake was found in these chats.');
  });

  it('downloads the chosen days, and asks for fewer when there are more than 31', async () => {
    const api = open({ ...routes, 'GET /sales-bot/reviews/download': 'Name,Code' }, '/ceo/inyora?tab=improve&p=custom&from=2026-12-01&to=2026-12-29');
    await userEvent.click(await screen.findByRole('button', { name: 'Download all chats' }));
    await waitFor(() => expect(api.calls('GET /sales-bot/reviews/download')).toHaveLength(1));
    const asked = api.calls('GET /sales-bot/reviews/download')[0].query;
    expect([asked.get('from'), asked.get('to')]).toEqual(['2026-12-01', '2026-12-29']);
  });

  it('more than 31 days: the download is closed and says why', async () => {
    open(routes, '/ceo/inyora?tab=improve&p=custom&from=2026-11-01&to=2026-12-29');
    expect(await screen.findByRole('button', { name: 'Download all chats' })).toBeDisabled();
    expect(screen.getByText('Pick 31 days or less at the top for a download.')).toBeInTheDocument();
  });

  it('the findings failing leaves the page and the download in place', async () => {
    open({ ...routes, 'GET /sales-bot/reviews/report': apiError(500, 'x') }, '/ceo/inyora?tab=improve');
    expect(await screen.findByRole('button', { name: 'Download all chats' })).toBeInTheDocument();
    expect((await screen.findAllByRole('alert')).length).toBe(1);
  });
});

describe('Inyora: settings', () => {
  it('has every sales_bot switch, also one it does not know yet, and the practice chat; other switches stay on System', async () => {
    open({}, '/ceo/inyora?tab=settings');
    for (const key of ['sales_bot', 'sales_bot_people', 'sales_bot_waiting', 'sales_bot_photos', 'sales_bot_new_thing']) expect(await screen.findByTestId(`switch-${key}`)).toBeInTheDocument();
    expect(screen.queryByTestId('switch-flood_mode')).toBeNull();
    expect(screen.getByRole('heading', { name: 'More settings' })).toBeInTheDocument();
    expect(screen.getByTestId('practice-chat')).toBeInTheDocument();
  });

  it('test numbers and real people are two buttons, with a reason each time', async () => {
    const api = open({ 'GET /runtime-switches': { switches: [sw('sales_bot', 'off', ['off', 'test', 'on'])] }, 'PUT /runtime-switches/sales_bot': { key: 'sales_bot', value: 'test' } }, '/ceo/inyora?tab=settings');
    const line = await screen.findByTestId('switch-sales_bot');
    expect(within(line).queryByRole('button', { name: 'Turn on' })).toBeNull();
    expect(within(line).getByRole('button', { name: 'Change to: On for real people' })).toBeInTheDocument();
    await userEvent.click(within(line).getByRole('button', { name: 'Change to: Test numbers only' }));
    await userEvent.type(await screen.findByLabelText(/Why are you changing this/), 'My own test');
    await userEvent.click(screen.getByRole('button', { name: 'Change to: Test numbers only: Label sales_bot' }));
    await waitFor(() => expect(api.calls('PUT /runtime-switches/sales_bot')).toHaveLength(1));
    expect(api.calls('PUT /runtime-switches/sales_bot')[0].body).toEqual({ value: 'test', reason: 'My own test' });
  });
});
