import { describe, expect, it } from 'vitest';
import { formatMinutes } from './RegistrationsTab';

describe('formatMinutes', () => {
  it('reads minutes, hours and days; dash when unknown', () => {
    expect(formatMinutes(null)).toBe('—');
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(190)).toBe('3 h 10 min');
    expect(formatMinutes(60 * 24 * 5)).toBe('5 days');
  });
});
