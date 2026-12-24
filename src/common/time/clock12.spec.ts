import { clock12, formatClock12IST, formatDateTime12IST, formatDayTime12IST, to12h } from './clock12';

describe('clock12', () => {
  it('writes the 12-hour clock with upper-case AM/PM and no leading zero', () => {
    expect(clock12(14, 2)).toBe('2:02 PM');
    expect(clock12(0, 5)).toBe('12:05 AM');
    expect(clock12(12, 0)).toBe('12:00 PM');
    expect(clock12(9, 30)).toBe('9:30 AM');
    expect(clock12(23, 59)).toBe('11:59 PM');
  });

  it('shows an instant on India time', () => {
    expect(formatClock12IST(new Date('2026-12-04T08:32:00Z'))).toBe('2:02 PM');
    expect(formatClock12IST(new Date('2026-12-04T18:35:00Z'))).toBe('12:05 AM');
    expect(formatDateTime12IST(new Date('2026-10-30T08:32:00Z'))).toBe('30 Oct 2026, 2:02 PM');
    expect(formatDayTime12IST(new Date('2026-10-30T08:32:00Z'))).toBe('30 Oct, 2:02 PM');
    // 11:30 PM UTC is already the next day in India.
    expect(formatDateTime12IST(new Date('2026-12-31T18:35:00Z'))).toBe('1 Jan 2027, 12:05 AM');
  });

  it('reads a stored HH:MM string', () => {
    expect(to12h('14:30')).toBe('2:30 PM');
    expect(to12h('07:00')).toBe('7:00 AM');
    expect(to12h('7:00')).toBe('7:00 AM');
    expect(to12h('00:00')).toBe('12:00 AM');
    expect(to12h('12:00')).toBe('12:00 PM');
    expect(to12h('18:00:00')).toBe('6:00 PM');
    expect(to12h('soon')).toBe('soon');
    expect(to12h('25:00')).toBe('25:00');
  });
});
