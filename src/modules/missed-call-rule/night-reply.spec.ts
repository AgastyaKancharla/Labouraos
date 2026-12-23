import { nightStartOf, NIGHT_REPLY_TEXT } from './night-reply';

const ist = (s: string) => new Date(`${s.replace(' ', 'T')}:00+05:30`);

describe('nightStartOf', () => {
  it('is null while the office is open', () => {
    expect(nightStartOf(ist('2026-12-22 09:00'))).toBeNull();
    expect(nightStartOf(ist('2026-12-22 18:59'))).toBeNull();
  });
  it('an evening starts at 19:00 the same day', () => expect(nightStartOf(ist('2026-12-22 22:00'))).toEqual(ist('2026-12-22 19:00')));
  it('19:00 sharp is night', () => expect(nightStartOf(ist('2026-12-22 19:00'))).toEqual(ist('2026-12-22 19:00')));
  it('early morning belongs to the evening before', () => expect(nightStartOf(ist('2026-12-23 05:00'))).toEqual(ist('2026-12-22 19:00')));
  it('Saturday evening and all Sunday are one night', () => {
    expect(nightStartOf(ist('2026-12-26 20:00'))).toEqual(ist('2026-12-26 19:00'));
    expect(nightStartOf(ist('2026-12-27 12:00'))).toEqual(ist('2026-12-26 19:00'));
    expect(nightStartOf(ist('2026-12-28 08:59'))).toEqual(ist('2026-12-26 19:00'));
  });
  it('the text says the hours and that we will call back', () => {
    expect(NIGHT_REPLY_TEXT).toContain('9 AM');
    expect(NIGHT_REPLY_TEXT).toContain('call you back');
  });
});
