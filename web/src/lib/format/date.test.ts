import { describe, expect, it } from 'vitest';
import {
  addDaysToKey,
  ageOn,
  formatDateIST,
  formatDateTimeIST,
  formatLongDateIST,
  istDateKey,
  istEndOfDay,
  istLocalInputToIso,
  istPartOfDay,
  istStartOfDay,
} from './date';

describe('IST date helpers', () => {
  it('shows the IST day even when UTC is still on the previous day', () => {
    // 20:00 UTC on 29 Oct = 01:30 IST on 30 Oct
    const d = new Date('2026-10-29T20:00:00Z');
    expect(istDateKey(d)).toBe('2026-10-30');
    expect(formatDateIST(d)).toBe('30 Oct 2026');
    expect(formatDateTimeIST(d)).toBe('30 Oct 01:30');
    expect(formatLongDateIST(d)).toBe('Friday, 30 Oct 2026');
  });

  it('converts IST day boundaries to UTC instants', () => {
    expect(istStartOfDay('2026-11-01').toISOString()).toBe('2026-10-31T18:30:00.000Z');
    expect(istEndOfDay('2026-11-01').toISOString()).toBe('2026-11-01T18:29:59.999Z');
    expect(() => istStartOfDay('1/11/2026')).toThrow(RangeError);
  });

  it('adds days across month ends', () => {
    expect(addDaysToKey('2026-11-01', -1)).toBe('2026-10-31');
    expect(addDaysToKey('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('greets by IST time of day', () => {
    expect(istPartOfDay(new Date('2026-11-11T03:00:00Z'))).toBe('morning'); // 08:30 IST
    expect(istPartOfDay(new Date('2026-11-11T08:00:00Z'))).toBe('afternoon'); // 13:30 IST
    expect(istPartOfDay(new Date('2026-11-11T13:00:00Z'))).toBe('evening'); // 18:30 IST
  });

  it('computes age in whole years for the 18+ rule', () => {
    expect(ageOn('2008-11-11', '2026-11-11')).toBe(18);
    expect(ageOn('2008-11-12', '2026-11-11')).toBe(17);
  });

  it('reads a typed interview time as IST, not as the browser time', () => {
    // 18:00 in India is 12:30 UTC, and it shows back as 18:00 (the live test showed 12:30)
    const iso = istLocalInputToIso('2026-12-14T18:00');
    expect(iso).toBe('2026-12-14T12:30:00.000Z');
    expect(formatDateTimeIST(iso)).toBe('14 Dec 18:00');
  });

  it('keeps the IST day when the time crosses midnight in UTC', () => {
    // 01:30 IST on 15 Dec is 20:00 UTC on 14 Dec: UTC shows the wrong day, IST must not
    const early = istLocalInputToIso('2026-12-15T01:30');
    expect(early).toBe('2026-12-14T20:00:00.000Z');
    expect(formatDateTimeIST(early)).toBe('15 Dec 01:30');
    expect(istDateKey(early)).toBe('2026-12-15');
    // 23:59 IST is 18:29 UTC the same day; 00:00 IST is 18:30 UTC the day before
    expect(formatDateTimeIST(istLocalInputToIso('2026-12-31T23:59'))).toBe('31 Dec 23:59');
    expect(istLocalInputToIso('2027-01-01T00:00')).toBe('2026-12-31T18:30:00.000Z');
    expect(formatDateTimeIST('2026-12-31T18:30:00.000Z')).toBe('1 Jan 00:00');
  });

  it('gives nothing for a time that is not typed yet or not real', () => {
    expect(istLocalInputToIso('')).toBe('');
    expect(istLocalInputToIso('2026-12-14')).toBe('');
    expect(istLocalInputToIso('2026-12-14T24:00')).toBe('');
    expect(istLocalInputToIso('2026-02-31T10:00')).toBe('');
  });
});
