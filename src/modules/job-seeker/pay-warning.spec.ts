import { payWarning } from './pay-warning';

describe('payWarning', () => {
  it('flags a monthly pay above ₹1,00,000 and a daily pay below ₹300, nothing else', () => {
    expect(payWarning(2_000_000, 2_500_000, 'monthly')).toBeNull();
    expect(payWarning(10_000_000, 10_000_000, 'monthly')).toBeNull();
    expect(payWarning(1_800_000, 15_000_000, 'monthly')).toBe('check_this_pay');
    expect(payWarning(1_800_000, 2_000_000, null)).toBeNull();
    expect(payWarning(1_500, 3_000, 'daily')).toBe('check_this_pay');
    expect(payWarning(70_000, 90_000, 'daily')).toBeNull();
    expect(payWarning(0, 0, 'daily')).toBeNull();
  });
});
