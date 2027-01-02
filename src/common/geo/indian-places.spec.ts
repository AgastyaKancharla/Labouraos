import { findPlaces, indianPlaces, placesAround } from './indian-places';

describe('the named areas of India (owner, 26 Dec 2026: a JP Nagar phase is not another)', () => {
  const eighth = { latitude: 12.88, longitude: 77.58 };

  it('every row reads as a name in India', () => {
    expect(indianPlaces().length).toBeGreaterThan(1000);
    for (const p of indianPlaces()) {
      expect(p.name.length).toBeGreaterThan(2);
      expect(p.latitude > 6 && p.latitude < 37.6 && p.longitude > 68 && p.longitude < 98).toBe(true);
      expect([1, 2, 3]).toContain(p.rank);
    }
  });

  it('"jp nagar" gives the area and its nine phases, however it is typed', () => {
    const names = findPlaces('J.P. nagar', eighth, 25).map((p) => p.name);
    expect(names[0]).toBe('JP Nagar');
    for (const n of ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th']) expect(names).toContain(`JP Nagar ${n} Phase`);
    expect(findPlaces('j', null, 25)).toEqual([]);
  });

  it('a bare "Sector 2" carries the name of the area around it', () => {
    expect(indianPlaces().some((p) => /^sector \d/i.test(p.name))).toBe(false);
    expect(findPlaces('HSR Layout Sector 2', null, 5)[0]?.name).toBe('HSR Layout Sector 2');
  });

  it('around the 8th phase: near areas come first, and the 1st phase is some kilometres away', () => {
    const around = placesAround(eighth, 5);
    expect(around.every((p) => p.km <= 5)).toBe(true);
    expect([...around].sort((a, b) => a.km - b.km)).toEqual(around);
    expect(around.find((p) => p.name === 'JP Nagar 1st Phase')!.km).toBeGreaterThan(3);
    expect(placesAround(eighth, 10).length).toBeGreaterThan(around.length);
  });
});
