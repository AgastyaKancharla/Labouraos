import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { StatusPill } from '../../../components/Badge';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDateIST, istDateKey } from '../../../lib/format/date';
import { FormAction } from './kit';
import { staffRoleLabel } from '../../../lib/format/staffRole';

/**
 * Staff salary accounts (M-2, 5 Dec 2026): where each person's salary is sent — a UPI ID or a bank
 * account + IFSC — kept encrypted on the server (GET/PUT /finance/staff-salary-accounts). The list
 * and the pay form show it masked; "Show full details" fetches the full value once (audited) to
 * pay from the company account. Finance cannot set its own account (the CEO does).
 */
export interface SalaryAccount {
  method: 'upi' | 'bank';
  masked: string;
  ifsc: string | null;
  holderName: string;
  setAt: string;
}
interface Row {
  staffId: string;
  code: string;
  name: string;
  role: string;
  active: boolean;
  account: SalaryAccount | null;
}
type Revealed = { method: 'upi'; upiId: string; holderName: string } | { method: 'bank'; accountNumber: string; ifsc: string | null; holderName: string };

export function accountText(a: SalaryAccount | null | undefined): string {
  if (!a) return 'Not saved yet';
  return a.method === 'upi' ? `UPI ${a.masked} · ${a.holderName}` : `Bank ${a.masked} · IFSC ${a.ifsc ?? '—'} · ${a.holderName}`;
}

export function useSalaryAccounts() {
  return useQuery({ queryKey: ['finance', 'staff-salary-accounts'], queryFn: () => api.get<{ rows: Row[] }>('/finance/staff-salary-accounts'), staleTime: 30_000 });
}

/** On the salary pay form: where to send this person's pay, masked, with "Show full details". */
export function SalaryAccountLine({ staffId }: { staffId: string }) {
  const accounts = useSalaryAccounts();
  const row = accounts.data?.rows.find((r) => r.staffId === staffId);
  const [full, setFull] = useState<Revealed | null>(null);
  const reveal = useMutation({ mutationFn: () => api.post<Revealed>(`/finance/staff-salary-accounts/${encodeURIComponent(staffId)}/reveal`), onSuccess: setFull });
  if (accounts.isPending) return <span className="fin-sub">Loading the salary account…</span>;
  if (!row?.account) {
    return <p className="fin-less" style={{ margin: '8px 0 0' }}>No salary account saved for this person. Save it under “Salary accounts” below before paying — never pay from a paper list.</p>;
  }
  return (
    <div style={{ marginTop: 8 }}>
      <div>
        <strong>Send to:</strong> {accountText(row.account)}
      </div>
      {full ? (
        <div className="fin-strong" style={{ marginTop: 4 }}>
          {full.method === 'upi' ? `UPI ID ${full.upiId}` : `Account ${full.accountNumber} · IFSC ${full.ifsc ?? '—'}`} · {full.holderName}
        </div>
      ) : (
        <Button size="compact" onClick={() => reveal.mutate()} loading={reveal.isPending}>
          Show full details
        </Button>
      )}
      {reveal.error && <p className="vno">{reveal.error instanceof ApiError ? reveal.error.message : 'Could not show the details'}</p>}
      <p className="fin-sub" style={{ margin: '4px 0 0' }}>Check the name the bank or UPI app shows matches before sending.</p>
    </div>
  );
}

function SetAccount({ r }: { r: Row }) {
  return (
    <FormAction
      label={r.account ? 'Change' : 'Save account'}
      size="compact"
      title={`Salary account · ${r.code} ${r.name}`}
      description="Copy it from the person's bank passbook, cheque or UPI app, and check it with them. It is stored encrypted; only Finance and the CEO see it, and the change is logged (masked)."
      fields={[
        {
          name: 'method',
          kind: 'select',
          label: 'Paid by',
          required: true,
          initial: r.account?.method ?? '',
          options: [
            { value: '', label: 'Choose' },
            { value: 'upi', label: 'UPI ID' },
            { value: 'bank', label: 'Bank account (NEFT / IMPS)' },
          ],
        },
        { name: 'upiId', kind: 'text', label: 'UPI ID (for UPI)', placeholder: 'name@okaxis' },
        { name: 'accountNumber', kind: 'text', label: 'Account number (for a bank account)', inputMode: 'numeric' },
        { name: 'ifsc', kind: 'text', label: 'IFSC (for a bank account)', placeholder: 'HDFC0001234' },
        { name: 'holderName', kind: 'text', label: 'Account holder’s name', required: true, initial: r.account?.holderName ?? r.name },
        { name: 'reason', kind: 'text', label: 'Note (for a change: why)' },
      ]}
      confirmLabel="Save the salary account"
      run={(v) =>
        api.put(`/finance/staff-salary-accounts/${encodeURIComponent(r.staffId)}`, {
          method: v.method,
          upiId: v.method === 'upi' ? String(v.upiId ?? '').trim() : undefined,
          accountNumber: v.method === 'bank' ? String(v.accountNumber ?? '').trim() : undefined,
          ifsc: v.method === 'bank' ? String(v.ifsc ?? '').trim() : undefined,
          holderName: String(v.holderName ?? '').trim(),
          reason: String(v.reason ?? '').trim() || undefined,
        })
      }
      success={`Salary account saved for ${r.name}`}
    />
  );
}

/** "Salary accounts" on FN-Salaries: everyone's account, masked, with Save / Change. */
export function SalaryAccountsCard() {
  const accounts = useSalaryAccounts();
  const rows = accounts.data?.rows;
  const missing = rows?.filter((r) => r.active && !r.account).length ?? 0;
  const columns: Column<Row>[] = [
    { key: 'who', header: 'Staff member', cell: (r) => <><span className="fin-strong">{r.code} · {r.name}</span><span className="fin-sub">{staffRoleLabel(r.role)}{r.active ? '' : ' · no longer on the staff'}</span></>, csv: (r) => `${r.code} ${r.name}` },
    { key: 'account', header: 'Salary goes to', cell: (r) => (r.account ? accountText(r.account) : <StatusPill tone="warn">Not saved yet</StatusPill>), csv: (r) => accountText(r.account) },
    { key: 'set', header: 'Saved', cell: (r) => (r.account ? formatDateIST(r.account.setAt) : '—'), csv: (r) => (r.account ? istDateKey(r.account.setAt) : ''), hideOnPhone: true },
    { key: 'act', header: '', cell: (r) => <SetAccount r={r} /> },
  ];
  return (
    <Card title={`Salary accounts${missing ? ` · ${missing} not saved yet` : ''}`} flush>
      <DataTable columns={columns} rows={rows} rowKey={(r) => r.staffId} caption="Salary accounts" loading={accounts.isPending} error={accounts.error} onRetry={() => void accounts.refetch()} pageSize={50} emptyTitle="No staff yet." />
    </Card>
  );
}
