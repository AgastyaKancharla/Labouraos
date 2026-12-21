import { CALL_METRICS, TargetMap, WeekSummary, computePoints, effectiveTarget, evaluatePass, judge, targetKey } from './scorecard-targets';
import { SCORECARD_START_YMD, elapsedWorkingDays, makeOffDay, officeMinutesBetween, probationDay, probationEnd, probationWeekOn, probationWeeks, scorecardStartYmd, workingDaysIn } from './scorecard-weeks';

/** Call agent scorecard rules (owner, 20-21 Dec 2026): probation weeks, targets against figures, points, pass rule, office time. */
describe('probation weeks', () => {
  it('joined Monday 21 Dec 2026: four Monday-Saturday weeks, probation ends Saturday 16 Jan', () => {
    const w = probationWeeks('2026-12-21');
    expect(w.map((x) => [x.startYmd, x.endYmd])).toEqual([
      ['2026-12-21', '2026-12-26'],
      ['2026-12-28', '2027-01-02'],
      ['2027-01-04', '2027-01-09'],
      ['2027-01-11', '2027-01-16'],
    ]);
    expect(probationEnd('2026-12-21')).toBe('2027-01-16');
  });

  it('week boundaries: Saturday is the last day of a week, Sunday still belongs to it, Monday starts the next', () => {
    expect(probationWeekOn('2026-12-21', '2026-12-26')?.index).toBe(1);
    expect(probationWeekOn('2026-12-21', '2026-12-27')?.index).toBe(1); // Sunday, no target of its own
    expect(probationWeekOn('2026-12-21', '2026-12-28')?.index).toBe(2);
    expect(probationWeekOn('2026-12-21', '2027-01-16')?.index).toBe(4);
    expect(probationWeekOn('2026-12-21', '2027-01-17')?.index).toBe(4); // the Sunday after week 4
    expect(probationWeekOn('2026-12-21', '2027-01-18')).toBeNull(); // calendar months from here
    expect(probationWeekOn('2026-12-21', '2026-12-20')).toBeNull(); // before joining
    expect(probationWeekOn(null, '2026-12-21')).toBeNull();
  });

  it('a mid-week joiner has a short week 1 that starts on his joining date', () => {
    const w = probationWeeks('2026-12-23'); // Wednesday
    expect(w[0].startYmd).toBe('2026-12-23');
    expect(w[0].endYmd).toBe('2026-12-26');
    expect(w[1].startYmd).toBe('2026-12-28');
    expect(probationEnd('2026-12-23')).toBe('2027-01-16');
    expect(probationWeekOn('2026-12-23', '2026-12-22')).toBeNull();
  });

  it('a Sunday joiner starts with the Monday after', () => {
    expect(probationWeeks('2026-12-20')[0].startYmd).toBe('2026-12-21');
  });

  it('day X of probation counts calendar days Monday-Saturday', () => {
    expect(probationDay('2026-12-21', '2026-12-21')).toEqual({ day: 1, of: 24 });
    expect(probationDay('2026-12-21', '2026-12-26')).toEqual({ day: 6, of: 24 });
    expect(probationDay('2026-12-21', '2026-12-28')).toEqual({ day: 7, of: 24 });
    expect(probationDay('2026-12-21', '2027-01-16')).toEqual({ day: 24, of: 24 });
    expect(probationDay('2026-12-21', '2027-02-01')).toBeNull();
  });

  it('working days: Sunday and a holiday are left out; a per-day target counts days elapsed', () => {
    const off = makeOffDay([0], new Set(['2026-12-25']));
    expect(workingDaysIn('2026-12-21', '2026-12-27', off)).toBe(5); // Mon-Sat minus Christmas
    const week = { startYmd: '2026-12-21', endYmd: '2026-12-26' };
    expect(elapsedWorkingDays(week, '2026-12-23', off)).toBe(3);
    expect(elapsedWorkingDays(week, '2026-12-30', off)).toBe(5); // finished week: all of it
    expect(elapsedWorkingDays(week, '2026-12-20', off)).toBe(5); // not started: the full week
  });
});

describe('scorecard start date (owner, 21 Dec 2026)', () => {
  it('is one named date: Monday 21 Dec 2026', () => {
    expect(SCORECARD_START_YMD).toBe('2026-12-21');
  });

  it('an agent who joined 16 Dec is in week 1 on Monday 21 Dec, not week 2', () => {
    const from = scorecardStartYmd('2026-12-16');
    expect(from).toBe('2026-12-21');
    expect(probationWeekOn(from, '2026-12-21')?.index).toBe(1);
    expect(probationWeekOn(from, '2026-12-26')?.index).toBe(1);
    expect(probationWeekOn(from, '2026-12-28')?.index).toBe(2);
    expect(probationEnd(from)).toBe('2027-01-16');
    // Without the start date he would already be in week 2: the bug this fixes.
    expect(probationWeekOn('2026-12-16', '2026-12-21')?.index).toBe(2);
  });

  it('18 Dec (Friday) and 17 Dec joiners also start on 21 Dec', () => {
    expect(scorecardStartYmd('2026-12-18')).toBe('2026-12-21');
    expect(scorecardStartYmd('2026-12-17')).toBe('2026-12-21');
    expect(scorecardStartYmd('2026-12-21')).toBe('2026-12-21');
  });

  it('an agent who joins 28 Dec has week 1 from 28 Dec (his own joining date counts)', () => {
    const from = scorecardStartYmd('2026-12-28');
    expect(from).toBe('2026-12-28');
    const w = probationWeeks(from);
    expect([w[0].startYmd, w[0].endYmd]).toEqual(['2026-12-28', '2027-01-02']);
    expect(probationWeekOn(from, '2026-12-23')).toBeNull();
    expect(probationWeekOn(from, '2026-12-28')?.index).toBe(1);
    expect(probationEnd(from)).toBe('2027-01-23');
  });
});

describe('office minutes', () => {
  const off = makeOffDay([0], new Set());
  const shift = { start: '09:30', end: '18:30' };
  const at = (ymd: string, hhmm: string) => new Date(Date.parse(`${ymd}T${hhmm}:00.000+05:30`));

  it('counts only minutes inside the shift', () => {
    expect(officeMinutesBetween(at('2026-12-23', '10:00'), at('2026-12-23', '10:04'), shift, off)).toBe(4);
    expect(officeMinutesBetween(at('2026-12-23', '10:00'), at('2026-12-23', '10:20'), shift, off)).toBe(20);
  });

  it('a chat arriving before the shift counts from the shift start', () => {
    expect(officeMinutesBetween(at('2026-12-23', '07:30'), at('2026-12-23', '09:33'), shift, off)).toBe(3);
  });

  it('the night and a Sunday are not office time', () => {
    // Saturday 18:25 to Monday 09:35: 5 + 5 office minutes.
    expect(officeMinutesBetween(at('2026-12-26', '18:25'), at('2026-12-28', '09:35'), shift, off)).toBe(10);
  });
});

describe('targets against figures', () => {
  const day = CALL_METRICS.find((m) => m.key === 'jobSeekersOnboarded')!;
  const biz = CALL_METRICS.find((m) => m.key === 'businessPayments')!;
  const pctDef = CALL_METRICS.find((m) => m.key === 'chatsIn5')!;

  it('a per-day target scales by the working days elapsed', () => {
    const t = effectiveTarget(day, { min: 20, max: 25, leadPercent: null }, { workingDays: 3, leads: 0 })!;
    expect([t.min, t.max]).toEqual([60, 75]);
  });

  it('whichever is lower: the share of leads caps the per-day target (40% of 50 leads = 20 beats 20-25 x 3)', () => {
    const t = effectiveTarget(day, { min: 20, max: 25, leadPercent: 40 }, { workingDays: 3, leads: 50 })!;
    expect([t.min, t.max, t.leadCap]).toEqual([20, 20, 20]);
    // plenty of days, few leads: the cap still lowers it; many leads: the per-day target is lower and stays.
    expect(effectiveTarget(day, { min: 20, max: 25, leadPercent: 40 }, { workingDays: 1, leads: 500 })!.min).toBe(20);
  });

  it('a business payment target is capped by the share of business leads', () => {
    const t = effectiveTarget(biz, { min: 3, max: 4, leadPercent: 40 }, { workingDays: 6, leads: 5 })!;
    expect([t.min, t.max]).toEqual([2, 2]);
  });

  it('no stored target is measure only', () => {
    expect(effectiveTarget(pctDef, undefined, { workingDays: 6, leads: 0 })).toBeNull();
    expect(judge(70, null)).toEqual({ standing: 'measure_only', rag: null });
  });

  it('a range: below min is behind, within is on target, at or above max is ahead; red under 80% of min', () => {
    const t = effectiveTarget(biz, { min: 5, max: 7, leadPercent: null }, { workingDays: 6, leads: 0 });
    expect(judge(3, t)).toEqual({ standing: 'behind', rag: 'red' });
    expect(judge(4, t)).toEqual({ standing: 'behind', rag: 'amber' });
    expect(judge(5, t)).toEqual({ standing: 'on_target', rag: 'green' });
    expect(judge(6, t)).toEqual({ standing: 'on_target', rag: 'green' });
    expect(judge(7, t)).toEqual({ standing: 'ahead', rag: 'green' });
    expect(judge(null, t)).toEqual({ standing: 'no_data', rag: null });
  });

  it('a single number met is on target, not ahead', () => {
    const t = effectiveTarget(pctDef, { min: 70, max: 70, leadPercent: null }, { workingDays: 6, leads: 0 });
    expect(judge(70, t).standing).toBe('on_target');
    expect(judge(95, t).standing).toBe('on_target');
    expect(judge(69, t).rag).toBe('amber');
  });

  it('a week-1 joinings target of 0 is on target at 0', () => {
    const t = effectiveTarget(CALL_METRICS.find((m) => m.key === 'joinings')!, { min: 0, max: 0, leadPercent: null }, { workingDays: 6, leads: 0 });
    expect(judge(0, t)).toEqual({ standing: 'on_target', rag: 'green' });
  });
});

describe('points', () => {
  const zero = { jobSeekersOnboarded: 0, jsPayStep1: 0, jsPayStep2: 0, jsPayStep3: 0, businessOnboarded: 0, bizFirstHire: 0, bizFullAtSelection: 0, bizBalance: 0, interviewsHeld: 0, joinings: 0 };

  it('weights: job seeker 1; payment 5 / 4 / 2; business onboarded 3; business payment 5 / 15 / 10; interview 3; joining 10', () => {
    expect(computePoints({ ...zero, jobSeekersOnboarded: 10 }, null).total).toBe(10);
    expect(computePoints({ ...zero, jsPayStep1: 1, jsPayStep2: 1, jsPayStep3: 1 }, null).total).toBe(11);
    expect(computePoints({ ...zero, businessOnboarded: 2, bizFirstHire: 1, bizFullAtSelection: 1, bizBalance: 1 }, null).total).toBe(6 + 5 + 15 + 10);
    expect(computePoints({ ...zero, interviewsHeld: 4, joinings: 1.5 }, null).total).toBe(12 + 15);
  });

  it('onboarding points are capped at 25% of the week points target', () => {
    const p = computePoints({ ...zero, jobSeekersOnboarded: 100, interviewsHeld: 2 }, 80);
    expect(p.onboardingPoints).toBe(20);
    expect(p.onboardingCapped).toBe(true);
    expect(p.total).toBe(26);
    expect(computePoints({ ...zero, jobSeekersOnboarded: 15 }, 80).onboardingCapped).toBe(false);
  });
});

describe('pass rule', () => {
  const pass: TargetMap = new Map([
    [targetKey('probation_pass', 'chatsIn5'), { min: 80, max: 80, leadPercent: null }],
    [targetKey('probation_pass', 'missedCallsIn30'), { min: 80, max: 80, leadPercent: null }],
    [targetKey('probation_pass', 'recordsComplete'), { min: 90, max: 90, leadPercent: null }],
    [targetKey('probation_pass', 'quality'), { min: 75, max: 75, leadPercent: null }],
    [targetKey('probation_pass', 'points'), { min: 75, max: 75, leadPercent: null }],
    [targetKey('probation_pass', 'joinings'), { min: 4, max: 4, leadPercent: null }],
  ]);
  const week = (index: number, gate: number, points: number, pointsTarget: number, finished = true): WeekSummary => ({
    index,
    values: { chatsIn5: gate, missedCallsIn30: gate, recordsComplete: gate + 10, quality: gate, joinings: 1 },
    counts: { jobSeekersOnboarded: 30, workingDays: 6, businessOnboarded: 7, businessLeads: 10 },
    points,
    pointsTarget,
    finished,
  });

  it('passes when all four gates clear on the weeks 3-4 average and points reach 75% of the targets', () => {
    const r = evaluatePass([week(1, 70, 80, 80), week(2, 75, 140, 140), week(3, 85, 150, 180), week(4, 85, 200, 230)], pass);
    expect(r.gatesCleared).toBe(true);
    expect(r.points.target).toBe(410);
    expect(r.points.needed).toBe(307.5);
    expect(r.points.cleared).toBe(true); // 350 >= 307.5
    expect(r.status).toBe('passed');
    expect(r.others.find((o) => o.key === 'joinings')).toMatchObject({ value: 4, cleared: true });
  });

  it('one gate under its pass figure fails the pass; weeks 1-2 under points are coaching only', () => {
    const r = evaluatePass([week(1, 70, 50, 80), week(2, 75, 140, 140), week(3, 85, 200, 180), week(4, 70, 200, 230)], pass);
    expect(r.gates.find((g) => g.key === 'chatsIn5')).toMatchObject({ value: 77.5, cleared: false });
    expect(r.status).toBe('not_passed');
    expect(r.coachingWeeks).toEqual([1]);
  });

  it('is in progress until week 4 is over, and measure only with no pass figures', () => {
    expect(evaluatePass([week(1, 70, 80, 80), week(2, 75, 140, 140), week(3, 85, 150, 180), week(4, 85, 20, 230, false)], pass).status).toBe('in_progress');
    expect(evaluatePass([week(3, 85, 150, 180), week(4, 85, 200, 230)], new Map()).status).toBe('measure_only');
  });
});
