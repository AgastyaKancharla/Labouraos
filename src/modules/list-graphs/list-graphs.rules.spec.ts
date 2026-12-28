import {
  BusinessGraphs,
  JobSeekerGraphs,
  SeekerRow,
  buildBusinessGraphs,
  buildJobSeekerGraphs,
  businessPaymentKind,
  cacheSeconds,
  displaySpelling,
  firstSignatures,
  graphRange,
  leaveOutPhones,
  parseDays,
  seekerPaymentKind,
  seekerTradeBars,
} from './list-graphs.rules';

const TRADES = [
  { name: 'Cook', alsoCalled: ['chef helper'], category: 'Food' },
  { name: 'Driver', alsoCalled: [], category: 'Transport' },
  { name: 'Electrician', alsoCalled: [], category: 'Trades' },
];
const NOW = new Date('2026-12-23T10:00:00.000Z');
const day = (iso: string) => new Date(iso);

function seeker(id: string, status: string, trades: string[], createdAt = NOW): SeekerRow {
  return { id, status, createdAt, trades };
}

/** Every key anywhere in the answer. */
function keysOf(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      keysOf(v, out);
    }
  }
  return out;
}

describe('list graphs: days', () => {
  it('makes 14 and 30 days, oldest first, today (IST) last', () => {
    const r14 = graphRange(NOW, 14);
    expect(r14.dayList).toHaveLength(14);
    expect(r14.dayList[13]).toBe('2026-12-23');
    expect(r14.dayList[0]).toBe('2026-12-10');
    expect(r14.fromDay).toBe('2026-12-10');
    const r30 = graphRange(NOW, 30);
    expect(r30.dayList).toHaveLength(30);
    expect(r30.dayList[0]).toBe('2026-11-24');
    expect([...r30.dayList].sort()).toEqual(r30.dayList);
    expect(r14.from.toISOString()).toBe('2026-12-09T18:30:00.000Z');
  });

  it('puts the IST midnight on the right side', () => {
    expect(graphRange(day('2026-12-22T18:29:59.999Z'), 14).toDay).toBe('2026-12-22');
    expect(graphRange(day('2026-12-22T18:30:00.000Z'), 14).toDay).toBe('2026-12-23');
  });

  it('sends days with nothing as zero', () => {
    const a = buildJobSeekerGraphs({ now: NOW, days: 14, money: true, tradeRows: TRADES, seekers: [], payments: [], firstPaymentPrices: [9900], joinedSeekerIds: [] });
    expect(a.daily).toHaveLength(14);
    expect(a.daily.every((d) => d.registered === 0 && d.paidPeople === 0 && d.paymentsCount === 0 && d.receivedPaise === 0)).toBe(true);
    const b = buildBusinessGraphs({ now: NOW, days: 30, money: true, tradeRows: TRADES, addedAt: [], firstSignedAt: [], vacancies: [], payments: [] });
    expect(b.daily).toHaveLength(30);
    expect(b.daily.every((d) => d.added === 0 && d.signed === 0 && d.openings === 0)).toBe(true);
  });

  it('days is 14 or 30, nothing else', () => {
    expect(parseDays(undefined)).toBe(14);
    expect(parseDays('14')).toBe(14);
    expect(parseDays('30')).toBe(30);
    expect(() => parseDays('7')).toThrow('days is 14 or 30');
    expect(() => parseDays(['14', '30'])).toThrow();
  });

  it('reads the leave-out numbers and the cache time from the environment', () => {
    expect(leaveOutPhones({})).toEqual([]);
    const values = leaveOutPhones({ GRAPHS_LEAVE_OUT_PHONES: '9876543210, 9123456789' });
    expect(values).toEqual(expect.arrayContaining(['+919876543210', '9876543210', '+919123456789']));
    expect(cacheSeconds({})).toBe(60);
    expect(cacheSeconds({ LIST_GRAPHS_CACHE_SECONDS: '0' })).toBe(0);
    expect(cacheSeconds({ LIST_GRAPHS_CACHE_SECONDS: 'x' })).toBe(60);
  });
});

describe('list graphs: job seekers by trade', () => {
  it('two spellings of one listed trade are one bar', () => {
    const r = seekerTradeBars([seeker('1', 'active', ['Cook']), seeker('2', 'active', ['cook ']), seeker('3', 'lead', ['chef helper'])], TRADES);
    expect(r.byTrade).toHaveLength(1);
    expect(r.byTrade[0]).toMatchObject({ trade: 'Cook', listed: true, people: 3, paid: 2, notPaid: 1 });
  });

  it('a person with two trades is in both bars and once in the total', () => {
    const r = seekerTradeBars([seeker('1', 'active', ['Cook', 'Driver']), seeker('2', 'placed', ['Driver'])], TRADES);
    expect(r.totals.people).toBe(2);
    expect(r.byTrade.map((b) => [b.trade, b.people])).toEqual([['Driver', 2], ['Cook', 1]]);
    expect(r.byTrade.reduce((s, b) => s + b.people, 0)).toBe(3);
  });

  it('two trades that mean the same listed trade count once in that bar', () => {
    const r = seekerTradeBars([seeker('1', 'active', ['Cook', 'chef helper'])], TRADES);
    expect(r.byTrade).toEqual([expect.objectContaining({ trade: 'Cook', people: 1 })]);
    expect(r.totals.people).toBe(1);
  });

  it('no trade goes to noTrade and its own bar', () => {
    const r = seekerTradeBars([seeker('1', 'lead', []), seeker('2', 'active', [' ']), seeker('3', 'active', ['Cook'])], TRADES);
    expect(r.totals.noTrade).toBe(2);
    expect(r.noTradeBar).toMatchObject({ people: 2, notPaid: 1, paid: 1 });
    expect(r.byTrade).toHaveLength(1);
  });

  it('a 9th trade goes to otherTrades; ties sort by name', () => {
    const names = ['T-i', 'T-h', 'T-g', 'T-f', 'T-e', 'T-d', 'T-c', 'T-b', 'T-a'];
    const r = seekerTradeBars(names.map((n, i) => seeker(String(i), 'active', [n])), []);
    expect(r.byTrade).toHaveLength(8);
    expect(r.byTrade.map((b) => b.trade)).toEqual(['T-a', 'T-b', 'T-c', 'T-d', 'T-e', 'T-f', 'T-g', 'T-h']);
    expect(r.otherTrades).toMatchObject({ trades: 1, people: 1, paid: 1 });
    expect(r.byTrade.every((b) => !b.listed)).toBe(true);
  });

  it('allTrades has every trade by name, biggest first, with no "Other" lump; the old fields stay', () => {
    const names = Array.from({ length: 12 }, (_, i) => `Typed trade ${String.fromCharCode(97 + i)}`);
    const seekers = names.map((n, i) => seeker(String(i), i % 2 ? 'lead' : 'active', [n]));
    seekers.push(seeker('x1', 'active', ['Typed trade c']), seeker('x2', 'active', ['Typed trade c']));
    const r = seekerTradeBars(seekers, TRADES);
    expect(r.allTrades).toHaveLength(12);
    expect(r.allTrades[0]).toMatchObject({ trade: 'Typed trade c', people: 3 });
    expect(r.allTrades.map((b) => b.people)).toEqual([...r.allTrades.map((b) => b.people)].sort((a, b) => b - a));
    expect(r.allTrades.reduce((s, b) => s + b.people, 0)).toBe(14);
    expect(r.allTrades.map((b) => b.trade)).not.toContain('Other trades');
    // older screens still get the top 8 and the lump
    expect(r.byTrade).toHaveLength(8);
    expect(r.otherTrades).toMatchObject({ trades: 4 });
    expect(r.byTrade).toEqual(r.allTrades.slice(0, 8));
  });

  it('a typed trade written with different capitals or spaces is one row, shown as typed most often', () => {
    const r = seekerTradeBars(
      [seeker('1', 'active', ['plumber']), seeker('2', 'active', ['Plumber ']), seeker('3', 'lead', ['Plumber']), seeker('4', 'lead', ['PLUMBER']), seeker('5', 'active', ['Tile   fitter'])],
      TRADES,
    );
    expect(r.allTrades.map((b) => [b.trade, b.people, b.listed])).toEqual([
      ['Plumber', 4, false],
      ['Tile fitter', 1, false],
    ]);
  });

  it('displaySpelling picks the most typed spelling, then a capital letter, then A to Z', () => {
    expect(displaySpelling(new Map([['plumber', 1], ['Plumber', 2]]))).toBe('Plumber');
    expect(displaySpelling(new Map([['plumber', 2], ['Plumber', 1]]))).toBe('plumber');
    expect(displaySpelling(new Map([['plumber', 1], ['Plumber', 1]]))).toBe('Plumber');
    expect(displaySpelling(new Map([['B shop', 1], ['A shop', 1]]))).toBe('A shop');
    expect(displaySpelling(new Map())).toBe('');
  });

  it('a trade not on the list is not listed; a listed one is', () => {
    const r = seekerTradeBars([seeker('1', 'active', ['Cook']), seeker('2', 'active', ['Zumba coach'])], TRADES);
    expect(r.byTrade.find((b) => b.trade === 'Cook')?.listed).toBe(true);
    expect(r.byTrade.find((b) => b.trade === 'Zumba coach')?.listed).toBe(false);
  });

  it('people equals notPaid + paid + placed + ended, in the total and in every bar', () => {
    const statuses = ['lead', 'consented', 'pending_activation', 'paid_waiting_id', 'active', 'paused', 'placed', 'deactivated', 'closed', 'refunded'];
    const seekers = statuses.map((s, i) => seeker(String(i), s, i % 3 === 0 ? [] : ['Cook']));
    const r = seekerTradeBars(seekers, TRADES);
    const sum = (x: { notPaid: number; paid: number; placed: number; ended: number }) => x.notPaid + x.paid + x.placed + x.ended;
    expect(r.totals.people).toBe(10);
    expect(sum(r.totals)).toBe(r.totals.people);
    for (const bar of r.byTrade) expect(sum(bar)).toBe(bar.people);
    expect(r.totals).toMatchObject({ notPaid: 3, paid: 3, placed: 1, ended: 3 });
  });
});

describe('list graphs: payments', () => {
  it('names the kind of every job seeker payment', () => {
    expect(seekerPaymentKind({ type: 'activation', amount: 9900 }, [9900])).toBe('first_part');
    expect(seekerPaymentKind({ type: 'activation', amount: 49900, expectedAmountPaise: 9900 }, [9900])).toBe('first_part');
    expect(seekerPaymentKind({ type: 'activation', amount: 49900 }, [9900])).toBe('full');
    expect(seekerPaymentKind({ type: 'activation_balance', amount: 40000 }, [9900])).toBe('balance');
    expect(seekerPaymentKind({ type: 'reactivation', amount: 49900 }, [9900])).toBe('again');
    expect(seekerPaymentKind({ type: 'activation', amount: 0 }, [9900])).toBeNull();
    expect(seekerPaymentKind({ type: 'refund', amount: 49900 }, [9900])).toBeNull();
  });

  it('names the kind of every business payment; a Rs 0 row is not counted', () => {
    expect(businessPaymentKind({ type: 'first_hire_fee', amount: 49900 })).toBe('first_hire');
    expect(businessPaymentKind({ type: 'placement_fee', amount: 300000 })).toBe('placement');
    expect(businessPaymentKind({ type: 'guarantee_upgrade', amount: 1 })).toBe('guarantee');
    expect(businessPaymentKind({ type: 'replacement_upgrade', amount: 1 })).toBe('other');
    expect(businessPaymentKind({ type: 'bypass_charge', amount: 1 })).toBe('other');
    expect(businessPaymentKind({ type: 'placement_fee', amount: 0 })).toBeNull();
  });

  it('counts a person paid once a day, and the balance never counts him twice', () => {
    const at = day('2026-12-23T06:00:00.000Z');
    const a = buildJobSeekerGraphs({
      now: NOW,
      days: 14,
      money: true,
      tradeRows: TRADES,
      seekers: [],
      firstPaymentPrices: [9900],
      joinedSeekerIds: ['x', 'x', 'y'],
      payments: [
        { type: 'activation', amount: 9900, expectedAmountPaise: 9900, at, jobSeekerId: 'a' },
        { type: 'reactivation', amount: 49900, expectedAmountPaise: null, at, jobSeekerId: 'a' },
        { type: 'activation_balance', amount: 40000, expectedAmountPaise: null, at, jobSeekerId: 'b' },
        { type: 'activation', amount: 0, expectedAmountPaise: null, at, jobSeekerId: 'c' },
        { type: 'activation', amount: 49900, expectedAmountPaise: null, at: day('2026-11-01T00:00:00.000Z'), jobSeekerId: 'd' },
      ],
    });
    const today = a.daily[13];
    expect(today).toMatchObject({ paidPeople: 1, paymentsCount: 3, receivedPaise: 99800 });
    expect(a.inRange).toMatchObject({ paidPeople: 1, paymentsCount: 3, receivedPaise: 99800, joined: 2 });
    expect(a.paymentKinds.map((k) => k.kind)).toEqual(['first_part', 'full', 'balance', 'again']);
    expect(a.paymentKinds.map((k) => k.paymentsCount)).toEqual([1, 0, 1, 1]);
  });

  it('puts a payment on the IST day it was received', () => {
    const a = buildJobSeekerGraphs({
      now: NOW, days: 14, money: false, tradeRows: [], seekers: [], joinedSeekerIds: [], firstPaymentPrices: [9900],
      payments: [{ type: 'activation', amount: 9900, expectedAmountPaise: null, at: day('2026-12-22T18:30:00.000Z'), jobSeekerId: 'a' }],
    });
    expect(a.daily.find((d) => d.day === '2026-12-23')?.paymentsCount).toBe(1);
    expect(a.daily.find((d) => d.day === '2026-12-22')?.paymentsCount).toBe(0);
  });
});

describe('list graphs: businesses', () => {
  it('a business is signed once, on its first agreement', () => {
    const firsts = firstSignatures([
      { businessId: 'a', signedAt: day('2026-12-22T05:00:00.000Z') },
      { businessId: 'a', signedAt: day('2026-12-10T05:00:00.000Z') },
      { businessId: 'b', signedAt: day('2026-12-23T05:00:00.000Z') },
    ]);
    expect(firsts).toHaveLength(2);
    const g = buildBusinessGraphs({ now: NOW, days: 14, money: false, tradeRows: TRADES, addedAt: [], firstSignedAt: firsts, vacancies: [], payments: [] });
    expect(g.inRange.signed).toBe(2);
    expect(g.daily.find((d) => d.day === '2026-12-10')?.signed).toBe(1);
  });

  it('left out of vacancies added: replacements and cancelled; waiting vacancies are in "waiting"', () => {
    const v = (status: string, headcount: number, trade: string, replacementForPlacementId: string | null = null) => ({
      createdAt: day('2026-12-23T05:00:00.000Z'), status, headcount, tradeSkill: trade, replacementForPlacementId,
    });
    const g = buildBusinessGraphs({
      now: NOW, days: 14, money: false, tradeRows: TRADES, addedAt: [], firstSignedAt: [], payments: [],
      vacancies: [v('open', 3, 'Cook'), v('draft', 2, 'chef helper'), v('cancelled', 9, 'Cook'), v('open', 4, 'Cook', 'p1'), v('filled', 5, 'Driver')],
    });
    expect(g.inRange).toMatchObject({ vacancies: 3, openings: 5 + 5 });
    expect(g.vacanciesByTrade).toEqual([{ trade: 'Cook', vacancies: 3, openings: 9, openOpenings: 7, waitingOpenings: 2 }]);
  });

  it('lists every trade that has a live vacancy by name, with no "Other" lump, merging only spelling twins', () => {
    const v = (trade: string, headcount: number) => ({ createdAt: day('2026-12-23T05:00:00.000Z'), status: 'open', headcount, tradeSkill: trade, replacementForPlacementId: null });
    const typed = Array.from({ length: 10 }, (_, i) => v(`Odd job ${String.fromCharCode(97 + i)}`, 1));
    const g = buildBusinessGraphs({
      now: NOW, days: 14, money: false, tradeRows: TRADES, addedAt: [], firstSignedAt: [], payments: [],
      vacancies: [v('Cook', 5), v('cook ', 2), v('tile fitter', 3), v('Tile Fitter', 1), v('Tile Fitter', 1), ...typed],
    });
    expect(g.allVacanciesByTrade).toHaveLength(12);
    expect(g.allVacanciesByTrade[0]).toMatchObject({ trade: 'Cook', vacancies: 2, openings: 7 });
    expect(g.allVacanciesByTrade[1]).toMatchObject({ trade: 'Tile Fitter', vacancies: 3, openings: 5 });
    expect(g.allVacanciesByTrade.map((b) => b.trade)).not.toContain('Other trades');
    expect(g.vacanciesByTrade).toHaveLength(8);
    expect(g.otherTrades).toMatchObject({ trades: 4 });
  });

  it('counts businesses that paid once and ignores a Rs 0 row', () => {
    const at = day('2026-12-23T05:00:00.000Z');
    const g = buildBusinessGraphs({
      now: NOW, days: 14, money: true, tradeRows: [], addedAt: [], firstSignedAt: [], vacancies: [],
      payments: [
        { type: 'first_hire_fee', amount: 49900, at, businessId: 'a' },
        { type: 'placement_fee', amount: 100000, at, businessId: 'a' },
        { type: 'placement_fee', amount: 0, at, businessId: 'b' },
      ],
    });
    expect(g.inRange).toMatchObject({ paymentsCount: 2, businessesPaid: 1, receivedPaise: 149900 });
    expect(g.paymentKinds.map((k) => k.kind)).toEqual(['first_hire', 'placement', 'guarantee', 'other']);
  });
});

describe('list graphs: no money for anyone but the CEO', () => {
  const at = day('2026-12-23T05:00:00.000Z');
  const seekerAnswer: JobSeekerGraphs = buildJobSeekerGraphs({
    now: NOW, days: 14, money: false, tradeRows: TRADES, seekers: [seeker('1', 'active', ['Cook'])], joinedSeekerIds: [], firstPaymentPrices: [9900],
    payments: [{ type: 'activation', amount: 9900, expectedAmountPaise: 9900, at, jobSeekerId: '1' }],
  });
  const businessAnswer: BusinessGraphs = buildBusinessGraphs({
    now: NOW, days: 14, money: false, tradeRows: TRADES, addedAt: [at], firstSignedAt: [at],
    vacancies: [{ createdAt: at, status: 'open', headcount: 2, tradeSkill: 'Cook', replacementForPlacementId: null }],
    payments: [{ type: 'first_hire_fee', amount: 49900, at, businessId: 'a' }],
  });

  it('with money false no key ends in Paise and showsMoney is false', () => {
    for (const answer of [seekerAnswer, businessAnswer]) {
      expect(answer.showsMoney).toBe(false);
      expect(keysOf(answer).filter((k) => k.toLowerCase().endsWith('paise'))).toEqual([]);
      expect(JSON.stringify(answer)).not.toContain('₹');
    }
  });

  it('with money true the keys are there', () => {
    const a = buildJobSeekerGraphs({
      now: NOW, days: 14, money: true, tradeRows: [], seekers: [], joinedSeekerIds: [], firstPaymentPrices: [9900],
      payments: [{ type: 'activation', amount: 9900, expectedAmountPaise: 9900, at, jobSeekerId: '1' }],
    });
    expect(a.showsMoney).toBe(true);
    expect(a.inRange.receivedPaise).toBe(9900);
    expect(a.paymentKinds[0].receivedPaise).toBe(9900);
  });

  it('no count field is named like a money key', () => {
    const bad = /(paise|rupees|inr|amount|salary|fee|fees|revenue)$/i;
    expect(keysOf(seekerAnswer).filter((k) => bad.test(k) && !/paise$/i.test(k))).toEqual([]);
    expect(keysOf(businessAnswer).filter((k) => bad.test(k) && !/paise$/i.test(k))).toEqual([]);
  });
});
