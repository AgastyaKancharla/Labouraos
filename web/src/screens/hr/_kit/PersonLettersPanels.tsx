import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { DateField, MoneyField, SelectField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { downloadWithToken, openWithToken, postForm } from '../../finance/_kit/upload';
import {
  POLICY_STATE_NAME,
  typedNamesIn,
  type IssuedLetter,
  type LetterPreview,
  type PayPhase,
  type PersonPolicies,
  type PersonPolicy,
  type TemplatesResponse,
} from './letters';

const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
const shortDate = (iso: string) => iso.slice(0, 10);
/** The two pay letters HR may make; the server fills the amounts from the joiner. */
const JOINER_LETTER_KEYS = ['offer_letter', 'appointment_letter'];
const NO_PAY: { probation: PayPhase; confirmed: PayPhase } = {
  probation: { basicPaise: null, hraPaise: null, otherPaise: null },
  confirmed: { basicPaise: null, hraPaise: null, otherPaise: null },
};

/**
 * The letters of one person: the ones already made, and a form to make another from an approved template.
 * `mode="hr"` offers the letters that carry no pay, and the offer and appointment letter (the server fills their pay from the joiner; HR types none). `mode="ceo"` offers only the letters that
 * carry the pay annexure, with the pay entered here in rupees and sent as whole paise. The server decides who may do
 * what; the choice of templates here is only so nobody is offered what would be refused.
 */
export function PersonLetters({ staffId, mode }: { staffId: string; mode: 'hr' | 'ceo' }) {
  const toast = useToast();
  const client = useQueryClient();
  const templates = useQuery({ queryKey: ['hr', 'templates'], queryFn: () => api.get<TemplatesResponse>('/hr/letter-templates') });
  const letters = useQuery({ queryKey: ['hr', 'letters', staffId], queryFn: () => api.get<{ letters: IssuedLetter[] }>(`/hr/people/${staffId}/letters`) });
  const [templateKey, setTemplateKey] = useState('');
  const [typed, setTyped] = useState<Record<string, string | boolean>>({});
  const [pay, setPay] = useState(NO_PAY);
  const [petrolPaise, setPetrolPaise] = useState<number | null>(null);
  const [preview, setPreview] = useState<LetterPreview | null>(null);

  // HR also makes the offer and appointment letter: their pay comes from the joiner, HR types no amount (owner decision 15 Dec 2026).
  const offered = (t: { key: string; needsMoney: boolean }) => (mode === 'ceo' ? t.needsMoney : !t.needsMoney || JOINER_LETTER_KEYS.includes(t.key));
  const issuable = useMemo(() => (templates.data?.templates ?? []).filter((t) => t.issuableVersion !== null && offered(t)), [templates.data, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const drafts = (templates.data?.templates ?? []).filter((t) => t.issuableVersion === null && offered(t));
  const chosen = issuable.find((t) => t.key === templateKey);
  const body = chosen?.versions.find((v) => v.version === chosen.issuableVersion)?.body ?? '';
  const fields = useMemo(() => typedNamesIn(body, templates.data?.placeholders ?? []), [body, templates.data]);
  /** The letter has a petrol allowance line (field agents only; the server adds it for a field agent). */
  const hasPetrol = /\{\{\s*pay_petrol\s*\}\}/.test(body);

  const request = () => {
    const inputs: Record<string, string | number | boolean> = {};
    for (const f of fields) {
      const v = typed[f.key];
      if (f.kind === 'flag') inputs[f.key] = v === true;
      else if (typeof v === 'string' && v.trim() !== '') inputs[f.key] = f.kind === 'int' ? Number(v) : v.trim();
    }
    const payload: Record<string, unknown> = { templateKey, inputs };
    if (mode === 'ceo') {
      payload.pay = {
        probation: { basicPaise: pay.probation.basicPaise ?? 0, hraPaise: pay.probation.hraPaise ?? 0, otherPaise: pay.probation.otherPaise ?? 0 },
        confirmed: { basicPaise: pay.confirmed.basicPaise ?? 0, hraPaise: pay.confirmed.hraPaise ?? 0, otherPaise: pay.confirmed.otherPaise ?? 0 },
        ...(hasPetrol && petrolPaise ? { petrolPaise } : {}),
      };
    }
    return payload;
  };

  const check = useMutation({
    mutationFn: () => api.post<LetterPreview>(`/hr/people/${staffId}/letters/preview`, request()),
    onSuccess: setPreview,
    onError: (e) => toast.error(errorText(e)),
  });
  const issue = useMutation({
    mutationFn: () => api.post<IssuedLetter>(`/hr/people/${staffId}/${mode === 'ceo' ? 'money-letters' : 'letters'}`, request()),
    onSuccess: (made) => {
      toast.success(`Letter ${made.refNo} made`);
      setPreview(null);
      setTyped({});
      setPay(NO_PAY);
      setPetrolPaise(null);
      void client.invalidateQueries({ queryKey: ['hr', 'letters', staffId] });
    },
    onError: (e) => {
      toast.error(errorText(e));
      if (e instanceof ApiError) setPreview(null);
    },
  });
  const acknowledge = useMutation({
    mutationFn: (id: string) => api.post(`/hr/letters/${id}/acknowledge`, {}),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['hr', 'letters', staffId] }),
    onError: (e) => toast.error(errorText(e)),
  });

  const columns: Column<IssuedLetter>[] = [
    { key: 'refNo', header: 'Number', sortValue: (r) => r.refNo },
    { key: 'title', header: 'Letter', cell: (r) => `${r.title} (wording v${r.templateVersion})` },
    { key: 'issuedAt', header: 'Made', cell: (r) => `${shortDate(r.issuedAt)}${r.issuedByName ? ` by ${r.issuedByName}` : ''}`, sortValue: (r) => r.issuedAt },
    {
      key: 'ack',
      header: 'Signed copy',
      cell: (r) =>
        r.acknowledgedAt ? (
          <StatusPill tone="good">Back {shortDate(r.acknowledgedAt)}</StatusPill>
        ) : (
          <Button size="compact" aria-label={`Mark signed copy of ${r.refNo} as back`} onClick={() => acknowledge.mutate(r.id)} disabled={acknowledge.isPending}>
            Mark as back
          </Button>
        ),
    },
    {
      key: 'file',
      header: 'PDF',
      cell: (r) =>
        r.canDownload ? (
          <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
            <Button size="compact" variant="secondary" aria-label={`Open PDF of ${r.refNo}`} onClick={() => openWithToken(`/hr/letters/${r.id}/file`).catch((e) => toast.error(errorText(e)))}>
              Open PDF
            </Button>
            <Button size="compact" aria-label={`Download PDF of ${r.refNo} to print`} onClick={() => downloadWithToken(`/hr/letters/${r.id}/file`, `${r.refNo}.pdf`).catch((e) => toast.error(errorText(e)))}>
              Download to print
            </Button>
          </span>
        ) : (
          <span>Only the CEO can open this one</span>
        ),
    },
  ];

  const setPayPart = (phase: 'probation' | 'confirmed', part: keyof PayPhase) => (value: number | null) => setPay((p) => ({ ...p, [phase]: { ...p[phase], [part]: value } }));

  return (
    <>
      <Card title="Letters made for this person">
        <DataTable
          caption="Letters"
          columns={columns}
          rows={letters.data?.letters}
          rowKey={(r) => r.id}
          loading={letters.isPending}
          error={letters.isError ? letters.error : undefined}
          onRetry={() => void letters.refetch()}
          emptyTitle="No letters yet"
          emptyBody="Make one below once its wording is approved."
          pageSize={10}
        />
      </Card>
      <Card title={mode === 'ceo' ? 'Make a letter that carries pay' : 'Make a letter'}>
        {templates.isSuccess && issuable.length === 0 ? <p>No wording is approved yet for these letters. The CEO approves it after the lawyer has checked it.</p> : null}
        {drafts.length ? <p>Waiting for approval: {drafts.map((d) => d.title).join(', ')}.</p> : null}
        {issuable.length ? (
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              issue.mutate();
            }}
          >
            {mode === 'hr' ? (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {([['offer_letter', 'Make offer letter'], ['appointment_letter', 'Make appointment letter']] as const).map(([key, label]) =>
                  issuable.some((t) => t.key === key) ? (
                    <Button
                      key={key}
                      type="button"
                      variant={templateKey === key ? 'primary' : 'secondary'}
                      onClick={() => {
                        setTemplateKey(key);
                        setTyped({});
                        setPreview(null);
                      }}
                    >
                      {label}
                    </Button>
                  ) : null,
                )}
              </div>
            ) : null}
            {mode === 'hr' && JOINER_LETTER_KEYS.includes(templateKey) ? <p>The pay on this letter comes from the joiner. You cannot change it here.</p> : null}
            <SelectField
              label="Letter"
              value={templateKey}
              onChange={(v) => {
                setTemplateKey(v);
                setTyped({});
                setPreview(null);
              }}
              placeholder="Choose a letter"
              options={issuable.map((t) => ({ value: t.key, label: `${t.title} (wording v${t.issuableVersion})` }))}
            />
            {fields.map((f) =>
              f.kind === 'date' ? (
                <DateField key={f.key} label={f.label} value={typeof typed[f.key] === 'string' ? (typed[f.key] as string) : ''} onChange={(v) => setTyped((t) => ({ ...t, [f.key]: v }))} />
              ) : f.kind === 'enum' ? (
                <SelectField key={f.key} label={f.label} value={typeof typed[f.key] === 'string' ? (typed[f.key] as string) : ''} onChange={(v) => setTyped((t) => ({ ...t, [f.key]: v }))} placeholder="Choose" options={(f.options ?? []).map((o) => ({ value: o, label: o.replace(/_/g, ' ') }))} />
              ) : f.kind === 'flag' ? (
                <label key={f.key} style={{ display: 'block' }}>
                  <input type="checkbox" checked={typed[f.key] === true} onChange={(e) => setTyped((t) => ({ ...t, [f.key]: e.target.checked }))} /> {f.label}
                </label>
              ) : (
                <TextField key={f.key} label={f.label} value={typeof typed[f.key] === 'string' ? (typed[f.key] as string) : ''} onChange={(v) => setTyped((t) => ({ ...t, [f.key]: v }))} inputMode={f.kind === 'int' ? 'numeric' : undefined} hint="Leave empty to use what the records hold, where they hold it." />
              ),
            )}
            {mode === 'ceo' && chosen ? (
              <fieldset>
                <legend>Monthly pay (rupees)</legend>
                {(['probation', 'confirmed'] as const).map((phase) => (
                  <div key={phase}>
                    <strong>{phase === 'probation' ? 'During probation' : 'After confirmation'}</strong>
                    <MoneyField label="Basic pay" value={pay[phase].basicPaise} onChange={setPayPart(phase, 'basicPaise')} />
                    <MoneyField label="House rent allowance" value={pay[phase].hraPaise} onChange={setPayPart(phase, 'hraPaise')} />
                    <MoneyField label="Other allowance" value={pay[phase].otherPaise} onChange={setPayPart(phase, 'otherPaise')} />
                  </div>
                ))}
                {hasPetrol ? (
                  <MoneyField
                    label="Petrol allowance a month (field agents only)"
                    value={petrolPaise}
                    onChange={setPetrolPaise}
                    hint="Leave empty to use the amount set on the Salaries page. Not used for other roles."
                  />
                ) : null}
              </fieldset>
            ) : null}
            {preview ? (
              preview.ok ? (
                <pre aria-label="Letter preview" style={{ whiteSpace: 'pre-wrap' }}>
                  {preview.text}
                </pre>
              ) : (
                <div role="alert">
                  <p>These details are missing:</p>
                  <ul>
                    {preview.missing.map((m) => (
                      <li key={m.key}>
                        {m.label}
                        {m.hint ? ` (${m.hint})` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )
            ) : null}
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <Button variant="secondary" disabled={!templateKey || check.isPending} onClick={() => check.mutate()}>
                Preview
              </Button>
              <Button type="submit" variant="primary" disabled={!templateKey || issue.isPending}>
                Make the letter
              </Button>
            </div>
          </form>
        ) : null}
      </Card>
    </>
  );
}

/**
 * One person's policy sign-off: which required policies are signed, which are missing, and a form for HR to
 * record the acknowledgement on the joining day (signed paper with the scan, or on screen).
 */
export function PersonPolicyPanel({ staffId }: { staffId: string }) {
  const toast = useToast();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['hr', 'policy-acceptances', staffId], queryFn: () => api.get<PersonPolicies>(`/hr/people/${staffId}/policy-acceptances`) });
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const [method, setMethod] = useState('signed_paper');
  const [file, setFile] = useState<File | null>(null);
  const d = query.data;
  const open = (d?.policies ?? []).filter((p) => p.state === 'missing' || p.state === 'older_version');
  const picked = open.filter((p) => chosen[p.key] !== false).map((p) => p.key);

  const record = useMutation({
    mutationFn: () => {
      if (file && method === 'signed_paper') {
        const form = new FormData();
        form.append('policyKeys', JSON.stringify(picked));
        form.append('method', method);
        form.append('file', file);
        return postForm<PersonPolicies>(`/hr/people/${staffId}/policy-acceptances`, form);
      }
      return api.post<PersonPolicies>(`/hr/people/${staffId}/policy-acceptances`, { policyKeys: picked, method });
    },
    onSuccess: (next) => {
      client.setQueryData(['hr', 'policy-acceptances', staffId], next);
      void client.invalidateQueries({ queryKey: ['hr', 'policies-pending'] });
      setChosen({});
      setFile(null);
      toast.success('Recorded');
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const columns: Column<PersonPolicy>[] = [
    { key: 'title', header: 'Policy', cell: (r) => `${r.title} (version ${r.version})${r.required ? '' : ' (if it applies)'}` },
    {
      key: 'state',
      header: 'State',
      cell: (r) => (
        <StatusPill tone={r.state === 'signed' ? 'good' : r.state === 'missing' ? 'warn' : r.state === 'older_version' ? 'crit' : 'muted'}>
          {POLICY_STATE_NAME[r.state]}
          {r.state === 'signed' && r.acceptedAt ? ` · ${shortDate(r.acceptedAt)}` : ''}
        </StatusPill>
      ),
    },
    {
      key: 'scan',
      header: 'Signed scan',
      cell: (r) =>
        r.hasScan && r.acceptanceId ? (
          <Button size="compact" variant="secondary" aria-label={`Open the signed scan for ${r.title}`} onClick={() => openWithToken(`/hr/people/${staffId}/policy-acceptances/${r.acceptanceId}/scan`).catch((e) => toast.error(errorText(e)))}>
            Open
          </Button>
        ) : (
          <span>{r.method === 'signed_paper' ? 'Not added yet' : '—'}</span>
        ),
    },
  ];

  return (
    <Card title={d ? `Policies · ${d.signedCount} of ${d.requiredCount} required signed` : 'Policies'}>
      <DataTable caption="Policies" columns={columns} rows={d?.policies} rowKey={(r) => r.key} loading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()} emptyTitle="No policy is approved yet" emptyBody="The CEO approves each policy after the lawyer has checked it." pageSize={20} />
      {d?.notApprovedYet.length ? <p>Not approved yet, so it cannot be signed: {d.notApprovedYet.map((p) => p.title).join(', ')}.</p> : null}
      {open.length ? (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (picked.length) record.mutate();
          }}
        >
          <fieldset>
            <legend>Record the acknowledgement</legend>
            {open.map((p) => (
              <label key={p.key} style={{ display: 'block' }}>
                <input type="checkbox" checked={chosen[p.key] !== false} onChange={(e) => setChosen((c) => ({ ...c, [p.key]: e.target.checked }))} /> {p.title}
              </label>
            ))}
            <SelectField
              label="How it was signed"
              value={method}
              onChange={setMethod}
              options={[
                { value: 'signed_paper', label: 'Signed paper' },
                { value: 'on_screen', label: 'On screen' },
              ]}
            />
            {method === 'signed_paper' ? (
              <label>
                Scan of the signed paper (optional)
                <input type="file" accept="application/pdf,image/*" aria-label="Scan of the signed paper" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </label>
            ) : null}
            <Button type="submit" variant="primary" disabled={!picked.length || record.isPending}>
              Record
            </Button>
          </fieldset>
        </form>
      ) : null}
    </Card>
  );
}
