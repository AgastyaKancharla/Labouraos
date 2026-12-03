import { BadRequestException } from '@nestjs/common';
import { candidateAge } from '../vacancy/interview-result-window';
import { calculateAge, validateJobSeekerAge } from './job-seeker.validator';

/**
 * Age is counted on the day in India. 00:10 IST on 4 Dec 2026 is still 3 Dec in
 * UTC (18:40), so a person born on 4 Dec 2008 turns 18 at that moment, not at
 * 05:30 IST when UTC catches up.
 */
describe('age on the IST day (18th birthday just after midnight IST)', () => {
  const dob = new Date('2008-12-04T00:00:00.000Z'); // @db.Date: the calendar day at UTC midnight
  const afterMidnightIst = new Date('2026-12-03T18:40:00Z'); // 00:10 IST, 4 Dec
  const beforeMidnightIst = new Date('2026-12-03T18:25:00Z'); // 23:55 IST, 3 Dec

  it('is 18 from 00:00 IST on the birthday, 17 the minute before', () => {
    expect(candidateAge(dob, afterMidnightIst)).toBe(18);
    expect(candidateAge(dob, beforeMidnightIst)).toBe(17);
    expect(calculateAge(dob, afterMidnightIst)).toBe(18);
    expect(calculateAge(dob, beforeMidnightIst)).toBe(17);
  });

  it('the 18+ check lets the person through at 00:10 IST on the birthday and stops them the day before', () => {
    expect(() => validateJobSeekerAge('2008-12-04', 'pending_activation', afterMidnightIst)).not.toThrow();
    expect(() => validateJobSeekerAge(dob, 'active', afterMidnightIst)).not.toThrow();
    expect(() => validateJobSeekerAge('2008-12-04', 'pending_activation', beforeMidnightIst)).toThrow(BadRequestException);
  });

  it('a 29 Feb birthday and the turn of the year use the IST day too', () => {
    // 00:10 IST on 1 Jan 2027 = 18:40 UTC on 31 Dec 2026
    expect(candidateAge(new Date('2009-01-01T00:00:00Z'), new Date('2026-12-31T18:40:00Z'))).toBe(18);
    // a leap-day birthday turns 18 on 1 Mar in a common year
    expect(candidateAge(new Date('2008-02-29T00:00:00Z'), new Date('2026-02-28T18:40:00Z'))).toBe(18); // 00:10 IST 1 Mar
    expect(candidateAge(new Date('2008-02-29T00:00:00Z'), new Date('2026-02-28T18:25:00Z'))).toBe(17); // 23:55 IST 28 Feb
  });
});
