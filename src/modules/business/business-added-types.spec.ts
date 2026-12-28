import { BusinessService } from './business.service';

describe('Added business types (owner, 28 Dec 2026)', () => {
  it('offers each typed type once, ignoring case and spaces', async () => {
    const findMany = jest.fn().mockResolvedValue(
      ['Flower shop', 'flower  Shop ', 'Art studio', '  ', null].map((businessTypeOther) => ({ businessTypeOther })),
    );
    const service = Object.assign(Object.create(BusinessService.prototype), { prisma: { business: { findMany } } }) as BusinessService;
    await expect(service.addedBusinessTypes()).resolves.toEqual(['Art studio', 'Flower shop']);
  });
});
