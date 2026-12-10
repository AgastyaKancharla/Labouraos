import { StatusPill } from '../../../components/Badge';
import { DataTable, type Column } from '../../../components/DataTable';
import { formatINR } from '../../../lib/format/money';

/**
 * The full and final settlement as Finance and the CEO see it (HR wave 4): GET /finance/settlements. Amounts are
 * integer paise. HR never loads this: the HR exit screen shows only the status and the due date.
 */
export interface SettlementLine {
  key: string;
  label: string;
  kind: 'earning' | 'deduction' | 'recovery';
  paise: number;
  detail: string | null;
}

export interface SettlementView {
  id: string;
  status: 'draft' | 'approved' | 'paid';
  salaryMonth: string | null;
  lines: SettlementLine[];
  earningsPaise: number;
  deductionsPaise: number;
  netPaise: number;
  dueOn: string;
  preparedBy: string | null;
  preparedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  paidBy: string | null;
  paidOn: string | null;
  paidRef: string | null;
}

export interface SettlementRow {
  exitId: string;
  staff: { id: string; code: string; name: string; role: string };
  reasonCategory: string;
  lastWorkingDay: string;
  noticeOutcome: string;
  exitStatus: string;
  dueOn: string;
  late: boolean;
  settlement: SettlementView | null;
}

export interface SettlementsResponse {
  total: number;
  rows: SettlementRow[];
}

export interface SettlementSettings {
  gratuityQualifyingYears: number;
  leavePayEnabled: boolean;
}

export const REASON_NAME: Record<string, string> = {
  resignation: 'Resignation',
  end_of_probation: 'End of probation',
  termination: 'Termination',
  absconding: 'Absconding',
  other: 'Other',
};

export const KIND_NAME: Record<SettlementLine['kind'], string> = { earning: 'Pays', deduction: 'Statutory deduction', recovery: 'Recovered' };

/** The state in plain words, for Finance and the CEO. */
export function settlementState(row: SettlementRow): { text: string; tone: 'muted' | 'warn' | 'good' | 'crit' } {
  const s = row.settlement;
  if (!s) return { text: 'Not prepared', tone: row.late ? 'crit' : 'warn' };
  if (s.status === 'draft') return { text: 'Prepared, waiting for the CEO', tone: 'warn' };
  if (s.status === 'approved') return { text: 'Approved, to pay', tone: 'warn' };
  return { text: s.paidOn ? `Paid ${s.paidOn}` : 'Paid', tone: 'good' };
}

export function netText(netPaise: number): string {
  return netPaise < 0 ? `Owed by the person: ${formatINR(-netPaise)}` : formatINR(netPaise);
}

/** One settlement's lines with the totals under them. */
export function SettlementLines({ settlement }: { settlement: SettlementView }) {
  const columns: Column<SettlementLine>[] = [
    { key: 'label', header: 'Line', cell: (l) => <span>{l.label}{l.detail ? <small style={{ display: 'block', opacity: 0.75 }}>{l.detail}</small> : null}</span> },
    { key: 'kind', header: 'Kind', cell: (l) => KIND_NAME[l.kind], hideOnPhone: true },
    { key: 'amount', header: 'Amount', align: 'right', cell: (l) => (l.kind === 'earning' ? formatINR(l.paise) : `− ${formatINR(l.paise)}`) },
  ];
  return (
    <div>
      <DataTable caption="Settlement lines" columns={columns} rows={settlement.lines} rowKey={(l) => l.key} pageSize={20} />
      <p style={{ marginTop: 8 }}>
        <strong>Pays {formatINR(settlement.earningsPaise)}</strong> · taken off {formatINR(settlement.deductionsPaise)} · <strong>{netText(settlement.netPaise)}</strong>
      </p>
      <p style={{ opacity: 0.75, fontSize: 13 }}>
        Prepared by {settlement.preparedBy ?? 'Finance'}
        {settlement.approvedBy ? ` · approved by ${settlement.approvedBy}` : ''}
        {settlement.paidOn ? ` · paid ${settlement.paidOn}${settlement.paidRef ? ` (ref ${settlement.paidRef})` : ''}` : ''}
      </p>
    </div>
  );
}

export function StatePill({ row }: { row: SettlementRow }) {
  const s = settlementState(row);
  return <StatusPill tone={s.tone}>{s.text}</StatusPill>;
}
