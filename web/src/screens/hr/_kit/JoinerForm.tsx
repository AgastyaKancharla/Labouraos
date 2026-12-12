import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DateField, MoneyField, SelectField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import type { HrCandidateRow } from './hiring';
import { JOINER_BOSS_LABEL, JOINER_ROLE_NAME, joinerNeedsPay, payPairProblem, type CreatedLogin, type HrJoinerRow, type JoinerBossesResponse } from './joiners';

const EMPTY = { candidateId: '', name: '', role: 'call_agent', reportsToId: '', email: '', joinedOn: '' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * "Add a joiner": one form for HR and the CEO. Pick a candidate who accepted the offer or type a name, pick the role, the boss
 * (it follows the role), the joining date, the email and the probation and confirmed pay. Save keeps the joiner on the list
 * (pay may follow); Create login saves and makes the login in one go. Nothing waits for the CEO. The server checks every rule.
 */
export function JoinerForm({ onLoginCreated }: { onLoginCreated: (login: CreatedLogin) => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const [probationPaise, setProbationPaise] = useState<number | null>(null);
  const [confirmedPaise, setConfirmedPaise] = useState<number | null>(null);
  // The joiner already saved by a Create login that did not finish: a retry works on this one, never on a new request.
  const [savedId, setSavedId] = useState<string | null>(null);
  const candidates = useQuery({
    queryKey: ['hr', 'candidates', { stage: 'offer_accepted' }],
    queryFn: () => api.get<{ rows: HrCandidateRow[] }>('/hr/hiring/candidates', { query: { stage: 'offer_accepted' } }),
  });
  const picked = (candidates.data?.rows ?? []).find((c) => c.id === form.candidateId);
  const role = picked ? picked.role : form.role;
  const bosses = useQuery({
    queryKey: ['hr', 'joiners', 'bosses', role],
    queryFn: () => api.get<JoinerBossesResponse>('/hr/joiners/bosses', { query: { role } }),
    enabled: role in JOINER_ROLE_NAME,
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
    if (!(role in JOINER_ROLE_NAME)) return 'HR makes logins for the roles in the list. This candidate is for another role';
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
      toast.success(row.status === 'approved' ? 'Saved. Ready to make the login' : 'Saved. Pay not set yet');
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
          throw new Error('The login was already made on the earlier try. Find the person in the list; the temporary password was shown only once, so the CEO can issue a new one');
        }
      }
      try {
        return await api.post<CreatedLogin>(`/hr/joiners/${id}/create-login`);
      } catch (e) {
        // The joiner is saved; pressing Create login again retries this same joiner.
        refresh();
        throw new Error(`Saved, but the login was not made: ${e instanceof ApiError ? e.message : 'press Create login again'}`);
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
          options={(candidates.data?.rows ?? []).map((c) => ({ value: c.id, label: `${c.name} (${JOINER_ROLE_NAME[c.role] ?? c.role})` }))}
        />
        {picked ? null : <TextField label="Name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />}
        {picked ? null : <SelectField label="Role" value={form.role} placeholder={null} onChange={(v) => setForm({ ...form, role: v || 'call_agent', reportsToId: '' })} options={Object.entries(JOINER_ROLE_NAME).map(([value, label]) => ({ value, label }))} />}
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
            <MoneyField label="Probation pay, per month" value={probationPaise} onChange={setProbationPaise} hint="Whole rupees. Can be left for later: the login needs it." />
            <MoneyField label="Confirmed pay, per month" value={confirmedPaise} onChange={setConfirmedPaise} hint="Paid once the probation is confirmed. Not more than the probation pay allows: probation may equal it, never exceed it." />
          </>
        ) : (
          <p>A quality auditor has no pay on the salary sheet.</p>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button type="submit" variant="secondary" disabled={busy}>
            Save
          </Button>
          <Button type="button" disabled={busy} onClick={() => submit('login')}>
            Create login
          </Button>
        </div>
      </form>
    </Card>
  );
}
