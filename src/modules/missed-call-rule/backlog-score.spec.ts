import { arrivalPriority, backlogScore, bucketOf, effectivePriority, officeMinutesBetween, triesExhausted, PriorityFacts, ScoreFacts } from './backlog-score';

/** IST wall clock to an instant. */
const ist = (s: string) => new Date(`${s.replace(' ', 'T')}:00+05:30`);
const NOW = ist('2026-12-22 12:00'); // Tuesday

const base: ScoreFacts = { rings: [], wroteOnWhatsApp: false, registeredWithConsent: false, furtherAlong: false, paidBusinessOrPartner: false };
const score = (f: Partial<ScoreFacts>, now = NOW) => backlogScore({ ...base, ...f }, now);

describe('backlogScore', () => {
  it('is 0 with nothing', () => expect(score({})).toBe(0));
  it('one ring in office hours today = 1 (office) + 2 (last ring within 24h)', () => expect(score({ rings: [ist('2026-12-22 10:00')] })).toBe(3));
  it('one ring at night today = 2 only (no office hours point)', () => expect(score({ rings: [ist('2026-12-22 05:00')] })).toBe(2));
  it('two rings the same day = +1; three = +3', () => {
    expect(score({ rings: [ist('2026-12-22 05:00'), ist('2026-12-22 06:00')] })).toBe(1 + 2);
    expect(score({ rings: [ist('2026-12-22 05:00'), ist('2026-12-22 06:00'), ist('2026-12-22 07:00')] })).toBe(3 + 2);
  });
  it('rings on 2 different IST days = +2', () => {
    expect(score({ rings: [ist('2026-12-21 05:00'), ist('2026-12-22 05:00')] })).toBe(1 + 2 + 2);
  });
  it('a ring just before and after midnight IST are two days', () => {
    expect(score({ rings: [ist('2026-12-21 23:59'), ist('2026-12-22 00:01')] })).toBe(1 + 2 + 2);
  });
  it('last ring exactly 24 h ago counts +2, just over counts +1; exactly 3 days +1; over 3 days 0', () => {
    expect(score({ rings: [ist('2026-12-21 12:00')] })).toBe(1 + 2);
    expect(score({ rings: [ist('2026-12-21 11:59')] })).toBe(1 + 1);
    expect(score({ rings: [ist('2026-12-19 12:00')] })).toBe(1 + 1); // Saturday in hours: +1 office, +1 within 3 days
    expect(score({ rings: [ist('2026-12-19 11:59')] })).toBe(1);
  });
  it('a ring on Sunday is outside office hours', () => expect(score({ rings: [ist('2026-12-20 11:00')] }, ist('2026-12-20 12:00'))).toBe(2));
  it('ring exactly at 19:00 is outside office hours, at 9:00 inside', () => {
    expect(score({ rings: [ist('2026-12-22 19:00')] }, ist('2026-12-22 19:30'))).toBe(2);
    expect(score({ rings: [ist('2026-12-22 09:00')] }, ist('2026-12-22 09:30'))).toBe(3);
  });
  it('WhatsApp +2', () => expect(score({ wroteOnWhatsApp: true })).toBe(2));
  it('registered with consent +2, further along +3 in all', () => {
    expect(score({ registeredWithConsent: true })).toBe(2);
    expect(score({ registeredWithConsent: true, furtherAlong: true })).toBe(3);
    expect(score({ furtherAlong: true })).toBe(0);
  });
  it('paid, business or partner +5', () => expect(score({ paidBusinessOrPartner: true })).toBe(5));
  it('adds up', () => {
    expect(score({ rings: [ist('2026-12-21 10:00'), ist('2026-12-22 10:00'), ist('2026-12-22 11:00')], wroteOnWhatsApp: true, registeredWithConsent: true, paidBusinessOrPartner: true })).toBe(3 + 2 + 1 + 2 + 2 + 2 + 5);
  });
});

describe('bucketOf', () => {
  it.each([[0, 'low'], [2, 'low'], [3, 'normal'], [5, 'normal'], [6, 'top'], [20, 'top']])('score %d is %s', (s, b) => expect(bucketOf(s)).toBe(b));
});

describe('triesExhausted', () => {
  it('low: 1 try', () => {
    expect(triesExhausted('low', [])).toBe(false);
    expect(triesExhausted('low', [ist('2026-12-22 10:00')])).toBe(true);
  });
  it('normal: 2 tries in different half-days', () => {
    expect(triesExhausted('normal', [ist('2026-12-22 09:30'), ist('2026-12-22 12:59')])).toBe(false);
    expect(triesExhausted('normal', [ist('2026-12-22 12:59'), ist('2026-12-22 13:00')])).toBe(true);
    expect(triesExhausted('normal', [ist('2026-12-22 14:00'), ist('2026-12-23 10:00')])).toBe(true);
    expect(triesExhausted('normal', [ist('2026-12-22 10:00')])).toBe(false);
  });
  it('top: 3 tries over 2 different days', () => {
    expect(triesExhausted('top', [ist('2026-12-22 09:30'), ist('2026-12-22 12:00'), ist('2026-12-22 16:00')])).toBe(false);
    expect(triesExhausted('top', [ist('2026-12-22 09:30'), ist('2026-12-22 12:00'), ist('2026-12-23 10:00')])).toBe(true);
    expect(triesExhausted('top', [ist('2026-12-22 09:30'), ist('2026-12-23 10:00')])).toBe(false);
  });
});

const pf = (o: Partial<PriorityFacts> = {}): PriorityFacts => ({ paid: false, registered: false, furtherAlong: false, isBusiness: false, isReferralPartner: false, maxRingsInOneDay: 1, totalRings: 1, askedForCall: false, matchesOpenVacancy: false, ...o });

describe('arrivalPriority', () => {
  it('P3 for a plain ring', () => expect(arrivalPriority(pf())).toBe(3));
  it('P1 for paid, business, partner, 3 rings in a day, asked for a call', () => {
    for (const o of [{ paid: true }, { isBusiness: true }, { isReferralPartner: true }, { maxRingsInOneDay: 3 }, { askedForCall: true }, { registered: true, furtherAlong: true }]) expect(arrivalPriority(pf(o))).toBe(1);
  });
  it('P2 for registered, vacancy match, two rings', () => {
    for (const o of [{ registered: true }, { matchesOpenVacancy: true }, { totalRings: 2, maxRingsInOneDay: 2 }]) expect(arrivalPriority(pf(o))).toBe(2);
  });
  it('2 rings on one day is not P1', () => expect(arrivalPriority(pf({ maxRingsInOneDay: 2, totalRings: 2 }))).toBe(2));
});

describe('office minutes and aging', () => {
  it('counts only Mon-Sat 9-19', () => {
    expect(officeMinutesBetween(ist('2026-12-22 08:00'), ist('2026-12-22 10:00'))).toBe(60);
    expect(officeMinutesBetween(ist('2026-12-22 18:00'), ist('2026-12-23 10:00'))).toBe(60 + 60);
    expect(officeMinutesBetween(ist('2026-12-26 18:00'), ist('2026-12-28 10:00'))).toBe(60 + 60); // Sat evening, Sunday closed, Mon morning
  });
  it('4 office hours lifts P3 to P2 and P2 to P1; P1 stays', () => {
    const t0 = ist('2026-12-22 10:00');
    expect(effectivePriority(3, t0, ist('2026-12-22 13:59'))).toBe(3);
    expect(effectivePriority(3, t0, ist('2026-12-22 14:00'))).toBe(2);
    expect(effectivePriority(2, t0, ist('2026-12-22 14:00'))).toBe(1);
    expect(effectivePriority(1, t0, ist('2026-12-22 18:00'))).toBe(1);
  });
  it('night hours do not count towards the 4 hours', () => {
    expect(effectivePriority(3, ist('2026-12-22 17:00'), ist('2026-12-23 10:00'))).toBe(3); // 2 + 1 = 3 office hours
    expect(effectivePriority(3, ist('2026-12-22 17:00'), ist('2026-12-23 11:00'))).toBe(2);
  });
  it('no aging once somebody touched them', () => expect(effectivePriority(3, null, ist('2026-12-30 10:00'))).toBe(3));
});
