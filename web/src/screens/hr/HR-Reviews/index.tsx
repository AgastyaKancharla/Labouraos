import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { DataTable, type Column } from '../../../components/DataTable';
import { SelectField } from '../../../components/fields';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { useScreenPath } from '../../../portals/PortalContext';
import { MONTH_NAMES, type ScorecardBoardRow } from '../_kit/performance';
import { staffRoleLabel } from '../../../lib/format/staffRole';

/** HR-Reviews (HR wave 6) on GET /hr/performance/scorecards: the month's attendance and call quality for everyone. */
export default function HrReviews() {
  const to = useScreenPath();
  const now = new Date(Date.now() + 5.5 * 3600_000);
  const [year, setYear] = useState(String(now.getUTCFullYear()));
  const [month, setMonth] = useState(String(now.getUTCMonth() + 1));
  const query = useQuery({ queryKey: ['hr', 'scorecards', year, month], queryFn: () => api.get<{ rows: ScorecardBoardRow[] }>('/hr/performance/scorecards', { query: { year, month } }) });
  const columns: Column<ScorecardBoardRow>[] = [
    { key: 'name', header: 'Name', sortValue: (r) => r.name, cell: (r) => <Link to={to('HR-Performance', { id: r.id })}>{r.name}</Link>, csv: (r) => r.name },
    { key: 'role', header: 'Role', cell: (r) => staffRoleLabel(r.role), hideOnPhone: true },
    { key: 'worked', header: 'Days worked', sortValue: (r) => r.daysWorked, cell: (r) => r.daysWorked },
    { key: 'absent', header: 'Absent', sortValue: (r) => r.absent, cell: (r) => r.absent },
    { key: 'leave', header: 'Leave', cell: (r) => r.leave, hideOnPhone: true },
    { key: 'late', header: 'Late (minutes)', sortValue: (r) => r.lateMinutes, cell: (r) => r.lateMinutes, hideOnPhone: true },
    { key: 'audits', header: 'Audits', cell: (r) => r.audits, hideOnPhone: true },
    { key: 'quality', header: 'Quality average', sortValue: (r) => r.qualityAverage ?? -1, cell: (r) => (r.qualityAverage === null ? '—' : r.qualityAverage) },
    // Owner, 21 Dec 2026: call agents' scorecard points against the target of their week (or month after probation).
    {
      key: 'scorecard',
      header: 'Scorecard points',
      sortValue: (r) => r.scorecard?.points ?? -1,
      cell: (r) => (r.scorecard ? `${r.scorecard.pointsTarget === null ? r.scorecard.points : `${r.scorecard.points} of ${r.scorecard.pointsTarget}`} · ${r.scorecard.period.split(' · ')[0]}` : '—'),
      csv: (r) => (r.scorecard ? `${r.scorecard.points}/${r.scorecard.pointsTarget ?? ''} ${r.scorecard.period.split(' · ')[0]}` : ''),
    },
  ];
  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title="Reviews and scorecards" subtitle="The month at a glance. Open a person for the full card, reviews and improvement plans." showSearch={false} />
      <div style={{ display: 'flex', gap: 12 }}>
        <SelectField label="Month" value={month} onChange={setMonth} options={MONTH_NAMES.map((label, i) => ({ value: String(i + 1), label }))} />
        <SelectField label="Year" value={year} onChange={setYear} options={['2026', '2027', '2028'].map((y) => ({ value: y, label: y }))} />
      </div>
      <DataTable caption="Scorecards" columns={columns} rows={query.data?.rows} rowKey={(r) => r.id} loading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()} emptyTitle="No one to show" emptyBody="Active agents and team leads appear here." pageSize={25} />
    </div>
  );
}
