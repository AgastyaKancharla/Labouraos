import { istDateTimeLabel, istTimesInText } from './ist-text';

describe('IST in text people read (F3, 5 Dec)', () => {
  it('writes a raw UTC time inside a bell as IST, the day it happened in India', () => {
    expect(istTimesInText('Signed in at 2026-12-04T18:33:29.150Z and has not picked a status yet (189 minutes)'))
      .toBe('Signed in at Sat 5 Dec, 12:03 AM and has not picked a status yet (189 minutes)');
    expect(istTimesInText('From 2026-11-29T07:00Z to 2026-11-29T08:30:00Z')).toBe('From Sun 29 Nov, 12:30 PM to Sun 29 Nov, 2:00 PM');
  });
  it('leaves other text, plain dates and empty values alone', () => {
    expect(istTimesInText('Leave on 2026-12-04 (planned)')).toBe('Leave on 2026-12-04 (planned)');
    expect(istTimesInText(null)).toBeNull();
    expect(istTimesInText('')).toBe('');
    expect(istDateTimeLabel(new Date('2026-12-04T18:33:29.150Z'))).toBe('Sat 5 Dec, 12:03 AM');
  });
});
