import { ageGroup, leadBreakdown, type LeadRow } from './ceo-scoreboard.leads';

const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`);
const NOW = at('2031-04-16', '12:00');

describe('lead age groups (IST days back from today)', () => {
  it('today, yesterday, 2 to 7 days ago, older: the edges', () => {
    expect(ageGroup(at('2031-04-16', '00:00'), NOW)).toBe('today');
    expect(ageGroup(at('2031-04-15', '23:59'), NOW)).toBe('yesterday');
    expect(ageGroup(at('2031-04-15', '00:00'), NOW)).toBe('yesterday');
    expect(ageGroup(at('2031-04-14', '23:59'), NOW)).toBe('days_2_7');
    expect(ageGroup(at('2031-04-09', '00:00'), NOW)).toBe('days_2_7'); // 7 days ago
    expect(ageGroup(at('2031-04-08', '23:59'), NOW)).toBe('older'); // 8 days ago
  });

  it('counts IST days, not 24-hour blocks: 23:30 IST last night is yesterday even a few hours ago', () => {
    expect(ageGroup(at('2031-04-15', '23:30'), at('2031-04-16', '01:00'))).toBe('yesterday');
  });
});

describe('leadBreakdown', () => {
  const row = (over: Partial<LeadRow>): LeadRow => ({ firstAt: at('2031-04-16', '09:00'), source: 'chat', touched: false, kind: null, trade: null, ...over });

  it('is all zeros, with the four groups, for nobody', () => {
    const d = leadBreakdown([], NOW);
    expect(d).toMatchObject({ total: 0, touched: 0, notTouched: 0, needsUsNow: { count: 0, oldestWaitingSince: null }, byType: { jobSeeker: 0, business: 0, notKnown: 0 }, byTrade: { trades: [], notKnown: 0 } });
    expect(d.byAge.map((a) => a.group)).toEqual(['today', 'yesterday', 'days_2_7', 'older']);
    expect(d.bySource.map((s) => s.source)).toEqual(['chat', 'missed_call', 'answered_call']);
  });

  it('groups trades case-insensitively, biggest first, and keeps the unknown apart', () => {
    const d = leadBreakdown([row({ trade: 'Cook' }), row({ trade: 'cook ' }), row({ trade: 'Driver' }), row({}), row({ kind: 'business' })], NOW);
    expect(d.byTrade).toEqual({ trades: [{ trade: 'Cook', count: 2 }, { trade: 'Driver', count: 1 }], notKnown: 2 });
    expect(d.byType).toEqual({ jobSeeker: 0, business: 1, notKnown: 4 });
  });

  it('the longest wait is the oldest lead nobody has touched', () => {
    const d = leadBreakdown([row({ firstAt: at('2031-04-10', '10:00'), touched: true }), row({ firstAt: at('2031-04-12', '10:00') }), row({ firstAt: at('2031-04-14', '10:00') })], NOW);
    expect(d.needsUsNow).toEqual({ count: 2, oldestWaitingSince: at('2031-04-12', '10:00').toISOString() });
  });
});
