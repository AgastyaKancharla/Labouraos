import { namesAlike, oneSlipAway } from './similar-number';

describe('A number one typing slip away', () => {
  it('finds one digit different and two neighbours swapped, never the number itself', () => {
    const near = oneSlipAway('+919845012345');
    expect(near).toEqual(expect.arrayContaining(['9845012346', '9845112345', '9854012345', '8945012345']));
    expect(near).not.toContain('9845012345');
    expect(near).not.toContain('9845012399');
    expect(near.every((n) => /^[6-9]\d{9}$/.test(n))).toBe(true);
    expect(oneSlipAway('12345')).toEqual([]);
  });

  it('names alike by one word, not by a short or empty one', () => {
    expect(namesAlike('Meena Kumari', 'meena.k92')).toBe(true);
    expect(namesAlike('RAJU', 'Rajuk')).toBe(true);
    expect(namesAlike('Meena', 'Suresh')).toBe(false);
    expect(namesAlike('K', 'K')).toBe(false);
    expect(namesAlike('Meena', null)).toBe(false);
  });
});
