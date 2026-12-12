import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Skeleton } from '../../../components/Skeleton';
import { api } from '../../../lib/api/client';
import { useBellQuery, type NotificationBellData } from '../../../portals/notifications';
import { useScreenPath } from '../../../portals/PortalContext';
import { isHrToday, type HrToday, type TodayRow, type TodayRowKey } from '../../hr/_kit/today';
import type { CcPipeline, CcVerticals } from './useCommandCenter';

/**
 * C-1: the "Today" block on top of the CEO Command Center. Read-only: it adds up nothing in the browser and
 * asks for no money. Every number comes from a route the CEO already uses, and every row opens the screen that
 * handles it. If a request fails its rows are simply not drawn, so the Command Center below never breaks.
 *
 * Three requests are added when the page opens (GET /hr/today, GET /complaints/summary and the bell). The
 * HR page, the Complaints page and the top bar share the same cache keys, so on the real page the bell is not
 * asked twice.
 */

/** The same keys the HR Today page and the Complaints page use, so each answer is shared, never asked twice. */
export const ceoTodayKeys = {
  hr: ['hr', 'today'] as const,
  complaints: ['complaints', 'summary'] as const,
};

/** Wording says "2 days", the HR route counts hours (`LEAVE_WAITING_HOURS` = 48 on the server). */
const LEAVE_WAITING_DAYS_TEXT = '2 days';
/** What the CEO is told about the oldest refund counts: people this close to a refund are in the "Needs you" list. */
const CLOSE_TO_REFUND_BUCKET = '0-5';

interface ComplaintsSummary {
  open: number;
  overdue: number;
  toAcknowledge: number;
  escalated: number;
}

function isComplaintsSummary(value: unknown): value is ComplaintsSummary {
  const v = value as Record<string, unknown> | null;
  return typeof v === 'object' && v !== null && typeof v.open === 'number' && typeof v.overdue === 'number';
}

/** The three extra requests. A failed one is never retried: its rows just stay out. */
export function useCeoToday() {
  const hr = useQuery({
    queryKey: ceoTodayKeys.hr,
    queryFn: async () => {
      const answer = await api.get<unknown>('/hr/today');
      if (!isHrToday(answer)) throw new Error('GET /hr/today did not answer in the agreed shape');
      return answer;
    },
    retry: false,
  });
  const complaints = useQuery({
    queryKey: ceoTodayKeys.complaints,
    queryFn: async () => {
      const answer = await api.get<unknown>('/complaints/summary');
      if (!isComplaintsSummary(answer)) throw new Error('GET /complaints/summary did not answer in the agreed shape');
      return answer;
    },
    retry: false,
  });
  const { bell } = useBellQuery('ceo');
  return { hr, complaints, bell };
}
export type CeoTodayData = ReturnType<typeof useCeoToday>;

type Level = 'red' | 'amber' | 'grey';
const LEVEL_RANK: Record<Level, number> = { red: 0, amber: 1, grey: 2 };

export interface NeedRow {
  key: string;
  level: Level;
  text: string;
  /** The screen id of the page that handles it. */
  screen: string;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** The HR rows the CEO can act on, with the CEO screen that handles each. Other HR rows stay on the HR page. */
const HR_ROWS: Partial<Record<TodayRowKey, { screen: string; text: (row: TodayRow) => string }>> = {
  confirmed_pay_waiting: { screen: 'C-HrJoiners', text: (r) => `${r.count} ${plural(r.count, 'person is', 'people are')} waiting for you to set their confirmed pay` },
  wording_drafts: {
    screen: 'C-HrLetters',
    text: (r) => {
      const policies = r.detail;
      const what = policies === null ? `${r.count} ${plural(r.count, 'letter', 'letters')}` : `${r.count} ${plural(r.count, 'letter', 'letters')} and ${policies} ${plural(policies, 'policy', 'policies')}`;
      return `${what} cannot be used until you approve the wording`;
    },
  },
  leave_waiting: { screen: 'C-Team-Leave', text: (r) => `${r.count} leave ${plural(r.count, 'request has', 'requests have')} waited more than ${LEAVE_WAITING_DAYS_TEXT}` },
  final_pay_due: { screen: 'C-Team-Settlements', text: (r) => `${r.count} ${plural(r.count, 'person who left has', 'people who left have')} final pay due or late` },
};

const TONE_LEVEL: Record<TodayRow['tone'], Level> = { late: 'red', due: 'amber', info: 'grey' };

/**
 * What is waiting for the CEO, worst first. Only counts the server already sent; a source that failed or is
 * still loading gives no row. Exported for the tests.
 */
export function buildNeedsYou(sources: {
  verticals?: CcVerticals;
  pipeline?: CcPipeline;
  hr?: HrToday;
  complaints?: ComplaintsSummary;
  bell?: NotificationBellData;
}): NeedRow[] {
  const { verticals: v, pipeline: p, hr, complaints, bell } = sources;
  const rows: NeedRow[] = [];
  if (v && v.refunds.waiting > 0) {
    rows.push({ key: 'refunds', level: 'red', text: `${v.refunds.waiting} ${plural(v.refunds.waiting, 'refund is', 'refunds are')} waiting for your decision`, screen: 'C-Refunds' });
  }
  if (v && v.payments.failed > 0) {
    rows.push({ key: 'payouts-failed', level: 'red', text: `${v.payments.failed} ${plural(v.payments.failed, 'payout', 'payouts')} failed at the bank`, screen: 'C-Payments-Out' });
  }
  if (complaints && complaints.open > 0) {
    const late = complaints.overdue > 0;
    rows.push({
      key: 'complaints',
      level: late ? 'red' : 'amber',
      text: `${complaints.open} ${plural(complaints.open, 'complaint is', 'complaints are')} open${late ? `, ${complaints.overdue} of them late` : ''}`,
      screen: 'C-Complaints',
    });
  }
  if (p) {
    const close = p.jobSeekers.closeToRefund.buckets[CLOSE_TO_REFUND_BUCKET] + p.businesses.closeToRefund.buckets[CLOSE_TO_REFUND_BUCKET];
    if (close > 0) rows.push({ key: 'close-to-refund', level: 'amber', text: `${close} ${plural(close, 'person is', 'people are')} 0 to 5 days from a refund`, screen: 'C-NearRefund' });
  }
  for (const row of hr?.rows ?? []) {
    const spec = HR_ROWS[row.key];
    if (spec && row.count > 0) rows.push({ key: `hr-${row.key}`, level: TONE_LEVEL[row.tone], text: spec.text(row), screen: spec.screen });
  }
  const todo = bell?.todoCount ?? 0;
  if (todo > 0) rows.push({ key: 'bell', level: 'amber', text: `${todo} ${plural(todo, 'to-do is', 'to-dos are')} waiting in your bell`, screen: 'C-Notifications' });
  // Stable: worst first, then the order above.
  return rows.map((r, i) => ({ r, i })).sort((a, b) => LEVEL_RANK[a.r.level] - LEVEL_RANK[b.r.level] || a.i - b.i).map((x) => x.r);
}

function Tile({ to, title, value, unit, lines }: { to: string; title: string; value: number; unit: string; lines: string[] }) {
  return (
    <Link to={to} className="vcard ceo-today-tile">
      <span className="ceo-vname">{title}</span>{' '}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span className="num-l">{value}</span> <span className="ceo-sub">{unit}</span>
      </div>
      {lines.map((text) => (
        <span className="ceo-vline" key={text}>
          {text}
        </span>
      ))}
    </Link>
  );
}

type Q<T> = Pick<UseQueryResult<T>, 'data' | 'isPending' | 'isError'>;

/** "Today" at the top of the Command Center: what is waiting for the CEO, then four numbers for today. */
export function CeoToday({ verticals, pipeline, today, filledWhen }: { verticals: Q<CcVerticals>; pipeline: Q<CcPipeline>; today: { hr: Q<HrToday>; complaints: Q<ComplaintsSummary>; bell: Q<NotificationBellData> }; filledWhen: string }) {
  const to = useScreenPath();
  const v = verticals.data;
  const p = pipeline.data;
  const attendance = today.hr.data?.attendance ?? null;
  const rows = buildNeedsYou({ verticals: v, pipeline: p, hr: today.hr.data, complaints: today.complaints.data, bell: today.bell.data });
  const sources = [verticals, pipeline, today.hr, today.complaints, today.bell];
  const stillLoading = sources.some((s) => s.isPending);
  const someFailed = sources.some((s) => s.isError);

  return (
    <section className="lb-section ceo-today" aria-labelledby="cc-today" data-testid="ceo-today">
      <div className="eyebrow" id="cc-today">
        Today
      </div>
      <h2 className="h2 ceo-today-head">Needs you</h2>
      {rows.length > 0 ? (
        <ul className="ceo-today-list" aria-label="Needs you">
          {rows.map((row) => (
            <li key={row.key}>
              <Link to={to(row.screen)} className={`ceo-today-row ceo-today-row--${row.level}`} data-row={row.key}>
                <span className="ceo-today-row__text">{row.text}</span>
                <span className="ceo-arrow" aria-hidden="true">
                  →
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : stillLoading ? (
        <Skeleton width="60%" height={44} />
      ) : someFailed ? (
        <p className="ceo-today-note" role="status">
          Some items could not be checked just now. Press Refresh to try again.
        </p>
      ) : (
        <p className="ceo-today-clear" role="status">
          <strong>Nothing is waiting for you.</strong>
        </p>
      )}
      {rows.length > 0 && someFailed && <p className="ceo-today-note">Some items could not be checked just now. Press Refresh to try again.</p>}

      {(v || attendance) && (
        <div className="vgrid" aria-label="Today in numbers">
          {attendance && (
            <Tile to={to('C-Att-Live')} title="Staff today" value={attendance.signedIn} unit="signed in" lines={[`${attendance.onLeave} on leave`, `${attendance.notIn} not in yet`]} />
          )}
          {v && (
            <Tile
              to={to('C-Vacancies')}
              title="Jobs"
              value={v.vacancies.open}
              unit={`open · ${v.vacancies.positions} ${plural(v.vacancies.positions, 'position', 'positions')}`}
              lines={p ? [`${p.businesses.filled} filled ${filledWhen}`] : []}
            />
          )}
          {v && <Tile to={to('C-CallCenter')} title="Calls today" value={v.callCenter.callsToday} unit="calls" lines={[`${v.callCenter.connectPercent}% connected`, `${v.callCenter.missedToReturn} missed to call back`]} />}
          {v && <Tile to={to('C-FieldOps')} title="Field today" value={v.fieldOps.visitsToday} unit="visits" lines={[`${v.fieldOps.agentsInField} ${plural(v.fieldOps.agentsInField, 'agent', 'agents')} in the field`]} />}
        </div>
      )}
    </section>
  );
}
