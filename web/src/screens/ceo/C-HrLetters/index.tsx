import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { PersonLetters } from '../../hr/_kit/PersonLettersPanels';
import { PersonPicker } from '../../hr/_kit/PersonPicker';
import type { LetterTemplate, PoliciesResponse, PolicyRow, TemplatesResponse } from '../../hr/_kit/letters';

const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');

/** Wording for a new version: the text of a letter, or the summary of a policy. Saved as a new draft, never over an old version. */
function NewVersion({ label, initial, onSave, saving }: { label: string; initial: string; onSave: (text: string) => void; saving: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(initial);
  if (!open) {
    return (
      <Button size="compact" variant="secondary" onClick={() => { setText(initial); setOpen(true); }}>
        Write a new version
      </Button>
    );
  }
  return (
    <div>
      <label>
        {label}
        <textarea aria-label={label} rows={14} style={{ width: '100%' }} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <Button variant="primary" disabled={saving || text.trim().length < 10} onClick={() => { onSave(text); setOpen(false); }}>
        Save as a new draft
      </Button>{' '}
      <Button variant="secondary" onClick={() => setOpen(false)}>
        Cancel
      </Button>
    </div>
  );
}

/**
 * C-HrLetters (HR wave 3, CEO only): approve letter wording and policies after the lawyer has signed off, write new
 * versions, and make the letters that carry pay (offer and appointment). An approved version never changes; new
 * wording is a new draft that has to be approved in turn.
 */
export default function CHrLetters() {
  const toast = useToast();
  const client = useQueryClient();
  const [staffId, setStaffId] = useState('');
  const templates = useQuery({ queryKey: ['hr', 'templates'], queryFn: () => api.get<TemplatesResponse>('/hr/letter-templates') });
  const policies = useQuery({ queryKey: ['hr', 'policies'], queryFn: () => api.get<PoliciesResponse>('/hr/policies') });
  const done = () => {
    void client.invalidateQueries({ queryKey: ['hr', 'templates'] });
    void client.invalidateQueries({ queryKey: ['hr', 'policies'] });
  };
  const approveTemplate = useMutation({ mutationFn: (v: { key: string; version: number }) => api.put(`/hr/letter-templates/${v.key}/approve`, { version: v.version }), onSuccess: () => { toast.success('Approved'); done(); }, onError: (e) => toast.error(errorText(e)) });
  const approvePolicy = useMutation({ mutationFn: (v: { key: string; version: number }) => api.put(`/hr/policies/${v.key}/approve`, { version: v.version }), onSuccess: () => { toast.success('Approved'); done(); }, onError: (e) => toast.error(errorText(e)) });
  const newTemplate = useMutation({ mutationFn: (v: { key: string; body: string }) => api.post(`/hr/letter-templates/${v.key}/versions`, { body: v.body }), onSuccess: () => { toast.success('Saved as a new draft'); done(); }, onError: (e) => toast.error(errorText(e)) });
  const newPolicy = useMutation({ mutationFn: (v: { key: string; summary: string }) => api.post(`/hr/policies/${v.key}/versions`, { summary: v.summary }), onSuccess: () => { toast.success('Saved as a new draft'); done(); }, onError: (e) => toast.error(errorText(e)) });

  const templateCard = (t: LetterTemplate) => {
    const newest = t.versions[0];
    return (
      <Card key={t.key} title={`${t.title}${t.needsMoney ? ' (carries pay: CEO only)' : ''}`}>
        {/* Owner, 16 Dec 2026: only the newest version is shown to act on; older ones stay on file under "Past versions". */}
        <p aria-label={`${t.title} newest version`}>
          Version {newest.version}{' '}
          <StatusPill tone={newest.status === 'approved' ? 'good' : 'warn'}>{newest.status === 'approved' ? `Approved${newest.approvedByName ? ` by ${newest.approvedByName}` : ''}` : 'Waiting for your approval'}</StatusPill>{' '}
          {newest.status === 'draft' ? (
            <Button size="compact" variant="primary" aria-label={`Approve ${t.title} version ${newest.version}`} disabled={approveTemplate.isPending} onClick={() => approveTemplate.mutate({ key: t.key, version: newest.version })}>
              Approve
            </Button>
          ) : null}
        </p>
        {t.issuableVersion !== null && t.issuableVersion !== newest.version ? <p>Letters are made from version {t.issuableVersion} until you approve version {newest.version}.</p> : null}
        <PastVersions label={`${t.title} past versions`} versions={t.versions.slice(1)} />
        {newest.reviewNotes ? <p><strong>For the lawyer:</strong> {newest.reviewNotes}</p> : null}
        <details>
          <summary>Read the wording of version {newest.version}</summary>
          <pre style={{ whiteSpace: 'pre-wrap' }}>{newest.body}</pre>
        </details>
        <NewVersion label={`New wording for ${t.title}`} initial={newest.body} saving={newTemplate.isPending} onSave={(body) => newTemplate.mutate({ key: t.key, body })} />
      </Card>
    );
  };

  const policyCard = (p: PolicyRow) => {
    const newest = p.versions[0];
    return (
      <Card key={p.key} title={p.title}>
        <p aria-label={`${p.title} newest version`}>
          Version {newest.version}{' '}
          <StatusPill tone={newest.status === 'approved' ? 'good' : 'warn'}>{newest.status === 'approved' ? `Approved${newest.approvedByName ? ` by ${newest.approvedByName}` : ''}` : 'Waiting for your approval'}</StatusPill>{' '}
          {newest.status === 'draft' ? (
            <Button size="compact" variant="primary" aria-label={`Approve policy ${p.title} version ${newest.version}`} disabled={approvePolicy.isPending} onClick={() => approvePolicy.mutate({ key: p.key, version: newest.version })}>
              Approve
            </Button>
          ) : null}
        </p>
        <PastVersions label={`${p.title} past versions`} versions={p.versions.slice(1)} />
        <p>{newest.summary}</p>
        <NewVersion label={`New summary for ${p.title}`} initial={newest.summary} saving={newPolicy.isPending} onSave={(summary) => newPolicy.mutate({ key: p.key, summary })} />
      </Card>
    );
  };

  return (
    <div className="lb-page">
      <TopBar eyebrow="CEO" title="HR letters and policies" subtitle="Approve the wording after the lawyer has checked it, and make the letters that carry pay." showSearch={false} />
      <h2>Letter wording</h2>
      {templates.isError ? <p role="alert">{errorText(templates.error)}</p> : null}
      {templates.data?.templates.map(templateCard)}
      <h2>Policies</h2>
      {policies.isError ? <p role="alert">{errorText(policies.error)}</p> : null}
      {policies.data?.policies.map(policyCard)}
      <h2>Letters that carry pay</h2>
      <Card title="Offer and appointment letters">
        <PersonPicker value={staffId} onChange={setStaffId} label="Person" />
        <TextFieldHint />
      </Card>
      {staffId ? <PersonLetters key={staffId} staffId={staffId} mode="ceo" /> : null}
    </div>
  );
}

/** Older versions, kept on file and only listed (owner, 16 Dec 2026): nothing to approve here. */
function PastVersions({ label, versions }: { label: string; versions: { version: number; status: string; approvedByName?: string | null }[] }) {
  if (versions.length === 0) return null;
  return (
    <details>
      <summary>Past versions ({versions.length})</summary>
      <ul aria-label={label}>
        {versions.map((v) => (
          <li key={v.version}>
            Version {v.version} · {v.status === 'approved' ? `was approved${v.approvedByName ? ` by ${v.approvedByName}` : ''}` : 'not approved'}
          </li>
        ))}
      </ul>
    </details>
  );
}

function TextFieldHint() {
  return <p>Pay is typed in rupees here and kept as whole paise. HR never sees these letters, their amounts or their files.</p>;
}
