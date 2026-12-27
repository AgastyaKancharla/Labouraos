import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { ErrorState } from '../../../components/ErrorState';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { useNow } from '../../../lib/useNow';
import { MonthPicker, monthName } from '../../ceo/_kit/month';
import { Bars, HBar } from '../../ceo/_kit/kit';
import { ServerDownload } from '../../finance/_kit/download';
import { istMonthKey } from '../../finance/_kit/payroll';
import { ROLE_NAME } from '../_kit/people';
import {
  LEAVE_KIND_NAME,
  REPORT_DOWNLOADS,
  percentText,
  type HrAbsenteeismRow,
  type HrMovementMonth,
  type HrReportsSummary,
} from '../_kit/reports';

const ROLES: Record<string, string> = { ...ROLE_NAME, quality_auditor: 'Quality auditor' };
const roleName = (role: string) => (role === 'all' ? 'Everyone' : (ROLES[role] ?? role));
const shortMonth = (month: string) => `${monthName(month, false).slice(0, 3)} ${month.slice(2, 4)}`;

/**
 * HR-Reports (plan PR 27) on GET /hr/reports/summary?month=: headcount, joiners and leavers, attrition,
 * absenteeism, leave, missing joining documents and tenure. Counts and percentages only, by role: no name,
 * no salary or other money, no customer data. The month picker moves every figure; the tables download as
 * CSV (HR and the CEO only, audited by the server).
 */
export default function HrReports() {
  const now = useNow(60_000);
  const thisMonth = istMonthKey(now);
  const [picked, setPicked] = useState<string | null>(null);
  const month = picked ?? thisMonth;
  const query = useQuery({
    queryKey: ['hr', 'reports', month],
    queryFn: () => api.get<HrReportsSummary>('/hr/reports/summary', { query: { month } }),
  });
  const d = query.data;
  const current = d?.movement.months.find((m) => m.month === month);
  const label = monthName(month);

  const movementColumns: Column<HrMovementMonth>[] = [
    { key: 'month', header: 'Month', cell: (r) => monthName(r.month), sortValue: (r) => r.month },
    { key: 'joiners', header: 'Joiners', align: 'right', sortValue: (r) => r.joiners },
    { key: 'leavers', header: 'Leavers', align: 'right', sortValue: (r) => r.leavers },
    { key: 'avg', header: 'Average headcount', align: 'right', cell: (r) => r.averageHeadcount, sortValue: (r) => r.averageHeadcount, hideOnPhone: true },
    { key: 'attrition', header: 'Attrition', align: 'right', cell: (r) => percentText(r.attritionPercent), sortValue: (r) => r.attritionPercent },
  ];
  const absenteeismColumns: Column<HrAbsenteeismRow>[] = [
    { key: 'role', header: 'Role', cell: (r) => roleName(r.role), sortValue: (r) => roleName(r.role) },
    { key: 'people', header: 'People', align: 'right', sortValue: (r) => r.people },
    { key: 'working', header: 'Working days', align: 'right', cell: (r) => r.workingDays, sortValue: (r) => r.workingDays },
    { key: 'absent', header: 'Absent days', align: 'right', cell: (r) => r.absentDays, sortValue: (r) => r.absentDays },
    { key: 'leave', header: 'Leave days', align: 'right', cell: (r) => r.leaveDays, sortValue: (r) => r.leaveDays, hideOnPhone: true },
    { key: 'pct', header: 'Absenteeism', align: 'right', cell: (r) => percentText(r.absenteeismPercent), sortValue: (r) => r.absenteeismPercent },
  ];
  const absenteeismRows = d && d.absenteeism.byRole.length ? [...d.absenteeism.byRole, { ...d.absenteeism.total, role: 'all' }] : d?.absenteeism.byRole;
  const maxMissing = Math.max(1, ...(d?.documents.byItem.map((i) => i.missing) ?? [1]));
  const maxBand = Math.max(1, ...(d?.tenure.bands.map((b) => b.total) ?? [1]));

  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title="HR numbers" subtitle="Headcount, joiners and leavers, attrition, absenteeism, leave and joining files. Counts and percentages only." showSearch={false} />
      <Card>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <MonthPicker value={month} onChange={setPicked} label="Month" max={thisMonth} min="2020-01" />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Download tables">
            {REPORT_DOWNLOADS.map((r) => (
              <ServerDownload
                key={r.report}
                label={`${r.label} (Excel)`}
                path={`/hr/reports/csv/${r.report}`}
                query={{ month }}
                filename={`hr-${r.report}-${month}.csv`}
                size="compact"
              />
            ))}
          </div>
        </div>
      </Card>
      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <StatGrid>
            <StatTile label="Working now" value={d?.headcount.total.active ?? 0} tone="good" loading={query.isPending} />
            <StatTile label={`Joined in ${label}`} value={current?.joiners ?? 0} tone="royal" loading={query.isPending} />
            <StatTile label={`Left in ${label}`} value={current?.leavers ?? 0} tone="navy" loading={query.isPending} />
            <StatTile label="Attrition this month" value={percentText(current?.attritionPercent)} tone="orange" detail="Leavers ÷ average headcount" loading={query.isPending} />
            <StatTile label="Absenteeism" value={percentText(d?.absenteeism.total.absenteeismPercent)} tone="gold" detail="Absent days ÷ working days" loading={query.isPending} />
            <StatTile label="Leave days taken" value={d?.leave.total.days ?? 0} tone="cyan" loading={query.isPending} />
            <StatTile label="Joining files not complete" value={d?.documents.incomplete ?? 0} tone="red" detail={d ? `of ${d.documents.people} people` : undefined} loading={query.isPending} />
          </StatGrid>

          {d ? (
            <Card title="Joiners and leavers, last 12 months">
              <div style={{ display: 'grid', gap: 18 }}>
                <div>
                  <h3 className="h3">Joiners</h3>
                  <Bars items={d.movement.months.map((m) => ({ label: shortMonth(m.month), value: m.joiners }))} format={(v) => String(v)} name="Joiners" meaning="Staff who joined the company in this month." />
                </div>
                <div>
                  <h3 className="h3">Leavers</h3>
                  <Bars warm items={d.movement.months.map((m) => ({ label: shortMonth(m.month), value: m.leavers }))} format={(v) => String(v)} name="Leavers" meaning="Staff who left the company in this month." />
                </div>
              </div>
            </Card>
          ) : null}
          <DataTable
            caption="Joiners, leavers and attrition by month"
            columns={movementColumns}
            rows={d ? [...d.movement.months].reverse() : undefined}
            rowKey={(r) => r.month}
            loading={query.isPending}
            pageSize={12}
            emptyTitle="No months"
          />

          <DataTable
            caption={`Absenteeism by role, ${label}`}
            columns={absenteeismColumns}
            rows={absenteeismRows}
            rowKey={(r) => r.role}
            loading={query.isPending}
            emptyTitle="No attendance for this month"
            emptyBody="Absenteeism is worked out from attendance days; there are none for this month."
          />

          <Card title={`Leave taken, ${label}`}>
            {d && d.leave.byKind.length ? (
              <table>
                <caption className="sr-only">Leave taken by type</caption>
                <thead>
                  <tr>
                    <th scope="col">Type</th>
                    <th scope="col">Requests</th>
                    <th scope="col">Days</th>
                    <th scope="col">Paid days</th>
                    <th scope="col">Unpaid days</th>
                  </tr>
                </thead>
                <tbody>
                  {d.leave.byKind.map((k) => (
                    <tr key={k.kind}>
                      <th scope="row">{LEAVE_KIND_NAME[k.kind] ?? k.kind}</th>
                      <td>{k.requests}</td>
                      <td>{k.days}</td>
                      <td>{k.paidDays}</td>
                      <td>{k.unpaidDays}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p>{query.isPending ? 'Loading…' : 'No approved leave started in this month.'}</p>
            )}
          </Card>

          <Card title="Joining documents missing">
            {d ? (
              <>
                <ul aria-label="Joining file by role">
                  {d.documents.byRole.map((r) => (
                    <li key={r.role}>
                      {roleName(r.role)}: {r.incomplete} of {r.people} not complete ({r.missingItems} items missing)
                    </li>
                  ))}
                </ul>
                {d.documents.byItem.length ? (
                  <div aria-label="Items missing most">
                    {d.documents.byItem.slice(0, 8).map((i) => (
                      <HBar key={i.key} label={i.label} value={i.missing} max={maxMissing} right={i.missing} warm name="People missing it" meaning="Staff whose file does not have this item yet." />
                    ))}
                  </div>
                ) : (
                  <p>Every required item is in.</p>
                )}
              </>
            ) : (
              <p>Loading…</p>
            )}
          </Card>

          <Card title={d ? `Tenure on ${d.tenure.asOf}` : 'Tenure'}>
            {d ? (
              <div aria-label="Tenure bands">
                {d.tenure.bands.map((b) => (
                  <HBar key={b.band} label={b.label} value={b.total} max={maxBand} right={b.total} name="Staff" meaning="Staff who have been with the company for this length of time." />
                ))}
              </div>
            ) : (
              <p>Loading…</p>
            )}
          </Card>

          <Card title="Headcount by role">
            {d ? (
              <ul aria-label="Headcount by role">
                {d.headcount.rows.map((r) => (
                  <li key={r.role}>
                    {roleName(r.role)}: {r.active} working, {r.notSignedInYet} not signed in yet, {r.deactivated} left
                  </li>
                ))}
              </ul>
            ) : (
              <p>Loading…</p>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
