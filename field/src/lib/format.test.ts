import { formatCountdown, formatDayIst, formatShiftTime, formatStampIst, formatTimeIst, initials, monthName, shiftLabel12, withArticle } from './format';
import { formatDateKey } from '@/screens/_visits/format';
import { formatDateKey as formatFormDate } from '@/components/form';

describe('IST formatting', () => {
  it('shows UTC times in IST', () => {
    expect(formatTimeIst('2026-11-09T03:42:00Z')).toBe('9:12 AM');
    expect(formatTimeIst('2026-11-09T18:45:00Z')).toBe('12:15 AM');
    expect(formatDayIst('2026-11-08T20:00:00Z')).toBe('Mon 9 Nov');
    expect(formatStampIst('2026-11-11T08:35:00Z')).toBe('11 Nov 2026, 2:05 PM IST');
  });

  it('formats shift times, countdowns and initials', () => {
    expect(formatShiftTime('09:30')).toBe('9:30 AM');
    expect(formatShiftTime('18:30')).toBe('6:30 PM');
    expect(formatCountdown(299_100)).toBe('5:00');
    expect(formatCountdown(65_000)).toBe('1:05');
    expect(formatCountdown(-5)).toBe('0:00');
    expect(initials('Kiran Kumar')).toBe('KK');
    expect(initials('Sanket')).toBe('SA');
  });
});

describe('dates are in English (rev 193)', () => {
  it('day and month names are English everywhere', () => {
    expect(formatDayIst('2026-11-16T05:30:00Z')).toBe('Mon 16 Nov');
    expect(formatDateKey('2026-11-18')).toBe('Wed 18 Nov');
    expect(formatFormDate('2026-01-04')).toBe('Sun 4 Jan 2026');
    expect(monthName(7)).toBe('Aug');
    expect(formatStampIst('2026-11-11T08:35:00Z')).toBe('11 Nov 2026, 2:05 PM IST');
  });
});

describe('withArticle (29 Nov)', () => {
  it('uses "an" before a vowel letter and "a" otherwise', () => {
    expect(withArticle('electrician')).toBe('an electrician');
    expect(withArticle('office boy')).toBe('an office boy');
    expect(withArticle('cook')).toBe('a cook');
    expect(withArticle('')).toBe('');
  });
});

describe('shift labels in a 12-hour clock (29 Nov)', () => {
  it('turns stored 24-hour times into AM/PM', () => {
    expect(shiftLabel12('Morning 2 06:30–03:00')).toBe('Morning 2 6:30 AM–3:00 AM');
    expect(shiftLabel12('Night 22:00–06:00')).toBe('Night 10:00 PM–6:00 AM');
  });
  it('leaves labels already in AM/PM alone', () => {
    expect(shiftLabel12('Night 10:00 PM–6:00 AM')).toBe('Night 10:00 PM–6:00 AM');
    expect(shiftLabel12('General 12:30 PM–09:30 PM')).toBe('General 12:30 PM–09:30 PM');
  });
});
