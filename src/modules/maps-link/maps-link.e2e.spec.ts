import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MAPS_DNS, MAPS_HTTP, MapsFetch } from './maps-link.service';

jest.setTimeout(120000);

/** POST /maps-link/resolve (17 Nov): field agents only; no real network in tests. */
describe('POST /maps-link/resolve', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = Date.now();
  const ids: string[] = [];
  const fetched: string[] = [];
  const fakeFetch: MapsFetch = async (url) => {
    fetched.push(url);
    if (url.startsWith('https://maps.app.goo.gl/')) {
      return { status: 302, headers: { get: () => 'https://www.google.com/maps/place/Shop/@12.9,77.6,17z/data=!3d12.9116!4d77.6101' }, json: async () => ({}) };
    }
    if (url.startsWith('https://places.googleapis.com/v1/places:autocomplete')) {
      return { status: 200, headers: { get: () => null }, json: async () => ({ suggestions: [{ placePrediction: { placeId: 'ChIJabcdefghij12345', structuredFormat: { mainText: { text: 'Annapoorna Mess' }, secondaryText: { text: 'JP Nagar, Bengaluru' } } } }] }) };
    }
    if (url.startsWith('https://places.googleapis.com/v1/places/')) {
      return { status: 200, headers: { get: () => null }, json: async () => ({ id: 'ChIJabcdefghij12345', formattedAddress: '12, 24th Main Rd, Bengaluru 560078', location: { latitude: 12.9063, longitude: 77.5857 }, addressComponents: [{ longText: '560078', types: ['postal_code'] }] }) };
    }
    if (url.includes('/search?')) {
      return {
        status: 200,
        headers: { get: () => null },
        json: async () => [{ lat: '12.9063', lon: '77.5857', display_name: '24th Main Road, JP Nagar, Bengaluru, 560078, India', address: { road: '24th Main Road', suburb: 'JP Nagar', city: 'Bengaluru', postcode: '560078' } }],
      };
    }
    return {
      status: 200,
      headers: { get: () => null },
      json: async () => ({ display_name: 'JP Nagar', address: { road: '24th Main Road', suburb: 'JP Nagar', city: 'Bengaluru', postcode: '560078' } }),
    };
  };

  const make = async (role: string) => {
    const s = await prisma.staff.create({
      data: { code: `ML-${role.slice(0, 2)}-${stamp}-${ids.length}`, name: `Maps ${role}`, email: `maps-${role}-${stamp}-${ids.length}@laboura.local`, passwordHash: 'x', role, status: 'active' },
    });
    ids.push(s.id);
    return s;
  };
  const post = (who: { id: string; role: string; code: string }, body: unknown) =>
    request(app.getHttpServer())
      .post('/maps-link/resolve')
      .set('Authorization', `Bearer ${jwt.sign({ sub: who.id, role: who.role, code: who.code, email: null })}`)
      .send(body as object);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MAPS_HTTP).useValue(fakeFetch)
      .overrideProvider(MAPS_DNS).useValue(async () => ['142.250.183.14'])
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    await prisma.staff.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  it('a field agent gets the pin and the address; other roles and no login are refused', async () => {
    const agent = await make('field_agent');
    const res = await post(agent, { url: 'Shop https://maps.app.goo.gl/XyZ123' }).expect(200);
    expect(res.body).toMatchObject({ latitude: 12.9116, longitude: 77.6101, placeName: 'Shop', shortLink: true, address: { street: '24th Main Road', area: 'JP Nagar', pincode: '560078' } });
    expect(fetched[0]).toBe('https://maps.app.goo.gl/XyZ123');
    expect(fetched[1]).toMatch(/^https:\/\/nominatim\.openstreetmap\.org\/reverse\?/);
    const bad = await post(agent, { url: 'https://example.com/maps/@12.9,77.6' }).expect(400);
    expect(bad.body.code ?? bad.body.details?.code).toBe('MAPS_LINK_INVALID');
    expect(fetched).toHaveLength(2);
    for (const role of ['call_agent', 'team_lead']) await post(await make(role), { url: 'https://maps.google.com/?q=12.9,77.6' }).expect(403);
    await request(app.getHttpServer()).post('/maps-link/resolve').send({ url: 'https://maps.google.com/?q=12.9,77.6' }).expect(401);
  });

  it('POST /maps-link/locate: every role that sets a pin gets an address, a link or coordinates read; Finance and no login are refused', async () => {
    const locate = (who: { id: string; role: string; code: string }, body: unknown) =>
      request(app.getHttpServer())
        .post('/maps-link/locate')
        .set('Authorization', `Bearer ${jwt.sign({ sub: who.id, role: who.role, code: who.code, email: null })}`)
        .send(body as object);
    const agent = await make('call_agent');
    const typed = await locate(agent, { text: '24th Main, JP Nagar' }).expect(200);
    expect(typed.body).toMatchObject({ latitude: 12.9063, longitude: 77.5857, source: 'address', matched: expect.stringContaining('JP Nagar') });
    const link = await locate(agent, { text: 'maps.app.goo.gl/XyZ123' }).expect(200);
    expect(link.body).toMatchObject({ latitude: 12.9116, longitude: 77.6101, source: 'link', shortLink: true });
    const coords = await locate(agent, { text: '12.9116, 77.6101' }).expect(200);
    expect(coords.body).toMatchObject({ latitude: 12.9116, longitude: 77.6101, source: 'coordinates' });
    for (const role of ['field_agent', 'team_lead', 'manager', 'ceo']) await locate(await make(role), { text: '12.95, 77.6' }).expect(200);
    const bad = await locate(agent, { text: 'https://example.com/maps/@12.9,77.6' }).expect(400);
    expect(bad.body.code ?? bad.body.details?.code).toBe('MAPS_LINK_INVALID');
    await locate(await make('finance'), { text: '12.95, 77.6' }).expect(403);
    await request(app.getHttpServer()).post('/maps-link/locate').send({ text: '12.95, 77.6' }).expect(401);
  });

  it('POST /maps-link/places/autocomplete and /details (20 Dec 2026): staff who set a pin only; Finance and the Quality Auditor refused; 401 without a login; off without a key', async () => {
    const SESSION = '3f2b8c1e-5d7a-4b9e-9a61-2c4d5e6f7a8b';
    const call = (path: string, who: { id: string; role: string; code: string } | null, body: unknown) => {
      const r = request(app.getHttpServer()).post(path);
      return (who ? r.set('Authorization', `Bearer ${jwt.sign({ sub: who.id, role: who.role, code: who.code, email: null })}`) : r).send(body as object);
    };
    const before = process.env.GOOGLE_PLACES_API_KEY;
    try {
      delete process.env.GOOGLE_PLACES_API_KEY;
      const agent = await make('call_agent');
      const off = await call('/maps-link/places/autocomplete', agent, { text: 'Annapoorna', sessionToken: SESSION }).expect(200);
      expect(off.body).toEqual({ enabled: false, suggestions: [] });
      const noKey = await call('/maps-link/places/details', agent, { placeId: 'ChIJabcdefghij12345', sessionToken: SESSION }).expect(503);
      expect(noKey.body.code ?? noKey.body.details?.code).toBe('PLACES_OFF');

      process.env.GOOGLE_PLACES_API_KEY = 'test-key-not-real';
      for (const role of ['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo']) {
        const who = await make(role);
        const found = await call('/maps-link/places/autocomplete', who, { text: 'Annapoorna', sessionToken: SESSION }).expect(200);
        expect(found.body.suggestions[0]).toEqual({ placeId: 'ChIJabcdefghij12345', name: 'Annapoorna Mess', secondary: 'JP Nagar, Bengaluru' });
        const chosen = await call('/maps-link/places/details', who, { placeId: 'ChIJabcdefghij12345', sessionToken: SESSION }).expect(200);
        expect(chosen.body).toMatchObject({ latitude: 12.9063, longitude: 77.5857, address: { pincode: '560078' } });
        expect(chosen.body.mapsLink).toContain('query_place_id=ChIJabcdefghij12345');
      }
      await call('/maps-link/places/autocomplete', agent, { text: 'ab', sessionToken: SESSION }).expect(400);
      await call('/maps-link/places/details', agent, { placeId: 'x', sessionToken: SESSION }).expect(400);
      for (const role of ['finance', 'quality_auditor', 'hr']) {
        const who = await make(role);
        await call('/maps-link/places/autocomplete', who, { text: 'Annapoorna', sessionToken: SESSION }).expect(403);
        await call('/maps-link/places/details', who, { placeId: 'ChIJabcdefghij12345', sessionToken: SESSION }).expect(403);
      }
      await call('/maps-link/places/autocomplete', null, { text: 'Annapoorna', sessionToken: SESSION }).expect(401);
      await call('/maps-link/places/details', null, { placeId: 'ChIJabcdefghij12345', sessionToken: SESSION }).expect(401);
    } finally {
      if (before === undefined) delete process.env.GOOGLE_PLACES_API_KEY;
      else process.env.GOOGLE_PLACES_API_KEY = before;
    }
  });
});
