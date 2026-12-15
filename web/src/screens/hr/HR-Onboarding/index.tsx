import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { useScreenPath } from '../../../portals/PortalContext';
import { STATUS_NAME, type HrBoardResponse, type HrBoardRow, type HrChecklistListKey } from '../_kit/people';
import { staffRoleLabel } from '../../../lib/format/staffRole';

/**
 * HR-Onboarding (HR wave 3) on GET /hr/checklists: everyone whose onboarding (joiners) or exit (leavers)
 * still has an open step, late ones first. Staff records only: no salary, no phone number, no customer data.
 */
export default function HrOnboarding() {
  const to = useScreenPath();
  const navigate = useNavigate();
  const [list, setList] = useState<HrChecklistListKey>('onboarding');
  const query = useQuery({ queryKey: ['hr', 'checklists', list], queryFn: () => api.get<HrBoardResponse>('/hr/checklists', { query: { list } }) });
  const leaving = list === 'exit';
  const columns: Column<HrBoardRow>[] = [
    { key: 'name', header: 'Name', sortValue: (r) => r.name, cell: (r) => <Link to={to('HR-Person', { id: r.id })}>{r.name}</Link>, csv: (r) => r.name },
    { key: 'code', header: 'Code', sortValue: (r) => r.code },
    { key: 'role', header: 'Role', cell: (r) => staffRoleLabel(r.role) },
    { key: 'status', header: 'Status', cell: (r) => STATUS_NAME[r.status] ?? r.status, hideOnPhone: true },
    { key: 'date', header: leaving ? 'Last day' : 'Joined', cell: (r) => (leaving ? r.lastWorkingOn : r.joinedOn) ?? '—', sortValue: (r) => (leaving ? r.lastWorkingOn : r.joinedOn) ?? '' },
    {
      key: 'progress',
      header: 'Steps done',
      sortValue: (r) => (r.required ? r.done / r.required : 1),
      cell: (r) => (
        <StatusPill tone={r.late ? 'crit' : 'warn'}>
          {r.done} of {r.required}
          {r.late ? ` · ${r.late} late` : ''}
        </StatusPill>
      ),
    },
    { key: 'next', header: 'Next', cell: (r) => (r.next ? `${r.next.label}${r.next.dueOn ? ` (due ${r.next.dueOn})` : ''}` : '—'), hideOnPhone: true },
  ];
  return (
    <div className="lb-page">
      <TopBar
        eyebrow="HR"
        title="Onboarding and exit steps"
        subtitle="Everyone with a step still open. Late ones come first (ESI registration, final pay)."
        showSearch={false}
      />
      <Card>
        <div style={{ display: 'flex', gap: 8 }} role="group" aria-label="Which list">
          <Button variant={leaving ? 'secondary' : 'primary'} aria-pressed={!leaving} onClick={() => setList('onboarding')}>
            Joiners
          </Button>
          <Button variant={leaving ? 'primary' : 'secondary'} aria-pressed={leaving} onClick={() => setList('exit')}>
            Leavers
          </Button>
        </div>
      </Card>
      <DataTable
        caption={leaving ? 'Leavers' : 'Joiners'}
        columns={columns}
        rows={query.data?.rows}
        rowKey={(r) => r.id}
        onRowClick={(r) => navigate(to('HR-Person', { id: r.id }))}
        loading={query.isPending}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle={leaving ? 'No one is leaving' : 'No open joiners'}
        emptyBody={leaving ? 'A leaver shows up when a resignation is recorded or an account is closed.' : 'New joiners show up here until every step is done.'}
        pageSize={25}
      />
    </div>
  );
}
