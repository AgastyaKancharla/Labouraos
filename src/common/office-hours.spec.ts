import { isOfficeOpen, nextOfficeOpenAt } from './office-hours';

/** An IST wall-clock time as an instant (IST is UTC+05:30, no daylight saving). */
const ist = (date: string, time: string) => new Date(`${date}T${time}:00+05:30`);

// 2027-03-03 is a Wednesday: 6 Mar is Saturday, 7 Mar Sunday, 8 Mar Monday.
describe('office hours (Mon-Sat, 09:00-19:00 IST)', () => {
  it('Monday 09:00 is open, 08:59 is not', () => {
    expect(isOfficeOpen(ist('2027-03-08', '09:00'))).toBe(true);
    expect(isOfficeOpen(ist('2027-03-08', '08:59'))).toBe(false);
  });

  it('Saturday 18:59 is open, 19:00 is closed', () => {
    expect(isOfficeOpen(ist('2027-03-06', '18:59'))).toBe(true);
    expect(isOfficeOpen(ist('2027-03-06', '19:00'))).toBe(false);
  });

  it('Sunday is closed all day', () => {
    for (const time of ['00:00', '09:00', '12:00', '18:59', '23:59']) expect(isOfficeOpen(ist('2027-03-07', time))).toBe(false);
  });

  it('judges by the India clock, not UTC (Monday 00:30 IST is still Sunday in UTC)', () => {
    expect(isOfficeOpen(new Date('2027-03-07T19:00:00Z'))).toBe(false); // Monday 00:30 IST
    expect(isOfficeOpen(new Date('2027-03-08T03:30:00Z'))).toBe(true); // Monday 09:00 IST
  });

  it('the next opening: the same morning, the next day, or Monday after Saturday night and Sunday', () => {
    expect(nextOfficeOpenAt(ist('2027-03-03', '07:00')).toISOString()).toBe(ist('2027-03-03', '09:00').toISOString());
    expect(nextOfficeOpenAt(ist('2027-03-03', '19:00')).toISOString()).toBe(ist('2027-03-04', '09:00').toISOString());
    expect(nextOfficeOpenAt(ist('2027-03-06', '20:00')).toISOString()).toBe(ist('2027-03-08', '09:00').toISOString());
    expect(nextOfficeOpenAt(ist('2027-03-07', '10:00')).toISOString()).toBe(ist('2027-03-08', '09:00').toISOString());
    expect(nextOfficeOpenAt(ist('2027-03-08', '08:00')).toISOString()).toBe(ist('2027-03-08', '09:00').toISOString());
  });

  it('when open, the next opening is now', () => {
    const at = ist('2027-03-03', '11:00');
    expect(nextOfficeOpenAt(at).toISOString()).toBe(at.toISOString());
  });
});
