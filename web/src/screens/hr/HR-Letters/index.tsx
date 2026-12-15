import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { PersonLetters } from '../_kit/PersonLettersPanels';
import { PersonPicker } from '../_kit/PersonPicker';
import type { LetterTemplate, TemplatesResponse } from '../_kit/letters';

/**
 * HR-Letters (HR wave 3) on GET /hr/letter-templates and /hr/people/:id/letters: the wording of each letter and
 * whether it is approved, and making a letter for one person. A draft cannot be used; the CEO approves wording after
 * the lawyer has checked it. Letters that carry pay are the CEO's, so they show here only as "CEO makes this one",
 * and no amount is on this screen.
 */
export default function HrLetters() {
  const [staffId, setStaffId] = useState('');
  const query = useQuery({ queryKey: ['hr', 'templates'], queryFn: () => api.get<TemplatesResponse>('/hr/letter-templates') });
  const columns: Column<LetterTemplate>[] = [
    { key: 'title', header: 'Letter', sortValue: (r) => r.title, cell: (r) => r.title },
    {
      key: 'status',
      header: 'Wording',
      cell: (r) =>
        r.issuableVersion === null ? <StatusPill tone="warn">Draft: waiting for the CEO</StatusPill> : <StatusPill tone="good">Approved · version {r.issuableVersion}</StatusPill>,
    },
    { key: 'who', header: 'Made by', cell: (r) => (r.needsMoney && !['offer_letter', 'appointment_letter'].includes(r.key) ? 'The CEO (it carries pay)' : 'HR') },
  ];
  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title="Letters" subtitle="Make a letter from approved wording, and see the letters already made." showSearch={false} />
      <Card title="Letter wording">
        <DataTable
          caption="Letter wording"
          columns={columns}
          rows={query.data?.templates}
          rowKey={(r) => r.key}
          loading={query.isPending}
          error={query.isError ? query.error : undefined}
          onRetry={() => void query.refetch()}
          emptyTitle="No letters set up"
          emptyBody="Reload in a moment."
          pageSize={20}
        />
      </Card>
      <Card title="Letters for a person">
        <PersonPicker value={staffId} onChange={setStaffId} />
      </Card>
      {staffId ? <PersonLetters key={staffId} staffId={staffId} mode="hr" /> : null}
    </div>
  );
}
