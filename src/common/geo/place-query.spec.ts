import { inKarnataka, placeQuery } from './place-query';

describe('what to ask the map for, from the words a person typed', () => {
  it.each([
    ['Nagarbhavi, Bangalore', 'Nagarbhavi, Bengaluru, Karnataka'],
    ['Mysore', 'Mysore, Karnataka'],
    ['Agrahara, Mysore', 'Agrahara, Mysore, Karnataka'],
    ['Hubli, Bangalore', 'Hubli, Karnataka'],
    ['Bagalkot, any area in Bangalore', 'Bagalkot, Karnataka'],
    ['Chitradurga, wants Bengaluru', 'Chitradurga, Karnataka'],
    ['Tiptur, Karnataka (willing to relocate to Bengaluru)', 'Tiptur, Karnataka'],
    ['HBR Layout, Bengaluru (open to Raichur, Koppal)', 'HBR Layout, Bengaluru, Karnataka'],
    ['Vijayanagar, Basaveshwarnagar, Chandralayout, Rajajinagar', 'Vijayanagar, Karnataka'],
    ['Gadag district, village near Laxmeshwar; open to Bengaluru', 'Gadag district, village near Laxmeshwar, Karnataka'],
    ['Udupi/Mangaluru', 'Udupi, Mangaluru, Karnataka'],
  ])('%s', (typed, asked) => expect(placeQuery(typed)).toBe(asked));

  it.each(['Bangalore', 'Bengaluru city', 'North Bengaluru', 'Bengaluru, Karnataka', 'Anywhere in Bangalore', 'Anywhere, can relocate', 'Bangalore, any area', 'Bangalore or Mysore', 'village', '', null])('%s is no place to pin', (typed) => {
    expect(placeQuery(typed)).toBeNull();
  });

  it('a hit outside Karnataka is not used', () => {
    expect(inKarnataka({ latitude: 12.97, longitude: 77.59 })).toBe(true);
    expect(inKarnataka({ latitude: 28.6, longitude: 77.2 })).toBe(false);
  });
});
