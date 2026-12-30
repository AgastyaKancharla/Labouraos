import { channelOf, chatCameFromAd, contactSplit, earliestReach, filterContacts, FIRST_REACH, isAnswered, LEAD_LINES, LEAD_STEPS, leadsBox, parseContactFilter, TOLD_NO_RECORD, waitingForOf, type ContactPerson } from './contact-split';

const at = (hhmm: string) => new Date(`2031-04-15T${hhmm}:00+05:30`);
let n = 0;
const person = (over: Partial<ContactPerson>): ContactPerson => {
  n += 1;
  return {
    id: `90000000${String(n).padStart(2, '0')}`,
    phone: `+9190000000${String(n).padStart(2, '0')}`,
    name: null,
    firstAt: at('10:00'),
    chat: true,
    missed: false,
    picked: false,
    isNew: true,
    chatWaiting: false,
    missedOpen: false,
    meeting: false,
    selected: false,
    joined: false,
    firstReach: 'whatsapp',
    kind: null,
    record: null,
    told: TOLD_NO_RECORD,
    paid: false,
    ...over,
  };
};
const record = { type: 'job_seeker' as const, id: 'a', code: 'JS-1' };

describe('the channel of a person', () => {
  it('wrote only, rang only, both, or only a call we picked up', () => {
    expect(channelOf({ chat: true, missed: false, picked: false })).toBe('whatsapp');
    expect(channelOf({ chat: false, missed: true, picked: false })).toBe('call');
    expect(channelOf({ chat: true, missed: true, picked: false })).toBe('both');
    expect(channelOf({ chat: false, missed: false, picked: true })).toBe('picked_up_only');
  });
  it('a person who wrote and whose call we picked up is in BOTH (27 Dec 2026: it used to be under "only wrote on WhatsApp"); one who missed and was picked up is in call', () => {
    expect(channelOf({ chat: true, missed: false, picked: true })).toBe('both');
    expect(channelOf({ chat: false, missed: true, picked: true })).toBe('call');
    expect(channelOf({ chat: true, missed: true, picked: true })).toBe('both');
  });
});

describe('contactSplit: every part adds up to the people who contacted us', () => {
  const people = [
    person({ chatWaiting: true }),
    person({ isNew: false }),
    person({ chat: false, missed: true, missedOpen: true, firstReach: 'missed_call' }),
    person({ chat: true, missed: true, record, told: 'social_media', firstReach: 'meta_ad' }),
    person({ chat: false, picked: true, firstReach: 'picked_up_call', record, told: 'unknown', paid: true }),
    person({ chat: false, picked: true, firstReach: 'customer_app', isNew: false }),
  ];
  const split = contactSplit(people);

  it('WhatsApp + call + both + picked-up-only = contacted', () => {
    expect(split.contacted).toBe(6);
    expect(split.byChannel).toEqual({ whatsapp: 2, call: 1, both: 1, pickedUpOnly: 2 });
    const c = split.byChannel;
    expect(c.whatsapp + c.call + c.both + c.pickedUpOnly).toBe(split.contacted);
  });
  it('new + came before, and answered + waiting, each equal contacted', () => {
    expect(split.novelty).toEqual({ new: 4, cameBefore: 2 });
    expect(split.state).toEqual({ answered: 4, waiting: 2 });
  });
  it('the seven first-reach rows are always there, in order, and add up to contacted', () => {
    expect(split.firstReached.map((r) => r.reach)).toEqual([...FIRST_REACH]);
    expect(split.firstReached.reduce((sum, r) => sum + r.contacted, 0)).toBe(split.contacted);
    expect(split.firstReached.find((r) => r.reach === 'meta_ad')).toEqual({ reach: 'meta_ad', contacted: 1, registered: 1, paid: 0 });
    expect(split.firstReached.find((r) => r.reach === 'referral_link')).toEqual({ reach: 'referral_link', contacted: 0, registered: 0, paid: 0 });
  });
  it('every count is the length of its list: one function', () => {
    expect(filterContacts(people, { channel: 'whatsapp' })).toHaveLength(split.byChannel.whatsapp);
    expect(filterContacts(people, { novelty: 'came_before' })).toHaveLength(split.novelty.cameBefore);
    expect(filterContacts(people, { state: 'waiting' })).toHaveLength(split.state.waiting);
    for (const r of split.firstReached) {
      expect(filterContacts(people, { reach: r.reach })).toHaveLength(r.contacted);
      expect(filterContacts(people, { reach: r.reach, step: 'registered' })).toHaveLength(r.registered);
      expect(filterContacts(people, { reach: r.reach, step: 'paid' })).toHaveLength(r.paid);
    }
  });
  it('is all zeros for nobody', () => {
    const none = contactSplit([]);
    expect(none.contacted).toBe(0);
    expect(none.byChannel).toEqual({ whatsapp: 0, call: 0, both: 0, pickedUpOnly: 0 });
    expect(none.firstReached).toHaveLength(7);
  });
});

describe('how a person first reached us', () => {
  it('the earliest moment wins; a tie goes to the order of the list', () => {
    expect(earliestReach([{ at: at('12:00'), reach: 'whatsapp' }, { at: at('09:00'), reach: 'field_visit' }])).toBe('field_visit');
    expect(earliestReach([{ at: at('09:00'), reach: 'missed_call' }, { at: at('09:00'), reach: 'meta_ad' }])).toBe('meta_ad');
    expect(earliestReach([])).toBeNull();
  });
  it('an ad click counts only when it arrived with the first message', () => {
    expect(chatCameFromAd({ adSourceId: 'ad1', adAt: at('10:00') }, at('10:00'))).toBe(true);
    expect(chatCameFromAd({ adSourceId: 'ad1', adAt: at('10:03') }, at('10:00'))).toBe(true);
    expect(chatCameFromAd({ adSourceId: 'ad1', adAt: at('10:30') }, at('10:00'))).toBe(false);
    expect(chatCameFromAd({ adSourceId: null, adAt: null }, at('10:00'))).toBe(false);
    expect(chatCameFromAd({ adSourceId: 'ad1', adAt: null }, at('10:00'))).toBe(false);
  });
});

describe('the list filter in the address', () => {
  it('reads known values and refuses unknown ones', () => {
    expect(parseContactFilter({})).toEqual({});
    expect(parseContactFilter({ channel: 'both', reach: 'meta_ad', step: 'paid' })).toEqual({ channel: 'both', reach: 'meta_ad', step: 'paid' });
    expect(parseContactFilter({ channel: 'sms' })).toBeNull();
    expect(parseContactFilter({ reach: 'tv' })).toBeNull();
  });
});

/**
 * The Leads tile (27 Dec 2026). One data set with every way a person can reach us, including the live bug: someone who WROTE on
 * WhatsApp and whose call we PICKED UP (no missed call) used to sit under "only wrote on WhatsApp".
 */
describe('Answered is strict', () => {
  const base = { chat: false, chatWaiting: false, missed: false, missedOpen: false };
  it('a chat nobody has replied to is waiting; a bot or automatic message never clears it (the chat stays waiting)', () => {
    expect(isAnswered({ ...base, chat: true, chatWaiting: true })).toBe(false);
    expect(waitingForOf({ ...base, chat: true, chatWaiting: true })).toBe('reply');
  });
  it('a chat a team member replied to (or closed) is answered', () => {
    expect(isAnswered({ ...base, chat: true, chatWaiting: false })).toBe(true);
    expect(waitingForOf({ ...base, chat: true })).toBeNull();
  });
  it('a missed call not called back is waiting; called back is answered', () => {
    expect(isAnswered({ ...base, missed: true, missedOpen: true })).toBe(false);
    expect(waitingForOf({ ...base, missed: true, missedOpen: true })).toBe('call_back');
    expect(isAnswered({ ...base, missed: true, missedOpen: false })).toBe(true);
  });
  it('wrote and rang: answered only when BOTH are answered; waiting for both is "both"', () => {
    expect(isAnswered({ chat: true, chatWaiting: false, missed: true, missedOpen: true })).toBe(false);
    expect(isAnswered({ chat: true, chatWaiting: true, missed: true, missedOpen: false })).toBe(false);
    expect(isAnswered({ chat: true, chatWaiting: false, missed: true, missedOpen: false })).toBe(true);
    expect(waitingForOf({ chat: true, chatWaiting: true, missed: true, missedOpen: true })).toBe('both');
  });
  it('a chat that waits does not make a person wait when they did not write in the chosen days', () => {
    expect(isAnswered({ chat: false, chatWaiting: true, missed: true, missedOpen: false })).toBe(true);
  });
  it('a call we picked up is answered', () => {
    expect(isAnswered(base)).toBe(true);
  });
});

describe('the Leads tile: WhatsApp + calls - both = leads, and every number is the length of its list', () => {
  const people = [
    // wrote only: waiting, and answered
    person({ chatWaiting: true }),
    person({ chatWaiting: true, isNew: false }),
    person({}),
    // rang only (missed): not called back, and called back
    person({ chat: false, missed: true, missedOpen: true, firstReach: 'missed_call' }),
    person({ chat: false, missed: true, missedOpen: true, firstReach: 'missed_call' }),
    person({ chat: false, missed: true, firstReach: 'missed_call' }),
    // picked up only
    person({ chat: false, picked: true, firstReach: 'picked_up_call' }),
    person({ chat: false, picked: true, firstReach: 'picked_up_call' }),
    // THE BUG: wrote on WhatsApp and our team picked up their call (no missed call): in WhatsApp, in Calls, in both
    person({ chat: true, picked: true }),
    person({ chat: true, picked: true, chatWaiting: true }),
    // wrote and missed: waiting for a reply and a call back / only the call back / none
    person({ chat: true, missed: true, chatWaiting: true, missedOpen: true }),
    person({ chat: true, missed: true, missedOpen: true }),
    person({ chat: true, missed: true }),
    // missed and later picked up
    person({ chat: false, missed: true, picked: true, firstReach: 'missed_call' }),
    // all three
    person({ chat: true, missed: true, picked: true, chatWaiting: true, missedOpen: true }),
  ];
  const box = leadsBox(people);

  it('WhatsApp + Calls - Both = Leads on seeded data, picked-up-and-wrote included', () => {
    expect(box.leads).toBe(15);
    expect(box.whatsapp.total).toBe(9);
    expect(box.calls.total).toBe(12);
    expect(box.both).toBe(6);
    expect(box.whatsapp.total + box.calls.total - box.both).toBe(box.leads);
    // the bug case: the two who wrote and were picked up are in WhatsApp, Calls AND both, not only in WhatsApp
    const bug = people.slice(8, 10);
    for (const p of bug) {
      expect(channelOf(p)).toBe('both');
      expect(filterContacts([p], { line: 'whatsapp' })).toHaveLength(1);
      expect(filterContacts([p], { line: 'calls' })).toHaveLength(1);
      expect(filterContacts([p], { line: 'both' })).toHaveLength(1);
    }
  });
  it('Answered + Not answered = Leads, and WhatsApp and Calls each add up to their own parts', () => {
    expect(box.answered + box.notAnswered).toBe(box.leads);
    expect(box.whatsapp.answered + box.whatsapp.notAnswered).toBe(box.whatsapp.total);
    expect(box.calls.missed + box.calls.pickedUp).toBe(box.calls.total);
    expect(box.calls.calledBack + box.calls.notCalledBack).toBe(box.calls.missed);
  });
  it('Not answered = WhatsApp not answered + Not called back - people in both (the Needs us now sum)', () => {
    const inBoth = people.filter((p) => p.chat && p.chatWaiting && p.missed && p.missedOpen).length;
    expect(inBoth).toBe(2);
    expect(box.whatsapp.notAnswered + box.calls.notCalledBack - inBoth).toBe(box.notAnswered);
  });
  it('every number equals the length of the list it opens (one function)', () => {
    const len = (f: Parameters<typeof filterContacts>[1]) => filterContacts(people, f).length;
    expect(len({})).toBe(box.leads);
    expect(len({ state: 'answered' })).toBe(box.answered);
    expect(len({ state: 'waiting' })).toBe(box.notAnswered);
    expect(len({ line: 'whatsapp' })).toBe(box.whatsapp.total);
    expect(len({ line: 'wa_answered' })).toBe(box.whatsapp.answered);
    expect(len({ line: 'wa_waiting' })).toBe(box.whatsapp.notAnswered);
    expect(len({ line: 'calls' })).toBe(box.calls.total);
    expect(len({ line: 'missed' })).toBe(box.calls.missed);
    expect(len({ line: 'called_back' })).toBe(box.calls.calledBack);
    expect(len({ line: 'not_called_back' })).toBe(box.calls.notCalledBack);
    expect(len({ line: 'picked_up' })).toBe(box.calls.pickedUp);
    expect(len({ line: 'both' })).toBe(box.both);
    expect(len({ novelty: 'came_before' })).toBe(box.contactedBefore);
    expect(box.contactedBefore).toBe(1);
    expect(len({ line: 'calls_answered' })).toBe(box.calls.answered);
    expect(box.calls.answered).toBe(box.calls.calledBack + box.calls.pickedUp);
    expect(box.calls.answered + box.calls.notCalledBack).toBe(box.calls.total);
    expect(LEAD_LINES).toHaveLength(10);
  });
  it('the funnel: each step is a count of these leads, and a step is a filter on the same rows', () => {
    const stepped = [
      person({ record, meeting: true, selected: true, joined: true, paid: true }),
      person({ record, meeting: true, paid: true }),
      person({ record, paid: true }),
      person({ record }),
      person({}),
    ];
    const f = leadsBox(stepped).funnel;
    expect(f).toEqual({ leads: 5, registered: 4, paid: 3, meeting: 2, selected: 1, joined: 1 });
    for (const step of LEAD_STEPS) expect(filterContacts(stepped, { step })).toHaveLength(f[step]);
  });
  it('is all zeros for nobody', () => {
    const none = leadsBox([]);
    expect(none).toMatchObject({ leads: 0, answered: 0, notAnswered: 0, both: 0, contactedBefore: 0 });
    expect(none.funnel).toEqual({ leads: 0, registered: 0, paid: 0, meeting: 0, selected: 0, joined: 0 });
  });
});

describe('the list filter in the address: Leads lines and steps', () => {
  it('reads the new line and step values and refuses unknown ones', () => {
    expect(parseContactFilter({ line: 'not_called_back' })).toEqual({ line: 'not_called_back' });
    expect(parseContactFilter({ step: 'joined' })).toEqual({ step: 'joined' });
    expect(parseContactFilter({ line: 'everyone' })).toBeNull();
    expect(parseContactFilter({ step: 'hired' })).toBeNull();
  });
});
