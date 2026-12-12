import { RESULT_CHASE_FROM_HOUR, RESULT_CHASE_FROM_MINUTE, resultChaseFrom } from './interview-result-chase';

describe('resultChaseFrom (12 Dec 2026: no 8 PM same-day rule)', () => {
  it('is 10:30 IST', () => {
    expect([RESULT_CHASE_FROM_HOUR, RESULT_CHASE_FROM_MINUTE]).toEqual([10, 30]);
  });

  it('is the next morning 10:30 IST after the slot, never the interview day', () => {
    // Slot ends 11 Nov 18:00 IST (12:30Z): chase from 12 Nov 10:30 IST = 05:00Z.
    expect(resultChaseFrom(new Date('2026-11-11T12:30:00.000Z'))).toEqual(new Date('2026-11-12T05:00:00.000Z'));
    // Early slot (09:00 IST) still waits for the next morning.
    expect(resultChaseFrom(new Date('2026-11-11T03:30:00.000Z'))).toEqual(new Date('2026-11-12T05:00:00.000Z'));
  });

  it('works out the IST day, not the UTC day (a slot ending 23:30 IST is 18:00Z the same day)', () => {
    expect(resultChaseFrom(new Date('2026-11-11T18:00:00.000Z'))).toEqual(new Date('2026-11-12T05:00:00.000Z'));
    // 00:30 IST on 12 Nov is 19:00Z on 11 Nov: the next morning is 13 Nov.
    expect(resultChaseFrom(new Date('2026-11-11T19:00:00.000Z'))).toEqual(new Date('2026-11-13T05:00:00.000Z'));
  });

  it('rolls over month and year ends', () => {
    expect(resultChaseFrom(new Date('2026-12-31T10:00:00.000Z'))).toEqual(new Date('2027-01-01T05:00:00.000Z'));
    expect(resultChaseFrom(new Date('2027-02-28T10:00:00.000Z'))).toEqual(new Date('2027-03-01T05:00:00.000Z'));
  });
});
