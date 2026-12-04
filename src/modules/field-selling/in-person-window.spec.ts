import { inPersonStartWindow, insideInPersonWindow, isInPersonType } from './in-person-window';

const policy = { walkInStart: '10:30', walkInEnd: '18:00' };

describe('in-person interview times (4 Dec: walk-in hours, §6)', () => {
  it('starts from the walk-in start; the hour-long interview ends by the walk-in end', () => {
    expect(inPersonStartWindow(policy)).toEqual({ from: '10:30', to: '17:00' });
  });

  it('refuses a time outside the walk-in hours (the 9 PM seen on 4 Dec, and early morning)', () => {
    expect(insideInPersonWindow('21:00', policy)).toBe(false);
    expect(insideInPersonWindow('18:00', policy)).toBe(false);
    expect(insideInPersonWindow('17:15', policy)).toBe(false);
    expect(insideInPersonWindow('09:00', policy)).toBe(false);
    expect(insideInPersonWindow('10:15', policy)).toBe(false);
  });

  it('accepts a time inside them, both ends included', () => {
    expect(insideInPersonWindow('10:30', policy)).toBe(true);
    expect(insideInPersonWindow('12:00', policy)).toBe(true);
    expect(insideInPersonWindow('17:00', policy)).toBe(true);
  });

  it('follows the Settings (PricingPolicy), never fixed numbers', () => {
    expect(inPersonStartWindow({ walkInStart: '09:00', walkInEnd: '20:00' })).toEqual({ from: '09:00', to: '19:00' });
    expect(insideInPersonWindow('19:00', { walkInStart: '09:00', walkInEnd: '20:00' })).toBe(true);
  });

  it('unusable times or text refuse rather than allow', () => {
    expect(inPersonStartWindow({ walkInStart: '17:30', walkInEnd: '18:00' })).toBeNull();
    expect(insideInPersonWindow('12:00', { walkInStart: 'x', walkInEnd: '18:00' })).toBe(false);
    expect(insideInPersonWindow('', policy)).toBe(false);
    expect(insideInPersonWindow('12:00 PM', policy)).toBe(false);
  });

  it('only at the shop and at the Laboura office are in person (phone keeps the calling hours; a walk-in is the window itself)', () => {
    expect(isInPersonType('at_shop')).toBe(true);
    expect(isInPersonType('laboura_office')).toBe(true);
    expect(isInPersonType('phone')).toBe(false);
    expect(isInPersonType('walk_in')).toBe(false);
  });
});
