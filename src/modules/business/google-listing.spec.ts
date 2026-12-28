import { googleListingState } from './google-listing';

describe('the Google listing warning (owner, 27 Dec 2026: a warning, never a block)', () => {
  const picked = { name: 'Sri Lakshmi Stores', mapsPlaceKey: 'place:ChIJabcdefghij', mapsPlaceName: 'Sri Lakshmi Provision Stores' };

  it('is matched when a Google place was picked and the names share a word', () => {
    expect(googleListingState(picked)).toBe('matched');
    expect(googleListingState({ name: 'Cafe Mocha', mapsLink: 'https://www.google.com/maps/search/?api=1&query=1,2&query_place_id=ChIJabcdefghij', mapsPlaceName: 'CafeMocha' })).toBe('matched');
  });

  it('warns when no place was picked, or the picked place has another name', () => {
    expect(googleListingState({ name: 'Sri Lakshmi Stores' })).toBe('not_picked');
    expect(googleListingState({ name: 'Sri Lakshmi Stores', mapsLink: 'https://maps.app.goo.gl/abc', mapsPlaceName: 'Sri Lakshmi Stores' })).toBe('not_picked');
    expect(googleListingState({ ...picked, mapsPlaceName: 'Hotel Udupi Grand' })).toBe('name_differs');
  });

  it('says nothing for a household or a home business', () => {
    expect(googleListingState({ name: 'A', businessType: 'household' })).toBeNull();
    expect(googleListingState({ name: 'A', runsFromHome: true })).toBeNull();
  });
});
