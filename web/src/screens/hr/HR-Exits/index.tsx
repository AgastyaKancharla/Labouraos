import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { SelectField, TextField } from '../../../components/fields';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { FormAction } from '../../finance/_kit/kit';
import {
  EXIT_REASON_NAME,
  NOTICE_OUTCOME_NAME,
  REHIRE_NAME,
  SETTLEMENT_NAME,
  notSignedInSuffix,
  pickablePeople,
  type HrExit,
  type HrExitsResponse,
  type HrPeopleResponse,
} from '../_kit/people';
import { staffRoleLabel } from '../../../lib/format/staffRole';

const RATINGS = [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }));
const options = (names: Record<string, string>) => Object.entries(names).map(([value, label]) => ({ value, label }));

/**
 * HR-Exits (HR wave 4): start an exit, keep its dates, the exit interview and the rehire mark, and close it. The
 * settlement is shown as a status and a due date only: Finance prepares it and the CEO approves it, and HR never
 * sees an amount. The exit checklist (assets, access, letters) is on the person's page.
 */
export default function HrExits() {
  const to = useScreenPath();
  const [openId, setOpenId] = useState<string | null>(null);
  const exits = useQuery({ queryKey: ['hr', 'exits'], queryFn: () => api.get<HrExitsResponse>('/hr/exits') });
  const people = useQuery({ queryKey: ['hr', 'people', 'for-exits'], queryFn: () => api.get<HrPeopleResponse>('/hr/people') });
  const staffOptions = pickablePeople(people.data?.rows).map((p) => ({ value: p.id, label: `${p.name} (${p.code}) · ${staffRoleLabel(p.role)}${notSignedInSuffix(p)}` }));
  const opened = exits.data?.rows.find((r) => r.id === openId) ?? null;

  const columns: Column<HrExit>[] = [
    { key: 'name', header: 'Name', sortValue: (r) => r.staff.name, cell: (r) => <Link to={to('HR-Person', { id: r.staff.id })}>{r.staff.name}</Link>, csv: (r) => r.staff.name },
    { key: 'role', header: 'Role', cell: (r) => staffRoleLabel(r.staff.role), hideOnPhone: true },
    { key: 'why', header: 'Why', cell: (r) => EXIT_REASON_NAME[r.reasonCategory] ?? r.reasonCategory, hideOnPhone: true },
    { key: 'last', header: 'Last day', sortValue: (r) => r.lastWorkingDay, cell: (r) => r.lastWorkingDay },
    {
      key: 'settlement',
      header: 'Final pay',
      cell: (r) => (
        <StatusPill tone={r.settlement.status === 'paid' ? 'good' : r.settlement.late ? 'crit' : 'warn'}>
          {SETTLEMENT_NAME[r.settlement.status]}
          {r.settlement.status !== 'paid' ? ` · due ${r.settlement.dueOn}${r.settlement.late ? ' · late' : ''}` : ''}
        </StatusPill>
      ),
    },
    { key: 'steps', header: 'Steps', cell: (r) => (r.checklist ? `${r.checklist.done} of ${r.checklist.required}${r.checklist.late ? ` · ${r.checklist.late} late` : ''}` : '—'), hideOnPhone: true },
    { key: 'status', header: 'Exit', cell: (r) => (r.status === 'closed' ? 'Closed' : r.status === 'settled' ? 'Paid, to close' : 'In progress') },
    {
      key: 'open',
      header: '',
      cell: (r) => (
        <Button size="compact" variant="secondary" aria-label={`Open the exit of ${r.staff.name}`} onClick={() => setOpenId(openId === r.id ? null : r.id)}>
          {openId === r.id ? 'Hide' : 'Open'}
        </Button>
      ),
    },
  ];

  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title="Exits" subtitle="Resignation, notice, clearance, final pay, exit interview and the rehire mark." showSearch={false} />
      <Card title="Someone is leaving">
        {staffOptions.length > 0 ? (
          <FormAction
            label="Start an exit"
            title="Start an exit"
            confirmLabel="Start the exit"
            variant="primary"
            fields={[
              { name: 'staffId', kind: 'select', label: 'Who is leaving', options: staffOptions, required: true, placeholder: 'Choose…' },
              { name: 'reasonCategory', kind: 'select', label: 'Why', options: options(EXIT_REASON_NAME), required: true },
              { name: 'resignedOn', kind: 'date', label: 'Resigned on', hint: 'Needed for a resignation' },
              { name: 'noticeDays', kind: 'text', label: 'Notice days owed', inputMode: 'numeric', hint: 'Leave empty to use the number on their HR record', check: (v) => (!v || /^\d{1,3}$/.test(String(v)) ? undefined : 'A whole number of days') },
              { name: 'lastWorkingDay', kind: 'date', label: 'Last working day', required: true },
              { name: 'noticeOutcome', kind: 'select', label: 'Notice', options: options(NOTICE_OUTCOME_NAME), required: true },
            ]}
            run={(v) =>
              api.post('/hr/exits', {
                staffId: v.staffId,
                reasonCategory: v.reasonCategory,
                resignedOn: v.resignedOn || undefined,
                noticeDays: v.noticeDays ? Number(v.noticeDays) : undefined,
                lastWorkingDay: v.lastWorkingDay,
                noticeOutcome: v.noticeOutcome,
              })
            }
            success="Exit started. Final pay is due 2 working days after the last day."
          />
        ) : (
          <p>{people.isPending ? 'Loading…' : 'No one to choose from.'}</p>
        )}
      </Card>
      <DataTable
        caption="Exits"
        columns={columns}
        rows={exits.data?.rows}
        rowKey={(r) => r.id}
        loading={exits.isPending}
        error={exits.isError ? exits.error : undefined}
        onRetry={() => void exits.refetch()}
        emptyTitle="No exits"
        emptyBody="Start an exit when someone resigns or is let go."
        pageSize={25}
      />
      {opened ? <ExitDetail key={opened.id} exitId={opened.id} to={to} /> : null}
    </div>
  );
}

function ExitDetail({ exitId, to }: { exitId: string; to: ReturnType<typeof useScreenPath> }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['hr', 'exits', exitId], queryFn: () => api.get<HrExit>(`/hr/exits/${exitId}`) });
  const exit = query.data;
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [comment, setComment] = useState('');
  const [rehire, setRehire] = useState('');
  useEffect(() => {
    if (!exit) return;
    setAnswers(Object.fromEntries(Object.entries(exit.interview?.answers ?? {}).map(([k, v]) => [k, String(v)])));
    setComment(exit.interview?.comment ?? '');
    setRehire(exit.rehireMark ?? '');
  }, [exit]);
  const save = useMutation({
    mutationFn: () =>
      api.put<HrExit>(`/hr/exits/${exitId}`, {
        interview: { answers: Object.fromEntries(Object.entries(answers).filter(([, v]) => v).map(([k, v]) => [k, Number(v)])), comment: comment.trim() || null },
        rehireMark: rehire || null,
      }),
    onSuccess: () => {
      toast.success('Saved');
      void queryClient.invalidateQueries({ queryKey: ['hr', 'exits'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save'),
  });
  if (query.isError) return <Card title="Exit">{query.error instanceof ApiError ? query.error.message : 'Could not load this exit.'}</Card>;
  if (!exit) return <Card title="Exit">Loading…</Card>;
  const closed = exit.status === 'closed';
  return (
    <Card title={`${exit.staff.name} · exit`}>
      <ul aria-label="Exit facts">
        <li>
          Last working day {exit.lastWorkingDay} · {NOTICE_OUTCOME_NAME[exit.noticeOutcome] ?? exit.noticeOutcome} ({exit.noticeDays} days owed)
        </li>
        <li>
          Final pay: {SETTLEMENT_NAME[exit.settlement.status]}
          {exit.settlement.status !== 'paid' ? ` · due ${exit.settlement.dueOn}` : ''} · prepared by Finance and approved by the CEO
        </li>
        <li>Relieving and experience letters due by {exit.lettersDueOn}</li>
        <li>
          <Link to={to('HR-Person', { id: exit.staff.id })}>Open the exit checklist (assets, access, letters)</Link>
        </li>
      </ul>
      <h3>Exit interview</h3>
      <div style={{ display: 'grid', gap: 8, maxWidth: 560 }}>
        {(exit.interviewQuestions ?? []).map((q) => (
          <SelectField key={q.key} label={q.label} value={answers[q.key] ?? ''} options={RATINGS} placeholder="Not answered" disabled={closed} onChange={(v) => setAnswers((old) => ({ ...old, [q.key]: v }))} />
        ))}
        <TextField label="Anything else (short, no phone or ID numbers)" value={comment} maxLength={300} disabled={closed} onChange={setComment} />
        <SelectField label="Rehire mark" value={rehire} options={options(REHIRE_NAME)} placeholder="Not set" disabled={closed} onChange={setRehire} />
      </div>
      {!closed ? (
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending}>
            Save interview and rehire mark
          </Button>
          <FormAction
            label="Close the exit"
            title="Close the exit"
            confirmLabel="Close the exit"
            description="The final pay is paid. This closes the account: their work moves to teammates and every sign-in ends."
            disabled={exit.settlement.status !== 'paid' || !exit.rehireMark}
            run={() => api.post(`/hr/exits/${exit.id}/close`, {})}
            success="Exit closed"
          />
        </div>
      ) : (
        <p>Closed on {exit.closedOn}.</p>
      )}
      {!closed && (exit.settlement.status !== 'paid' || !exit.rehireMark) ? <p style={{ opacity: 0.75 }}>To close: the final pay must be paid and the rehire mark set.</p> : null}
    </Card>
  );
}
