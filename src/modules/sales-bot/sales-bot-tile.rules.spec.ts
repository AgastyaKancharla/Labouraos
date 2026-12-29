import { countInyora, filterInyora, InyoraPerson, INYORA_LINES, placeOf } from './sales-bot-tile.rules';

const NOW = new Date('2026-12-29T14:00:00Z');
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3600_000);
const chat = (over: Partial<Parameters<typeof placeOf>[0]> = {}) => ({ status: 'active', paid: false, link: null, linkDone: false, lastInboundAt: ago(1), lastBotAt: ago(1), ...over });

describe('the Inyora tile: where each person stands', () => {
  it.each([
    [chat(), 'talking'],
    [chat({ lastInboundAt: ago(4), lastBotAt: ago(4) }), 'quiet'],
    // They wrote last and we owe the answer: not quiet, however long ago.
    [chat({ lastInboundAt: ago(5), lastBotAt: ago(6) }), 'talking'],
    [chat({ link: 'payment', lastInboundAt: ago(9), lastBotAt: ago(9) }), 'link_open'],
    [chat({ link: 'registration', linkDone: true }), 'free_done'],
    [chat({ link: 'payment', linkDone: true, paid: true, status: 'finished' }), 'paid'],
    // Paid counts as paid also when the team has the chat.
    [chat({ paid: true, status: 'handed_over' }), 'paid'],
    [chat({ link: 'payment', status: 'handed_over' }), 'with_team'],
    [chat({ status: 'stopped' }), 'said_no'],
    [chat({ status: 'under_age' }), 'said_no'],
  ])('%j is %s', (c, place) => expect(placeOf(c, NOW)).toBe(place));

  it('the places add up to the people talked to, and done + not done to each link sent', () => {
    const person = (place: InyoraPerson['place'], link: string | null, linkDone = false, paidPaise = 0): InyoraPerson => ({ conversationId: 'c', name: null, code: null, place, registered: link !== null, link, linkDone, paidPaise, lastAt: null });
    const people = [person('paid', 'payment', true, 9900), person('link_open', 'payment'), person('with_team', 'payment'), person('free_done', 'registration', true), person('link_open', 'registration'), person('link_open', 'agreement'), person('talking', null), person('quiet', null), person('said_no', null)];
    const { talkedTo, lines, receivedPaise } = countInyora(people);
    expect(talkedTo).toBe(9);
    expect(lines.paid + lines.free_done + lines.link_open + lines.talking + lines.quiet + lines.with_team + lines.said_no).toBe(9);
    for (const link of ['consent', 'payment', 'agreement'] as const) expect(lines[`${link}_done`] + lines[`${link}_not_done`]).toBe(lines[link]);
    expect(lines).toMatchObject({ registered: 6, consent: 2, payment: 3, payment_done: 1, agreement: 1 });
    expect(receivedPaise).toBe(9900);
    for (const line of INYORA_LINES) expect(filterInyora(people, line)).toHaveLength(lines[line]);
  });
});
