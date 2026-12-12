import { describe, expect, it } from 'vitest';
import { fieldError } from './index';

describe('C2-13: pricing form checks (CEO check 5 Dec 2026)', () => {
  it('a fee or GST percentage is 0–100; times and empty values are checked too', () => {
    const fee = { key: 'placementFeePercent', label: '%', kind: 'int' as const };
    expect(fieldError(fee, 15)).toBeNull();
    expect(fieldError(fee, 100)).toBeNull();
    expect(fieldError(fee, 101)).toBe('Between 0 and 100');
    expect(fieldError(fee, -3)).toBe('Cannot be below 0');
    expect(fieldError(fee, NaN)).toBe('Type a number');
    expect(fieldError({ key: 'maxHits', label: 'Hits', kind: 'int' }, 500)).toBeNull();
    expect(fieldError({ key: 'shiftStart', label: 'Start', kind: 'time' }, '09:30')).toBeNull();
    expect(fieldError({ key: 'shiftStart', label: 'Start', kind: 'time' }, '9')).toBe('Pick a time');
  });

  it('menstrual leave is 0 (off), 1 or 2 a month', () => {
    const f = { key: 'menstrualLeavePerMonth', label: 'Menstrual a month', kind: 'int' as const, max: 2 };
    expect(fieldError(f, 0)).toBeNull();
    expect(fieldError(f, 2)).toBeNull();
    expect(fieldError(f, 3)).toBe('Between 0 and 2');
  });
});
