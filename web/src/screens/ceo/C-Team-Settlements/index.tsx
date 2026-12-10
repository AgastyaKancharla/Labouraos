import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { FormAction } from '../../finance/_kit/kit';
import { REASON_NAME, SettlementLines, StatePill, netText, type SettlementRow, type SettlementSettings, type SettlementsResponse } from '../../finance/_kit/settlements';
import '../../finance/_kit/fin.css';

/**
 * The CEO's settlements (HR wave 4): approve a leaver's full and final pay exactly as Finance prepared it, and set
 * the two rules (gratuity from how many years, and whether unused leave is paid).
 */
export default function CeoSettlements() {
  const query = useQuery({ queryKey: ['finance', 'settlements'], queryFn: () => api.get<SettlementsResponse>('/finance/settlements') });
  const settings = useQuery({ queryKey: ['finance', 'settlements', 'settings'], queryFn: () => api.get<SettlementSettings>('/finance/settlements/settings') });
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = query.data?.rows.find((r) => r.exitId === openId) ?? null;

  const columns: Column<SettlementRow>[] = [
    { key: 'name', header: 'Name', sortValue: (r) => r.staff.name, cell: (r) => `${r.staff.name} (${r.staff.code})`, csv: (r) => r.staff.name },
    { key: 'reason', header: 'Why', cell: (r) => REASON_NAME[r.reasonCategory] ?? r.reasonCategory, hideOnPhone: true },
    { key: 'last', header: 'Last day', sortValue: (r) => r.lastWorkingDay, cell: (r) => r.lastWorkingDay },
    { key: 'due', header: 'Due by', sortValue: (r) => r.dueOn, cell: (r) => (r.late ? `${r.dueOn} · late` : r.dueOn) },
    { key: 'state', header: 'State', cell: (r) => <StatePill row={r} /> },
    { key: 'net', header: 'Net', align: 'right', cell: (r) => (r.settlement ? netText(r.settlement.netPaise) : '—') },
    {
      key: 'act',
      header: '',
      cell: (r) => {
        const s = r.settlement;
        return (
          <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
            {s?.status === 'draft' ? (
              <FormAction
                label="Approve"
                title={`Approve the settlement for ${r.staff.name}`}
                confirmLabel="Approve"
                size="compact"
                variant="primary"
                description={`You approve exactly ${netText(s.netPaise)}. Finance then pays it.`}
                run={() => api.put(`/finance/settlements/${s.id}/approve`, { netPaise: s.netPaise })}
                success="Approved. Finance will pay it."
              />
            ) : null}
            {s ? (
              <Button size="compact" variant="secondary" onClick={() => setOpenId(openId === r.exitId ? null : r.exitId)} aria-label={`${openId === r.exitId ? 'Hide' : 'View'} lines of ${r.staff.name}`}>
                {openId === r.exitId ? 'Hide lines' : 'View lines'}
              </Button>
            ) : null}
          </span>
        );
      },
    },
  ];

  const s = settings.data;
  return (
    <div className="lb-page">
      <TopBar eyebrow="CEO" title="Settlements" subtitle="Approve the full and final pay of people who are leaving." showSearch={false} />
      <DataTable
        caption="Settlements"
        columns={columns}
        rows={query.data?.rows}
        rowKey={(r) => r.exitId}
        loading={query.isPending}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="No one is leaving"
        emptyBody="A settlement waits here once Finance has worked it out."
        pageSize={25}
      />
      {opened?.settlement ? (
        <Card title={`${opened.staff.name} · settlement lines`}>
          <SettlementLines settlement={opened.settlement} />
        </Card>
      ) : null}
      <Card title="Settlement rules">
        {s ? (
          <>
            <p>
              Gratuity is paid from <strong>{s.gratuityQualifyingYears}</strong> completed years (basic × 15 / 26 for each year). Unused leave is <strong>{s.leavePayEnabled ? 'paid' : 'not paid (it lapses every month)'}</strong>.
            </p>
            <FormAction
              label="Change the rules"
              title="Settlement rules"
              confirmLabel="Save"
              fields={[
                { name: 'years', kind: 'text', label: 'Gratuity after how many completed years', required: true, initial: String(s.gratuityQualifyingYears), inputMode: 'numeric', check: (v) => (/^\d+$/.test(String(v ?? '')) && Number(v) >= 1 && Number(v) <= 30 ? undefined : 'A whole number from 1 to 30') },
                { name: 'leave', kind: 'select', label: 'Pay unused leave', required: true, initial: s.leavePayEnabled ? 'yes' : 'no', options: [{ value: 'no', label: 'No: leave lapses every month' }, { value: 'yes', label: 'Yes' }] },
              ]}
              run={(v) => api.put('/finance/settlements/settings', { gratuityQualifyingYears: Number(v.years), leavePayEnabled: v.leave === 'yes' })}
              success="Rules saved"
            />
          </>
        ) : (
          <p>{settings.isError ? 'Could not load the rules.' : 'Loading…'}</p>
        )}
      </Card>
      <p style={{ opacity: 0.75, fontSize: 13 }}>Amounts here are for you and Finance only. HR sees the status and the due date, never a figure.</p>
    </div>
  );
}
