import { startOfDayBellDue } from './notification-sources.service';
import { shiftStartOnDate } from '../attendance/staff-shift';

/**
 * 2 Dec test round: a 12:46 AM sign-in. 3 Dec rule: Start of day before the shift is not held
 * against the person, so the Team Lead's "still in Start of day" bell waits for 15 minutes after
 * the later of the sign-in and the shift start.
 */
describe('Start of day bell timing (early sign-in)', () => {
  const day = new Date('2026-12-02T00:00:00.000Z'); // IST date 2 Dec
  const shift = shiftStartOnDate(day, '09:30'); // 04:00Z

  it('works out the shift start on the stored IST date', () => {
    expect(shift?.toISOString()).toBe('2026-12-02T04:00:00.000Z');
    expect(shiftStartOnDate(day, '')).toBeNull();
  });

  it('a 12:46 AM sign-in does not ring until 15 minutes after the 9:30 shift start', () => {
    const signIn = new Date('2026-12-01T19:16:00.000Z'); // 12:46 AM IST on 2 Dec
    expect(startOfDayBellDue(signIn, shift, new Date('2026-12-01T19:32:00.000Z'))).toBe(false); // 1:02 AM
    expect(startOfDayBellDue(signIn, shift, new Date('2026-12-02T04:14:00.000Z'))).toBe(false); // 9:44 AM
    expect(startOfDayBellDue(signIn, shift, new Date('2026-12-02T04:15:00.000Z'))).toBe(true); // 9:45 AM
  });

  it('a sign-in after the shift start rings 15 minutes after the sign-in, as before', () => {
    const signIn = new Date('2026-12-02T05:00:00.000Z'); // 10:30 AM IST
    expect(startOfDayBellDue(signIn, shift, new Date('2026-12-02T05:14:00.000Z'))).toBe(false);
    expect(startOfDayBellDue(signIn, shift, new Date('2026-12-02T05:15:00.000Z'))).toBe(true);
  });

  it('no shift known: 15 minutes after the sign-in', () => {
    const signIn = new Date('2026-12-02T05:00:00.000Z');
    expect(startOfDayBellDue(signIn, null, new Date('2026-12-02T05:15:00.000Z'))).toBe(true);
  });
});
