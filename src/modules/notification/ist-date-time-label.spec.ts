import { istDateTimeLabel } from './notification-sources.service';

describe('istDateTimeLabel (bell bodies show a readable India time)', () => {
  it('formats a UTC instant as an India day and time', () => {
    expect(istDateTimeLabel(new Date('2026-11-29T07:00:12.557Z'))).toBe('Sun 29 Nov, 12:30 PM');
    expect(istDateTimeLabel(new Date('2026-11-30T18:45:00Z'))).toBe('Tue 1 Dec, 12:15 AM');
  });
});
