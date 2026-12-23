import { buildDayStrip, buildStrip, PersonFacts } from './missed-call-insight';
import { distinctPeople, istDayOf, lastTen, missedDayWindows, notCalledBackWhere } from './missed-call-days';

/** Owner, 22 Dec 2026: the "two clocks" fix and the Missed calls summary strip. Fixed clocks only. */
const at = (iso: string) => new Date(iso);
const blank = (): PersonFacts => ({ calls: [], staffMessages: [], inbound: [], lastStaffMessageAt: null, lastInboundAt: null, chatId: null, chatAssignedStaffId: null });

describe('IST day boundaries', () => {
  it('flips at 00:00 IST (18:30 UTC), not at UTC midnight', () => {
    expect(istDayOf(at('2026-12-21T18:29:59Z'))).toBe('2026-12-21');
    expect(istDayOf(at('2026-12-21T18:30:00Z'))).toBe('2026-12-22');
    expect(istDayOf(at('2026-12-21T23:59:59Z'))).toBe('2026-12-22');
  });

  it('today starts at the last IST midnight and yesterday a day before it, one second either side of midnight', () => {
    const before = missedDayWindows(at('2026-12-21T18:29:59Z'));
    expect(before.todayStart.toISOString()).toBe('2026-12-20T18:30:00.000Z');
    expect(before.tomorrowStart.toISOString()).toBe('2026-12-21T18:30:00.000Z');
    const after = missedDayWindows(at('2026-12-21T18:30:00Z'));
    expect(after.todayStart.toISOString()).toBe('2026-12-21T18:30:00.000Z');
    expect(after.yesterdayStart.toISOString()).toBe('2026-12-20T18:30:00.000Z');
  });

  it('the CEO tile: "all days" has no date, "today" starts at IST midnight (the same day the list opens on)', () => {
    const w = notCalledBackWhere(at('2026-12-22T02:00:00Z'));
    expect(w.allDays).toEqual({ status: { in: ['pending', 'assigned'] } });
    expect(w.today.createdAt.gte.toISOString()).toBe('2026-12-21T18:30:00.000Z');
    // 00:10 IST on the 22nd is already "today" (22 Dec), though it is still the 21st in UTC.
    expect(notCalledBackWhere(at('2026-12-21T18:40:00Z')).today.createdAt.gte.toISOString()).toBe('2026-12-21T18:30:00.000Z');
  });

  it('counts a person once however the number is spelled', () => {
    expect(lastTen('+91 98869 34821')).toBe('9886934821');
    expect(distinctPeople(['+919886934821', '9886934821', '09886934821', '+919000000001', null])).toBe(2);
  });
});

describe('office hours on the strip (Mon-Sat 9:00-19:00 IST, first ring of the day)', () => {
  const day = '2026-12-22'; // a Tuesday
  const ringAt = (iso: string) => [{ ten: '9000000001', at: at(iso) }];
  const run = (iso: string) => buildDayStrip(day, ringAt(iso), new Map(), at('2026-12-22T12:00:00Z'));
  it('08:59:59 IST is outside, 09:00:00 inside, 18:59:59 inside, 19:00:00 outside', () => {
    expect(run('2026-12-22T03:29:59Z')).toMatchObject({ inOfficeHours: 0, outsideOfficeHours: 1 });
    expect(run('2026-12-22T03:30:00Z')).toMatchObject({ inOfficeHours: 1, outsideOfficeHours: 0 });
    expect(run('2026-12-22T13:29:59Z')).toMatchObject({ inOfficeHours: 1, outsideOfficeHours: 0 });
    expect(run('2026-12-22T13:30:00Z')).toMatchObject({ inOfficeHours: 0, outsideOfficeHours: 1 });
  });
  it('Sunday is outside all day', () => {
    expect(buildDayStrip('2026-12-20', ringAt('2026-12-20T06:00:00Z'), new Map(), at('2026-12-20T12:00:00Z'))).toMatchObject({ inOfficeHours: 0, outsideOfficeHours: 1 });
  });
});

describe('buildStrip', () => {
  const NOW = at('2026-12-22T10:00:00Z');
  it('splits rings into Today and Yesterday by IST day (a ring at 23:59:59 IST is yesterday, 00:00:00 IST is today)', () => {
    const rings = [
      { ten: '9000000001', at: at('2026-12-21T18:29:59Z') },
      { ten: '9000000002', at: at('2026-12-21T18:30:00Z') },
      { ten: '9000000003', at: at('2026-12-20T18:29:59Z') }, // two days ago: in neither column
    ];
    const s = buildStrip(rings, new Map(), NOW);
    expect(s.today.day).toBe('2026-12-22');
    expect(s.yesterday.day).toBe('2026-12-21');
    expect(s.today.people).toBe(1);
    expect(s.yesterday.people).toBe(1);
  });

  it('a person who rang twice is one person; the earliest ring that day decides office hours and the wait', () => {
    const rings = [
      { ten: '9000000001', at: at('2026-12-22T05:00:00Z') },
      { ten: '9000000001', at: at('2026-12-22T03:00:00Z') },
    ];
    const s = buildStrip(rings, new Map(), NOW).today;
    expect(s.people).toBe(1);
    expect(s.outsideOfficeHours).toBe(1);
    expect(s.notTouchedYet).toBe(1);
    expect(s.oldestUntouchedHours).toBe(7);
  });

  it('only things after the first ring count, and a bot-free chat reply needs a staff message first', () => {
    const f = blank();
    f.calls = [{ at: at('2026-12-22T01:00:00Z'), outbound: true, answered: true }]; // before the ring: not a touch
    f.inbound = [at('2026-12-22T05:30:00Z')]; // they wrote, but we never wrote first: not reached by WhatsApp
    f.lastInboundAt = at('2026-12-22T05:30:00Z');
    const s = buildStrip([{ ten: '9000000001', at: at('2026-12-22T05:00:00Z') }], new Map([['9000000001', f]]), NOW).today;
    expect(s.reachedByCall).toBe(0);
    expect(s.reachedByWhatsApp).toBe(0);
    expect(s.notTouchedYet).toBe(1);
    expect(s.inChatWaitingForUs).toBe(1);
  });

  it('24 hours: a staff message 23 h 59 m ago is still "waiting", 24 h ago is not', () => {
    const mk = (msg: string) => {
      const f = blank();
      f.staffMessages = [at(msg)];
      f.lastStaffMessageAt = at(msg);
      return buildStrip([{ ten: '9000000001', at: at('2026-12-21T04:00:00Z') }], new Map([['9000000001', f]]), at('2026-12-22T10:00:00Z')).yesterday;
    };
    expect(mk('2026-12-21T10:01:00Z')).toMatchObject({ waitingForReply: 1, messagedNoReplyOver24h: 0, notTouchedYet: 0 });
    expect(mk('2026-12-21T10:00:00Z')).toMatchObject({ waitingForReply: 0, messagedNoReplyOver24h: 1, notTouchedYet: 0 });
  });

  it('an unanswered call from us is "tried", unless they were reached by an answered call', () => {
    const tried = blank();
    tried.calls = [{ at: at('2026-12-22T06:00:00Z'), outbound: true, answered: false }];
    const reached = blank();
    reached.calls = [
      { at: at('2026-12-22T06:00:00Z'), outbound: true, answered: false },
      { at: at('2026-12-22T07:00:00Z'), outbound: false, answered: true }, // an answered live call from them, later
    ];
    const s = buildStrip(
      [
        { ten: '9000000001', at: at('2026-12-22T05:00:00Z') },
        { ten: '9000000002', at: at('2026-12-22T05:00:00Z') },
      ],
      new Map([['9000000001', tried], ['9000000002', reached]]),
      NOW,
    ).today;
    expect(s).toMatchObject({ triedNoAnswer: 1, reachedByCall: 1, notTouchedYet: 0 });
  });
});

describe('stages: one per person, adding up to the people', () => {
  const NOW = at('2026-12-22T10:00:00Z');
  const ring0 = at('2026-12-22T05:00:00Z');
  const sum = (d: { stages: object }) => (Object.values(d.stages) as number[]).reduce((x, y) => x + y, 0);

  it('an empty day has all zeros', () => {
    const s = buildDayStrip('2026-12-22', [], new Map(), NOW);
    expect(s.people).toBe(0);
    expect(s.stages).toEqual({ reached: 0, waiting: 0, noReply24h: 0, triedNoAnswer: 0, notTouched: 0 });
  });

  it('first match wins: reached, then waiting, then no reply after 24 h, then tried, then not touched', () => {
    const facts = new Map<string, PersonFacts>();
    const set = (ten: string, f: Partial<PersonFacts>) => facts.set(ten, { ...blank(), ...f });
    set('9000000001', { calls: [{ at: at('2026-12-22T06:00:00Z'), outbound: true, answered: true }] }); // reached by call
    set('9000000002', { staffMessages: [at('2026-12-22T06:00:00Z')], inbound: [at('2026-12-22T07:00:00Z')] }); // reached by WhatsApp
    set('9000000003', { // called (answered) AND wrote, no reply: reached, once
      calls: [{ at: at('2026-12-22T06:00:00Z'), outbound: true, answered: true }],
      staffMessages: [at('2026-12-22T08:00:00Z')],
    });
    set('9000000004', { staffMessages: [at('2026-12-22T08:00:00Z')] }); // waiting
    set('9000000005', { // rang without answer AND wrote an hour ago: waiting beats tried
      calls: [{ at: at('2026-12-22T06:00:00Z'), outbound: true, answered: false }],
      staffMessages: [at('2026-12-22T09:00:00Z')],
    });
    set('9000000007', { calls: [{ at: at('2026-12-22T06:00:00Z'), outbound: true, answered: false }] }); // tried
    // 9000000008 has no facts at all: not touched
    const rings = ['1', '2', '3', '4', '5', '7', '8'].map((n) => ({ ten: `900000000${n}`, at: ring0 }));
    const s = buildDayStrip('2026-12-22', rings, facts, NOW);
    expect(s.people).toBe(7);
    expect(s.stages).toEqual({ reached: 3, waiting: 2, noReply24h: 0, triedNoAnswer: 1, notTouched: 1 });
    expect(sum(s)).toBe(s.people);
    // The older fields keep their meaning and overlap: 9000000003 is reached by call and also waiting.
    expect(s).toMatchObject({ reachedByCall: 2, reachedByWhatsApp: 1, waitingForReply: 3, triedNoAnswer: 2, notTouchedYet: 1 });
    expect(s.stages.notTouched).toBe(s.notTouchedYet);
  });

  it('a staff message 24 h ago or more with no reply is "no reply after 24 hours"', () => {
    const f = blank();
    f.staffMessages = [at('2026-12-21T09:00:00Z')];
    const s = buildDayStrip('2026-12-21', [{ ten: '9000000001', at: at('2026-12-21T04:00:00Z') }], new Map([['9000000001', f]]), NOW);
    expect(s.stages).toEqual({ reached: 0, waiting: 0, noReply24h: 1, triedNoAnswer: 0, notTouched: 0 });
  });

  it('adds up for any mix of facts (every combination of call, message and reply)', () => {
    const calls = [[], [{ at: at('2026-12-22T06:00:00Z'), outbound: true, answered: false }], [{ at: at('2026-12-22T06:00:00Z'), outbound: true, answered: true }], [{ at: at('2026-12-22T06:00:00Z'), outbound: false, answered: true }]];
    const staff = [[], [at('2026-12-22T09:00:00Z')], [at('2026-12-20T09:00:00Z')]];
    const inbound = [[], [at('2026-12-22T09:30:00Z')], [at('2026-12-20T09:30:00Z')]];
    const facts = new Map<string, PersonFacts>();
    const rings: Array<{ ten: string; at: Date }> = [];
    let i = 0;
    for (const c of calls) for (const st of staff) for (const inb of inbound) {
      const ten = `90000${String((i += 1)).padStart(5, '0')}`;
      facts.set(ten, { ...blank(), calls: c, staffMessages: st, inbound: inb });
      rings.push({ ten, at: ring0 });
    }
    const s = buildDayStrip('2026-12-22', rings, facts, NOW);
    expect(s.people).toBe(36);
    expect(sum(s)).toBe(36);
    expect(s.stages.notTouched).toBe(s.notTouchedYet);
  });
});
