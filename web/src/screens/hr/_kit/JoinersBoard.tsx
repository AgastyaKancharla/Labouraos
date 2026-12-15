import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { MoneyField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatINR } from '../../../lib/format/money';
import { JoinerForm } from './JoinerForm';
import { JOINER_STATUS_NAME, joinerNeedsPay, mayMakeJoinerRole, payPairProblem, type CreatedLogin, type HrJoinerRow } from './joiners';
import { staffRoleLabel } from '../../../lib/format/staffRole';

const payText = (r: HrJoinerRow) =>
  !joinerNeedsPay(r.role) ? 'No pay on the salary sheet' : r.probationPaise != null && r.confirmedPaise != null ? `${formatINR(r.probationPaise)} then ${formatINR(r.confirmedPaise)}` : 'Pay not set yet';

const NEW_LOGINS_SHOWN = 10;

/** Set or change the two pay figures of a joiner whose login is not made yet (HR or the CEO; the last write wins). */
function PayCard({ row, onDone }: { row: HrJoinerRow; onDone: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [probation, setProbation] = useState<number | null>(row.probationPaise ?? null);
  const [confirmed, setConfirmed] = useState<number | null>(row.confirmedPaise ?? null);
  const save = useMutation({
    mutationFn: () => api.post(`/hr/joiners/${row.id}/approve`, { probationPaise: probation, confirmedPaise: confirmed }),
    onSuccess: () => {
      toast.success('Pay saved');
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
      onDone();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save'),
  });
  return (
    <Card title={`Pay for ${row.name}`}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const why = payPairProblem(probation, confirmed);
          if (why) toast.error(why);
          else save.mutate();
        }}
      >
        <MoneyField label="Probation pay, per month" value={probation} onChange={setProbation} />
        <MoneyField label="Confirmed pay, per month" value={confirmed} onChange={setConfirmed} />
        <div style={{ display: 'flex', gap: 8 }}>
          <Button type="submit" disabled={save.isPending}>
            Save pay
          </Button>
          <Button type="button" variant="secondary" onClick={onDone}>
            Close
          </Button>
        </div>
      </form>
    </Card>
  );
}

/**
 * The body of HR-Joiners and C-HrJoiners: the "Add a joiner" form, the temporary password card (shown once), the pay editor
 * and the list of joiners with who made each one. `canTurnDown` adds the CEO's "Turn down" button; `extra` is shown after the list.
 */
export function JoinersBoard({ canTurnDown = false, showNewLogins = false, extra }: { canTurnDown?: boolean; showNewLogins?: boolean; extra?: ReactNode }) {
  // Only the CEO has the "Turn down" button, so it also says who is looking: the CEO may make an HR login, HR may not.
  const isCeo = canTurnDown;
  const toast = useToast();
  const queryClient = useQueryClient();
  const [created, setCreated] = useState<CreatedLogin | null>(null);
  const [editing, setEditing] = useState<HrJoinerRow | null>(null);
  const list = useQuery({ queryKey: ['hr', 'joiners'], queryFn: () => api.get<{ rows: HrJoinerRow[] }>('/hr/joiners') });
  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Could not save');
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['hr'] });
  const make = useMutation({
    mutationFn: (id: string) => api.post<CreatedLogin>(`/hr/joiners/${id}/create-login`),
    onSuccess: (res) => {
      setCreated(res);
      refresh();
    },
    onError,
  });
  const again = useMutation({
    mutationFn: (id: string) => api.post<CreatedLogin>(`/hr/joiners/${id}/new-temp-password`),
    onSuccess: (res) => {
      setCreated({ ...res, again: true });
      refresh();
    },
    onError,
  });
  const cancel = useMutation({ mutationFn: (id: string) => api.post(`/hr/joiners/${id}/cancel`), onSuccess: refresh, onError });
  const reject = useMutation({ mutationFn: (id: string) => api.post(`/hr/joiners/${id}/reject`), onSuccess: refresh, onError });
  const rows = list.data?.rows;
  const open = (r: HrJoinerRow) => r.status === 'requested' || r.status === 'approved';
  const canMake = (r: HrJoinerRow) => mayMakeJoinerRole(r.role, isCeo) && (r.status === 'approved' || (r.status === 'requested' && !joinerNeedsPay(r.role)));
  const columns: Column<HrJoinerRow>[] = [
    { key: 'name', header: 'Name', sortValue: (r) => r.name, cell: (r) => r.name, csv: (r) => r.name },
    { key: 'role', header: 'Role', cell: (r) => staffRoleLabel(r.role) },
    { key: 'boss', header: 'Reports to', cell: (r) => r.reportsToName ?? '—' },
    { key: 'joinedOn', header: 'Joins on', cell: (r) => r.joinedOn },
    { key: 'pay', header: 'Pay', cell: payText },
    { key: 'by', header: 'Added by', cell: (r) => r.requestedByName ?? '—' },
    { key: 'status', header: 'State', cell: (r) => <StatusPill tone={r.status === 'login_created' ? 'good' : r.status === 'rejected' || r.status === 'cancelled' ? 'muted' : 'warn'}>{canMake(r) && r.status === 'requested' ? JOINER_STATUS_NAME.approved : (JOINER_STATUS_NAME[r.status] ?? r.status)}</StatusPill> },
    {
      key: 'act',
      header: 'Action',
      cell: (r) =>
        open(r) ? (
          <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {canMake(r) ? (
              <Button size="compact" aria-label={`Make employee record for ${r.name}`} disabled={make.isPending} onClick={() => make.mutate(r.id)}>
                Make employee record
              </Button>
            ) : !mayMakeJoinerRole(r.role, isCeo) ? (
              <span>The CEO makes this employee record</span>
            ) : null}
            {joinerNeedsPay(r.role) ? (
              <Button size="compact" variant="secondary" aria-label={`${r.payApproved ? 'Change' : 'Set'} pay for ${r.name}`} onClick={() => setEditing(r)}>
                {r.payApproved ? 'Change pay' : 'Set pay'}
              </Button>
            ) : null}
            {mayMakeJoinerRole(r.role, isCeo) ? (
              <Button size="compact" variant="secondary" aria-label={`Cancel request for ${r.name}`} disabled={cancel.isPending} onClick={() => cancel.mutate(r.id)}>
                Cancel
              </Button>
            ) : null}
            {canTurnDown ? (
              <Button size="compact" variant="secondary" aria-label={`Turn down ${r.name}`} disabled={reject.isPending} onClick={() => reject.mutate(r.id)}>
                Turn down
              </Button>
            ) : null}
          </span>
        ) : r.status === 'login_created' ? (
          <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {r.waitingForFirstSignIn && mayMakeJoinerRole(r.role, isCeo) ? (
              <Button size="compact" variant="secondary" aria-label={`New temporary password for ${r.name}`} disabled={again.isPending} onClick={() => again.mutate(r.id)}>
                New temporary password
              </Button>
            ) : null}
            {joinerNeedsPay(r.role) && !r.paySet ? <span>Pay not set: the CEO sets it on the pay screen</span> : null}
          </span>
        ) : null,
    },
  ];
  const newLogins = (rows ?? []).filter((r) => r.status === 'login_created').slice(0, NEW_LOGINS_SHOWN);
  return (
    <>
      {created ? (
        <Card title={created.again ? `New temporary password for ${created.staff.name}` : `Employee record made for ${created.staff.name}`}>
          {created.tempPassword ? (
            <>
              <p>
                Staff code <strong>{created.staff.code}</strong>. Temporary password: <strong data-testid="temp-password">{created.tempPassword}</strong>
              </p>
              <p>
                Give this to the person now. It is shown only once and works for 72 hours; they choose their own password on first sign-in.
                {created.again ? ' The earlier temporary password no longer works.' : ''}
              </p>
            </>
          ) : (
            <p>
              Employee record made. Staff code <strong>{created.staff.code}</strong>. Give the login on the joining day with &quot;New temporary password&quot;.
            </p>
          )}
          {created.payPending ? <p>The pay could not be set automatically (the pay month may be closed). Tell the CEO to set it on the pay screen.</p> : null}
          <Button variant="secondary" onClick={() => setCreated(null)}>
            Done
          </Button>
        </Card>
      ) : null}
      <JoinerForm asCeo={isCeo} onLoginCreated={setCreated} />
      {editing ? <PayCard key={editing.id} row={editing} onDone={() => setEditing(null)} /> : null}
      <DataTable caption="Joiners" columns={columns} rows={rows} rowKey={(r) => r.id} loading={list.isPending} error={list.isError ? list.error : undefined} onRetry={() => void list.refetch()} emptyTitle="No joiners yet" emptyBody="Add a joiner above." pageSize={25} />
      {showNewLogins ? (
        <Card title="New employee records to look at">
          {newLogins.length === 0 ? (
            <p>No new employee records yet.</p>
          ) : (
            <ul>
              {newLogins.map((r) => (
                <li key={r.id}>
                  {r.name} ({staffRoleLabel(r.role)}), made by {r.loginCreatedByName ?? 'HR'}, pay {payText(r)}
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
      {extra}
    </>
  );
}
