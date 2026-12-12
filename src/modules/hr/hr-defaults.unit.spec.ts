import { DEFAULT_NOTICE_DAYS, DEFAULT_PROBATION_MONTHS, addMonthsClamped, probationEndFor } from './hr-defaults';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const ymd = (x: Date) => x.toISOString().slice(0, 10);

describe('hr-defaults', () => {
  it('uses the owner defaults', () => {
    expect(DEFAULT_PROBATION_MONTHS).toBe(1);
    expect(DEFAULT_NOTICE_DAYS).toBe(30);
  });
  it('probation ends the day before the monthly anniversary', () => {
    expect(ymd(probationEndFor(d('2026-12-14')))).toBe('2027-01-13');
    expect(ymd(probationEndFor(d('2027-01-31')))).toBe('2027-02-28');
    expect(ymd(probationEndFor(d('2026-12-01')))).toBe('2026-12-31');
  });
  it('clamps to the last day of a short month', () => {
    expect(ymd(addMonthsClamped(d('2027-01-31'), 1))).toBe('2027-02-28');
    expect(ymd(addMonthsClamped(d('2028-01-31'), 1))).toBe('2028-02-29');
    expect(ymd(addMonthsClamped(d('2028-02-29'), 12))).toBe('2029-02-28');
    expect(ymd(addMonthsClamped(d('2026-12-15'), 1))).toBe('2027-01-15');
  });
  it('handles 29 Feb joining', () => {
    expect(ymd(probationEndFor(d('2028-02-29')))).toBe('2028-03-28');
  });
});
