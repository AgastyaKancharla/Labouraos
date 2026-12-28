import { describe, expect, it } from 'vitest';
import { bestMatchOrder, businessBadges, distanceLine, gapWarnings, payLine, personBadges, resultLine } from './fit';
import { foodCart, fits, NOW, person, royal } from './fixtures';
import type { CallInfo } from './types';

const call = (over: Partial<CallInfo>): CallInfo => ({ state: 'called', tries: 0, lastAt: null, by: null, calledToday: false, callBackAt: null, ...over });

describe('Matches desk words (owner, 28 Dec 2026)', () => {
  it('every business badge has its words, and the ones to talk about have a line to say', () => {
    const open = businessBadges(foodCart, true);
    expect(open.map((b) => b.text)).toEqual(['Not signed', '₹499 not paid', 'Owner not confirmed', '1 full match']);
    expect(open.filter((b) => b.hint).map((b) => b.key)).toEqual(['not_signed', 'unpaid499', 'not_confirmed']);
    expect(businessBadges(royal, true).map((b) => b.text)).toEqual(['Signed', '₹499 paid']);
    expect(businessBadges({ ...royal, planKey: 'full_at_selection' }, true)[1]).toMatchObject({ text: '15% at selection', hint: expect.stringContaining('pay nothing now') });
    expect(businessBadges({ ...foodCart, fit: 0 }, true).map((b) => b.text)).toContain('Nobody of ours');
  });

  it('every person badge has its words and hint', () => {
    const p = person({
      hits: { count: 1, of: 3, latest: { reason: 'interview_no_show', at: '2026-12-26T05:00:00Z', business: 'Royal classic', noticeStatus: null } },
      call: call({ state: 'call_back_due', callBackAt: '2026-12-28T05:30:00Z' }),
      fits: fits.map((f) => ({ ...f, related: true })),
      minSalaryPaise: 0,
    });
    const badges = personBadges(p, true, NOW);
    expect(badges.map((b) => b.key)).toEqual(['unpaid99', 'hit', 'call_back', 'related', 'no_salary']);
    expect(badges.every((b) => b.hint)).toBe(true);
    expect(badges[1]!.text).toContain('Hit 1 of 3 · No-show');
    expect(badges[2]!.text).toBe('Call back due 11:00 AM');
    expect(personBadges(person({ paid99: true }), true, NOW, 5)[0]!.text).toBe('Paid ₹99 · 5 days left');
    expect(personBadges(person(), true, NOW).map((b) => b.text)).toContain('Never called for a job');
    expect(personBadges(person({ call: call({ state: 'tried', tries: 2, calledToday: true, lastAt: '2026-12-28T06:12:00Z', by: 'Sathya C' }) }), true, NOW).map((b) => b.text)).toEqual([
      '₹99 not paid', 'Called 2× · no answer', 'Called today 11:42 AM by Sathya C',
    ]);
  });

  it('best match first: call-backs due, then best fit, then never called, then paid, then nearest', () => {
    const make = (name: string, over: Parameters<typeof person>[0]) => person({ id: name, name, call: call({}), best: 'full', bestKm: 5, ...over });
    const list = [
      make('weak', { best: 'weak' }),
      make('far', { bestKm: 9 }),
      make('near', { bestKm: 1 }),
      make('paid', { paid99: true, bestKm: 8 }),
      make('new', { call: call({ state: 'never_called' }), bestKm: 9 }),
      make('due', { call: call({ state: 'call_back_due' }), best: 'weak' }),
    ];
    expect([...list].sort(bestMatchOrder).map((p) => p.name)).toEqual(['due', 'new', 'paid', 'near', 'far', 'weak']);
  });

  it('a Manager reads words only', () => {
    const words = [...businessBadges(foodCart, false), ...personBadges(person(), false, NOW)].map((b) => `${b.text}${b.hint ?? ''}`);
    words.push(payLine(fits[0]!, false).text, payLine(fits[1]!, false).text);
    expect(words.join(' ')).not.toContain('₹');
  });

  it('distance and pay say what does not fit', () => {
    expect(distanceLine(fits[0]!, 3).text).toBe('3.7 km · 0.7 km more than the 3 km limit');
    expect(distanceLine(fits[1]!, 3).text).toBe('✗ 68 km · goes 3 km');
    expect(payLine(fits[0]!, true).text).toBe('pays up to ₹16,000 · asks ₹2,000 more');
  });

  it('one result line for all the answers of a call', () => {
    const at = '2026-12-28T06:12:00Z';
    const answer = (vacancyId: string, a: 'yes' | 'no', closedReason: string | null) => ({ matchInterestId: vacancyId, vacancyId, answer: a, at, by: 'Sathya C', ownerSaidYes: false, ownerAnswer: null, closedReason });
    expect(resultLine(person({ answers: [answer('v6', 'no', 'seeker:too_far'), answer('v26', 'yes', null)] }), [])).toBe(
      '✓ Said YES to The Food Cart · No to Royal classic (too far) · 28 Dec 11:42 AM · Sathya C',
    );
    expect(resultLine(person(), [])).toBeNull();
  });
});

describe('distance to a work place (owner, 28 Dec 2026)', () => {
  it('names the place, and judges against that place’s own limit, not the home km', () => {
    const base = { distanceKm: 3.2, withinTravel: true, kmOverLimit: 0, fromArea: 'Koramangala' };
    expect(distanceLine(base, 10)).toEqual({ text: '✓ about 3 km from Koramangala (work place)', tone: 'g' });
    expect(distanceLine({ ...base, distanceKm: 7, withinTravel: false, kmOverLimit: 2 }, 10).text).toBe('about 7 km from Koramangala (work place) · 2 km more than the 5 km limit');
  });
});

describe('gapWarnings', () => {
  it('says how far over and how much less, without rupees for a Manager', () => {
    const gap = { kmOverLimit: 0.7, limitKm: 3, payGapPaise: 200_000 };
    expect(gapWarnings(gap, true)).toEqual(['0.7 km more than the 3 km limit', 'pays ₹2,000 less than asked']);
    expect(gapWarnings(gap, false)).toEqual(['0.7 km more than the 3 km limit', 'pays less than asked']);
    expect(gapWarnings(null, true)).toEqual([]);
    const unknown = { kmOverLimit: 0, limitKm: null, payGapPaise: 0, distanceUnknown: 'place' as const, payNotSet: true };
    expect(gapWarnings(unknown, false)).toEqual(['distance not known — check the address on the call', 'pay not set']);
    expect(gapWarnings({ ...unknown, distanceUnknown: 'limit', payNotSet: false }, true)).toEqual(['how far they travel is not known — ask on the call']);
  });
});
