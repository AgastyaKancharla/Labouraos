import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { StatusPill } from '../../../components/Badge';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { useScreenPath } from '../../../portals/PortalContext';
import { DECISION_NAME, type ProbationRow } from '../_kit/performance';
import { staffRoleLabel } from '../../../lib/format/staffRole';

/** HR-Probation (HR wave 5) on GET /hr/performance/probation: who is still on probation, soonest end first. */
export default function HrProbation() {
  const to = useScreenPath();
  const query = useQuery({ queryKey: ['hr', 'probation'], queryFn: () => api.get<{ rows: ProbationRow[]; reminderDays: number }>('/hr/performance/probation') });
  const columns: Column<ProbationRow>[] = [
    { key: 'name', header: 'Name', sortValue: (r) => r.name, cell: (r) => <Link to={to('HR-Performance', { id: r.staffId })}>{r.name}</Link>, csv: (r) => r.name },
    { key: 'role', header: 'Role', cell: (r) => staffRoleLabel(r.role), hideOnPhone: true },
    { key: 'lead', header: 'Team lead', cell: (r) => r.teamLeadName ?? '—', hideOnPhone: true },
    { key: 'ends', header: 'Probation ends', sortValue: (r) => r.probationEndsOn, cell: (r) => r.probationEndsOn },
    { key: 'left', header: 'Days left', sortValue: (r) => r.daysLeft, cell: (r) => (r.overdue ? <StatusPill tone="crit">{`${-r.daysLeft} days late`}</StatusPill> : r.reminderDue ? <StatusPill tone="warn">{`${r.daysLeft} days`}</StatusPill> : `${r.daysLeft} days`) },
    { key: 'review', header: 'Confirmed', cell: (r) => (r.reviewDone ? `Done${r.lastDecision ? `: ${DECISION_NAME[r.lastDecision]}` : ''}` : 'Not yet') },
  ];
  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title="Probation" subtitle="Probation is 1 month. After that the person continues unless HR or the CEO ends the employment." showSearch={false} />
      <Card>There is no probation review to hold. Open a person to see their record.</Card>
      <DataTable caption="On probation" columns={columns} rows={query.data?.rows} rowKey={(r) => r.staffId} loading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()} emptyTitle="Nobody is on probation" emptyBody="Set a probation end date on a person's record." pageSize={25} />
    </div>
  );
}
