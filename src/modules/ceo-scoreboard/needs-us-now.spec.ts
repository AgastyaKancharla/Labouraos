import { filterNeeds, needsUsNow, needWaitingFor, toNeedRow, type NeedPerson } from './needs-us-now';

const at = (hhmm: string, day = '2031-04-15') => new Date(`${day}T${hhmm}:00+05:30`);
let n = 0;
const need = (over: Partial<NeedPerson>): NeedPerson => {
  n += 1;
  return { id: `80000000${String(n).padStart(2, '0')}`, phone: `+9180000000${String(n).padStart(2, '0')}`, name: null, since: at('10:00'), chat: true, missed: false, kind: null, record: null, ...over };
};

describe('Needs us now: people waiting on us, all days, a person in both counted once', () => {
  const people = [
    need({ chat: true, missed: false, since: at('09:00', '2031-04-10') }), // chat only
    need({ chat: true, missed: false }), // chat only
    need({ chat: false, missed: true, since: at('08:00', '2031-04-12') }), // missed call only
    need({ chat: false, missed: true }), // missed call only
    need({ chat: false, missed: true }), // missed call only
    need({ chat: true, missed: true, since: at('07:00', '2031-04-11') }), // both
  ];
  const strip = needsUsNow(people);

  it('chats + missed calls - in both = people waiting, each person once', () => {
    expect(strip).toMatchObject({ total: 6, chats: 3, missedCalls: 4, both: 1 });
    expect(strip.chats + strip.missedCalls - strip.both).toBe(strip.total);
    expect(filterNeeds(people)).toHaveLength(strip.total);
  });
  it('every number equals the length of the list it opens', () => {
    expect(filterNeeds(people, 'all')).toHaveLength(strip.total);
    expect(filterNeeds(people, 'chat')).toHaveLength(strip.chats);
    expect(filterNeeds(people, 'missed')).toHaveLength(strip.missedCalls);
    expect(filterNeeds(people, 'both')).toHaveLength(strip.both);
  });
  it('the list is the oldest wait first, and the strip names how long the oldest has waited', () => {
    const rows = filterNeeds(people);
    expect(rows[0].since).toEqual(at('09:00', '2031-04-10'));
    expect(strip.oldestSince).toBe(at('09:00', '2031-04-10').toISOString());
    for (let i = 1; i < rows.length; i += 1) expect(rows[i].since.getTime()).toBeGreaterThanOrEqual(rows[i - 1].since.getTime());
  });
  it('says what each person waits for, with no rupees in a row', () => {
    expect(needWaitingFor({ chat: true, missed: false })).toBe('reply');
    expect(needWaitingFor({ chat: false, missed: true })).toBe('call_back');
    expect(needWaitingFor({ chat: true, missed: true })).toBe('both');
    expect(JSON.stringify(toNeedRow(people[5]))).not.toMatch(/paise|amount|rupee/i);
    expect(toNeedRow(people[5]).waitingFor).toBe('both');
  });
  it('is zero for nobody', () => {
    expect(needsUsNow([])).toEqual({ total: 0, chats: 0, missedCalls: 0, both: 0, oldestSince: null });
  });
});
