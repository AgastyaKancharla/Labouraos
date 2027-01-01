import { PINS_PER_RUN, PlacePinService } from './place-pin.service';

/** Owner, 1 Jan 2027: people whose area is only in words are put on the map. */
describe('PlacePinService', () => {
  const person = (code: string, locality: string) => ({ id: `id-${code}`, code, locality });
  function setup(people: object[], find: (q: string) => unknown, tried: object[] = []) {
    const prisma = {
      jobSeeker: { findMany: jest.fn().mockResolvedValue(people), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      auditLog: { findMany: jest.fn().mockResolvedValue(tried) },
    };
    const maps = { findPlace: jest.fn(async (q: string) => find(q)) };
    const audit = { log: jest.fn() };
    return { prisma, maps, audit, service: new PlacePinService(prisma as never, maps as never, audit as never) };
  }
  const nagarbhavi = { place: { latitude: 12.96, longitude: 77.51 }, reached: true };

  it('asks with the area only and saves the place while there is still none', async () => {
    const t = setup([person('JS-1', 'Nagarbhavi, Bangalore'), person('JS-2', 'Bangalore')], () => nagarbhavi);
    await expect(t.service.sweep()).resolves.toEqual({ placed: 1, notFound: 0 });
    expect(t.maps.findPlace.mock.calls).toEqual([['Nagarbhavi, Bengaluru, Karnataka']]);
    expect(t.prisma.jobSeeker.updateMany).toHaveBeenCalledWith({ where: { id: 'id-JS-1', latitude: null, locality: 'Nagarbhavi, Bangalore' }, data: { latitude: 12.96, longitude: 77.51 } });
  });

  it('not found or outside Karnataka: nothing is saved and the same words are not asked again', async () => {
    const first = setup([person('JS-1', 'Xyzzy'), person('JS-2', 'Hoodi')], (q) => ({ place: q.startsWith('Hoodi') ? { latitude: 28.6, longitude: 77.2 } : null, reached: true }));
    await expect(first.service.sweep()).resolves.toEqual({ placed: 0, notFound: 2 });
    expect(first.prisma.jobSeeker.updateMany).not.toHaveBeenCalled();
    const again = setup([person('JS-1', 'Xyzzy')], () => nagarbhavi, [{ entityCode: 'JS-1', after: first.audit.log.mock.calls[0][0].after }]);
    await expect(again.service.sweep()).resolves.toEqual({ placed: 0, notFound: 0 });
    expect(again.maps.findPlace).not.toHaveBeenCalled();
  });

  it('the map service is down: stops, and nobody is marked as not found', async () => {
    const t = setup([person('JS-1', 'Hoodi'), person('JS-2', 'Anekal')], () => ({ place: null, reached: false }));
    await expect(t.service.sweep()).resolves.toEqual({ placed: 0, notFound: 0 });
    expect(t.maps.findPlace).toHaveBeenCalledTimes(1);
    expect(t.audit.log).not.toHaveBeenCalled();
  });

  it('a few people a run', async () => {
    const t = setup(Array.from({ length: 40 }, (_, i) => person(`JS-${i}`, 'Hoodi')), () => nagarbhavi);
    await expect(t.service.sweep()).resolves.toMatchObject({ placed: PINS_PER_RUN });
  });
});
