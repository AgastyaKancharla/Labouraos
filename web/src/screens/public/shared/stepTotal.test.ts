import { stepTotal, targetStep } from './registration';
import { openStatus } from './testData';

describe('stepTotal (owner, 21 Dec 2026)', () => {
  it('shows four, or three on the free link, with the selfie and ID check on', () => {
    expect(stepTotal({})).toBe(4);
    expect(stepTotal({ paymentOnLink: true, selfieIdRequired: true })).toBe(4);
    expect(stepTotal({ paymentOnLink: false })).toBe(3);
  });
  it('with them off: one step on the free link, two on the payment link', () => {
    expect(stepTotal({ paymentOnLink: false, selfieIdRequired: false })).toBe(1);
    expect(stepTotal({ selfieIdRequired: false })).toBe(2);
    expect(stepTotal({ paymentOnLink: true, selfieIdRequired: false })).toBe(2);
  });
  it('an under-18 stop before payment still holds at consent', () => {
    expect(targetStep(openStatus({ currentStep: 'payment', stopped: 'under_18', selfieIdRequired: false }))).toBe('consent');
  });
});
