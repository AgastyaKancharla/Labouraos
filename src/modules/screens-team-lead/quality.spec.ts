import { QUALITY_CHECKLIST, scoreOf } from './quality';

describe('call quality checklist', () => {
  it('has the six checks from the design and scores out of 100', () => {
    expect(QUALITY_CHECKLIST).toHaveLength(6);
    expect(scoreOf([true, true, true, true, true, false])).toBe(83);
    expect(scoreOf([true, true, true, true, true, true])).toBe(100);
    expect(scoreOf([false, false, false, false, false, false])).toBe(0);
    expect(scoreOf([])).toBe(0);
  });
});

import { CRITICAL_ITEMS, QUALITY_GROUPS, QUALITY_QUESTIONS, QualityFormError, bandOf, containsPhoneNumber, parseAnswers, parseCritical, scoreAudit, type Answer } from './quality';

const answersOf = (value: Answer, over: Record<string, Answer> = {}) => ({ ...Object.fromEntries(QUALITY_QUESTIONS.map((q) => [q.key, value])), ...over }) as Record<string, Answer>;

describe('call audit form v2', () => {
  it('is worth 100 points in 5 groups with 9 critical items, and each group adds up', () => {
    expect(QUALITY_QUESTIONS.reduce((s, q) => s + q.points, 0)).toBe(100);
    for (const g of QUALITY_GROUPS) expect(QUALITY_QUESTIONS.filter((q) => q.group === g.key).reduce((s, q) => s + q.points, 0)).toBe(g.points);
    expect(CRITICAL_ITEMS.map((c) => c.key)).toEqual(['X1', 'X2', 'X3', 'X4', 'X5', 'X6', 'X7', 'X8', 'X9']);
    expect(new Set(QUALITY_QUESTIONS.map((q) => q.key)).size).toBe(QUALITY_QUESTIONS.length);
  });

  it('all Yes is 100, Partly is half, No is 0, Not needed is left out', () => {
    expect(scoreAudit(answersOf('yes')).score).toBe(100);
    expect(scoreAudit(answersOf('no', { A1: 'yes' })).score).toBe(4);
    expect(scoreAudit(answersOf('yes', { A1: 'partly' })).score).toBe(98);
    const na = scoreAudit(answersOf('yes', { B3: 'na', C1: 'no' }));
    expect(na).toMatchObject({ earned: 83, possible: 93, score: 89 });
    expect(scoreAudit(answersOf('yes', { A1: 'na' })).score).toBe(100);
  });

  it('refuses a form where every question is Not needed', () => {
    expect(() => scoreAudit(answersOf('na'))).toThrow(QualityFormError);
  });

  it('a critical fail is FAIL and counts as 0', () => {
    const r = scoreAudit(answersOf('yes'), ['X1']);
    expect(r).toMatchObject({ score: 0, scoreWithoutFail: 100, criticalFail: true, band: 'fail' });
  });

  it('bands: 90 excellent, 80 good (the pass mark), 70 needs coaching, under 70 below standard', () => {
    expect([bandOf(90, false), bandOf(89, false), bandOf(80, false), bandOf(79, false), bandOf(70, false), bandOf(69, false), bandOf(100, true)]).toEqual([
      'excellent', 'good', 'good', 'needs_coaching', 'needs_coaching', 'below_standard', 'fail',
    ]);
  });

  it('reads answers by key and refuses unknown keys, missing answers and Partly where not allowed', () => {
    expect(parseAnswers(answersOf('yes'))).toHaveProperty('E4', 'yes');
    expect(() => parseAnswers({ ...answersOf('yes'), Q1: 'yes' })).toThrow(QualityFormError);
    const missing = answersOf('yes') as Record<string, string>;
    delete missing.D2;
    expect(() => parseAnswers(missing)).toThrow(QualityFormError);
    expect(() => parseAnswers(answersOf('yes', { C1: 'partly' }))).toThrow(QualityFormError);
    expect(() => parseAnswers(answersOf('yes', { A1: 'maybe' as Answer }))).toThrow(QualityFormError);
    expect(() => parseAnswers([])).toThrow(QualityFormError);
  });

  it('every critical item ticked needs a short comment', () => {
    expect(parseCritical(undefined, undefined)).toEqual({ fails: [], notes: {} });
    expect(parseCritical(['X2', 'X2'], { X2: ' promised a job ' })).toEqual({ fails: ['X2'], notes: { X2: 'promised a job' } });
    expect(() => parseCritical(['X2'], {})).toThrow(QualityFormError);
    expect(() => parseCritical(['X0'], { X0: 'a' })).toThrow(QualityFormError);
  });

  it('spots a phone number in a comment', () => {
    expect(containsPhoneNumber('call 9876543210 again')).toBe(true);
    expect(containsPhoneNumber('call +91 98765 43210')).toBe(true);
    expect(containsPhoneNumber('98765-43210')).toBe(true);
    expect(containsPhoneNumber('He said 30 days and 499 rupees')).toBe(false);
  });
});
