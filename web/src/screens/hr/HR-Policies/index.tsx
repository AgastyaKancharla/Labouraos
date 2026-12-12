import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { PersonPolicyPanel } from '../_kit/PersonLettersPanels';
import { PersonPicker } from '../_kit/PersonPicker';
import type { PendingCount, PoliciesResponse, PolicyRow } from '../_kit/letters';
import { staffRoleLabel } from '../../../lib/format/staffRole';

/**
 * HR-Policies (HR wave 3) on GET /hr/policies, /hr/policies/pending-count and /hr/people/:id/policy-acceptances:
 * which policies are approved, who still owes a signature, and recording a person's acknowledgement on the joining
 * day. A draft policy cannot be signed. Nothing here blocks anyone from signing in.
 */
export default function HrPolicies() {
  const [staffId, setStaffId] = useState('');
  const policies = useQuery({ queryKey: ['hr', 'policies'], queryFn: () => api.get<PoliciesResponse>('/hr/policies') });
  const pending = useQuery({ queryKey: ['hr', 'policies-pending'], queryFn: () => api.get<PendingCount>('/hr/policies/pending-count') });
  const latest = (r: PolicyRow) => r.versions.find((v) => v.version === r.latestApprovedVersion) ?? r.versions[0];
  const columns: Column<PolicyRow>[] = [
    { key: 'title', header: 'Policy', sortValue: (r) => r.title, cell: (r) => r.title },
    {
      key: 'status',
      header: 'Wording',
      cell: (r) => (r.latestApprovedVersion === null ? <StatusPill tone="warn">Draft: waiting for the CEO</StatusPill> : <StatusPill tone="good">Approved · version {r.latestApprovedVersion}</StatusPill>),
    },
    { key: 'roles', header: 'Who signs', cell: (r) => latest(r).appliesTo.map((x) => staffRoleLabel(x)).join(', '), hideOnPhone: true },
    { key: 'summary', header: 'What staff agree to', cell: (r) => latest(r).summary, hideOnPhone: true },
  ];
  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title="Policies" subtitle="Who has signed which policy, and recording a signature on the joining day." showSearch={false} />
      {pending.data ? (
        <Card title="Still to sign">
          <p>
            {pending.data.approvedPolicies === 0
              ? 'No policy is approved yet, so nobody can sign one.'
              : pending.data.missing === 0
                ? 'Everyone has signed every policy that applies to them.'
                : `${pending.data.people} ${pending.data.people === 1 ? 'person has' : 'people have'} ${pending.data.missing} ${pending.data.missing === 1 ? 'signature' : 'signatures'} still to give.`}
          </p>
        </Card>
      ) : null}
      <Card title="Policies">
        <DataTable
          caption="Policies"
          columns={columns}
          rows={policies.data?.policies}
          rowKey={(r) => r.key}
          loading={policies.isPending}
          error={policies.isError ? policies.error : undefined}
          onRetry={() => void policies.refetch()}
          emptyTitle="No policies set up"
          emptyBody="Reload in a moment."
          pageSize={20}
        />
      </Card>
      <Card title="Sign-off for a person">
        <PersonPicker value={staffId} onChange={setStaffId} />
      </Card>
      {staffId ? <PersonPolicyPanel key={staffId} staffId={staffId} /> : null}
    </div>
  );
}
