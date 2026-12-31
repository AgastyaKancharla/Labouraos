import { countInyora, filterInyora, InyoraPerson, INYORA_LINES, PEOPLE_LINES, placeOf, StoppedKey, stoppedAtOf, waitsForTeam } from './sales-bot-tile.rules';
import { missingForLink, SalesDetails } from './sales-bot.rules';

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
    const person = (place: InyoraPerson['place'], link: string | null, linkDone = false, paidPaise = 0): InyoraPerson => ({ conversationId: 'c', name: null, code: null, place, registered: link !== null, link, linkDone, paidPaise, lastAt: null, startedAt: NOW, stoppedAt: null, handoverReason: null, waitingForTeam: false, waitingSince: null });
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

describe('what she was waiting for when a person went quiet', () => {
  const seeker: SalesDetails = { name: 'Ravi', work: 'driver', yearsExperience: 0, area: 'Jayanagar', salaryRupees: 18000, dateOfBirth: '1997-08-15' };
  const business: SalesDetails = { name: 'Suma', contactRole: 'owner', businessName: 'Suma Mess', area: 'Koramangala', work: 'cook', headcount: 1 };
  const without = (all: SalesDetails, ...fields: (keyof SalesDetails)[]) => Object.fromEntries(Object.entries(all).filter(([k]) => !fields.includes(k as keyof SalesDetails))) as SalesDetails;
  const stopped = (over: Partial<Parameters<typeof stoppedAtOf>[0]> = {}) => stoppedAtOf({ side: 'job_seeker', details: seeker, hasRecord: false, lastInboundAt: ago(4), firstBotAt: ago(5), ...over });
  /** Each thing a job seeker is asked, with missingForLink's own words for it. */
  const ASKS: [keyof SalesDetails, StoppedKey, string][] = [
    ['name', 'name', 'full name'],
    ['work', 'work', 'kind of work'],
    ['area', 'area', 'area they stay in'],
    ['yearsExperience', 'experience', 'years of experience (0 for a fresher)'],
    ['salaryRupees', 'salary', 'lowest salary they want'],
    ['dateOfBirth', 'date_of_birth', 'date of birth (day, month and year)'],
  ];

  it('nothing after her first message is "first", whatever is known', () => {
    expect(stopped({ lastInboundAt: ago(6) })).toBe('first');
    expect(stopped({ lastInboundAt: ago(5) })).toBe('first');
    expect(stopped({ lastInboundAt: null, side: 'unknown', details: {} })).toBe('first');
  });

  it('does not know yet if they want a job or staff: "side"', () => {
    expect(stopped({ side: 'unknown', details: {} })).toBe('side');
    expect(stopped({ side: 'unknown' })).toBe('side');
  });

  it.each(ASKS)('a job seeker without %s stopped at "%s"', (field, key) => expect(stopped({ details: without(seeker, field) })).toBe(key));

  it('the first missing thing is the same one missingForLink asks for first (fails when the two drift apart)', () => {
    expect(missingForLink('job_seeker', {})).toEqual(ASKS.map(([, , words]) => words));
    ASKS.forEach(([, key, words], i) => {
      const details = without(seeker, ...ASKS.slice(i).map(([field]) => field));
      expect(missingForLink('job_seeker', details)[0]).toBe(words);
      expect(stopped({ details })).toBe(key);
    });
    expect(missingForLink('job_seeker', seeker)).toEqual([]);
  });

  it('nothing missing is "charges"', () => {
    expect(stopped()).toBe('charges');
    expect(stopped({ side: 'business', details: business })).toBe('charges');
  });

  it.each(Object.keys(business) as (keyof SalesDetails)[])('a business without %s stopped at "business_details"', (field) => {
    expect(stopped({ side: 'business', details: without(business, field) })).toBe('business_details');
  });

  it('a person with a record is asked for no details: "charges"', () => {
    expect(stopped({ hasRecord: true, details: {} })).toBe('charges');
    expect(stopped({ hasRecord: true, side: 'business', details: { businessName: 'Suma Mess' } })).toBe('charges');
    expect(stopped({ hasRecord: true, lastInboundAt: ago(6) })).toBe('first');
  });
});

describe('the list of chats our team must answer', () => {
  const person = (conversationId: string, waitingForTeam: boolean, waitingSince: Date | null): InyoraPerson => ({ conversationId, name: null, code: null, place: 'with_team', registered: false, link: null, linkDone: false, paidPaise: 0, lastAt: null, startedAt: NOW, stoppedAt: null, handoverReason: 'refund', waitingForTeam, waitingSince });

  it('only those still waiting, the longest wait first, and the tile has no such line', () => {
    const people = [person('new', true, ago(1)), person('answered', false, null), person('old', true, ago(9)), person('middle', true, ago(3))];
    expect(filterInyora(people, 'needs_team').map((p) => p.conversationId)).toEqual(['old', 'middle', 'new']);
    expect(people.map((p) => p.conversationId)).toEqual(['new', 'answered', 'old', 'middle']);
    expect(Object.keys(countInyora(people).lines)).toEqual([...INYORA_LINES]);
    expect(PEOPLE_LINES).toEqual([...INYORA_LINES, 'needs_team']);
  });
});

describe('who still waits for our team (owner, 30 Dec 2026: "I have called some people but still no option to mention that we contacted them")', () => {
  const wrote = new Date('2026-12-30T05:00:00Z');
  const later = new Date('2026-12-30T07:00:00Z');
  const chat = { status: 'handed_over', waitingSince: wrote, handoverReason: 'unsure', lastInboundAt: wrote, paidAt: null, call: null };

  it('waits until somebody answers, presses the button or reaches them by phone', () => {
    expect(waitsForTeam(chat)).toBe(true);
    expect(waitsForTeam({ ...chat, waitingSince: null })).toBe(false);
    expect(waitsForTeam({ ...chat, status: 'active' })).toBe(false);
    expect(waitsForTeam({ ...chat, call: { at: later, answered: true } })).toBe(false);
    expect(waitsForTeam({ ...chat, call: { at: later, answered: false } })).toBe(true);
  });

  it('"the payment is done": a call does not check the money, the confirmed payment does, and new words after it wait again', () => {
    const paid = { ...chat, handoverReason: 'says_paid' };
    expect(waitsForTeam({ ...paid, call: { at: later, answered: true } })).toBe(true);
    expect(waitsForTeam({ ...paid, paidAt: later })).toBe(false);
    expect(waitsForTeam({ ...paid, paidAt: wrote, lastInboundAt: later })).toBe(true);
    // Somebody else's reason: paid long ago says nothing about the question they ask now.
    expect(waitsForTeam({ ...chat, handoverReason: 'refund', paidAt: later })).toBe(true);
  });
});
