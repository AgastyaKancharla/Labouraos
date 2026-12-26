import { Card } from '../../components/Card';
import { DataTable, type Column } from '../../components/DataTable';
import { StatusPill } from '../../components/Badge';
import { StatGrid, StatTile } from '../../components/StatTile';
import { formatDateTimeIST } from '../../lib/format/date';
import { useRuntimeSwitches } from './useRuntimeSwitches';

/**
 * What a Team Lead or Manager sees of the matchmaker's work (owner decision 12 Dec 2026): results waiting and fees unpaid
 * as counts and ages (no rupees), who recorded each result lately and how, and, for a Team Lead, the "Did not come"
 * results an agent recorded from his own call (no code from the owner) to review. Data: `matchmaker` in the work-list
 * and pipeline answers.
 */
export interface MatchmakerCounts {
  resultsWaiting: { count: number; chaseDueCount: number; olderThan24hCount: number; oldestDays: number };
  feeUnpaid: { count: number; pastWindowCount: number; oldestDays: number };
}
export interface RecentResult {
  interviewId: string;
  interviewCode: string;
  businessName: string;
  candidateFirstName: string;
  result: string;
  source: string | null;
  recordedAt: string;
  recordedBy: { id: string; code: string; name: string; role: string } | null;
}
export interface NoShowReview extends RecentResult {
  note: string | null;
  callRecordId: string | null;
}
export interface MatchmakerView {
  counts: MatchmakerCounts;
  recentResults: RecentResult[];
  noShowReview?: NoShowReview[];
}

export const RESULT_SOURCE_LABEL: Record<string, string> = {
  owner_link: "Owner's own link",
  owner_app: "Owner's app",
  field_otp: 'Field agent, owner code',
  agent_otp: 'Agent, owner code',
  agent_call: 'Agent, from his call (no code)',
};
const RESULT_LABEL: Record<string, string> = { selected: 'Selected', not_selected: 'Not selected', candidate_no_show: 'Did not come' };
const days = (n: number) => (n === 1 ? '1 day' : `${n} days`);

export function sourceLabel(source: string | null | undefined): string {
  return source ? (RESULT_SOURCE_LABEL[source] ?? source) : '—';
}

export function MatchmakerOversight({ view, loading }: { view: MatchmakerView | undefined; loading: boolean }) {
  const { automaticHits } = useRuntimeSwitches();
  const c = view?.counts;
  const columns: Column<RecentResult>[] = [
    { key: 'when', header: 'Recorded', cell: (r) => formatDateTimeIST(r.recordedAt), sortValue: (r) => r.recordedAt },
    { key: 'iv', header: 'Interview', cell: (r) => `${r.interviewCode} · ${r.candidateFirstName} · ${r.businessName}` },
    { key: 'res', header: 'Result', cell: (r) => <StatusPill tone={r.result === 'selected' ? 'good' : 'muted'}>{RESULT_LABEL[r.result] ?? r.result}</StatusPill> },
    { key: 'how', header: 'How', cell: (r) => sourceLabel(r.source) },
    { key: 'by', header: 'By', cell: (r) => r.recordedBy?.name ?? 'The owner' },
  ];
  const reviewColumns: Column<NoShowReview>[] = [
    ...(columns as Column<NoShowReview>[]).filter((x) => x.key !== 'res'),
    { key: 'note', header: "Agent's note", cell: (r) => r.note ?? '—' },
  ];
  return (
    <>
      <StatGrid>
        <StatTile label="Results waiting (matchmaker)" value={c?.resultsWaiting.count ?? '—'} detail={c ? `oldest ${days(c.resultsWaiting.oldestDays)}` : undefined} tone="gold" loading={loading} />
        <StatTile label="Results older than 24 h" value={c?.resultsWaiting.olderThan24hCount ?? '—'} tone="orange" loading={loading} />
        <StatTile label="Selected, fee unpaid" value={c?.feeUnpaid.count ?? '—'} detail={c ? `oldest ${days(c.feeUnpaid.oldestDays)}` : undefined} tone="gold" loading={loading} />
        <StatTile label="Fee unpaid past 24 h" value={c?.feeUnpaid.pastWindowCount ?? '—'} tone="red" loading={loading} />
      </StatGrid>
      {view?.noShowReview && (
        <Card title={`No-shows an agent recorded without the owner's code (${view.noShowReview.length})`} flush>
          <DataTable columns={reviewColumns} rows={view.noShowReview} rowKey={(r) => r.interviewId} caption="No-shows to review" loading={loading} emptyTitle="No agent-recorded no-shows to review." />
          <div className="tl-note" style={{ padding: '0 18px 14px' }}>{automaticHits ? 'A no-show costs the job seeker a hit and his refund. Check the agent\'s note and call before you accept it.' : 'Hits are paused for now, so a no-show costs no hit. Check the agent\'s note and call before you accept it.'}</div>
        </Card>
      )}
      <Card title="Results recorded in the last 7 days" flush>
        <DataTable columns={columns} rows={view?.recentResults} rowKey={(r) => r.interviewId} caption="Results recorded lately" loading={loading} emptyTitle="No results recorded in the last 7 days." />
      </Card>
    </>
  );
}
