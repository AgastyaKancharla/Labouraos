import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { openWithToken, postForm } from '../../finance/_kit/upload';
import { StatusPill } from '../../../components/Badge';
import { Button, buttonClass } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { Modal } from '../../../components/Modal';
import { DataTable, type Column } from '../../../components/DataTable';
import { DateField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import type { HrChecklistItem, HrPersonResponse } from './people';
import { SearchSelect } from '../../../components/fields/SearchSelect';

const GROUP_NAME: Record<HrChecklistItem['group'], string> = { identity: 'Identity, address, bank', education: 'Education and past jobs', statutory: 'PF, ESI, gratuity and tax papers', agreements: 'Agreements and policies' };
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

/**
 * The joining file (step 4 of the journey): every paper with its upload, "checked and correct", rejected and the
 * missing list, as before. Each change goes to the same calls and hands the new person answer back to the page.
 */
export function JoiningFileCard({ personId, data, onData }: { personId: string; data: HrPersonResponse; onData: (next: HrPersonResponse) => void }) {
  const id = personId;
  const toast = useToast();
  const [paperAsk, setPaperAsk] = useState<PaperAsk | null>(null);
  const [paperReason, setPaperReason] = useState('');
  const [paperExpiry, setPaperExpiry] = useState('');
  const [paperReasonError, setPaperReasonError] = useState('');
  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
  const refresh = onData;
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

  const openFile = (kind: string) => {
    openWithToken(`/hr/people/${id}/documents/${kind}/file`).catch(onError);
  };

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
          <SearchSelect aria-label={`Mark ${r.label}`} value="" onChange={(e) => e.target.value && askFor(r, e.target.value)} disabled={mark.isPending}>
            <option value="">Change…</option>
            {DOC_STATUS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </SearchSelect>
        ),
    },
  ];
  return (
    <>
      <Card title={`Joining file · ${data.joiningFile.requiredDone} of ${data.joiningFile.requiredCount} needed papers in`}>
        <DataTable caption="Joining file" columns={columns} rows={data.joiningFile.items} rowKey={(r) => r.key} pageSize={40} />
      </Card>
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
    </>
  );
}
