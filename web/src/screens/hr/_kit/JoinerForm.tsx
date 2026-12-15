import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DateField, MoneyField, SelectField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import type { HrCandidateRow } from './hiring';
import { CEO_MAKES_THESE_LOGINS, CEO_ONLY_JOINER_ROLE_NAME, JOINER_BOSS_LABEL, JOINER_ROLE_NAME, joinerNeedsPay, mayMakeJoinerRole, payPairProblem, type CreatedLogin, type HrJoinerRow, type JoinerBossesResponse } from './joiners';
import { staffRoleLabel } from '../../../lib/format/staffRole';

const EMPTY = { candidateId: '', name: '', role: 'call_agent', reportsToId: '', email: '', joinedOn: '' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * "Add a joiner": one form for HR and the CEO. Pick a candidate who accepted the offer or type a name, pick the role, the boss
 * (it follows the role), the joining date, the email and the probation and confirmed pay. Save keeps the joiner on the list
 * (pay may follow); Make employee record saves and makes the login in one go. Nothing waits for the CEO. The server checks every rule.
 * HR and CEO logins are the CEO's only: HR is not offered a candidate for those roles (a plain line says so), the CEO is.
 */
export function JoinerForm({ onLoginCreated, asCeo = false }: { onLoginCreated: (login: CreatedLogin) => void; asCeo?: boolean }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const [probationPaise, setProbationPaise] = useState<number | null>(null);
  const [confirmedPaise, setConfirmedPaise] = useState<number | null>(null);
  // The joiner already saved by a Make employee record that did not finish: a retry works on this one, never on a new request.
  const [savedId, setSavedId] = useState<string | null>(null);
  const candidates = useQuery({
    queryKey: ['hr', 'candidates', { stage: 'offer_accepted' }],
    queryFn: () => api.get<{ rows: HrCandidateRow[] }>('/hr/hiring/candidates', { query: { stage: 'offer_accepted' } }),
  });
  const allAccepted = candidates.data?.rows ?? [];
  const usable = allAccepted.filter((c) => mayMakeJoinerRole(c.role, asCeo));
  const waitingForCeo = allAccepted.filter((c) => !mayMakeJoinerRole(c.role, asCeo));
  const picked = usable.find((c) => c.id === form.candidateId);
  const role = picked ? picked.role : form.role;
  const bosses = useQuery({
    queryKey: ['hr', 'joiners', 'bosses', role],
    queryFn: () => api.get<JoinerBossesResponse>('/hr/joiners/bosses', { query: { role } }),
    enabled: mayMakeJoinerRole(role, asCeo),
  });
  const bossRows = useMemo(() => bosses.data?.rows ?? [], [bosses.data]);
  // A boss who is the only choice (the CEO, for Manager and Finance) is picked for HR.
  const bossId = form.reportsToId && bossRows.some((b) => b.id === form.reportsToId) ? form.reportsToId : bossRows.length === 1 ? bossRows[0].id : '';
  useEffect(() => {
    if (form.reportsToId && bosses.data && !bossRows.some((b) => b.id === form.reportsToId)) setForm((f) => ({ ...f, reportsToId: '' }));
  }, [bosses.data, bossRows, form.reportsToId]);
  const needsPay = joinerNeedsPay(role);
  const wantsPay = needsPay && (probationPaise !== null || confirmedPaise !== null);

  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Could not save');
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['hr'] });

  /** The problem that stops this form from being sent, or null. `forLogin` also needs the pay. */
  const problem = (forLogin: boolean): string | null => {
    if (!picked && form.name.trim().length < 2) return 'Type the name, or pick a candidate who accepted the offer';
    if (!mayMakeJoinerRole(role, asCeo)) return CEO_MAKES_THESE_LOGINS;
    if (!bossId) return `Pick the ${(JOINER_BOSS_LABEL[role] ?? 'boss').toLowerCase()} this person reports to`;
    if (!form.joinedOn) return 'Pick the joining date';
    if (form.email.trim() && !EMAIL.test(form.email.trim())) return 'The email does not look right';
    if (wantsPay || (forLogin && needsPay)) return payPairProblem(probationPaise, confirmedPaise);
    return null;
  };

  const body = () => ({
    ...(picked ? { candidateId: picked.id } : { name: form.name.trim(), role }),
    reportsToId: bossId,
    email: form.email.trim() || undefined,
    joinedOn: form.joinedOn,
    ...(wantsPay ? { probationPaise, confirmedPaise } : {}),
  });
  const clear = () => {
    setForm({ ...EMPTY, role: form.role });
    setProbationPaise(null);
    setConfirmedPaise(null);
    setSavedId(null);
  };

  const save = useMutation({
    mutationFn: () => api.post<HrJoinerRow>('/hr/joiners', body()),
    onSuccess: (row) => {
      toast.success(row.status === 'approved' ? 'Saved. Ready to make the employee record' : 'Saved. Pay not set yet');
      clear();
      refresh();
    },
    onError,
  });
  const saveAndMake = useMutation({
    mutationFn: async () => {
      let id = savedId;
      if (!id) {
        id = (await api.post<HrJoinerRow>('/hr/joiners', body())).id;
        setSavedId(id);
      } else {
        // An earlier try may have made the login even though the answer did not reach us: look before asking again.
        const now = await api.get<{ rows: HrJoinerRow[] }>('/hr/joiners');
        if (now.rows.find((r) => r.id === id)?.status === 'login_created') {
          clear();
          refresh();
          throw new Error('The employee record was already made on the earlier try. Find the person in the list');
        }
      }
      try {
        return await api.post<CreatedLogin>(`/hr/joiners/${id}/create-login`);
      } catch (e) {
        // The joiner is saved; pressing Make employee record again retries this same joiner.
        refresh();
        throw new Error(`Saved, but the employee record was not made: ${e instanceof ApiError ? e.message : 'press Make employee record again'}`);
      }
    },
    onSuccess: (login) => {
      onLoginCreated(login);
      clear();
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not save'),
  });
  const busy = save.isPending || saveAndMake.isPending;
  const submit = (action: 'save' | 'login') => {
    const why = problem(action === 'login');
    if (why) {
      toast.error(why);
      return;
    }
    if (action === 'save') save.mutate();
    else saveAndMake.mutate();
  };

  return (
    <Card title="Add a joiner">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit('save');
        }}
      >
        <SelectField
          label="Candidate who accepted the offer (optional)"
          value={form.candidateId}
          onChange={(v) => setForm({ ...form, candidateId: v, reportsToId: '' })}
          placeholder="Someone new: type the name below"
          options={usable.map((c) => ({ value: c.id, label: `${c.name} (${staffRoleLabel(c.role)})` }))}
        />
        {waitingForCeo.length > 0 ? (
          <p role="note">
            {CEO_MAKES_THESE_LOGINS} Waiting for the CEO: {waitingForCeo.map((c) => `${c.name} (${staffRoleLabel(c.role)})`).join(', ')}.
          </p>
        ) : null}
        {picked?.possibleLogin ? (
          <p role="note">
            An employee record with this name already exists ({picked.possibleLogin.code}). Check whether it is the same person before you make another.
          </p>
        ) : null}
        {picked ? null : <TextField label="Name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />}
        {picked ? null : <SelectField label="Role" value={form.role} placeholder={null} onChange={(v) => setForm({ ...form, role: v || 'call_agent', reportsToId: '' })} options={Object.entries(asCeo ? { ...JOINER_ROLE_NAME, ...CEO_ONLY_JOINER_ROLE_NAME } : JOINER_ROLE_NAME).map(([value, label]) => ({ value, label }))} />}
        <SelectField
          label={JOINER_BOSS_LABEL[role] ?? 'Reports to'}
          value={bossId}
          onChange={(v) => setForm({ ...form, reportsToId: v })}
          placeholder="Pick one"
          options={bossRows.map((b) => ({ value: b.id, label: b.name }))}
        />
        <DateField label="Joining date" value={form.joinedOn} onChange={(v) => setForm({ ...form, joinedOn: v })} />
        <TextField label="Email (optional)" value={form.email} onChange={(v) => setForm({ ...form, email: v })} inputMode="email" />
        {needsPay ? (
          <>
            <MoneyField label="Probation pay, per month" value={probationPaise} onChange={setProbationPaise} hint="Whole rupees. Can be left for later: the employee record needs it." />
            <MoneyField label="Confirmed pay, per month" value={confirmedPaise} onChange={setConfirmedPaise} hint="Paid once the probation is confirmed. Not more than the probation pay allows: probation may equal it, never exceed it." />
          </>
        ) : (
          <p>{staffRoleLabel(role)} is not on the salary sheet, so there is no pay to set.</p>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button type="submit" variant="secondary" disabled={busy}>
            Save
          </Button>
          <Button type="button" disabled={busy} onClick={() => submit('login')}>
            Make employee record
          </Button>
        </div>
      </form>
    </Card>
  );
}
