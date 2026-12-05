import { joiningDatePassed } from './joining-text';

describe('joiningDatePassed (owner decision 5 Dec 2026)', () => {
  // The joining day is stored as midnight UTC of the date; the message is read in IST.
  const joining = new Date('2026-12-05T00:00:00.000Z');
  it('is false on the joining day itself, even late in the evening (IST)', () => {
    expect(joiningDatePassed(joining, new Date('2026-12-05T04:00:00.000Z'))).toBe(false);
    expect(joiningDatePassed(joining, new Date('2026-12-05T18:00:00.000Z'))).toBe(false); // 23:30 IST, 5 Dec
  });
  it('is true from the next IST day', () => {
    expect(joiningDatePassed(joining, new Date('2026-12-05T18:30:00.000Z'))).toBe(true); // 00:00 IST, 6 Dec
    expect(joiningDatePassed(joining, new Date('2026-12-09T05:00:00.000Z'))).toBe(true);
  });
  it('is false for a date in the future', () => {
    expect(joiningDatePassed(new Date('2026-12-08T00:00:00.000Z'), new Date('2026-12-05T10:00:00.000Z'))).toBe(false);
  });
});
