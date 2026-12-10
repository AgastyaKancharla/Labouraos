import { assertPayPair, istMonth } from './joiner-rules';

describe('joiner rules', () => {
  it('accepts probation pay at or below the confirmed pay', () => {
    expect(assertPayPair(1200000, 1800000)).toEqual({ probationPaise: 1200000, confirmedPaise: 1800000 });
    expect(assertPayPair(1500000, 1500000)).toEqual({ probationPaise: 1500000, confirmedPaise: 1500000 });
  });
  it('refuses a probation pay above the confirmed pay, odd paise and non-numbers', () => {
    expect(() => assertPayPair(1800000, 1200000)).toThrow();
    expect(() => assertPayPair(1200050, 1800000)).toThrow();
    expect(() => assertPayPair('1200000', 1800000)).toThrow();
    expect(() => assertPayPair(0, 1800000)).toThrow();
  });
  it('takes the month from the joining day', () => {
    expect(istMonth(new Date('2026-12-14T00:00:00.000Z'))).toBe('2026-12');
  });
});
