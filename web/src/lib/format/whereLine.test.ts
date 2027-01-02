import { describe, expect, it } from 'vitest';
import { whereLine } from './whereLine';

describe('where line', () => {
  it('says where they live, where they want work with each km, and anywhere', () => {
    expect(whereLine({ locality: 'JP Nagar', travelDistanceKm: 10, preferredLocalities: ['Koramangala', 'BTM'], preferredAreaKm: { Koramangala: 5 }, anywhereInCity: false }))
      .toBe('Lives: JP Nagar (10 km) · Wants work: Koramangala (5 km), BTM (10 km) · Anywhere in Bengaluru: no');
    expect(whereLine({ anywhereInCity: true })).toBe('Lives: — · Wants work: — · Anywhere in Bengaluru: yes');
  });
});
