import { BadRequestException } from '@nestjs/common';
import { caseText, momentValue, onlyKeys, uuidValue } from './case-text';
import { CASE_TEXT_MAX } from './hr-case-limits';

describe('case text', () => {
  const text = (v: unknown, required = true) => caseText(v, 'Summary', { required });

  it('trims, and keeps short job text', () => {
    expect(text('  Left the floor without telling the team lead  ')).toBe('Left the floor without telling the team lead');
  });

  it('is required or empty by choice', () => {
    expect(() => text('')).toThrow(BadRequestException);
    expect(() => text(undefined)).toThrow(BadRequestException);
    expect(text('', false)).toBeNull();
    expect(text(null, false)).toBeNull();
  });

  it('is 3 to 300 characters, and text only', () => {
    expect(() => text('ab')).toThrow(BadRequestException);
    expect(text('a'.repeat(CASE_TEXT_MAX))).toHaveLength(CASE_TEXT_MAX);
    expect(() => text('a'.repeat(CASE_TEXT_MAX + 1))).toThrow(BadRequestException);
    expect(() => text(12345)).toThrow(BadRequestException);
    expect(() => text({ a: 1 })).toThrow(BadRequestException);
  });

  it('refuses an Aadhaar-shaped number, a phone number and an email address', () => {
    expect(() => text('see 1234 5678 9012 for details')).toThrow(/Aadhaar/);
    expect(() => text('number 123456789012 here')).toThrow(/Aadhaar/);
    expect(() => text('call 98765 43210 about it')).toThrow(/phone/);
    expect(() => text('call +91 98765-43210 about it')).toThrow(/phone/);
    expect(() => text('write to a@b.example')).toThrow(/email/);
    expect(text('Missed 3 days in a row')).toBe('Missed 3 days in a row');
  });
});

describe('body helpers', () => {
  it('reads ids, moments and refuses unknown keys', () => {
    expect(uuidValue('0b3f6a1e-5c3a-4a53-9a8e-1f1f1f1f1f1f', 'x')).toBeTruthy();
    expect(() => uuidValue('nope', 'x')).toThrow(BadRequestException);
    expect(momentValue('2026-12-28T10:00:00Z', 'x').toISOString()).toBe('2026-12-28T10:00:00.000Z');
    expect(() => momentValue('tomorrow-ish', 'x')).toThrow(BadRequestException);
    expect(() => momentValue(5, 'x')).toThrow(BadRequestException);
    expect(() => onlyKeys({ a: 1, b: 2 }, ['a'])).toThrow(/Cannot set: b/);
    expect(() => onlyKeys({ a: 1 }, ['a'])).not.toThrow();
  });
});
