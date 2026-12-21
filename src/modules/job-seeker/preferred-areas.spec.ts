import { MAX_PREFERRED_AREAS, normalisePreferredAreas } from './preferred-areas';

/** Owner, 21 Dec 2026: up to 3 preferred work areas, saved by their names in our Area list. */
describe('normalisePreferredAreas', () => {
  const rows = [
    { name: 'Banashankari', nameKey: 'banashankari' }, { name: 'JP Nagar', nameKey: 'jp nagar' },
    { name: 'Jayanagar', nameKey: 'jayanagar' }, { name: 'BTM Layout', nameKey: 'btm layout' },
  ];
  const prisma = { area: { findMany: jest.fn(async ({ where }: { where: { nameKey: { in: string[] } } }) => rows.filter((r) => where.nameKey.in.includes(r.nameKey))) } } as never;

  it('nothing given is an empty list (every job seeker saved before this keeps working)', async () => {
    expect(await normalisePreferredAreas(prisma, undefined)).toEqual([]);
    expect(await normalisePreferredAreas(prisma, null)).toEqual([]);
    expect(await normalisePreferredAreas(prisma, [])).toEqual([]);
  });

  it('returns the names as they are in our list, in the order given, ignoring case and spaces', async () => {
    expect(await normalisePreferredAreas(prisma, ['  jp   NAGAR', 'banashankari'])).toEqual(['JP Nagar', 'Banashankari']);
  });

  it('allows exactly 3, refuses a 4th, a repeat, a blank, an unknown area and a non-list', async () => {
    expect(MAX_PREFERRED_AREAS).toBe(3);
    expect(await normalisePreferredAreas(prisma, ['Banashankari', 'JP Nagar', 'Jayanagar'])).toHaveLength(3);
    await expect(normalisePreferredAreas(prisma, ['Banashankari', 'JP Nagar', 'Jayanagar', 'BTM Layout'])).rejects.toThrow(/at most 3/);
    await expect(normalisePreferredAreas(prisma, ['JP Nagar', 'jp nagar'])).rejects.toThrow(/twice/);
    await expect(normalisePreferredAreas(prisma, ['  '])).rejects.toThrow(/empty/);
    await expect(normalisePreferredAreas(prisma, ['Atlantis'])).rejects.toThrow(/not in our area list/);
    await expect(normalisePreferredAreas(prisma, 'JP Nagar')).rejects.toThrow(/list/);
  });
});
