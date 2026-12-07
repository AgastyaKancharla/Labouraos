import { customerInterviewType } from './customer-interview-type';

/** Interview type in the Laboura app (owner, 7 Dec 2026): in person or by phone, from the stored type. */
describe('customerInterviewType', () => {
  it('maps the booked types', () => {
    expect(customerInterviewType('phone')).toBe('phone');
    expect(customerInterviewType('in_shop_call')).toBe('phone');
    expect(customerInterviewType('at_shop')).toBe('in_person');
    expect(customerInterviewType('walk_in')).toBe('in_person');
    expect(customerInterviewType('laboura_office')).toBe('in_person');
  });

  it('an older booking with no type: in person for a walk-in vacancy, else unknown', () => {
    expect(customerInterviewType(null, 'walk_in')).toBe('in_person');
    expect(customerInterviewType(null, 'scheduled')).toBeNull();
    expect(customerInterviewType(undefined, null)).toBeNull();
  });

  it('an unknown stored value is never guessed', () => {
    expect(customerInterviewType('video', 'walk_in')).toBeNull();
  });
});
