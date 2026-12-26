import { shopAddressFrom } from './shop-address';

describe('the one-line address of a business that gave only the parts', () => {
  it('joins what is there, in the order a person looks for it', () => {
    expect(shopAddressFrom({ shopNumber: ' 12 ', street: '4th Cross', landmark: 'Near the bus stand', locality: 'Jayanagar', pincode: '560041' }))
      .toBe('12, 4th Cross, Near the bus stand, Jayanagar, 560041');
    expect(shopAddressFrom({ street: '4th Cross', landmark: ' ', locality: 'Jayanagar', pincode: null })).toBe('4th Cross, Jayanagar');
  });
  it('an area alone is not an address', () => expect(shopAddressFrom({ locality: 'Jayanagar', pincode: '560041' })).toBeNull());
});
