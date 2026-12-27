import { describe, expect, it } from 'vitest';
import {
  addDaysToKey,
  ageOn,
  formatDateIST,
  formatDateTimeIST,
  formatLongDateIST,
  formatTimeIST,
  hhmmTo12h,
  hoursTextTo12h,
  istMinutesOfDay,
  istDateKey,
  istEndOfDay,
  istLocalInputToIso,
  istPartOfDay,
  istStartOfDay,
  weekRangeLabel,
} from './date';

describe('IST date helpers', () => {
  it('shows the IST day even when UTC is still on the previous day', () => {
    // 20:00 UTC on 29 Oct = 01:30 IST on 30 Oct
    const d = new Date('2026-10-29T20:00:00Z');
    expect(istDateKey(d)).toBe('2026-10-30');
    expect(formatDateIST(d)).toBe('30 Oct 2026');
    expect(formatDateTimeIST(d)).toBe('30 Oct 1:30 AM');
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
    expect(formatDateTimeIST(iso)).toBe('14 Dec 6:00 PM');
  });

  it('keeps the IST day when the time crosses midnight in UTC', () => {
    // 01:30 IST on 15 Dec is 20:00 UTC on 14 Dec: UTC shows the wrong day, IST must not
    const early = istLocalInputToIso('2026-12-15T01:30');
    expect(early).toBe('2026-12-14T20:00:00.000Z');
    expect(formatDateTimeIST(early)).toBe('15 Dec 1:30 AM');
    expect(istDateKey(early)).toBe('2026-12-15');
    // 23:59 IST is 18:29 UTC the same day; 00:00 IST is 18:30 UTC the day before
    expect(formatDateTimeIST(istLocalInputToIso('2026-12-31T23:59'))).toBe('31 Dec 11:59 PM');
    expect(istLocalInputToIso('2027-01-01T00:00')).toBe('2026-12-31T18:30:00.000Z');
    expect(formatDateTimeIST('2026-12-31T18:30:00.000Z')).toBe('1 Jan 12:00 AM');
  });

  it('gives nothing for a time that is not typed yet or not real', () => {
    expect(istLocalInputToIso('')).toBe('');
    expect(istLocalInputToIso('2026-12-14')).toBe('');
    expect(istLocalInputToIso('2026-12-14T24:00')).toBe('');
    expect(istLocalInputToIso('2026-02-31T10:00')).toBe('');
  });

  it('writes every time on a 12-hour clock with AM/PM (23 Dec 2026: no 24-hour times anywhere)', () => {
    expect(formatTimeIST('2026-12-04T08:32:00Z')).toBe('2:02 PM');
    expect(formatTimeIST('2026-12-04T18:35:00Z')).toBe('12:05 AM');
    expect(formatTimeIST('2026-12-04T06:30:00Z')).toBe('12:00 PM');
    expect(formatTimeIST('2026-12-04T04:30:00Z')).toBe('10:00 AM');
    expect(formatDateTimeIST('2026-10-30T08:32:00Z')).toBe('30 Oct 2:02 PM');
  });

  it('reads a stored HH:MM as a 12-hour time', () => {
    expect(hhmmTo12h('14:30')).toBe('2:30 PM');
    expect(hhmmTo12h('09:00')).toBe('9:00 AM');
    expect(hhmmTo12h('00:00')).toBe('12:00 AM');
    expect(hhmmTo12h('')).toBe('');
    expect(hhmmTo12h(null)).toBe('');
    expect(hhmmTo12h('later')).toBe('later');
  });

  it('turns working hours text into 12-hour times', () => {
    expect(hoursTextTo12h('09:00–18:00')).toBe('9:00 AM – 6:00 PM');
    expect(hoursTextTo12h('Morning 07:00-15:00')).toBe('Morning 7:00 AM – 3:00 PM');
    expect(hoursTextTo12h('10:30 AM – 6 PM')).toBe('10:30 AM – 6 PM');
    expect(hoursTextTo12h('9 to 6')).toBe('9 to 6');
    expect(hoursTextTo12h(null)).toBe('');
  });

  it('gives the minute of the IST day for comparing with a stored HH:MM', () => {
    expect(istMinutesOfDay('2026-12-04T08:32:00Z')).toBe(14 * 60 + 2);
    expect(istMinutesOfDay('2026-12-04T18:35:00Z')).toBe(5);
  });
});

describe('weekRangeLabel (weeks run Monday to Sunday)', () => {
  it('writes a week inside one month as "21–27 Dec"', () => {
    expect(weekRangeLabel('2026-12-21', '2026-12-27')).toBe('21–27 Dec');
    expect(weekRangeLabel('2026-12-14')).toBe('14–20 Dec'); // no end given: the Sunday is 6 days after the Monday
  });

  it('writes a week that crosses a month or a year with both dates', () => {
    expect(weekRangeLabel('2026-11-30', '2026-12-06').replace(/\u00a0/g, ' ')).toBe('30 Nov – 6 Dec');
    expect(weekRangeLabel('2026-12-28').replace(/\u00a0/g, ' ')).toBe('28 Dec – 3 Jan');
  });

  it('a Monday-to-Sunday week starts on a Monday and ends on a Sunday', () => {
    const monday = istStartOfDay('2026-12-21');
    expect(new Date(monday.getTime() + 5.5 * 3600 * 1000).getUTCDay()).toBe(1);
    expect(new Date(istStartOfDay(addDaysToKey('2026-12-21', 6)).getTime() + 5.5 * 3600 * 1000).getUTCDay()).toBe(0);
  });
});
