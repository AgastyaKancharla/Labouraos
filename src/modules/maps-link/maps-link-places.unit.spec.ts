import { extractPin, parseMapsUrl } from './maps-link';
import { AREA_PRIMARY_TYPES, DEFAULT_PLACES_DAILY_CAP, DETAILS_PER_DAY, GOOGLE_PLACES_AUTOCOMPLETE_URL, MapsFetch, MapsLinkService } from './maps-link.service';

/** "Find on Google" (owner, 20 Dec 2026): Places API (New) Autocomplete and Place Details, server side only. */
class TestMaps extends MapsLinkService {
  t = 1_000_000;
  protected now() {
    return this.t;
  }
}
const SESSION = '3f2b8c1e-5d7a-4b9e-9a61-2c4d5e6f7a8b';
const PLACE = 'ChIJabcdefghij12345';
type Call = { url: string; init: Parameters<MapsFetch>[1] };

function google(answer: { status?: number; json?: unknown } = {}) {
  const calls: Call[] = [];
  const fetch: MapsFetch = async (url, init) => {
    calls.push({ url, init });
    return { status: answer.status ?? 200, headers: { get: () => null }, json: async () => answer.json, body: null };
  };
  return { fetch, calls };
}
const dns = async () => ['142.250.183.14'];
const suggestion = (placeId: string, main: string, secondary?: string) => ({ placePrediction: { placeId, text: { text: `${main}, x` }, structuredFormat: { mainText: { text: main }, ...(secondary ? { secondaryText: { text: secondary } } : {}) } } });

describe('Find on Google: autocomplete', () => {
  beforeEach(() => {
    process.env.GOOGLE_PLACES_API_KEY = 'test-key-not-real';
    delete process.env.GOOGLE_PLACES_DAILY_CAP;
  });
  afterAll(() => {
    delete process.env.GOOGLE_PLACES_API_KEY;
    delete process.env.GOOGLE_PLACES_DAILY_CAP;
  });

  it('sends the typed text with the session token, key in a header only, and answers at most 5 suggestions', async () => {
    const g = google({ json: { suggestions: [1, 2, 3, 4, 5, 6, 7].map((n) => suggestion(`ChIJplace${n}abcdef`, `Shop ${n}`, 'JP Nagar, Bengaluru')).concat([{ queryPrediction: { text: { text: 'x' } } } as never]) } });
    const out = await new TestMaps(g.fetch, dns).placesAutocomplete('ca-1', ' Sri Sai Bakery ', SESSION);
    expect(out.enabled).toBe(true);
    expect(out.suggestions).toHaveLength(5);
    expect(out.suggestions[0]).toEqual({ placeId: 'ChIJplace1abcdef', name: 'Shop 1', secondary: 'JP Nagar, Bengaluru' });
    expect(g.calls).toHaveLength(1);
    expect(g.calls[0].url).toBe(GOOGLE_PLACES_AUTOCOMPLETE_URL);
    expect(g.calls[0].url).not.toContain('test-key');
    expect(g.calls[0].init.method).toBe('POST');
    expect(g.calls[0].init.headers['X-Goog-Api-Key']).toBe('test-key-not-real');
    expect(JSON.parse(g.calls[0].init.body ?? '{}')).toMatchObject({
      input: 'Sri Sai Bakery', sessionToken: SESSION, includedRegionCodes: ['in'], languageCode: 'en',
      locationBias: { rectangle: { low: { latitude: 12.7, longitude: 77.3 }, high: { latitude: 13.25, longitude: 77.95 } } },
    });
  });

  it('kind "area" asks Google for localities and neighbourhoods only; a business search sends no type list', async () => {
    const area = google({ json: { suggestions: [suggestion(PLACE, 'Banashankari', 'Bengaluru')] } });
    await new TestMaps(area.fetch, dns).placesAutocomplete('ca-1', 'banash', SESSION, 'area');
    const sent = JSON.parse(area.calls[0].init.body ?? '{}');
    expect(sent.includedPrimaryTypes).toEqual(AREA_PRIMARY_TYPES);
    expect(AREA_PRIMARY_TYPES.length).toBeLessThanOrEqual(5);
    expect(sent.locationBias).toBeDefined();
    const shop = google({ json: { suggestions: [] } });
    await new TestMaps(shop.fetch, dns).placesAutocomplete('ca-1', 'sri sai', SESSION, 'business');
    expect(JSON.parse(shop.calls[0].init.body ?? '{}').includedPrimaryTypes).toBeUndefined();
    await expect(new TestMaps(shop.fetch, dns).placesAutocomplete('ca-1', 'abc', SESSION, 'shops')).rejects.toMatchObject({ status: 400 });
  });

  it('a suggestion without a secondary line still comes back', async () => {
    const out = await new TestMaps(google({ json: { suggestions: [suggestion(PLACE, 'Annapoorna Mess')] } }).fetch, dns).placesAutocomplete('ca-1', 'annap', SESSION);
    expect(out.suggestions).toEqual([{ placeId: PLACE, name: 'Annapoorna Mess', secondary: '' }]);
  });

  it('refuses short or long text, a bad session token', async () => {
    const maps = new TestMaps(google().fetch, dns);
    await expect(maps.placesAutocomplete('ca-1', 'ab', SESSION)).rejects.toMatchObject({ status: 400 });
    await expect(maps.placesAutocomplete('ca-1', 'a'.repeat(121), SESSION)).rejects.toMatchObject({ status: 400 });
    await expect(maps.placesAutocomplete('ca-1', 'abc', 'not-a-uuid')).rejects.toMatchObject({ status: 400 });
    await expect(maps.placesAutocomplete('ca-1', 'abc', undefined)).rejects.toMatchObject({ status: 400 });
  });

  it('key unset: enabled false and Google is never called; Google failing never throws', async () => {
    delete process.env.GOOGLE_PLACES_API_KEY;
    const off = google();
    expect(await new TestMaps(off.fetch, dns).placesAutocomplete('ca-1', 'abc shop', SESSION)).toEqual({ enabled: false, suggestions: [] });
    expect(off.calls).toHaveLength(0);
    process.env.GOOGLE_PLACES_API_KEY = 'test-key-not-real';
    expect(await new TestMaps(google({ status: 403 }).fetch, dns).placesAutocomplete('ca-1', 'abc shop', SESSION)).toEqual({ enabled: true, suggestions: [], unavailable: true });
    const broken: MapsFetch = async () => {
      throw new Error('network');
    };
    expect(await new TestMaps(broken, dns).placesAutocomplete('ca-1', 'abc shop', SESSION)).toMatchObject({ enabled: true, suggestions: [], unavailable: true });
  });

  it('limits: 40 a minute per staff member, 600 a day, and the whole-server daily cap answers 429', async () => {
    const maps = new TestMaps(google({ json: { suggestions: [] } }).fetch, dns);
    for (let i = 0; i < 40; i += 1) await maps.placesAutocomplete('ca-1', 'abc shop', SESSION);
    await expect(maps.placesAutocomplete('ca-1', 'abc shop', SESSION)).rejects.toMatchObject({ status: 429 });
    await maps.placesAutocomplete('ca-2', 'abc shop', SESSION);
    maps.t += 61_000;
    await maps.placesAutocomplete('ca-1', 'abc shop', SESSION);

    process.env.GOOGLE_PLACES_DAILY_CAP = '2';
    const capped = new TestMaps(google({ json: { suggestions: [] } }).fetch, dns);
    await capped.placesAutocomplete('a', 'abc shop', SESSION);
    await capped.placesAutocomplete('b', 'abc shop', SESSION);
    await expect(capped.placesAutocomplete('c', 'abc shop', SESSION)).rejects.toMatchObject({ status: 429, response: { code: 'PLACES_DAILY_CAP' } });
    expect(DEFAULT_PLACES_DAILY_CAP).toBe(3000);
  });
});

describe('Find on Google: place details', () => {
  const place = {
    id: PLACE, formattedAddress: '12, 24th Main Rd, JP Nagar 8th Phase, Bengaluru, Karnataka 560076, India', location: { latitude: 12.8901, longitude: 77.5902 },
    addressComponents: [
      { longText: '12', types: ['street_number'] }, { longText: '24th Main Road', types: ['route'] }, { longText: 'JP Nagar 8th Phase', types: ['sublocality_level_1', 'sublocality'] },
      { longText: 'Bengaluru', types: ['locality'] }, { longText: '560076', types: ['postal_code'] },
    ],
  };
  beforeEach(() => {
    process.env.GOOGLE_PLACES_API_KEY = 'test-key-not-real';
    delete process.env.GOOGLE_PLACES_DAILY_CAP;
  });
  afterAll(() => delete process.env.GOOGLE_PLACES_API_KEY);

  it('asks for the Essentials fields only with the same session token and answers the address, the pin and a Maps link the auto-check can read', async () => {
    const g = google({ json: place });
    const out = await new TestMaps(g.fetch, dns).placeDetails('ca-1', PLACE, SESSION);
    expect(g.calls[0].init.method).toBe('GET');
    expect(g.calls[0].url).toBe(`https://places.googleapis.com/v1/places/${PLACE}?sessionToken=${SESSION}&languageCode=en&regionCode=IN`);
    expect(g.calls[0].url).not.toContain('test-key');
    expect(g.calls[0].init.headers['X-Goog-Api-Key']).toBe('test-key-not-real');
    expect(g.calls[0].init.headers['X-Goog-FieldMask']).toBe('id,formattedAddress,location,addressComponents');
    expect(out).toMatchObject({ placeId: PLACE, latitude: 12.8901, longitude: 77.5902, address: { shopNumber: '12', street: '24th Main Road', area: 'JP Nagar 8th Phase', pincode: '560076' } });
    expect(out.mapsLink).toBe(`https://www.google.com/maps/search/?api=1&query=12.8901,77.5902&query_place_id=${PLACE}`);
    // The existing parser reads the pin from that link (the business auto-check's Maps proof).
    const url = parseMapsUrl(out.mapsLink);
    expect(url && extractPin(url)).toMatchObject({ latitude: 12.8901, longitude: 77.5902 });
  });

  it('keeps an answer for an hour, so a repeat costs nothing', async () => {
    const g = google({ json: place });
    const maps = new TestMaps(g.fetch, dns);
    await maps.placeDetails('ca-1', PLACE, SESSION);
    await maps.placeDetails('ca-1', PLACE, SESSION);
    expect(g.calls).toHaveLength(1);
    maps.t += 61 * 60 * 1000;
    await maps.placeDetails('ca-1', PLACE, SESSION);
    expect(g.calls).toHaveLength(2);
  });

  it('key unset → 503 PLACES_OFF; a Google failure → 502; bad ids and tokens → 400; 60 a day per staff member', async () => {
    const maps = new TestMaps(google({ json: place }).fetch, dns);
    await expect(maps.placeDetails('ca-1', 'bad id!', SESSION)).rejects.toMatchObject({ status: 400 });
    await expect(maps.placeDetails('ca-1', PLACE, 'nope')).rejects.toMatchObject({ status: 400 });
    await expect(new TestMaps(google({ status: 500 }).fetch, dns).placeDetails('ca-1', PLACE, SESSION)).rejects.toMatchObject({ status: 502 });
    delete process.env.GOOGLE_PLACES_API_KEY;
    await expect(maps.placeDetails('ca-1', PLACE, SESSION)).rejects.toMatchObject({ status: 503, response: { code: 'PLACES_OFF' } });
    process.env.GOOGLE_PLACES_API_KEY = 'test-key-not-real';
    const many = new TestMaps(google({ json: place }).fetch, dns);
    for (let i = 0; i < DETAILS_PER_DAY; i += 1) {
      many.t += 7_000;
      await many.placeDetails('ca-9', `ChIJ${String(i).padStart(12, 'x')}`, SESSION);
    }
    many.t += 7_000;
    await expect(many.placeDetails('ca-9', 'ChIJother0000000000', SESSION)).rejects.toMatchObject({ status: 429 });
  });
});
