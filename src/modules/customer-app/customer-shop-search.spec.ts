import { MapsLinkService, type MapsFetch } from '../maps-link/maps-link.service';
import { CustomerShopSearchService } from './customer-shop-search.service';

const SESSION = '3f2b8c1e-5d7a-4b9e-9a61-2c4d5e6f7a8b';
const PLACE = 'ChIJabcdefghij12345';

describe('Business sign-up: the shop on Google', () => {
  beforeAll(() => { process.env.GOOGLE_PLACES_API_KEY = 'test-key-not-real'; });
  afterAll(() => { delete process.env.GOOGLE_PLACES_API_KEY; });

  it('puts near shops first with a rounded point, and gives the address and pin of the picked one', async () => {
    const sent: { url: string; body: { locationBias?: { rectangle?: unknown; circle?: unknown } } & Record<string, unknown> }[] = [];
    const fetch: MapsFetch = async (url, init) => {
      sent.push({ url, body: init.body ? JSON.parse(init.body) : {} });
      return {
        status: 200, headers: { get: () => null }, body: null,
        json: async () => (url.includes('autocomplete')
          ? { suggestions: [{ placePrediction: { placeId: PLACE, structuredFormat: { mainText: { text: 'Example Tiffins' }, secondaryText: { text: 'BTM Layout, Bengaluru' } } } }] }
          : { id: PLACE, formattedAddress: '12, 4th Cross, BTM Layout, Bengaluru 560076', location: { latitude: 12.91663, longitude: 77.61012 }, addressComponents: [{ longText: '12', types: ['street_number'] }, { longText: '4th Cross', types: ['route'] }, { longText: 'BTM Layout', types: ['sublocality_level_1'] }, { longText: 'Bengaluru', types: ['locality'] }, { longText: '560076', types: ['postal_code'] }] }),
      };
    };
    const shops = new CustomerShopSearchService(new MapsLinkService(fetch, async () => ['142.250.183.14']));
    const found = await shops.search('acc-1', { text: 'Example Tiffins', sessionToken: SESSION, latitude: 12.916634, longitude: 77.610123 });
    expect(found.suggestions[0]).toMatchObject({ placeId: PLACE, name: 'Example Tiffins' });
    expect(sent[0].body.locationBias).toEqual({ circle: { center: { latitude: 12.92, longitude: 77.61 }, radius: 15000 } });
    await shops.search('acc-1', { text: 'Example', sessionToken: SESSION, latitude: 51.5, longitude: 0 });
    expect(sent[1].body.locationBias?.rectangle).toBeDefined();
    expect(await shops.pick('acc-1', { placeId: PLACE, sessionToken: SESSION })).toMatchObject({ latitude: 12.91663, street: '4th Cross', shopNumber: '12', area: 'BTM Layout', pincode: '560076', mapsLink: expect.stringContaining(`query_place_id=${PLACE}`) });
  });
});
