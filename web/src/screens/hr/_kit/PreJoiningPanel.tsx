import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DateField, SelectField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { useAuth } from '../../../auth/AuthProvider';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import type { HrPersonResponse, HrProfile, Nominee, PreviousJob } from './people';

/**
 * "Before joining" details on a person's HR profile (owner decision 15 Dec 2026): the details the PF, ESI, gratuity and
 * tax forms need. HR types them in for now. Personal values are kept encrypted: the page only shows "saved" until HR
 * presses Show (that is written to the audit log and limited an hour). Never asked here: Aadhaar, religion, caste,
 * marital status or health. The last monthly pay of an earlier job is for the CEO only.
 */
const GENDER = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
];
const EDUCATION = [
  { value: 'below_10th', label: 'Below 10th' },
  { value: 'tenth', label: '10th' },
  { value: 'twelfth', label: '12th' },
  { value: 'diploma', label: 'Diploma' },
  { value: 'graduate', label: 'Graduate' },
  { value: 'post_graduate', label: 'Post graduate' },
  { value: 'other', label: 'Other' },
];
const TAX = [
  { value: 'new', label: 'New regime' },
  { value: 'old', label: 'Old regime' },
];
const RELATION = [
  { value: 'spouse', label: 'Spouse' },
  { value: 'son', label: 'Son' },
  { value: 'daughter', label: 'Daughter' },
  { value: 'father', label: 'Father' },
  { value: 'mother', label: 'Mother' },
  { value: 'brother', label: 'Brother' },
  { value: 'sister', label: 'Sister' },
  { value: 'other', label: 'Other' },
];
const MAX_NOMINEES = 3;
const MAX_FAMILY = 8;
const MAX_JOBS = 6;

type ListField = 'pfNominees' | 'gratuityNominees' | 'esiFamily';
type RevealName = 'fatherSpouse' | 'personalEmail' | 'permanentAddress' | ListField;
interface Row {
  name: string;
  relation: string;
  dateOfBirth: string;
  sharePercent: string;
}
interface JobRow {
  company: string;
  role: string;
  from: string;
  to: string;
  payRupees: string;
}
const emptyRow = (): Row => ({ name: '', relation: '', dateOfBirth: '', sharePercent: '' });
const emptyJob = (): JobRow => ({ company: '', role: '', from: '', to: '', payRupees: '' });
const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
const toRows = (list: Nominee[]): Row[] => list.map((n) => ({ name: n.name, relation: n.relation, dateOfBirth: n.dateOfBirth, sharePercent: n.sharePercent === undefined ? '' : String(n.sharePercent) }));
const jobsToRows = (jobs: PreviousJob[]): JobRow[] => jobs.map((j) => ({ company: j.company, role: j.role, from: j.from, to: j.to, payRupees: j.lastMonthlyPayPaise ? String(j.lastMonthlyPayPaise / 100) : '' }));

export function PreJoiningPanel({ personId, profile, hasCurrentAddress }: { personId: string; profile: HrProfile; hasCurrentAddress: boolean }) {
  const toast = useToast();
  const client = useQueryClient();
  const { session } = useAuth();
  const isCeo = session?.staff.role === 'ceo';
  const [gender, setGender] = useState('');
  const [education, setEducation] = useState('');
  const [year, setYear] = useState('');
  const [tax, setTax] = useState('');
  const [previousUan, setPreviousUan] = useState('');
  const [fatherSpouse, setFatherSpouse] = useState('');
  const [email, setEmail] = useState('');
  const [permanent, setPermanent] = useState('');
  const [same, setSame] = useState(false);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [lists, setLists] = useState<Record<ListField, Row[]>>({ pfNominees: [], gratuityNominees: [], esiFamily: [] });
  const [shown, setShown] = useState<Partial<Record<RevealName, string>>>({});

  useEffect(() => {
    setGender(profile.gender ?? '');
    setEducation(profile.educationLevel ?? '');
    setYear(profile.educationYear ? String(profile.educationYear) : '');
    setTax(profile.taxRegime ?? '');
    setPreviousUan(profile.previousUan ?? '');
    setSame(profile.permanentAddress?.sameAsCurrent === true);
    setJobs(jobsToRows(profile.previousJobs ?? []));
  }, [profile]);

  const onSaved = (next: HrPersonResponse) => {
    client.setQueryData(['hr', 'person', personId], next);
    setShown({});
    setFatherSpouse('');
    setEmail('');
    setPermanent('');
    toast.success('Saved');
  };
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.put<HrPersonResponse>(`/hr/people/${personId}/profile`, body),
    onSuccess: onSaved,
    onError: (e) => toast.error(errorText(e)),
  });
  const reveal = useMutation({
    mutationFn: (field: RevealName) => api.post<Record<string, unknown> & { rows?: Nominee[] }>(`/hr/people/${personId}/reveal`, { field }),
    onSuccess: (res, field) => {
      if (field === 'pfNominees' || field === 'gratuityNominees' || field === 'esiFamily') setLists((l) => ({ ...l, [field]: toRows(res.rows ?? []) }));
      else {
        const text = field === 'fatherSpouse' ? res.fatherSpouseName : field === 'personalEmail' ? res.personalEmail : res.permanentAddress;
        setShown((s) => ({ ...s, [field]: typeof text === 'string' ? text : '' }));
      }
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const saveBasics = () => {
    const body: Record<string, unknown> = {
      gender: gender || null,
      educationLevel: education || null,
      educationYear: year.trim() ? Number(year) : null,
      taxRegime: tax || null,
      previousUan: previousUan.trim() || null,
    };
    save.mutate(body);
  };
  const savePersonal = () => {
    const body: Record<string, unknown> = {};
    if (fatherSpouse.trim()) body.fatherSpouseName = fatherSpouse.trim();
    if (email.trim()) body.personalEmail = email.trim();
    if (same) body.permanentSameAsCurrent = true;
    else if (permanent.trim()) body.permanentAddress = permanent.trim();
    if (!Object.keys(body).length) {
      toast.error('Type something to save. Empty boxes keep what is saved.');
      return;
    }
    save.mutate(body);
  };
  const saveJobs = () => {
    save.mutate({
      previousJobs: jobs.map((j) => ({
        company: j.company.trim(),
        role: j.role.trim(),
        from: j.from,
        to: j.to,
        ...(isCeo && j.payRupees.trim() ? { lastMonthlyPayPaise: Math.round(Number(j.payRupees) * 100) } : {}),
      })),
    });
  };
  const saveList = (field: ListField) => {
    const rows = lists[field];
    save.mutate({
      [field]: rows.map((r) => ({
        name: r.name.trim(),
        relation: r.relation,
        dateOfBirth: r.dateOfBirth,
        ...(field === 'esiFamily' ? {} : { sharePercent: Number(r.sharePercent) }),
      })),
    });
  };

  const setRow = (field: ListField, i: number, patch: Partial<Row>) => setLists((l) => ({ ...l, [field]: l[field].map((r, n) => (n === i ? { ...r, ...patch } : r)) }));
  const total = (field: ListField) => lists[field].reduce((sum, r) => sum + (Number(r.sharePercent) || 0), 0);

  const listEditor = (field: ListField, title: string, max: number, shares: boolean, note?: string) => {
    const saved = profile[field];
    const rows = lists[field];
    return (
      <section aria-label={title} style={{ marginTop: 16 }}>
        <h3>{title}</h3>
        {note ? <p>{note}</p> : null}
        <p>{saved?.set ? `${saved.count} saved.` : 'None saved.'}</p>
        {saved?.set && rows.length === 0 ? (
          <Button size="compact" variant="secondary" aria-label={`Show and edit ${title}`} disabled={reveal.isPending} onClick={() => reveal.mutate(field)}>
            Show and edit
          </Button>
        ) : null}
        {rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <TextField label={`${title} ${i + 1}: name`} value={r.name} onChange={(v) => setRow(field, i, { name: v })} />
            <SelectField label={`${title} ${i + 1}: relation`} value={r.relation} onChange={(v) => setRow(field, i, { relation: v })} options={RELATION} placeholder="Choose" />
            <DateField label={`${title} ${i + 1}: date of birth`} mode="dob" value={r.dateOfBirth} onChange={(v) => setRow(field, i, { dateOfBirth: v })} />
            {shares ? <TextField label={`${title} ${i + 1}: share %`} value={r.sharePercent} onChange={(v) => setRow(field, i, { sharePercent: v })} inputMode="numeric" /> : null}
            <Button size="compact" variant="secondary" aria-label={`Remove ${title} ${i + 1}`} onClick={() => setLists((l) => ({ ...l, [field]: l[field].filter((_, n) => n !== i) }))}>
              Remove
            </Button>
          </div>
        ))}
        {shares && rows.length ? <p>Shares add up to {total(field)} of 100.</p> : null}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {rows.length < max ? (
            <Button size="compact" variant="secondary" aria-label={`Add to ${title}`} onClick={() => setLists((l) => ({ ...l, [field]: [...l[field], emptyRow()] }))}>
              Add one
            </Button>
          ) : null}
          {rows.length > 0 || saved?.set ? (
            <Button size="compact" aria-label={`Save ${title}`} disabled={save.isPending || (saved?.set === true && rows.length === 0)} onClick={() => saveList(field)}>
              Save
            </Button>
          ) : null}
        </div>
      </section>
    );
  };

  const secret = (label: string, name: RevealName, isSet: boolean | undefined, masked?: string | null) => (
    <li>
      {label}: {shown[name] !== undefined ? shown[name] : isSet ? (masked ?? 'saved') : 'not saved'}{' '}
      {isSet && shown[name] === undefined ? (
        <Button size="compact" aria-label={`Show ${label}`} disabled={reveal.isPending} onClick={() => reveal.mutate(name)}>
          Show
        </Button>
      ) : null}
    </li>
  );

  return (
    <Card title="Before joining: details for PF, ESI and tax forms">
      <p>HR types these in for now. Never ask for an Aadhaar number or copy, religion, caste or health details.</p>
      <section aria-label="Basic details">
        <SelectField label="Gender (for forms only)" value={gender} onChange={setGender} options={GENDER} placeholder="Not set" />
        <SelectField label="Highest education" value={education} onChange={setEducation} options={EDUCATION} placeholder="Not set" />
        <TextField label="Year passed" value={year} onChange={setYear} inputMode="numeric" />
        <SelectField label="Tax regime" value={tax} onChange={setTax} options={TAX} placeholder="Not set" />
        <TextField label="UAN from an earlier job (if any)" value={previousUan} onChange={setPreviousUan} inputMode="numeric" hint="The 12 digit PF number. The UAN above is the one used at Laboura." />
        <Button aria-label="Save basic details" disabled={save.isPending} onClick={saveBasics}>
          Save basic details
        </Button>
      </section>

      <section aria-label="Private details" style={{ marginTop: 16 }}>
        <h3>Private details</h3>
        <p>Kept encrypted. Leave a box empty to keep what is saved.</p>
        <TextField label="Father's or spouse's name" value={fatherSpouse} onChange={setFatherSpouse} placeholder={profile.fatherSpouseName?.set ? 'Saved' : undefined} />
        <TextField label="Personal email" value={email} onChange={setEmail} inputMode="email" placeholder={profile.personalEmail?.set ? `Saved, ${profile.personalEmail.masked ?? ''}` : undefined} />
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input type="checkbox" checked={same} disabled={!hasCurrentAddress && !same} onChange={(e) => setSame(e.target.checked)} />
          Permanent address is the same as the current address
        </label>
        {!same ? <TextField label="Permanent address" value={permanent} onChange={setPermanent} placeholder={profile.permanentAddress?.set ? 'Saved' : undefined} /> : null}
        <Button aria-label="Save private details" disabled={save.isPending} onClick={savePersonal}>
          Save private details
        </Button>
        <ul aria-label="Saved private details">
          {secret("Father's or spouse's name", 'fatherSpouse', profile.fatherSpouseName?.set)}
          {secret('Personal email', 'personalEmail', profile.personalEmail?.set, profile.personalEmail?.masked)}
          {secret('Permanent address', 'permanentAddress', profile.permanentAddress?.set)}
        </ul>
      </section>

      <section aria-label="Earlier jobs" style={{ marginTop: 16 }}>
        <h3>Earlier jobs</h3>
        {jobs.map((j, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <TextField label={`Earlier job ${i + 1}: company`} value={j.company} onChange={(v) => setJobs((all) => all.map((x, n) => (n === i ? { ...x, company: v } : x)))} />
            <TextField label={`Earlier job ${i + 1}: role`} value={j.role} onChange={(v) => setJobs((all) => all.map((x, n) => (n === i ? { ...x, role: v } : x)))} />
            <DateField label={`Earlier job ${i + 1}: from`} value={j.from} onChange={(v) => setJobs((all) => all.map((x, n) => (n === i ? { ...x, from: v } : x)))} />
            <DateField label={`Earlier job ${i + 1}: to`} value={j.to} onChange={(v) => setJobs((all) => all.map((x, n) => (n === i ? { ...x, to: v } : x)))} />
            {isCeo ? <TextField label={`Earlier job ${i + 1}: last monthly pay (rupees)`} value={j.payRupees} onChange={(v) => setJobs((all) => all.map((x, n) => (n === i ? { ...x, payRupees: v } : x)))} inputMode="numeric" /> : null}
            <Button size="compact" variant="secondary" aria-label={`Remove earlier job ${i + 1}`} onClick={() => setJobs((all) => all.filter((_, n) => n !== i))}>
              Remove
            </Button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {jobs.length < MAX_JOBS ? (
            <Button size="compact" variant="secondary" onClick={() => setJobs((all) => [...all, emptyJob()])}>
              Add an earlier job
            </Button>
          ) : null}
          <Button size="compact" aria-label="Save earlier jobs" disabled={save.isPending} onClick={saveJobs}>
            Save earlier jobs
          </Button>
        </div>
      </section>

      {listEditor('pfNominees', 'PF and pension nominee', MAX_NOMINEES, true, 'Up to 3 people. The shares must add up to 100.')}
      {listEditor('gratuityNominees', 'Gratuity nominee', MAX_NOMINEES, true, 'Only if gratuity applies. The shares must add up to 100.')}
      {listEditor('esiFamily', 'ESI family member', MAX_FAMILY, false, 'Only if ESI applies.')}
    </Card>
  );
}
