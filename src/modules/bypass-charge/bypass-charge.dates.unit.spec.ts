import { BadRequestException } from '@nestjs/common';
import { bypassHiredOn, hiredBeforeIntroduction } from './bypass-charge.dates';

/** 00:10 IST on 4 Dec 2026 is still 3 Dec in UTC (18:40). */
const AFTER_MIDNIGHT_IST = new Date('2026-12-03T18:40:00Z');
const LATE_EVENING_IST = new Date('2026-12-04T17:30:00Z'); // 23:00 IST, 4 Dec

describe('bypass charge "hired on" is a day in India', () => {
  it('defaults to today in India, not the UTC day', () => {
    expect(bypassHiredOn(undefined, AFTER_MIDNIGHT_IST)).toEqual({ text: '2026-12-04', date: new Date('2026-12-04T00:00:00.000Z') });
    expect(bypassHiredOn('', AFTER_MIDNIGHT_IST).text).toBe('2026-12-04');
  });

  it('accepts today in India at 00:10 IST and refuses tomorrow, also late in the evening', () => {
    expect(bypassHiredOn('2026-12-04', AFTER_MIDNIGHT_IST).text).toBe('2026-12-04');
    expect(() => bypassHiredOn('2026-12-05', AFTER_MIDNIGHT_IST)).toThrow('hiredOn cannot be in the future');
    // Before: "UTC midnight ≤ now + 24 h" let tomorrow through after 18:30 IST.
    expect(() => bypassHiredOn('2026-12-05', LATE_EVENING_IST)).toThrow('hiredOn cannot be in the future');
    expect(bypassHiredOn('2026-12-04', LATE_EVENING_IST).text).toBe('2026-12-04');
  });

  it('refuses text that is not a real date', () => {
    expect(() => bypassHiredOn('04-12-2026', AFTER_MIDNIGHT_IST)).toThrow(BadRequestException);
    expect(() => bypassHiredOn('2026-02-30', AFTER_MIDNIGHT_IST)).toThrow(BadRequestException);
  });

  it('"hired before the first introduction" compares with the IST day of the introduction', () => {
    const introducedAt0030Ist = new Date('2026-12-03T19:00:00Z'); // 00:30 IST, 4 Dec (UTC 3 Dec)
    expect(hiredBeforeIntroduction('2026-12-03', introducedAt0030Ist)).toBe(true);
    expect(hiredBeforeIntroduction('2026-12-04', introducedAt0030Ist)).toBe(false);
  });
});
