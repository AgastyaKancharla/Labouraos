import { istDateLabel } from './notification-sources.service';

describe('Dates in bell messages (29 Nov)', () => {
  it('a leave date reads "Fri 4 Dec 2026", not 2026-12-04', () => {
    expect(istDateLabel(new Date('2026-12-04T00:00:00Z'))).toBe('Fri 4 Dec 2026');
  });
  it('a payment received just after midnight IST shows the IST day', () => {
    expect(istDateLabel(new Date('2026-11-28T19:00:00Z'))).toBe('Sun 29 Nov 2026');
  });
});
