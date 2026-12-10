import { INTERVIEW_QUESTIONS, parseInterview, settlementStatusForHr } from './staff-exit';

describe('exit interview and the settlement status HR sees', () => {
  const key = INTERVIEW_QUESTIONS[0].key;
  it('accepts fixed question keys with ratings 1 to 5 and a short comment', () => {
    expect(parseInterview({ answers: { [key]: 4 }, comment: ' Good team ' })).toEqual({ answers: { [key]: 4 }, comment: 'Good team' });
    expect(parseInterview({ answers: {} })).toEqual({ answers: {}, comment: null });
  });
  it('refuses unknown questions, bad ratings, long comments and numbers', () => {
    expect(() => parseInterview({ answers: { nope: 3 } })).toThrow(/Unknown question/);
    expect(() => parseInterview({ answers: { [key]: 6 } })).toThrow(/1 to 5/);
    expect(() => parseInterview({ answers: { [key]: 2.5 } })).toThrow(/1 to 5/);
    expect(() => parseInterview({ answers: {}, comment: 'x'.repeat(301) })).toThrow(/300/);
    expect(() => parseInterview({ answers: {}, comment: 'call me on 9876543210' })).toThrow(/number/);
    expect(() => parseInterview({ answers: {}, comment: '1234 5678 9012' })).toThrow(/number/);
    expect(() => parseInterview({ answers: {}, other: 1 })).toThrow(/Cannot set/);
    expect(() => parseInterview('x')).toThrow();
  });
  it('maps the stored settlement status to HR words, and nothing to not started', () => {
    expect(settlementStatusForHr(undefined)).toBe('not_started');
    expect(settlementStatusForHr('draft')).toBe('prepared');
    expect(settlementStatusForHr('approved')).toBe('approved');
    expect(settlementStatusForHr('paid')).toBe('paid');
  });
});
