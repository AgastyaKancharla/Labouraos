import { channelOf, chatCameFromAd, contactSplit, earliestReach, filterContacts, FIRST_REACH, parseContactFilter, TOLD_NO_RECORD, type ContactPerson } from './contact-split';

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
    answered: false,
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
  it('a person who wrote and whose call we picked up is in WhatsApp; one who missed and was picked up is in call', () => {
    expect(channelOf({ chat: true, missed: false, picked: true })).toBe('whatsapp');
    expect(channelOf({ chat: false, missed: true, picked: true })).toBe('call');
    expect(channelOf({ chat: true, missed: true, picked: true })).toBe('both');
  });
});

describe('contactSplit: every part adds up to the people who contacted us', () => {
  const people = [
    person({}),
    person({ answered: true, isNew: false }),
    person({ chat: false, missed: true, firstReach: 'missed_call' }),
    person({ chat: true, missed: true, answered: true, record, told: 'social_media', firstReach: 'meta_ad' }),
    person({ chat: false, picked: true, answered: true, firstReach: 'picked_up_call', record, told: 'unknown', paid: true }),
    person({ chat: false, picked: true, answered: true, firstReach: 'customer_app', isNew: false }),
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
