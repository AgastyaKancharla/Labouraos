import { parseAreas, tallyAreas } from './area-filter';

describe('area filter helpers', () => {
  it('parseAreas cleans a comma list, drops repeats under any case or spacing and caps at 20', () => {
    expect(parseAreas('JP Nagar, jp  nagar ,HSR Layout,,')).toEqual(['JP Nagar', 'HSR Layout']);
    expect(parseAreas(['BTM', 'btm', 5])).toEqual(['BTM']);
    expect(parseAreas(undefined)).toEqual([]);
    expect(parseAreas('x'.repeat(121))).toEqual([]);
    expect(parseAreas(Array.from({ length: 30 }, (_, i) => `Area ${i}`))).toHaveLength(20);
  });

  it('tallyAreas counts a person once per area and uses our list\'s spelling, else the most used one', () => {
    const list = new Map([['jp nagar', 'JP Nagar']]);
    const facets = tallyAreas(
      [['jp nagar', 'JP Nagar'], ['JP  NAGAR', 'HSR layout'], ['hsr Layout'], [null, ''], ['HSR layout']],
      list,
    );
    expect(facets).toEqual([
      { name: 'HSR layout', count: 3 },
      { name: 'JP Nagar', count: 2 },
    ]);
  });
});
