import { describe, expect, it } from 'vitest';
import { payNeedsCheck } from './payWarning';

describe('payNeedsCheck', () => {
  it('flags monthly above Rs 1,00,000 and daily below Rs 300', () => {
    expect(payNeedsCheck(1_800_000, 2_500_000, 'monthly')).toBe(false);
    expect(payNeedsCheck(1_800_000, 15_000_000, 'monthly')).toBe(true);
    expect(payNeedsCheck(1_500, 3_000, 'daily')).toBe(true);
    expect(payNeedsCheck(70_000, 90_000, 'daily')).toBe(false);
  });
});
