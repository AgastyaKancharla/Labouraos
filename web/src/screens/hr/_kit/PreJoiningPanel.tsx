import { useEffect, useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { DateField, SelectField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { useAuth } from '../../../auth/AuthProvider';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import type { HrProfile, Nominee, PreviousJob } from './people';

/**
 * "Before joining" details on a person's HR profile (owner decision 15 Dec 2026): the details the PF, ESI, gratuity and
 * tax forms need. HR types them in for now. Personal values are kept encrypted: the page only shows "saved" until HR
 * presses Show (that is written to the audit log and limited an hour). Never asked here: Aadhaar, religion, caste,
 * marital status or health. The last monthly pay of an earlier job is for the CEO only.
 *
 * The values live in `usePreJoining`, so the journey page can save them together with the rest of a step
 * ("Save and continue") and warn about unsaved changes. The boxes are drawn by the three parts below.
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

export type ListField = 'pfNominees' | 'gratuityNominees' | 'esiFamily';
export type RevealName = 'fatherSpouse' | 'personalEmail' | 'permanentAddress' | ListField;
/** The three steps that hold before-joining boxes. */
export type PrePart = 'basic' | 'personal' | 'pf';
export interface Row {
  name: string;
  relation: string;
  dateOfBirth: string;
  sharePercent: string;
}
export interface JobRow {
  company: string;
  role: string;
  from: string;
  to: string;
  payRupees: string;
}
interface Values {
  gender: string;
  education: string;
  year: string;
  tax: string;
  previousUan: string;
  fatherSpouse: string;
  email: string;
  permanent: string;
  same: boolean;
  jobs: JobRow[];
  lists: Record<ListField, Row[]>;
}
const emptyRow = (): Row => ({ name: '', relation: '', dateOfBirth: '', sharePercent: '' });
const emptyJob = (): JobRow => ({ company: '', role: '', from: '', to: '', payRupees: '' });
const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
const toRows = (list: Nominee[]): Row[] => list.map((n) => ({ name: n.name, relation: n.relation, dateOfBirth: n.dateOfBirth, sharePercent: n.sharePercent === undefined ? '' : String(n.sharePercent) }));
const jobsToRows = (jobs: PreviousJob[]): JobRow[] => jobs.map((j) => ({ company: j.company, role: j.role, from: j.from, to: j.to, payRupees: j.lastMonthlyPayPaise ? String(j.lastMonthlyPayPaise / 100) : '' }));

function fromProfile(profile: HrProfile | undefined): Values {
  return {
    gender: profile?.gender ?? '',
    education: profile?.educationLevel ?? '',
    year: profile?.educationYear ? String(profile.educationYear) : '',
    tax: profile?.taxRegime ?? '',
    previousUan: profile?.previousUan ?? '',
    fatherSpouse: '',
    email: '',
    permanent: '',
    same: profile?.permanentAddress?.sameAsCurrent === true,
    jobs: jobsToRows(profile?.previousJobs ?? []),
    lists: { pfNominees: [], gratuityNominees: [], esiFamily: [] },
  };
}

export function usePreJoining(profile: HrProfile | undefined) {
  const toast = useToast();
  const { session } = useAuth();
  const isCeo = session?.staff.role === 'ceo';
  const [v, setV] = useState<Values>(() => fromProfile(profile));
  // A list counts as edited only after HR changes it (a list not opened with "Show and edit" is never sent).
  const [touched, setTouched] = useState<Record<ListField, boolean>>({ pfNominees: false, gratuityNominees: false, esiFamily: false });
  const [shown, setShown] = useState<Partial<Record<RevealName, string>>>({});
  const profileKey = JSON.stringify(profile ?? null);
  const initial = useMemo(() => fromProfile(profile), [profileKey]); // eslint-disable-line react-hooks/exhaustive-deps -- by content, not by object

  // Start again from what is saved whenever the saved profile itself changes (not when a paper is uploaded).
  useEffect(() => {
    setV(fromProfile(profile));
    setTouched({ pfNominees: false, gratuityNominees: false, esiFamily: false });
    setShown({});
  }, [profileKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (p: Partial<Values>) => setV((x) => ({ ...x, ...p }));
  const setList = (field: ListField, rows: Row[]) => {
    setV((x) => ({ ...x, lists: { ...x.lists, [field]: rows } }));
    setTouched((t) => ({ ...t, [field]: true }));
  };

  const reveal = useMutation({
    mutationFn: ({ personId, field }: { personId: string; field: RevealName }) => api.post<Record<string, unknown> & { rows?: Nominee[] }>(`/hr/people/${personId}/reveal`, { field }),
    onSuccess: (res, { field }) => {
      if (field === 'pfNominees' || field === 'gratuityNominees' || field === 'esiFamily') setV((x) => ({ ...x, lists: { ...x.lists, [field]: toRows(res.rows ?? []) } }));
      else {
        const text = field === 'fatherSpouse' ? res.fatherSpouseName : field === 'personalEmail' ? res.personalEmail : res.permanentAddress;
        setShown((s) => ({ ...s, [field]: typeof text === 'string' ? text : '' }));
      }
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const jobsChanged = JSON.stringify(v.jobs) !== JSON.stringify(initial.jobs);
  const dirty = (part: PrePart): boolean => {
    if (part === 'basic') return v.gender !== initial.gender;
    if (part === 'personal') return v.education !== initial.education || v.year !== initial.year || v.fatherSpouse.trim() !== '' || v.email.trim() !== '' || v.same !== initial.same || (!v.same && v.permanent.trim() !== '') || jobsChanged;
    return v.tax !== initial.tax || v.previousUan !== initial.previousUan || touched.pfNominees || touched.gratuityNominees || touched.esiFamily;
  };

  /** What the step sends with the existing PUT /hr/people/:id/profile. Empty private boxes are left out ("keep what is saved"). */
  const body = (part: PrePart): Record<string, unknown> => {
    if (part === 'basic') return { gender: v.gender || null };
    if (part === 'personal') {
      const b: Record<string, unknown> = { educationLevel: v.education || null, educationYear: v.year.trim() ? Number(v.year) : null };
      if (v.fatherSpouse.trim()) b.fatherSpouseName = v.fatherSpouse.trim();
      if (v.email.trim()) b.personalEmail = v.email.trim();
      if (v.same) b.permanentSameAsCurrent = true;
      else if (v.permanent.trim()) b.permanentAddress = v.permanent.trim();
      if (jobsChanged) {
        b.previousJobs = v.jobs.map((j) => ({
          company: j.company.trim(),
          role: j.role.trim(),
          from: j.from,
          to: j.to,
          ...(isCeo && j.payRupees.trim() ? { lastMonthlyPayPaise: Math.round(Number(j.payRupees) * 100) } : {}),
        }));
      }
      return b;
    }
    const b: Record<string, unknown> = { taxRegime: v.tax || null, previousUan: v.previousUan.trim() || null };
    for (const field of ['pfNominees', 'gratuityNominees', 'esiFamily'] as const) {
      if (!touched[field]) continue;
      b[field] = v.lists[field].map((r) => ({ name: r.name.trim(), relation: r.relation, dateOfBirth: r.dateOfBirth, ...(field === 'esiFamily' ? {} : { sharePercent: Number(r.sharePercent) }) }));
    }
    return b;
  };

  /** Throw away the unsaved edits of one step. */
  const discard = (part: PrePart) => {
    if (part === 'basic') patch({ gender: initial.gender });
    else if (part === 'personal') patch({ education: initial.education, year: initial.year, fatherSpouse: '', email: '', permanent: '', same: initial.same, jobs: initial.jobs });
    else {
      patch({ tax: initial.tax, previousUan: initial.previousUan, lists: initial.lists });
      setTouched({ pfNominees: false, gratuityNominees: false, esiFamily: false });
    }
  };

  return { v, patch, setList, touched, shown, reveal, dirty, body, discard, isCeo };
}
export type PreJoining = ReturnType<typeof usePreJoining>;

/** Gender (step 1). */
export function BasicPre({ pre }: { pre: PreJoining }) {
  return <SelectField label="Gender (for forms only)" value={pre.v.gender} onChange={(gender) => pre.patch({ gender })} options={GENDER} placeholder="Not set" />;
}

const rowStyle = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' } as const;

/** Private details, education and earlier jobs (step 2). */
export function PersonalPre({ pre, personId, profile, hasCurrentAddress }: { pre: PreJoining; personId: string; profile: HrProfile; hasCurrentAddress: boolean }) {
  const { v, patch, shown, reveal } = pre;
  const setJob = (i: number, p: Partial<JobRow>) => patch({ jobs: v.jobs.map((x, n) => (n === i ? { ...x, ...p } : x)) });
  const secret = (label: string, name: RevealName, isSet: boolean | undefined, masked?: string | null) => (
    <li>
      {label}: {shown[name] !== undefined ? shown[name] : isSet ? (masked ?? 'saved') : 'not saved'}{' '}
      {isSet && shown[name] === undefined ? (
        <Button size="compact" aria-label={`Show ${label}`} disabled={reveal.isPending} onClick={() => reveal.mutate({ personId, field: name })}>
          Show
        </Button>
      ) : null}
    </li>
  );
  return (
    <>
      <section aria-label="Private details" style={{ marginTop: 16 }}>
        <h3>Private details</h3>
        <p>Kept encrypted. Leave a box empty to keep what is saved.</p>
        <TextField label="Father's or spouse's name" value={v.fatherSpouse} onChange={(fatherSpouse) => patch({ fatherSpouse })} placeholder={profile.fatherSpouseName?.set ? 'Saved' : undefined} />
        <TextField label="Personal email" value={v.email} onChange={(email) => patch({ email })} inputMode="email" placeholder={profile.personalEmail?.set ? `Saved, ${profile.personalEmail.masked ?? ''}` : undefined} />
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input type="checkbox" checked={v.same} disabled={!hasCurrentAddress && !v.same} onChange={(e) => patch({ same: e.target.checked })} />
          Permanent address is the same as the current address
        </label>
        {!v.same ? <TextField label="Permanent address" value={v.permanent} onChange={(permanent) => patch({ permanent })} placeholder={profile.permanentAddress?.set ? 'Saved' : undefined} /> : null}
        <ul aria-label="Saved private details">
          {secret("Father's or spouse's name", 'fatherSpouse', profile.fatherSpouseName?.set)}
          {secret('Personal email', 'personalEmail', profile.personalEmail?.set, profile.personalEmail?.masked)}
          {secret('Permanent address', 'permanentAddress', profile.permanentAddress?.set)}
        </ul>
      </section>

      <section aria-label="Education" style={{ marginTop: 16 }}>
        <h3>Education</h3>
        <SelectField label="Highest education" value={v.education} onChange={(education) => patch({ education })} options={EDUCATION} placeholder="Not set" />
        <TextField label="Year passed" value={v.year} onChange={(year) => patch({ year })} inputMode="numeric" />
      </section>

      <section aria-label="Earlier jobs" style={{ marginTop: 16 }}>
        <h3>Earlier jobs</h3>
        <p>Leave this empty for a fresher.</p>
        {v.jobs.map((j, i) => (
          <div key={i} style={rowStyle}>
            <TextField label={`Earlier job ${i + 1}: company`} value={j.company} onChange={(company) => setJob(i, { company })} />
            <TextField label={`Earlier job ${i + 1}: role`} value={j.role} onChange={(role) => setJob(i, { role })} />
            <DateField label={`Earlier job ${i + 1}: from`} value={j.from} onChange={(from) => setJob(i, { from })} />
            <DateField label={`Earlier job ${i + 1}: to`} value={j.to} onChange={(to) => setJob(i, { to })} />
            {pre.isCeo ? <TextField label={`Earlier job ${i + 1}: last monthly pay (rupees)`} value={j.payRupees} onChange={(payRupees) => setJob(i, { payRupees })} inputMode="numeric" /> : null}
            <Button size="compact" variant="secondary" aria-label={`Remove earlier job ${i + 1}`} onClick={() => patch({ jobs: v.jobs.filter((_, n) => n !== i) })}>
              Remove
            </Button>
          </div>
        ))}
        {v.jobs.length < MAX_JOBS ? (
          <Button size="compact" variant="secondary" onClick={() => patch({ jobs: [...v.jobs, emptyJob()] })}>
            Add an earlier job
          </Button>
        ) : null}
      </section>
    </>
  );
}

/** Earlier UAN, tax regime and the nominee lists (step 3). */
export function PfPre({ pre, personId, profile }: { pre: PreJoining; personId: string; profile: HrProfile }) {
  const { v, patch, setList, reveal } = pre;
  const total = (field: ListField) => v.lists[field].reduce((sum, r) => sum + (Number(r.sharePercent) || 0), 0);
  const listEditor = (field: ListField, title: string, max: number, shares: boolean, note?: string) => {
    const saved = profile[field];
    const rows = v.lists[field];
    const setRow = (i: number, p: Partial<Row>) => setList(field, rows.map((r, n) => (n === i ? { ...r, ...p } : r)));
    return (
      <section aria-label={title} style={{ marginTop: 16 }}>
        <h3>{title}</h3>
        {note ? <p>{note}</p> : null}
        <p>{saved?.set ? `${saved.count} saved.` : 'None saved.'}</p>
        {saved?.set && rows.length === 0 && !pre.touched[field] ? (
          <Button size="compact" variant="secondary" aria-label={`Show and edit ${title}`} disabled={reveal.isPending} onClick={() => reveal.mutate({ personId, field })}>
            Show and edit
          </Button>
        ) : null}
        {rows.map((r, i) => (
          <div key={i} style={rowStyle}>
            <TextField label={`${title} ${i + 1}: name`} value={r.name} onChange={(name) => setRow(i, { name })} />
            <SelectField label={`${title} ${i + 1}: relation`} value={r.relation} onChange={(relation) => setRow(i, { relation })} options={RELATION} placeholder="Choose" />
            <DateField label={`${title} ${i + 1}: date of birth`} mode="dob" value={r.dateOfBirth} onChange={(dateOfBirth) => setRow(i, { dateOfBirth })} />
            {shares ? <TextField label={`${title} ${i + 1}: share %`} value={r.sharePercent} onChange={(sharePercent) => setRow(i, { sharePercent })} inputMode="numeric" /> : null}
            <Button size="compact" variant="secondary" aria-label={`Remove ${title} ${i + 1}`} onClick={() => setList(field, rows.filter((_, n) => n !== i))}>
              Remove
            </Button>
          </div>
        ))}
        {shares && rows.length ? <p>Shares add up to {total(field)} of 100.</p> : null}
        {rows.length < max ? (
          <Button size="compact" variant="secondary" aria-label={`Add to ${title}`} onClick={() => setList(field, [...rows, emptyRow()])}>
            Add one
          </Button>
        ) : null}
      </section>
    );
  };
  return (
    <>
      <TextField label="UAN from an earlier job (if any)" value={v.previousUan} onChange={(previousUan) => patch({ previousUan })} inputMode="numeric" hint="The 12 digit PF number. The UAN above is the one used at Laboura." />
      <SelectField label="Tax regime" value={v.tax} onChange={(tax) => patch({ tax })} options={TAX} placeholder="Not set" />
      {listEditor('pfNominees', 'PF and pension nominee', MAX_NOMINEES, true, 'Up to 3 people. The shares must add up to 100.')}
      {listEditor('gratuityNominees', 'Gratuity nominee', MAX_NOMINEES, true, 'Only if gratuity applies. The shares must add up to 100.')}
      {listEditor('esiFamily', 'ESI family member', MAX_FAMILY, false, 'Only if ESI applies.')}
    </>
  );
}
