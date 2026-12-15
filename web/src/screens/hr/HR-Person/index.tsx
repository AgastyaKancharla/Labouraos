import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { openWithToken, postForm } from '../../finance/_kit/upload';
import { StatusPill } from '../../../components/Badge';
import { Button, buttonClass } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { Modal } from '../../../components/Modal';
import { DataTable, type Column } from '../../../components/DataTable';
import { ErrorState } from '../../../components/ErrorState';
import { DateField, SelectField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { PersonLetters, PersonPolicyPanel } from '../_kit/PersonLettersPanels';
import { ChecklistCard } from '../_kit/ChecklistCard';
import { PreJoiningPanel } from '../_kit/PreJoiningPanel';
import { Week1Panel } from '../_kit/Week1Panel';
import { formatDateIST } from '../../../lib/format/date';
import { InsurancePanel } from '../_kit/InsurancePanel';
import { STATUS_NAME, type HrChecklistItem, type HrPersonResponse } from '../_kit/people';
import { CALL_TRACK_NAME } from '../_kit/hiring';
import { staffRoleLabel } from '../../../lib/format/staffRole';

/**
 * HR-Person (HR wave 1d) on GET /hr/people/:id: the staff master, the HR profile and the joining file.
 * PAN, address and the emergency contact are never on the page until HR presses "Show": that call is audited
 * and limited to a number an hour. No salary, no Aadhaar field (the server refuses an Aadhaar number anywhere).
 */
const GROUP_NAME: Record<HrChecklistItem['group'], string> = { identity: 'Identity, address, bank', education: 'Education and past jobs', statutory: 'PF, ESI, gratuity and tax papers', agreements: 'Agreements and policies' };
const MENSTRUAL_REASONS = [
  { value: 'asked_by_staff', label: 'She asked me to' },
  { value: 'recorded_by_mistake', label: 'Recorded by mistake' },
  { value: 'other', label: 'Other' },
];
const EMPLOYMENT = [
  { value: 'full_time', label: 'Full time' },
  { value: 'intern', label: 'Intern' },
  { value: 'fixed_term', label: 'Fixed term' },
];
const DOC_STATUS = [
  { value: 'received', label: 'Received' },
  { value: 'verified', label: 'Checked and correct' },
  { value: 'rejected', label: 'Rejected (ask again)' },
  { value: 'not_needed', label: 'Not needed' },
];

/** The same limits the server checks on the note of a paper (`setDocument`: a short reason of 2 to 200 characters). */
const PAPER_NOTE_MIN = 2;
const PAPER_NOTE_MAX = 200;

/** A paper mark that still needs an answer from HR: a reason (rejected, not needed) and/or the date it stays valid until. */
interface PaperAsk {
  item: HrChecklistItem;
  status: string;
  needsReason: boolean;
  needsExpiry: boolean;
}

interface Form {
  legalName: string;
  designation: string;
  employmentType: string;
  dateOfBirth: string;
  probationEndsOn: string;
  noticeDays: string;
  callTrack: string;
  uanKycDone: boolean;
  esiRegisteredOn: string;
  uan: string;
  esiNumber: string;
  pan: string;
  address: string;
  emergencyName: string;
  emergencyPhone: string;
}
const EMPTY: Form = { legalName: '', designation: '', employmentType: '', dateOfBirth: '', probationEndsOn: '', noticeDays: '', callTrack: '', uanKycDone: false, esiRegisteredOn: '', uan: '', esiNumber: '', pan: '', address: '', emergencyName: '', emergencyPhone: '' };

type Revealed = { pan?: string | null; address?: string | null; emergencyName?: string | null; emergencyPhone?: string | null };

export default function HrPerson() {
  const { id = '' } = useParams<{ id: string }>();
  const to = useScreenPath();
  const toast = useToast();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['hr', 'person', id], queryFn: () => api.get<HrPersonResponse>(`/hr/people/${id}`) });
  const d = query.data;
  const [form, setForm] = useState<Form>(EMPTY);
  const [revealed, setRevealed] = useState<Revealed>({});
  const [menstrualReason, setMenstrualReason] = useState('asked_by_staff');
  const [paperAsk, setPaperAsk] = useState<PaperAsk | null>(null);
  const [paperReason, setPaperReason] = useState('');
  const [paperExpiry, setPaperExpiry] = useState('');
  const [paperReasonError, setPaperReasonError] = useState('');
  const set = (k: keyof Form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!d) return;
    // The typed boxes start empty for the three encrypted fields; the page never holds them until "Show".
    setForm({ ...EMPTY, legalName: d.profile.legalName ?? '', designation: d.profile.designation ?? '', employmentType: d.profile.employmentType ?? '', dateOfBirth: d.profile.dateOfBirth ?? '', probationEndsOn: d.profile.probationEndsOn ?? '', noticeDays: d.profile.noticeDays === null ? '' : String(d.profile.noticeDays), callTrack: d.profile.callTrack ?? '', uanKycDone: d.profile.uanKycDone, esiRegisteredOn: d.profile.esiRegisteredOn ?? '', uan: d.profile.uan ?? '', esiNumber: d.profile.esiNumber ?? '' });
  }, [d]);

  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
  const refresh = (next: HrPersonResponse) => client.setQueryData(['hr', 'person', id], next);

  const save = useMutation({
    mutationFn: () => {
      // Only what was typed is sent: an empty encrypted box means "leave as it is".
      const body: Record<string, unknown> = {
        legalName: form.legalName.trim() || null,
        designation: form.designation.trim() || null,
        employmentType: form.employmentType || null,
        dateOfBirth: form.dateOfBirth || null,
        probationEndsOn: form.probationEndsOn || null,
        noticeDays: form.noticeDays.trim() === '' ? null : Number(form.noticeDays),
        uan: form.uan.trim() || null,
        uanKycDone: form.uanKycDone,
        esiRegisteredOn: form.esiRegisteredOn || null,
        esiNumber: form.esiNumber.trim() || null,
      };
      if (d?.staff.role === 'call_agent') body.callTrack = form.callTrack || null;
      if (form.pan.trim()) body.pan = form.pan.trim();
      if (form.address.trim()) body.address = form.address.trim();
      if (form.emergencyName.trim()) body.emergencyName = form.emergencyName.trim();
      if (form.emergencyPhone.trim()) body.emergencyPhone = form.emergencyPhone.trim();
      return api.put<HrPersonResponse>(`/hr/people/${id}/profile`, body);
    },
    onSuccess: (next) => {
      refresh(next);
      setRevealed({});
      setForm((f) => ({ ...f, pan: '', address: '', emergencyName: '', emergencyPhone: '' }));
      toast.success('Saved');
    },
    onError,
  });

  const mark = useMutation({
    mutationFn: ({ kind, status, note, expiresOn }: { kind: string; status: string; note?: string; expiresOn?: string }) => api.put<HrPersonResponse>(`/hr/people/${id}/documents/${kind}`, { status, note: note || null, expiresOn: expiresOn || null }),
    onSuccess: (next) => {
      refresh(next);
      toast.success('Saved');
    },
    onError,
  });

  const upload = useMutation({
    mutationFn: ({ kind, file }: { kind: string; file: File }) => {
      const form = new FormData();
      form.append('file', file);
      return postForm<HrPersonResponse>(`/hr/people/${id}/documents/${kind}/file`, form);
    },
    onSuccess: (next) => {
      refresh(next);
      toast.success('File saved');
    },
    onError,
  });

  const removeFile = useMutation({
    mutationFn: (kind: string) => api.delete<HrPersonResponse>(`/hr/people/${id}/documents/${kind}/file`),
    onSuccess: (next) => {
      refresh(next);
      toast.success('File removed');
    },
    onError,
  });

  // Menstrual leave (11 Dec 2026): she ticks it herself; HR clears a wrong one or records one on her request.
  const menstrual = useMutation({
    mutationFn: (declared: boolean) => api.put<HrPersonResponse>(`/hr/people/${id}/menstrual-leave`, { declared, reasonCategory: menstrualReason }),
    onSuccess: (next) => {
      refresh(next);
      toast.success('Saved');
    },
    onError,
  });

  const openFile = (kind: string) => {
    openWithToken(`/hr/people/${id}/documents/${kind}/file`).catch(onError);
  };

  const reveal = useMutation({
    mutationFn: (field: 'pan' | 'address' | 'emergency') => api.post<Revealed & { field: string; remainingThisHour: number }>(`/hr/people/${id}/reveal`, { field }),
    onSuccess: (res) => setRevealed((r) => ({ ...r, ...res })),
    onError,
  });

  const closePaperAsk = () => {
    setPaperAsk(null);
    setPaperReason('');
    setPaperExpiry('');
    setPaperReasonError('');
  };
  // Rejected and not-needed ask for a short reason, and a paper with an expiry asks for the date: in a small form on the page, not a browser pop-up.
  const askFor = (item: HrChecklistItem, status: string) => {
    const needsReason = status === 'rejected' || status === 'not_needed';
    const needsExpiry = item.hasExpiry && (status === 'received' || status === 'verified');
    if (!needsReason && !needsExpiry) {
      mark.mutate({ kind: item.key, status });
      return;
    }
    setPaperReason('');
    setPaperExpiry('');
    setPaperReasonError('');
    setPaperAsk({ item, status, needsReason, needsExpiry });
  };
  const confirmPaperAsk = () => {
    if (!paperAsk) return;
    const note = paperReason.trim();
    if (paperAsk.needsReason && (note.length < PAPER_NOTE_MIN || note.length > PAPER_NOTE_MAX)) {
      setPaperReasonError(note.length > PAPER_NOTE_MAX ? `Keep the reason under ${PAPER_NOTE_MAX} characters` : 'Write a short reason before saving');
      return;
    }
    mark.mutate({ kind: paperAsk.item.key, status: paperAsk.status, note: paperAsk.needsReason ? note : '', expiresOn: paperAsk.needsExpiry ? paperExpiry : '' }, { onSuccess: closePaperAsk });
  };

  const columns: Column<HrChecklistItem>[] = [
    {
      key: 'label',
      header: 'Paper',
      cell: (r) => (
        <>
          {r.required ? r.label : r.label.includes('(if') ? r.label : `${r.label} (if it applies)`}
          {r.hint ? <small style={{ display: 'block' }}>{r.hint}</small> : null}
        </>
      ),
    },
    { key: 'group', header: 'Part', cell: (r) => GROUP_NAME[r.group], hideOnPhone: true },
    {
      key: 'state',
      header: 'State',
      cell: (r) => (
        <StatusPill tone={r.state === 'done' ? 'good' : r.state === 'rejected' ? 'crit' : r.state === 'not_needed' ? 'muted' : r.required ? 'warn' : 'muted'}>
          {r.state === 'done' ? (r.status === 'verified' ? 'Checked' : 'In') : r.state === 'rejected' ? 'Rejected' : r.state === 'not_needed' ? 'Not needed' : 'Missing'}
          {r.expiresOn ? ` · until ${r.expiresOn}` : ''}
        </StatusPill>
      ),
    },
    {
      key: 'file',
      header: 'File',
      cell: (r) =>
        r.source === 'profile' ? null : (
          <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {r.hasFile ? (
              <>
                <Button variant="secondary" size="compact" aria-label={`Open ${r.label} file`} onClick={() => openFile(r.key)}>
                  Open
                </Button>
                <Button variant="secondary" size="compact" aria-label={`Remove ${r.label} file`} disabled={removeFile.isPending} onClick={() => window.confirm('Remove this file? The paper goes back to rejected.') && removeFile.mutate(r.key)}>
                  Remove
                </Button>
              </>
            ) : null}
            <label className={buttonClass('secondary', 'compact')} style={{ cursor: 'pointer' }}>
              {upload.isPending && upload.variables?.kind === r.key ? 'Saving…' : r.hasFile ? 'Replace' : 'Upload'}
              <input
                type="file"
                aria-label={`Upload ${r.label}`}
                accept="application/pdf,image/jpeg,image/png,image/webp,image/heic"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) upload.mutate({ kind: r.key, file });
                }}
              />
            </label>
          </span>
        ),
    },
    {
      key: 'mark',
      header: 'Mark',
      cell: (r) =>
        r.source === 'profile' ? (
          <span>Fill in the profile above</span>
        ) : (
          <select aria-label={`Mark ${r.label}`} value="" onChange={(e) => e.target.value && askFor(r, e.target.value)} disabled={mark.isPending}>
            <option value="">Change…</option>
            {DOC_STATUS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        ),
    },
  ];

  if (query.isError) {
    return (
      <div className="lb-page">
        <TopBar eyebrow="HR" title="Person" back={{ to: to('HR-People'), label: 'People' }} showSearch={false} />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  }
  const s = d?.staff;
  return (
    <div className="lb-page">
      <TopBar
        eyebrow="HR"
        title={s?.name ?? 'Person'}
        subtitle={s ? `${s.code} · ${staffRoleLabel(s.role)} · ${STATUS_NAME[s.status] ?? s.status}` : undefined}
        back={{ to: to('HR-People'), label: 'People' }}
        showSearch={false}
      />
      {d && s ? (
        <>
          <Card title="At Laboura">
            <dl>
              <dt>Joined</dt>
              <dd>{s.joinedOn ?? 'Not set'}</dd>
              <dt>Reports to</dt>
              <dd>{s.reportsToName ?? '—'}</dd>
              {s.teamLeadName ? (
                <>
                  <dt>Team lead</dt>
                  <dd>{s.teamLeadName}</dd>
                </>
              ) : null}
              <dt>Work email</dt>
              <dd>{s.email ?? '—'}</dd>
            </dl>
          </Card>
          <Card title="HR profile">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate();
              }}
            >
              <TextField label="Legal name" value={form.legalName} onChange={set('legalName')} />
              <TextField label="Designation" value={form.designation} onChange={set('designation')} />
              <SelectField label="Employment type" value={form.employmentType} onChange={set('employmentType')} options={EMPLOYMENT} placeholder="Not set" />
              <DateField label="Date of birth" mode="dob" value={form.dateOfBirth} onChange={set('dateOfBirth')} />
              <DateField label="Probation ends" value={form.probationEndsOn} onChange={set('probationEndsOn')} />
              {d.defaults?.probationEndsOn ? (
                <Button type="button" size="compact" onClick={() => set('probationEndsOn')(d.defaults?.probationEndsOn ?? '')}>
                  1 month from joining
                </Button>
              ) : null}
              <TextField label="Notice days" value={form.noticeDays} onChange={set('noticeDays')} inputMode="numeric" />
              <Button type="button" size="compact" onClick={() => set('noticeDays')(String(d.defaults?.noticeDays ?? 30))}>
                30 days
              </Button>
              {d.staff.role === 'call_agent' ? <SelectField label="Call track" value={form.callTrack} onChange={set('callTrack')} placeholder="Not set" options={Object.entries(CALL_TRACK_NAME).map(([value, label]) => ({ value, label }))} hint="Which calls this agent was hired for." /> : null}
              <TextField label="UAN (PF number)" value={form.uan} onChange={set('uan')} inputMode="numeric" hint="The 12 digit PF number. Never type an Aadhaar number anywhere." />
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="checkbox" checked={form.uanKycDone} onChange={(e) => setForm((f) => ({ ...f, uanKycDone: e.target.checked }))} />
                UAN KYC done (the employee did it on UMANG)
              </label>
              <TextField label="ESI number" value={form.esiNumber} onChange={set('esiNumber')} inputMode="numeric" />
              <TextField
                label="PAN"
                value={form.pan}
                onChange={set('pan')}
                placeholder={d.profile.pan.set ? `Saved, ends ${d.profile.pan.last4}` : 'ABCDE1234F'}
                hint="Kept encrypted. Leave empty to keep what is saved."
              />
              <DateField label="ESI registered on" value={form.esiRegisteredOn} onChange={set('esiRegisteredOn')} />
              <TextField label="Address" value={form.address} onChange={set('address')} placeholder={d.profile.address.set ? 'Saved' : undefined} hint="Kept encrypted. Leave empty to keep what is saved." />
              <TextField label="Emergency contact name" value={form.emergencyName} onChange={set('emergencyName')} placeholder={d.profile.emergencyContact.set ? 'Saved' : undefined} />
              <TextField
                label="Emergency contact number"
                value={form.emergencyPhone}
                onChange={set('emergencyPhone')}
                inputMode="tel"
                placeholder={d.profile.emergencyContact.set ? `Saved, ends ${d.profile.emergencyContact.phoneLast4}` : undefined}
              />
              <Button type="submit" variant="primary" disabled={save.isPending}>
                Save profile
              </Button>
            </form>
          </Card>
          <PreJoiningPanel personId={s.id} profile={d.profile} hasCurrentAddress={d.profile.address.set} />
          <Card title="Saved details">
            <p>Every time you press Show it is written to the audit log, and you can open only a few an hour.</p>
            <ul aria-label="Saved details">
              <li>
                PAN: {revealed.pan ?? (d.profile.pan.set ? `ends ${d.profile.pan.last4}` : 'not saved')}{' '}
                {d.profile.pan.set && revealed.pan === undefined ? (
                  <Button size="compact" onClick={() => reveal.mutate('pan')} disabled={reveal.isPending}>
                    Show PAN
                  </Button>
                ) : null}
              </li>
              <li>
                Address: {revealed.address ?? (d.profile.address.set ? 'saved' : 'not saved')}{' '}
                {d.profile.address.set && revealed.address === undefined ? (
                  <Button size="compact" onClick={() => reveal.mutate('address')} disabled={reveal.isPending}>
                    Show address
                  </Button>
                ) : null}
              </li>
              <li>
                Emergency contact: {revealed.emergencyName === undefined ? (d.profile.emergencyContact.set ? `saved, number ends ${d.profile.emergencyContact.phoneLast4}` : 'not saved') : `${revealed.emergencyName} · ${revealed.emergencyPhone ?? ''}`}{' '}
                {d.profile.emergencyContact.set && revealed.emergencyName === undefined ? (
                  <Button size="compact" onClick={() => reveal.mutate('emergency')} disabled={reveal.isPending}>
                    Show emergency contact
                  </Button>
                ) : null}
              </li>
            </ul>
          </Card>
          {d.menstrualLeave ? (
            <Card title="Menstrual leave">
              <p>{d.menstrualLeave.declared ? `Menstrual leave: declared${d.menstrualLeave.declaredAt ? ` on ${formatDateIST(d.menstrualLeave.declaredAt)}` : ''}` : 'Menstrual leave: not declared'}</p>
              <SelectField label="Reason" value={menstrualReason} onChange={setMenstrualReason} options={MENSTRUAL_REASONS} />
              {d.menstrualLeave.declared ? (
                <Button onClick={() => menstrual.mutate(false)} disabled={menstrual.isPending}>
                  Clear
                </Button>
              ) : (
                <Button onClick={() => menstrual.mutate(true)} disabled={menstrual.isPending}>
                  Record on request
                </Button>
              )}
            </Card>
          ) : null}
          <ChecklistCard personId={s.id} list="onboarding" />
          <ChecklistCard personId={s.id} list="exit" />
          <Week1Panel staffId={s.id} role={s.role} />
          <InsurancePanel personId={s.id} joinedOn={s.joinedOn} />
          <Card title={`Joining file · ${d.joiningFile.requiredDone} of ${d.joiningFile.requiredCount} needed papers in`}>
            <DataTable caption="Joining file" columns={columns} rows={d.joiningFile.items} rowKey={(r) => r.key} pageSize={40} />
          </Card>
          <PersonPolicyPanel staffId={id} />
          <PersonLetters staffId={id} mode="hr" />
        </>
      ) : null}
      <Modal
        open={paperAsk !== null}
        onClose={closePaperAsk}
        dismissible={!mark.isPending}
        title={paperAsk ? `${paperAsk.item.label}: ${paperAsk.status === 'rejected' ? 'why is it rejected?' : paperAsk.status === 'not_needed' ? 'why is it not needed?' : 'valid until when?'}` : ''}
        footer={
          <>
            <Button onClick={closePaperAsk} disabled={mark.isPending}>
              Cancel
            </Button>
            <Button onClick={confirmPaperAsk} loading={mark.isPending}>
              {paperAsk?.status === 'rejected' ? 'Reject paper' : paperAsk?.status === 'not_needed' ? 'Mark not needed' : 'Save'}
            </Button>
          </>
        }
      >
        {paperAsk?.needsReason && paperAsk.status === 'rejected' && paperAsk.item.hint ? (
          <Button size="compact" variant="secondary" onClick={() => setPaperReason('Aadhaar not masked')}>
            Aadhaar not masked
          </Button>
        ) : null}
        {paperAsk?.needsReason ? (
          <TextField
            label="Reason"
            hint="A short reason about the paper, no personal details"
            value={paperReason}
            onChange={(v) => {
              setPaperReason(v);
              setPaperReasonError('');
            }}
            maxLength={PAPER_NOTE_MAX}
            required
            error={paperReasonError || undefined}
          />
        ) : null}
        {paperAsk?.needsExpiry ? <DateField label="Valid until (optional)" value={paperExpiry} onChange={setPaperExpiry} /> : null}
      </Modal>
    </div>
  );
}
