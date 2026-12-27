import { GoogleTilesService, type TilesFetch } from './google-tiles.service';
import { CustomerMapService } from '../customer-account/customer-map.service';

class TestTiles extends GoogleTilesService {
  t = Date.UTC(2026, 11, 27);
  protected now() { return this.t; }
}
function google(session: number, tile = 200) {
  const calls: string[] = [];
  const fetch: TilesFetch = async (url) => {
    calls.push(url);
    const status = url.includes('createSession') ? session : url.includes('2dtiles') ? tile : 200;
    return {
      status,
      headers: { get: (name) => (name === 'content-type' ? 'image/png' : 'private, max-age=86400') },
      json: async () => (url.includes('createSession') ? { session: 'tok', expiry: String(Date.UTC(2027, 0, 10) / 1000) } : { copyright: 'Map data ©2026 Google' }),
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    };
  };
  return { fetch, calls };
}

describe("Google's map for the Laboura app", () => {
  const before = { ...process.env };
  beforeEach(() => {
    process.env.GOOGLE_PLACES_API_KEY = 'test-key-not-real';
    process.env.PUBLIC_APP_URL = 'https://app.example.test';
    delete process.env.GOOGLE_TILES_DAILY_CAP;
    delete process.env.MAP_TILES_URL;
  });
  afterAll(() => { process.env = before; });

  it('opens one session for many phones and gives the picture; the address the app gets never holds the key', async () => {
    const g = google(200);
    const tiles = new TestTiles(g.fetch);
    const maps = await Promise.all([1, 2, 3].map(() => new CustomerMapService(tiles).map()));
    expect(maps[0]).toEqual({ tiles: 'https://app.example.test/customer-api/v1/map-tiles/{z}/{x}/{y}', credit: 'Map data ©2026 Google', google: true });
    expect(JSON.stringify(maps)).not.toContain('test-key');
    expect(g.calls.filter((url) => url.includes('createSession'))).toHaveLength(1);
    expect(await tiles.tile(15, 23451, 15000)).toMatchObject({ type: 'image/png', cache: 'private, max-age=86400' });
  });

  it('API not switched on: the OpenStreetMap map, and Google is not asked again for ten minutes', async () => {
    const g = google(403);
    const tiles = new TestTiles(g.fetch);
    expect(await new CustomerMapService(tiles).map()).toMatchObject({ google: false, tiles: expect.stringContaining('openstreetmap') });
    await tiles.current();
    expect(g.calls).toHaveLength(1);
    tiles.t += 11 * 60_000;
    await tiles.current();
    expect(g.calls).toHaveLength(2);
  });

  it('no key, a wrong picture number and the daily cap give nothing; own MAP_TILES_URL wins', async () => {
    const g = google(200);
    const tiles = new TestTiles(g.fetch);
    for (const [z, x, y] of [[3, 0, 0], [20, 1, 1], [15, -1, 0], [15, 32768, 0], [15, 1.5, 0], [Number.NaN, 1, 1]]) expect(await tiles.tile(z, x, y)).toBeNull();
    expect(g.calls).toHaveLength(0);
    process.env.GOOGLE_TILES_DAILY_CAP = '1';
    expect(await tiles.tile(15, 1, 1)).not.toBeNull();
    expect(await tiles.tile(15, 1, 2)).toBeNull();
    expect(await tiles.current()).toBeNull();
    tiles.t += 24 * 60 * 60_000;
    expect(await tiles.current()).not.toBeNull();
    process.env.MAP_TILES_URL = 'https://maps.example.test/{z}/{x}/{y}.png';
    expect(await new CustomerMapService(tiles).map()).toMatchObject({ google: false, tiles: 'https://maps.example.test/{z}/{x}/{y}.png' });
    delete process.env.GOOGLE_PLACES_API_KEY;
    expect(await tiles.current()).toBeNull();
  });
});
