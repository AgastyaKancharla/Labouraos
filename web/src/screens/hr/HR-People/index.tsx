import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { StatusPill } from '../../../components/Badge';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { SelectField, TextField } from '../../../components/fields';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { useScreenPath } from '../../../portals/PortalContext';
import { ROLE_NAME, STATUS_NAME, type HrPeopleResponse, type HrPersonRow } from '../_kit/people';
import { staffRoleLabel } from '../../../lib/format/staffRole';

/**
 * HR-People (HR wave 1d) on GET /hr/people: everyone except the CEO, with how much of the joining file is in.
 * No salary, no phone number and no customer data on this screen.
 */
export default function HrPeople() {
  const to = useScreenPath();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const query = useQuery({
    queryKey: ['hr', 'people', { q, role, status }],
    queryFn: () => api.get<HrPeopleResponse>('/hr/people', { query: { q: q.trim() || undefined, role: role || undefined, status: status || undefined } }),
  });
  const columns: Column<HrPersonRow>[] = [
    { key: 'name', header: 'Name', sortValue: (r) => r.name, cell: (r) => <Link to={to('HR-Person', { id: r.id })}>{r.name}</Link>, csv: (r) => r.name },
    { key: 'code', header: 'Code', sortValue: (r) => r.code },
    { key: 'role', header: 'Role', cell: (r) => staffRoleLabel(r.role), sortValue: (r) => staffRoleLabel(r.role) },
    { key: 'status', header: 'Status', cell: (r) => <StatusPill tone={r.status === 'active' ? 'good' : r.status === 'pending_invite' ? 'warn' : 'muted'}>{STATUS_NAME[r.status] ?? r.status}</StatusPill> },
    { key: 'joinedOn', header: 'Joined', cell: (r) => r.joinedOn ?? '—', sortValue: (r) => r.joinedOn ?? '' },
    {
      key: 'file',
      header: 'Joining file',
      sortValue: (r) => (r.joiningFile.required ? r.joiningFile.done / r.joiningFile.required : 1),
      cell: (r) => (
        <StatusPill tone={r.joiningFile.done >= r.joiningFile.required ? 'good' : 'warn'}>
          {r.joiningFile.done} of {r.joiningFile.required}
        </StatusPill>
      ),
    },
  ];
  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title="People" subtitle="Everyone who works at Laboura, and how much of their joining file is in." showSearch={false} />
      <Card>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <TextField label="Name or code" value={q} onChange={setQ} />
          <SelectField
            label="Role"
            value={role}
            onChange={setRole}
            placeholder="Everyone"
            options={Object.entries(ROLE_NAME).map(([value, label]) => ({ value, label }))}
          />
          <SelectField
            label="Status"
            value={status}
            onChange={setStatus}
            placeholder="Any"
            options={Object.entries(STATUS_NAME).map(([value, label]) => ({ value, label }))}
          />
        </div>
      </Card>
      <DataTable
        caption="People"
        columns={columns}
        rows={query.data?.rows}
        rowKey={(r) => r.id}
        onRowClick={(r) => navigate(to('HR-Person', { id: r.id }))}
        loading={query.isPending}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="No one matches"
        emptyBody="Change the name, role or status above."
        pageSize={25}
      />
    </div>
  );
}
