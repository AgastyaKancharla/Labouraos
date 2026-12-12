import { describe, expect, it } from 'vitest';
import { MAX_OPENING_PAY_PAISE, validatePayRange } from './payRange';

describe('validatePayRange (the same limits the server checks)', () => {
  it('accepts a normal range, equal ends and the limit itself', () => {
    expect(validatePayRange(1_800_000, 2_200_000)).toEqual({});
    expect(validatePayRange(2_000_000, 2_000_000)).toEqual({});
    expect(validatePayRange(100, MAX_OPENING_PAY_PAISE)).toEqual({});
  });
  it('asks for both amounts', () => {
    expect(validatePayRange(null, null)).toEqual({ min: 'Enter the lowest monthly pay', max: 'Enter the highest monthly pay' });
  });
  it('refuses zero and anything over ₹10,00,000', () => {
    expect(validatePayRange(0, 100).min).toBe('The lowest monthly pay must be more than ₹0');
    expect(validatePayRange(100, MAX_OPENING_PAY_PAISE + 1).max).toBe('The highest monthly pay cannot be more than ₹10,00,000');
  });
  it('refuses a lowest pay above the highest', () => {
    expect(validatePayRange(300, 200)).toEqual({ min: 'The lowest pay cannot be more than the highest' });
  });
});
