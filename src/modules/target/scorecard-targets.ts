/**
 * Call agent scorecard rules (owner, 20-21 Dec 2026): the 10 metrics, how a figure is judged against a target, the points
 * and the probation pass rule. Pure functions: no database, no clock. Targets are DATA (table ScorecardTarget, seeded in
 * the migration, edited by the CEO). Nothing here is money: counts and percentages only.
 */
export type CallMetricKey =
  | 'jobSeekersOnboarded'
  | 'jobSeekerPayments'
  | 'businessOnboarding'
  | 'businessPayments'
  | 'interviewsHeld'
  | 'joinings'
  | 'chatsIn5'
  | 'missedCallsIn30'
  | 'recordsComplete'
  | 'quality';

export interface CallMetricDef {
  key: CallMetricKey;
  n: number;
  label: string;
  unit: 'count' | 'percent' | 'score';
  /** What the stored target counts ("day" for the first metric: scaled by working days). */
  per: 'day' | 'week' | 'period';
  /** Metrics 7-10 are gates for the pass rule. */
  gate: boolean;
  /** The target may be capped by a share of the leads the agent received (whichever is lower). */
  leadCapped: boolean;
}

export const CALL_METRICS: readonly CallMetricDef[] = [
  { key: 'jobSeekersOnboarded', n: 1, label: 'Job seekers onboarded', unit: 'count', per: 'day', gate: false, leadCapped: true },
  { key: 'jobSeekerPayments', n: 2, label: 'Job seeker payments', unit: 'count', per: 'week', gate: false, leadCapped: false },
  { key: 'businessOnboarding', n: 3, label: 'Business onboarding (% of business leads)', unit: 'percent', per: 'period', gate: false, leadCapped: false },
  { key: 'businessPayments', n: 4, label: 'Business payments', unit: 'count', per: 'week', gate: false, leadCapped: true },
  { key: 'interviewsHeld', n: 5, label: 'Interviews held', unit: 'count', per: 'week', gate: false, leadCapped: false },
  { key: 'joinings', n: 6, label: 'Joinings (day 7)', unit: 'count', per: 'week', gate: false, leadCapped: false },
  { key: 'chatsIn5', n: 7, label: 'Chats answered in 5 minutes', unit: 'percent', per: 'period', gate: true, leadCapped: false },
  { key: 'missedCallsIn30', n: 8, label: 'Missed calls called back in 30 minutes', unit: 'percent', per: 'period', gate: true, leadCapped: false },
  { key: 'recordsComplete', n: 9, label: 'Records complete', unit: 'percent', per: 'period', gate: true, leadCapped: false },
  { key: 'quality', n: 10, label: 'Quality score', unit: 'score', per: 'period', gate: true, leadCapped: false },
];

export const POINTS_METRIC = 'points';
export const PASS_PERIOD = 'probation_pass';

/** One stored target row. min = max for a single number; both null = no target. */
export interface TargetRow {
  min: number | null;
  max: number | null;
  leadPercent: number | null;
}

export type TargetMap = Map<string, TargetRow>; // key `${period}|${metric}`

export const targetKey = (period: string, metric: string) => `${period}|${metric}`;

export type Standing = 'behind' | 'on_target' | 'ahead' | 'measure_only' | 'no_data';
export type Rag = 'red' | 'amber' | 'green' | null;

export interface EffectiveTarget {
  min: number;
  max: number;
  stored: { min: number | null; max: number | null };
  /** The lead cap that was applied, when the metric has one. */
  leadCap: number | null;
  workingDays: number | null;
}

/**
 * The target for the figure shown. Per-day targets scale by the working days elapsed in the week; "or X% of the leads,
 * whichever is lower" caps both ends. No stored target is no target at all: measure only.
 */
export function effectiveTarget(
  def: Pick<CallMetricDef, 'per' | 'leadCapped'>,
  row: TargetRow | undefined,
  ctx: { workingDays: number; leads: number },
): EffectiveTarget | null {
  if (!row || (row.min === null && row.max === null)) return null;
  const min0 = row.min ?? row.max ?? 0;
  const max0 = row.max ?? row.min ?? 0;
  const scale = def.per === 'day' ? ctx.workingDays : 1;
  let min = min0 * scale;
  let max = max0 * scale;
  let leadCap: number | null = null;
  if (def.leadCapped && row.leadPercent !== null) {
    leadCap = Math.ceil((row.leadPercent / 100) * ctx.leads);
    if (leadCap < min) min = leadCap;
    if (leadCap < max) max = leadCap;
  }
  return { min, max, stored: { min: row.min, max: row.max }, leadCap, workingDays: def.per === 'day' ? ctx.workingDays : null };
}

/**
 * Below the minimum = behind; inside the range = on target; at or above the maximum of a real range = ahead (a single
 * number met is "on target"). Red under 80% of the minimum, amber behind but 80% or more, green on target or ahead.
 */
export function judge(value: number | null, target: EffectiveTarget | null): { standing: Standing; rag: Rag } {
  if (target === null) return { standing: 'measure_only', rag: null };
  if (value === null) return { standing: 'no_data', rag: null };
  if (value < target.min) return { standing: 'behind', rag: value >= target.min * 0.8 ? 'amber' : 'red' };
  if (target.max > target.min && value >= target.max) return { standing: 'ahead', rag: 'green' };
  return { standing: 'on_target', rag: 'green' };
}

/** Points weights (owner, 21 Dec 2026). A job seeker payment: 5 paid before any interview was booked, 4 paid before/at the interview, 2 paid after joining. */
export const POINT_WEIGHTS = {
  jobSeekerOnboarded: 1,
  jobSeekerPaymentStep1: 5,
  jobSeekerPaymentStep2: 4,
  jobSeekerPaymentStep3: 2,
  businessOnboarded: 3,
  businessFirstHire: 5,
  businessFullAtSelection: 15,
  businessBalance: 10,
  interviewHeld: 3,
  joining: 10,
} as const;

/** Onboarding points are at most this share of the week's points target. */
export const ONBOARDING_POINTS_CAP = 0.25;

export interface PointCounts {
  jobSeekersOnboarded: number;
  jsPayStep1: number;
  jsPayStep2: number;
  jsPayStep3: number;
  businessOnboarded: number;
  bizFirstHire: number;
  bizFullAtSelection: number;
  bizBalance: number;
  interviewsHeld: number;
  /** A joining is split 50/50 between two agents, so this can be x.5. */
  joinings: number;
}

export interface Points {
  total: number;
  onboardingPoints: number;
  onboardingCapped: boolean;
}

export function computePoints(c: PointCounts, pointsTarget: number | null): Points {
  const w = POINT_WEIGHTS;
  const rawOnboarding = c.jobSeekersOnboarded * w.jobSeekerOnboarded;
  const cap = pointsTarget === null ? Infinity : pointsTarget * ONBOARDING_POINTS_CAP;
  const onboardingPoints = Math.min(rawOnboarding, cap);
  const rest =
    c.jsPayStep1 * w.jobSeekerPaymentStep1 +
    c.jsPayStep2 * w.jobSeekerPaymentStep2 +
    c.jsPayStep3 * w.jobSeekerPaymentStep3 +
    c.businessOnboarded * w.businessOnboarded +
    c.bizFirstHire * w.businessFirstHire +
    c.bizFullAtSelection * w.businessFullAtSelection +
    c.bizBalance * w.businessBalance +
    c.interviewsHeld * w.interviewHeld +
    c.joinings * w.joining;
  return { total: Math.round((onboardingPoints + rest) * 10) / 10, onboardingPoints, onboardingCapped: rawOnboarding > cap };
}

export interface WeekSummary {
  index: number;
  values: Partial<Record<CallMetricKey, number | null>>;
  counts: { jobSeekersOnboarded: number; workingDays: number; businessOnboarded: number; businessLeads: number };
  points: number;
  pointsTarget: number | null;
  finished: boolean;
}

export interface PassItem {
  key: string;
  label: string;
  value: number | null;
  needed: number | null;
  cleared: boolean | null;
}

export interface PassResult {
  /** in_progress until week 4 is over; then passed or not_passed; measure_only when no pass figures are set. */
  status: 'in_progress' | 'passed' | 'not_passed' | 'measure_only';
  gates: PassItem[];
  gatesCleared: boolean | null;
  points: { value: number; needed: number | null; target: number | null; percentOfTarget: number | null; cleared: boolean | null };
  /** Weeks 1-2 that finished under their points target ("coaching"; nothing is enforced here). */
  coachingWeeks: number[];
  /** The "to pass" comparison for the other six metrics (information, not part of the rule). */
  others: PassItem[];
}

function average(values: Array<number | null | undefined>): number | null {
  const v = values.filter((x): x is number => typeof x === 'number');
  return v.length === 0 ? null : Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10;
}

/**
 * Pass rule (shown, never enforced; auto-fail is outside the software): across weeks 3-4 all 4 gates cleared (the average of
 * the two weeks reaches the "to pass" figure) and the points of weeks 3-4 reach the pass share (75%) of their points targets.
 */
export function evaluatePass(weeks: WeekSummary[], pass: TargetMap): PassResult {
  const need = (metric: string) => pass.get(targetKey(PASS_PERIOD, metric))?.min ?? null;
  const w34 = weeks.filter((w) => w.index === 3 || w.index === 4);
  const over = weeks.length === 4 && weeks.every((w) => w.finished);
  const item = (key: string, label: string, value: number | null): PassItem => {
    const needed = need(key);
    return { key, label, value, needed, cleared: needed === null || value === null ? null : value >= needed };
  };
  const gates = CALL_METRICS.filter((m) => m.gate).map((m) => item(m.key, m.label, average(w34.map((w) => w.values[m.key]))));
  const pointsValue = Math.round(w34.reduce((s, w) => s + w.points, 0) * 10) / 10;
  const targetSum = w34.length === 2 && w34.every((w) => w.pointsTarget !== null) ? w34.reduce((s, w) => s + (w.pointsTarget as number), 0) : null;
  const sharePct = need(POINTS_METRIC);
  const pointsNeeded = targetSum === null || sharePct === null ? null : Math.round(targetSum * sharePct) / 100;
  const pointsCleared = pointsNeeded === null ? null : pointsValue >= pointsNeeded;
  const gatesCleared = gates.every((g) => g.cleared === null) ? null : gates.every((g) => g.cleared === true);
  const others = CALL_METRICS.filter((m) => !m.gate).map((m) => {
    let value: number | null;
    if (m.key === 'jobSeekersOnboarded') {
      const total = w34.reduce((s, w) => s + w.counts.jobSeekersOnboarded, 0);
      const days = w34.reduce((s, w) => s + w.counts.workingDays, 0);
      value = days > 0 ? Math.round((total / days) * 10) / 10 : null;
    } else if (m.key === 'businessOnboarding') {
      const onboarded = w34.reduce((s, w) => s + w.counts.businessOnboarded, 0);
      const leads = w34.reduce((s, w) => s + w.counts.businessLeads, 0);
      value = leads > 0 ? Math.round((onboarded / leads) * 100) : null;
    } else if (m.key === 'joinings') {
      // "4 in the month": all four weeks together.
      const all = weeks.map((w) => w.values.joinings).filter((x): x is number => typeof x === 'number');
      value = all.length ? all.reduce((a, b) => a + b, 0) : null;
    } else {
      value = average(w34.map((w) => w.values[m.key]));
    }
    return item(m.key, m.label, value);
  });
  const coachingWeeks = weeks.filter((w) => w.index <= 2 && w.finished && w.pointsTarget !== null && w.points < w.pointsTarget).map((w) => w.index);
  let status: PassResult['status'] = 'in_progress';
  if (gatesCleared === null && pointsCleared === null) status = 'measure_only';
  else if (over) status = gatesCleared === true && pointsCleared === true ? 'passed' : 'not_passed';
  return {
    status,
    gates,
    gatesCleared,
    points: { value: pointsValue, needed: pointsNeeded, target: targetSum, percentOfTarget: targetSum ? Math.round((pointsValue / targetSum) * 100) : null, cleared: pointsCleared },
    coachingWeeks,
    others,
  };
}

/** A share in whole percent (null with nothing to divide). */
export function pct(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}
