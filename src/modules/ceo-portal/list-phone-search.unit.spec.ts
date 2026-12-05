import { CeoBusinessesService } from './ceo-businesses.service';
import { CeoJobSeekersService } from './ceo-job-seekers.service';

/**
 * B9 (5 Dec): a Manager's or Team Lead's list search matches a phone only by the full number or the
 * last 4 digits; "JS-00001" or a partial run of digits never reaches the hidden phone. Only the CEO's
 * own list (phoneContains) keeps "contains".
 */
describe('list search and the hidden phone (B9, 5 Dec)', () => {
  const seekers = new CeoJobSeekersService({} as never, {} as never, {} as never, {} as never);
  const where = (search: string, phoneContains?: boolean) =>
    JSON.stringify(seekers['listWhere']({ range: {}, page: { page: 1, pageSize: 50, skip: 0 }, search, scope: { id: 'team' }, phoneContains }, { maxHits: 3 }));

  it('a code or partial digits never search the phone for a Team Lead or Manager', () => {
    for (const search of ['JS-00001', '00001', '876543', '98765432']) expect([search, where(search)]).toEqual([search, expect.not.stringContaining('"phone"')]);
  });

  it('the full number or exactly the last 4 still find the person', () => {
    expect(where('9876543210')).toContain('"phone":{"in"');
    expect(where('3210')).toContain('"phone":{"endsWith":"3210"}');
  });

  it('only the CEO\'s own list matches digits anywhere', () => {
    expect(where('876543', true)).toContain('"phone":{"contains":"876543"}');
    expect(where('6543', true)).toContain('"phone":{"contains":"6543"}');
    expect(where('JS-00001', true)).not.toContain('"phone"');
  });

  it('businesses follow the same rule', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const count = jest.fn().mockResolvedValue(0);
    const prisma = { business: { findMany, count } };
    const service = new CeoBusinessesService(prisma as never, {} as never);
    await service.listBusinesses({ range: {}, page: { page: 1, pageSize: 50, skip: 0 }, search: 'BZ-00013', businessScope: { id: 'team' } }).catch(() => undefined);
    expect(JSON.stringify(count.mock.calls[0]?.[0] ?? findMany.mock.calls[0]?.[0])).not.toContain('"phone"');
  });
});
