import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { Modal } from '../../../components/Modal';
import { DataTable, type Column } from '../../../components/DataTable';
import { SelectField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { useAuth } from '../../../auth/AuthProvider';
import { useScreenPath } from '../../../portals/PortalContext';
import { mayMakeJoinerRole } from '../_kit/joiners';
import { CALL_TRACK_NAME, HIRING_ROLE_NAME, REASON_NAME, SOURCE_NAME, STAGES_NEEDING_REASON, STAGE_NAME, mobileDigits, pickableMoves, type HrCandidateRow, type HrOpeningRow, type HrPhoneMatch } from '../_kit/hiring';
import { SearchSelect } from '../../../components/fields/SearchSelect';

/**
 * HR-Candidates (HR wave 4) on GET /hr/hiring/candidates: the pipeline list with the next move of each person.
 * The phone shows its last 4 digits only. Selecting needs the person's consent and a "go" interview round.
 */
export default function HrCandidates() {
  const to = useScreenPath();
  const { session } = useAuth();
  const isCeo = session?.staff.role === 'ceo';
  const toast = useToast();
  const queryClient = useQueryClient();
  const [stage, setStage] = useState('');
  const [q, setQ] = useState('');
  const [form, setForm] = useState({ name: '', role: 'call_agent', source: 'walk_in', phone: '', openingId: '', track: '' });
  const [consent, setConsent] = useState(false);
  const list = useQuery({ queryKey: ['hr', 'candidates', { stage, q }], queryFn: () => api.get<{ rows: HrCandidateRow[] }>('/hr/hiring/candidates', { query: { stage: stage || undefined, q: q.trim() || undefined } }) });
  const openings = useQuery({ queryKey: ['hr', 'openings'], queryFn: () => api.get<{ rows: HrOpeningRow[] }>('/hr/hiring/openings', { query: { status: 'approved' } }) });
  const phoneDigits = mobileDigits(form.phone);
  /**
   * An early hint, before the rest of the form is filled: who already has this number on the same opening.
   * The server checks the same thing again on submit and refuses a duplicate (BUG-HR-01) — this is only
   * here so HR sees it sooner, not the only thing stopping it.
   */
  const phoneCheck = useQuery({
    queryKey: ['hr', 'phone-check', phoneDigits, form.openingId],
    queryFn: () => api.post<{ matches: HrPhoneMatch[] }>('/hr/hiring/candidates/phone-check', { phone: phoneDigits, openingId: form.openingId || undefined }),
    enabled: phoneDigits !== null,
  });
  const samePhone = phoneDigits ? (phoneCheck.data?.matches ?? []) : [];
  /** Set when the server itself refused the submit as a duplicate (BUG-HR-01): shown with a link to the existing candidate. */
  const [duplicate, setDuplicate] = useState<{ id: string; name: string; stage: string } | null>(null);
  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Could not save');
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['hr'] });
  const add = useMutation({
    mutationFn: () => api.post('/hr/hiring/candidates', { name: form.name.trim(), role: form.role, source: form.source, phone: form.phone.trim() || undefined, openingId: form.openingId || undefined, track: form.role === 'call_agent' && form.track ? form.track : undefined, consent }),
    onSuccess: () => {
      toast.success('Candidate added');
      setForm({ ...form, name: '', phone: '' });
      setDuplicate(null);
      refresh();
    },
    onError: (e: unknown) => {
      const details = e instanceof ApiError && e.details && typeof e.details === 'object' ? (e.details as Record<string, unknown>) : null;
      const existingId = details?.existingCandidateId;
      const existingName = details?.existingCandidateName;
      const existingStage = details?.existingCandidateStage;
      if (typeof existingId === 'string' && typeof existingName === 'string' && typeof existingStage === 'string') {
        setDuplicate({ id: existingId, name: existingName, stage: existingStage });
        return;
      }
      onError(e);
    },
  });
  const move = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => api.put(`/hr/hiring/candidates/${id}/stage`, body),
    onSuccess: refresh,
    onError,
  });
  /** The move waiting for a reason: rejecting or withdrawing asks "why" in a form, never a typed key. */
  const [reasonFor, setReasonFor] = useState<{ candidate: HrCandidateRow; stage: string } | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const closeReason = () => {
    setReasonFor(null);
    setReason('');
    setReasonError('');
  };
  const askMove = (c: HrCandidateRow, next: string) => {
    if (STAGES_NEEDING_REASON.includes(next)) {
      setReasonFor({ candidate: c, stage: next });
      return;
    }
    move.mutate({ id: c.id, body: { stage: next } });
  };
  const confirmReason = () => {
    if (!reasonFor) return;
    if (!reason) {
      setReasonError('Pick a reason from the list before saving');
      return;
    }
    move.mutate({ id: reasonFor.candidate.id, body: { stage: reasonFor.stage, reasonCategory: reason } }, { onSuccess: closeReason });
  };
  /** What to do next for a person who accepted the offer: the right place, or the right person, for this role. */
  const loginHint = (r: HrCandidateRow) => {
    if (r.possibleLogin) return `An employee record for this name already exists (${r.possibleLogin.code}). Check it is the same person before making another one.`;
    if (!mayMakeJoinerRole(r.role, isCeo)) return 'The CEO makes this employee record. HR and CEO records are made by the CEO.';
    return <Link to={to('HR-Joiners')}>Make the employee record on New joiners</Link>;
  };
  const columns: Column<HrCandidateRow>[] = [
    { key: 'name', header: 'Name', sortValue: (r) => r.name, cell: (r) => (
        <>
          <Link to={to('HR-Candidate', { id: r.id })}>{r.name}</Link>
          {!r.consentGiven && !['rejected', 'withdrawn', 'joined'].includes(r.stage) ? (
            <div>
              <StatusPill tone="warn">Consent not recorded</StatusPill>
            </div>
          ) : null}
        </>
      ), csv: (r) => r.name },
    { key: 'role', header: 'For', cell: (r) => HIRING_ROLE_NAME[r.role] ?? r.role },
    { key: 'source', header: 'Source', cell: (r) => SOURCE_NAME[r.source] ?? r.source, hideOnPhone: true },
    { key: 'phone', header: 'Phone', cell: (r) => r.phone ?? (r.phoneLast4 ? `ends ${r.phoneLast4}` : '—'), hideOnPhone: true },
    { key: 'stage', header: 'Stage', cell: (r) => <StatusPill tone={r.stage === 'rejected' || r.stage === 'withdrawn' ? 'muted' : r.stage === 'joined' ? 'good' : 'warn'}>{STAGE_NAME[r.stage] ?? r.stage}</StatusPill> },
    {
      key: 'next',
      header: 'Move to',
      cell: (r) =>
        r.stage === 'offer_accepted' || pickableMoves(r.stage).length ? (
          <>
          <SearchSelect aria-label={`Move ${r.name}`} value="" disabled={move.isPending} onChange={(e) => e.target.value && askMove(r, e.target.value)}>
            <option value="">Change…</option>
            {pickableMoves(r.stage).map((s) => (
              <option key={s} value={s}>
                {STAGE_NAME[s]}
              </option>
            ))}
          </SearchSelect>
          {r.stage === 'offer_accepted' ? <div>{loginHint(r)}</div> : null}
          </>
        ) : null,
    },
  ];
  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title="Candidates" subtitle="People applying to Laboura, from first call to joining." showSearch={false} />
      <Card title="Add a candidate">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <TextField label="Name" value={form.name} onChange={(v) => { setForm({ ...form, name: v }); setDuplicate(null); }} />
          <SelectField label="Applying for" value={form.role} onChange={(v) => setForm({ ...form, role: v, track: v === 'call_agent' ? form.track : '' })} options={Object.entries(HIRING_ROLE_NAME).map(([value, label]) => ({ value, label }))} />
          {form.role === 'call_agent' ? <SelectField label="Track" value={form.track} onChange={(v) => setForm({ ...form, track: v })} placeholder="Not set (general interview)" options={Object.entries(CALL_TRACK_NAME).map(([value, label]) => ({ value, label }))} hint="Picks the interview kit. Field agents always have one." /> : null}
          <SelectField label="Source" value={form.source} onChange={(v) => setForm({ ...form, source: v })} options={Object.entries(SOURCE_NAME).map(([value, label]) => ({ value, label }))} />
          <TextField label="Mobile number" value={form.phone} onChange={(v) => { setForm({ ...form, phone: v }); setDuplicate(null); }} inputMode="tel" />
          {samePhone.length ? (
            <p role="alert">
              {`This number is already a candidate on this opening: ${samePhone.map((m) => `${m.name} (${STAGE_NAME[m.stage] ?? m.stage})`).join(', ')}. Open their page instead of adding them again, or choose a different opening if this is a different role.`}
            </p>
          ) : null}
          {duplicate ? (
            <p role="alert">
              {`This mobile number is already a candidate: ${duplicate.name}, stage ${STAGE_NAME[duplicate.stage] ?? duplicate.stage}. `}
              <Link to={to('HR-Candidate', { id: duplicate.id })}>Open it</Link>
            </p>
          ) : null}
          <SelectField label="Opening" value={form.openingId} onChange={(v) => { setForm({ ...form, openingId: v }); setDuplicate(null); }} placeholder="None" options={(openings.data?.rows ?? []).map((o) => ({ value: o.id, label: `${HIRING_ROLE_NAME[o.role] ?? o.role} · ${o.headcount} needed` }))} />
          <p>If the candidate has not agreed yet, you can add them now and record their consent later from their page.</p>
          <label>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> The candidate agreed that Laboura may keep these details for hiring
          </label>
          <Button type="submit" disabled={add.isPending || samePhone.length > 0}>
            Add candidate
          </Button>
        </form>
      </Card>
      <Card>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <TextField label="Name" value={q} onChange={setQ} />
          <SelectField label="Stage" value={stage} onChange={setStage} placeholder="Any" options={Object.entries(STAGE_NAME).map(([value, label]) => ({ value, label }))} />
        </div>
      </Card>
      <Modal
        open={reasonFor !== null}
        onClose={closeReason}
        dismissible={!move.isPending}
        title={reasonFor ? `${reasonFor.stage === 'withdrawn' ? 'Why did' : 'Why is'} ${reasonFor.candidate.name} ${reasonFor.stage === 'withdrawn' ? 'withdraw?' : 'rejected?'}` : ''}
        footer={
          <>
            <Button onClick={closeReason} disabled={move.isPending}>
              Cancel
            </Button>
            <Button onClick={confirmReason} loading={move.isPending}>
              {reasonFor?.stage === 'withdrawn' ? 'Mark as withdrew' : 'Reject candidate'}
            </Button>
          </>
        }
      >
        <SelectField
          label="Reason"
          value={reason}
          onChange={(v) => {
            setReason(v);
            setReasonError('');
          }}
          placeholder="Choose a reason"
          options={Object.entries(REASON_NAME).map(([value, label]) => ({ value, label }))}
          required
          error={reasonError || undefined}
        />
      </Modal>
      <DataTable caption="Candidates" columns={columns} rows={list.data?.rows} rowKey={(r) => r.id} loading={list.isPending} error={list.isError ? list.error : undefined} onRetry={() => void list.refetch()} emptyTitle="No candidates" emptyBody="Add one above, or change the filter." pageSize={25} />
    </div>
  );
}
