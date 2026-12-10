import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { istDateKey } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { FormAction, Note, paidOnField, utrField, type FormValues } from '../_kit/kit';
import { REASON_NAME, SettlementLines, StatePill, type SettlementRow, type SettlementsResponse } from '../_kit/settlements';
import '../_kit/fin.css';

const money = (v: FormValues[string]) => (typeof v === 'number' ? v : 0);

/**
 * Settlements: the full and final pay of people who are leaving (HR wave 4, GET /finance/settlements).
 * Finance works each one out after the last working day (pay for the days worked, notice, gratuity and the rest
 * follow the payroll rules), the CEO approves it, and Finance pays it with the bank reference. Due 2 working
 * days after the last working day. HR sees only the status and the date, never these amounts.
 */
export default function FnSettlements() {
  const query = useQuery({ queryKey: ['finance', 'settlements'], queryFn: () => api.get<SettlementsResponse>('/finance/settlements') });
  const [openId, setOpenId] = useState<string | null>(null);
  const today = istDateKey(new Date());
  const opened = query.data?.rows.find((r) => r.exitId === openId) ?? null;

  const columns: Column<SettlementRow>[] = [
    { key: 'name', header: 'Name', sortValue: (r) => r.staff.name, cell: (r) => `${r.staff.name} (${r.staff.code})`, csv: (r) => r.staff.name },
    { key: 'reason', header: 'Why', cell: (r) => REASON_NAME[r.reasonCategory] ?? r.reasonCategory, hideOnPhone: true },
    { key: 'last', header: 'Last day', sortValue: (r) => r.lastWorkingDay, cell: (r) => r.lastWorkingDay },
    { key: 'due', header: 'Due by', sortValue: (r) => r.dueOn, cell: (r) => (r.late ? `${r.dueOn} · late` : r.dueOn) },
    { key: 'state', header: 'State', cell: (r) => <StatePill row={r} /> },
    { key: 'net', header: 'Net', align: 'right', cell: (r) => (r.settlement ? (r.settlement.netPaise < 0 ? `− ${formatINR(-r.settlement.netPaise)}` : formatINR(r.settlement.netPaise)) : '—') },
    {
      key: 'act',
      header: '',
      cell: (r) => {
        const s = r.settlement;
        return (
          <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
            {r.exitStatus === 'in_progress' && (!s || s.status === 'draft') ? (
              <FormAction
                label={s ? 'Work out again' : 'Prepare'}
                title={`Settlement for ${r.staff.name}`}
                confirmLabel={s ? 'Work it out again' : 'Work out the settlement'}
                size="compact"
                variant={s ? 'secondary' : 'primary'}
                description="Pay for the days worked, notice not served and gratuity are worked out for you. Add only what the app cannot know."
                fields={[
                  { name: 'incentivePaise', kind: 'money', label: 'Incentive due (if any)' },
                  { name: 'bonusPaise', kind: 'money', label: 'Bonus (if any)' },
                  { name: 'expenseClaimsPaise', kind: 'money', label: 'Expense claims to pay (if any)' },
                  { name: 'advanceRecoveryPaise', kind: 'money', label: 'Advance or loan to recover (if any)' },
                  { name: 'otherLabel', kind: 'text', label: 'Another recovery: what for', hint: 'For example: ID card not returned' },
                  { name: 'otherPaise', kind: 'money', label: 'Another recovery: amount' },
                ]}
                run={(v) =>
                  api.post(`/finance/exits/${r.exitId}/settlement`, {
                    incentivePaise: money(v.incentivePaise),
                    bonusPaise: money(v.bonusPaise),
                    expenseClaimsPaise: money(v.expenseClaimsPaise),
                    advanceRecoveryPaise: money(v.advanceRecoveryPaise),
                    otherRecoveries: String(v.otherLabel ?? '').trim() && money(v.otherPaise) > 0 ? [{ label: String(v.otherLabel).trim(), paise: money(v.otherPaise) }] : [],
                  })
                }
                success="Settlement worked out. It is with the CEO now."
              />
            ) : null}
            {s?.status === 'approved' ? (
              <FormAction
                label="Mark paid"
                title={`Pay ${r.staff.name}`}
                confirmLabel="Record the payment"
                size="compact"
                variant="primary"
                description={s.netPaise > 0 ? `Pay ${formatINR(s.netPaise)} and type the bank reference.` : 'Nothing is to be paid out (the person owes the company or it is nil). Record it as closed.'}
                fields={[utrField('paidRef', 'Bank reference (UTR)', s.netPaise > 0), paidOnField(today)]}
                run={(v) => api.put(`/finance/settlements/${s.id}/paid`, { paidRef: String(v.paidRef ?? '').trim() || undefined, paidOn: v.paidOn })}
                success="Payment recorded. HR can close the exit."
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

  return (
    <div className="lb-page">
      <TopBar eyebrow="Finance" title="Settlements" subtitle="Full and final pay for people who are leaving. Due 2 working days after their last day." showSearch={false} />
      <DataTable
        caption="Settlements"
        columns={columns}
        rows={query.data?.rows}
        rowKey={(r) => r.exitId}
        loading={query.isPending}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="No one is leaving"
        emptyBody="HR starts an exit when someone resigns or is let go. It shows up here from their last working day."
        pageSize={25}
      />
      {opened?.settlement ? (
        <Card title={`${opened.staff.name} · settlement lines`}>
          <SettlementLines settlement={opened.settlement} />
        </Card>
      ) : null}
      <Note>Statutory lines (PF, ESI, professional tax) appear only when the CEO has switched them on in the payroll settings. Unused leave is not paid unless the CEO turns it on.</Note>
    </div>
  );
}
