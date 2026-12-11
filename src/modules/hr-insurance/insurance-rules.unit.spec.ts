import { BadRequestException } from '@nestjs/common';
import { daysUntil, parseMemberRef, parseNomineeName, parsePolicyNumber, parseSumInsuredPaise, renewalDue } from './insurance-rules';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('insurance rules', () => {
  it('reminds 30 days before renewal, not 31, and keeps reminding once overdue', () => {
    const today = d('2027-01-01');
    expect(daysUntil(d('2027-01-31'), today)).toBe(30);
    expect(renewalDue('active', d('2027-01-31'), today)).toBe(true);
    expect(renewalDue('active', d('2027-02-01'), today)).toBe(false);
    expect(renewalDue('active', d('2026-12-20'), today)).toBe(true);
    expect(renewalDue('ended', d('2027-01-10'), today)).toBe(false);
  });
  it('refuses a phone or Aadhaar-like nominee and keeps a normal name', () => {
    expect(parseNomineeName('  Lakshmi Devi ')).toBe('Lakshmi Devi');
    expect(() => parseNomineeName('9876543210')).toThrow(BadRequestException);
    expect(() => parseNomineeName('Lakshmi 1234 5678 9012')).toThrow(BadRequestException);
    expect(() => parseNomineeName('A')).toThrow(BadRequestException);
  });
  it('checks policy number, member reference and sum insured', () => {
    expect(parsePolicyNumber('GPA/2027-001')).toBe('GPA/2027-001');
    expect(() => parsePolicyNumber('ab')).toThrow(BadRequestException);
    expect(() => parsePolicyNumber('has space1')).toThrow(BadRequestException);
    expect(parseMemberRef('M-123')).toBe('M-123');
    expect(parseSumInsuredPaise(50_000_000)).toBe(50_000_000);
    expect(() => parseSumInsuredPaise(50_000_050)).toThrow(BadRequestException);
    // No business ceiling (owner): a large amount that fits the column is fine; only a number the column cannot hold is refused.
    expect(parseSumInsuredPaise(2_000_000_000)).toBe(2_000_000_000);
    expect(() => parseSumInsuredPaise(2_147_483_700)).toThrow(BadRequestException);
    expect(() => parseSumInsuredPaise('5')).toThrow(BadRequestException);
  });
});
