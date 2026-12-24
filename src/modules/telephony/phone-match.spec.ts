import { phoneMatchWhere } from './phone-match';
import { tenDigits } from './inbound-call-router.service';

type Where = { in: string[] } | { endsWith: string };
const matches = (stored: string, where: Where) => ('in' in where ? where.in.includes(stored) : stored.endsWith(where.endsWith));
const oldMatches = (stored: string, caller: string) => stored.endsWith(tenDigits(caller));

/**
 * The app stores every Indian mobile as +91XXXXXXXXXX (parseIndianMobile on every write). Seeds and specs
 * store the same. The old `endsWith` look-up and the new exact-variants look-up must find the same row.
 */
describe('phoneMatchWhere finds the same stored row as the old endsWith look-up', () => {
  const ten = '9876543210';
  const stored = `+91${ten}`;
  const spellings = [`+91${ten}`, `91${ten}`, `0${ten}`, ten, `+91 98765 43210`, `+91-98765-43210`, ` ${ten} `];

  it.each(spellings)('caller typed %j finds the row saved as +91 and 10 digits', (caller) => {
    expect(matches(stored, phoneMatchWhere(caller))).toBe(true);
    expect(oldMatches(stored, caller)).toBe(true);
  });

  it.each(['+919876543211', '+918876543210', '+9198765432', '+910000000000'])('neither finds another number %j', (other) => {
    for (const caller of spellings) {
      expect(matches(other, phoneMatchWhere(caller))).toBe(false);
      expect(oldMatches(other, caller)).toBe(false);
    }
  });

  it.each([`91${ten}`, `0${ten}`, ten])('also finds a row stored in the older format %j', (legacy) => {
    for (const caller of spellings) {
      expect(matches(legacy, phoneMatchWhere(caller))).toBe(oldMatches(legacy, caller));
    }
  });

  it('keeps the suffix match for a number that is not an Indian mobile (landline)', () => {
    expect(phoneMatchWhere('04412345678')).toEqual({ endsWith: '4412345678' });
    expect(matches('04412345678', phoneMatchWhere('04412345678'))).toBe(true);
    expect(matches('+914412345678', phoneMatchWhere('04412345678'))).toBe(true);
  });

  it('asks for the four exact spellings of a mobile, so the phone index can be used', () => {
    expect(phoneMatchWhere('98765 43210')).toEqual({ in: [`+91${ten}`, ten, `91${ten}`, `0${ten}`] });
  });
});
