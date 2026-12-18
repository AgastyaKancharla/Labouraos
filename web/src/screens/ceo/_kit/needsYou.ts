import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';
import { periodFor } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { isHrToday, type HrToday, type TodayRow, type TodayRowKey } from '../../hr/_kit/today';
import { pipelineQuery, verticalsQuery, type CcPipeline, type CcVerticals } from '../Main/useCommandCenter';

/**
 * "Needs you": what is waiting for the CEO, worst first. It used to sit on top of the Command Center; the owner
 * moved it into the bell (18 Dec 2026: "remove it and keep it in the bell"). Read-only: every count comes from a
 * route the CEO already uses (the Command Center's verticals and pipeline, GET /hr/today, GET /complaints/summary),
 * asked with the same cache keys, so on the Command Center nothing is asked twice. Nothing is added up here.
 */

/** The same keys the HR Today page and the Complaints page use, so each answer is shared, never asked twice. */
export const ceoTodayKeys = {
  hr: ['hr', 'today'] as const,
  complaints: ['complaints', 'summary'] as const,
};

/** The bell asks these again at most this often (they are summaries, not live lists). */
export const NEEDS_YOU_STALE_MS = 5 * 60_000;

/** Wording says "2 days", the HR route counts hours (`LEAVE_WAITING_HOURS` = 48 on the server). */
const LEAVE_WAITING_DAYS_TEXT = '2 days';
/** People this close to a refund are in the "Needs you" list. */
const CLOSE_TO_REFUND_BUCKET = '0-5';

export interface ComplaintsSummary {
  open: number;
  overdue: number;
  toAcknowledge: number;
  escalated: number;
}

export function isComplaintsSummary(value: unknown): value is ComplaintsSummary {
  const v = value as Record<string, unknown> | null;
  return typeof v === 'object' && v !== null && typeof v.open === 'number' && typeof v.overdue === 'number';
}

export const hrTodayQuery = {
  queryKey: ceoTodayKeys.hr,
  queryFn: async () => {
    const answer = await api.get<unknown>('/hr/today');
    if (!isHrToday(answer)) throw new Error('GET /hr/today did not answer in the agreed shape');
    return answer;
  },
  retry: false,
} as const;

export const complaintsSummaryQuery = {
  queryKey: ceoTodayKeys.complaints,
  queryFn: async () => {
    const answer = await api.get<unknown>('/complaints/summary');
    if (!isComplaintsSummary(answer)) throw new Error('GET /complaints/summary did not answer in the agreed shape');
    return answer;
  },
  retry: false,
} as const;

export type NeedLevel = 'red' | 'amber' | 'grey';
const LEVEL_RANK: Record<NeedLevel, number> = { red: 0, amber: 1, grey: 2 };

export interface NeedRow {
  key: string;
  level: NeedLevel;
  text: string;
  /** The screen id of the page that handles it. */
  screen: string;
  /**
   * Bell kinds that already stand for the same work one by one (e.g. each refund waiting for the CEO is its own
   * `refund_needs_ceo` bell). When one of them is open in the bell, this row is shown but not counted again in
   * the red badge.
   */
  covers: string[];
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** The HR rows the CEO can act on, with the CEO screen that handles each. Other HR rows stay on the HR page. */
const HR_ROWS: Partial<Record<TodayRowKey, { screen: string; covers: string[]; text: (row: TodayRow) => string }>> = {
  confirmed_pay_waiting: { screen: 'C-HrJoiners', covers: [], text: (r) => `${r.count} ${plural(r.count, 'person is', 'people are')} waiting for you to set their confirmed pay` },
  wording_drafts: {
    screen: 'C-HrLetters',
    covers: [],
    text: (r) => {
      const policies = r.detail;
      const what = policies === null ? `${r.count} ${plural(r.count, 'letter', 'letters')}` : `${r.count} ${plural(r.count, 'letter', 'letters')} and ${policies} ${plural(policies, 'policy', 'policies')}`;
      return `${what} cannot be used until you approve the wording`;
    },
  },
  leave_waiting: { screen: 'C-Team-Leave', covers: ['leave_request'], text: (r) => `${r.count} leave ${plural(r.count, 'request has', 'requests have')} waited more than ${LEAVE_WAITING_DAYS_TEXT}` },
  final_pay_due: { screen: 'C-Team-Settlements', covers: ['settlement_needs_ceo'], text: (r) => `${r.count} ${plural(r.count, 'person who left has', 'people who left have')} final pay due or late` },
};

const TONE_LEVEL: Record<TodayRow['tone'], NeedLevel> = { late: 'red', due: 'amber', info: 'grey' };

/**
 * What is waiting for the CEO, worst first. Only counts the server already sent; a source that failed or is
 * still loading gives no row. Exported for the tests.
 */
export function buildNeedsYou(sources: { verticals?: CcVerticals; pipeline?: CcPipeline; hr?: HrToday; complaints?: ComplaintsSummary }): NeedRow[] {
  const { verticals: v, pipeline: p, hr, complaints } = sources;
  const rows: NeedRow[] = [];
  if (v && v.refunds.waiting > 0) {
    rows.push({ key: 'refunds', level: 'red', text: `${v.refunds.waiting} ${plural(v.refunds.waiting, 'refund is', 'refunds are')} waiting for your decision`, screen: 'C-Refunds', covers: ['refund_needs_ceo'] });
  }
  if (v && v.payments.failed > 0) {
    rows.push({ key: 'payouts-failed', level: 'red', text: `${v.payments.failed} ${plural(v.payments.failed, 'payout', 'payouts')} failed at the bank`, screen: 'C-Payments-Out', covers: ['payout_failed'] });
  }
  if (complaints && complaints.open > 0) {
    const late = complaints.overdue > 0;
    rows.push({
      key: 'complaints',
      level: late ? 'red' : 'amber',
      text: `${complaints.open} ${plural(complaints.open, 'complaint is', 'complaints are')} open${late ? `, ${complaints.overdue} of them late` : ''}`,
      screen: 'C-Complaints',
      covers: ['complaint'],
    });
  }
  if (p) {
    const close = p.jobSeekers.closeToRefund.buckets[CLOSE_TO_REFUND_BUCKET] + p.businesses.closeToRefund.buckets[CLOSE_TO_REFUND_BUCKET];
    if (close > 0) rows.push({ key: 'close-to-refund', level: 'amber', text: `${close} ${plural(close, 'person is', 'people are')} 0 to 5 days from a refund`, screen: 'C-NearRefund', covers: ['refund_priority'] });
  }
  for (const row of hr?.rows ?? []) {
    const spec = HR_ROWS[row.key];
    if (spec && row.count > 0) rows.push({ key: `hr-${row.key}`, level: TONE_LEVEL[row.tone], text: spec.text(row), screen: spec.screen, covers: spec.covers });
  }
  // Stable: worst first, then the order above.
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => LEVEL_RANK[a.r.level] - LEVEL_RANK[b.r.level] || a.i - b.i)
    .map((x) => x.r);
}

/**
 * The "Needs you" rows for the CEO's bell. `enabled` is false for every other portal (no request is made). The
 * verticals and pipeline are asked for this month, the Command Center's opening period, so on the Command Center
 * the bell reads the page's own answer; the counts it uses (refunds waiting, failed payouts, close to a refund)
 * are "right now" whatever the period.
 */
export function useCeoNeedsYou(enabled: boolean) {
  const now = useNow();
  const month = periodFor('month', now);
  const shared = { enabled, staleTime: NEEDS_YOU_STALE_MS, refetchInterval: enabled ? NEEDS_YOU_STALE_MS : (false as const), refetchIntervalInBackground: false };
  const verticals = useQuery({ ...verticalsQuery(month), ...shared, retry: false });
  const pipeline = useQuery({ ...pipelineQuery(month), ...shared, retry: false });
  const hr = useQuery({ ...hrTodayQuery, ...shared });
  const complaints = useQuery({ ...complaintsSummaryQuery, ...shared });
  const sources = [verticals, pipeline, hr, complaints];
  const rows = enabled ? buildNeedsYou({ verticals: verticals.data, pipeline: pipeline.data, hr: hr.data, complaints: complaints.data }) : [];
  return {
    rows,
    loading: enabled && sources.some((s) => s.isPending),
    someFailed: enabled && sources.some((s) => s.isError),
    refetch: () => sources.forEach((s) => void s.refetch()),
  };
}
