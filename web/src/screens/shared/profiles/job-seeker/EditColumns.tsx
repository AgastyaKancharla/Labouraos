import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useToast } from '../../../../components/Toast';
import { api } from '../../../../lib/api/client';
import { isApiError } from '../../../../lib/api/errors';
import { parseRupeesToPaise } from '../../../../lib/format/money';
import { useSaveDetails, type JobSeekerDetailsPatch, type JobSeekerProfile } from './api';
import { SearchSelect } from '../../../../components/fields/SearchSelect';

const SHIFTS = ['day', 'night', 'rotational', 'any'];
const JOB_TYPES = ['full_time', 'part_time', 'live_in'];
const GENDERS = ['female', 'male', 'other'];
const words = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');

const list = (text: string) => text.split(',').map((s) => s.trim()).filter(Boolean);
const rupees = (paise: number | null) => (paise === null ? '' : String(paise / 100));

interface Form {
  name: string; dateOfBirth: string; gender: string; languages: string; bestFrom: string; bestTo: string;
  trades: Array<{ trade: string; years: string }>;
  minSalary: string; maxSalary: string; salaryPeriod: string; shift: string; jobType: string; locality: string; pincode: string; travel: string;
  areas: string[]; areaKm: string[]; anywhere: boolean; availableFrom: string; lastEmployer: string; lastRole: string; lastSalary: string; working: string; education: string; skills: string; note: string;
}

function formOf(p: JobSeekerProfile): Form {
  const w = p.wants;
  const a = p.about;
  return {
    name: p.header.name, dateOfBirth: a.dateOfBirth?.slice(0, 10) ?? '', gender: a.gender ?? '', languages: p.contact.languages.join(', '),
    bestFrom: p.contact.bestTime.from, bestTo: p.contact.bestTime.to,
    trades: [0, 1, 2].map((i) => ({ trade: w.trades[i]?.trade ?? '', years: w.trades[i] ? String(w.trades[i].yearsExperience) : '' })),
    minSalary: rupees(w.minSalary), maxSalary: rupees(w.maxSalary), salaryPeriod: w.salaryPeriod ?? 'monthly', shift: w.shiftPreference ?? '', jobType: w.jobType ?? '',
    locality: w.locality ?? '', pincode: w.pincode ?? '', travel: w.travelDistanceKm === null ? '' : String(w.travelDistanceKm),
    areas: [0, 1, 2].map((i) => w.preferredLocalities[i] ?? ''), anywhere: w.anywhereInCity ?? false,
    areaKm: [0, 1, 2].map((i) => String(w.preferredAreaKm?.[w.preferredLocalities[i] ?? ''] ?? '')), availableFrom: w.availableFrom?.slice(0, 10) ?? '',
    lastEmployer: a.lastEmployer ?? '', lastRole: a.lastRole ?? '', lastSalary: rupees(a.lastSalaryPaise),
    working: a.currentlyWorking === null ? '' : a.currentlyWorking ? 'yes' : 'no', education: a.educationLevel ?? '', skills: a.keySkills.join(', '), note: '',
  };
}

/** Only what changed goes to the server. Throws the words to show when a number cannot be read. */
export function patchOf(before: Form, f: Form): JobSeekerDetailsPatch {
  const patch: JobSeekerDetailsPatch = {};
  const changed = (key: keyof Form) => JSON.stringify(before[key]) !== JSON.stringify(f[key]);
  const money = (label: string, text: string): number => {
    const paise = parseRupeesToPaise(text);
    if (paise === null || paise <= 0) throw new Error(`${label} is not an amount`);
    return paise;
  };
  if (changed('name')) patch.name = f.name.trim();
  if (changed('dateOfBirth') && f.dateOfBirth) patch.dateOfBirth = f.dateOfBirth;
  if (changed('gender') && f.gender) patch.gender = f.gender;
  if (changed('languages')) patch.languages = list(f.languages);
  if (changed('bestFrom') && f.bestFrom) patch.preferredCallWindowStart = f.bestFrom;
  if (changed('bestTo') && f.bestTo) patch.preferredCallWindowEnd = f.bestTo;
  if (changed('trades')) patch.trades = f.trades.filter((t) => t.trade.trim()).map((t) => ({ trade: t.trade.trim(), yearsExperience: Math.max(0, Math.floor(Number(t.years) || 0)) }));
  if (changed('minSalary')) patch.minSalary = money('Salary from', f.minSalary);
  if (changed('maxSalary')) patch.maxSalary = money('Salary to', f.maxSalary);
  if (changed('salaryPeriod')) patch.salaryPeriod = f.salaryPeriod === 'daily' ? 'daily' : 'monthly';
  if (changed('shift') && f.shift) patch.shiftPreference = f.shift;
  if (changed('jobType') && f.jobType) patch.jobType = f.jobType;
  if (changed('locality') && f.locality.trim()) patch.locality = f.locality.trim();
  if (changed('pincode') && f.pincode) patch.pincode = f.pincode.trim();
  if (changed('travel') && f.travel) patch.travelDistanceKm = Number(f.travel);
  if (changed('areas')) patch.preferredLocalities = f.areas.filter(Boolean);
  // Each work place's own km goes with its name; an empty box means the home km.
  if (changed('areaKm') || changed('areas')) {
    const km = Object.fromEntries(f.areas.flatMap((name, i) => (name && Number(f.areaKm[i]) > 0 ? [[name, Number(f.areaKm[i])]] : [])));
    if (changed('areaKm') || Object.keys(km).length) patch.preferredAreaKm = km;
  }
  if (changed('anywhere')) patch.anywhereInCity = f.anywhere;
  if (changed('availableFrom')) patch.availableFrom = f.availableFrom || null;
  if (changed('lastEmployer')) patch.lastEmployer = f.lastEmployer.trim() || null;
  if (changed('lastRole')) patch.lastRole = f.lastRole.trim() || null;
  if (changed('lastSalary')) patch.lastSalaryPaise = f.lastSalary.trim() ? money('Last salary', f.lastSalary) : null;
  if (changed('working')) patch.currentlyWorking = f.working === '' ? null : f.working === 'yes';
  if (changed('education')) patch.educationLevel = f.education.trim() || null;
  if (changed('skills')) patch.keySkills = list(f.skills);
  if (Object.keys(patch).length && f.note.trim()) patch.note = f.note.trim();
  return patch;
}

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="f">
    <span>{label}</span>
    {children}
  </label>
);

/** "Edit details": all four columns turn into boxes to type in; one Save, saved at once. */
export function EditColumns({ profile, onClose }: { profile: JobSeekerProfile; onClose: () => void }) {
  const toast = useToast();
  const [before] = useState(() => formOf(profile));
  const [f, setF] = useState(before);
  const [error, setError] = useState<string | null>(null);
  const save = useSaveDetails(profile.id);
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api.get<{ areas: Array<{ name: string }> }>('/areas'), retry: false });
  const tradeList = useQuery({ queryKey: ['trades'], queryFn: () => api.get<Array<{ name: string }>>('/trades'), retry: false });
  const names = areas.data?.areas.map((a) => a.name) ?? [];
  // A saved area that is no longer on the list stays choosable, so a save does not drop it.
  const options = (current: string) => (current && !names.includes(current) ? [current, ...names] : names);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setF((old) => ({ ...old, [key]: value }));
  const input = (key: 'name' | 'languages' | 'minSalary' | 'maxSalary' | 'pincode' | 'travel' | 'lastEmployer' | 'lastRole' | 'lastSalary' | 'education' | 'skills' | 'note', extra: Record<string, unknown> = {}) => (
    <input className="in" value={f[key]} onChange={(e) => set(key, e.target.value)} {...extra} />
  );
  const select = (value: string, onChange: (v: string) => void, choices: string[], label: (v: string) => string = words, extra: Record<string, unknown> = {}) => (
    <SearchSelect className="in" value={value} onChange={(e) => onChange(e.target.value)} {...extra}>
      <option value="">—</option>
      {choices.map((c) => (
        <option key={c} value={c}>{label(c)}</option>
      ))}
    </SearchSelect>
  );
  const submit = () => {
    setError(null);
    let patch: JobSeekerDetailsPatch;
    try {
      patch = patchOf(before, f);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    if (Object.keys(patch).length === 0) {
      onClose();
      return;
    }
    save.mutate(patch, {
      onSuccess: () => {
        toast.success('Saved');
        onClose();
      },
      onError: (e) => setError(isApiError(e) ? e.message : 'Could not save. Try again.'),
    });
  };
  return (
    <form
      className="grid4"
      aria-label="Edit details"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="col">
        <h3>Contact</h3>
        <Field label="Speaks">{input('languages')}</Field>
        <div className="two">
          <Field label="Best time from"><input className="in" type="time" value={f.bestFrom} onChange={(e) => set('bestFrom', e.target.value)} /></Field>
          <Field label="Best time to"><input className="in" type="time" value={f.bestTo} onChange={(e) => set('bestTo', e.target.value)} /></Field>
        </div>
        <p className="s">Phone number: changed only with a code to the new number. Handled by: ⋯ → Assign (Team Lead and above).</p>
      </div>
      <div className="col">
        <h3>What he wants</h3>
        <datalist id="profile-trades">
          {(Array.isArray(tradeList.data) ? tradeList.data : []).map((t) => <option key={t.name} value={t.name} />)}
        </datalist>
        {f.trades.map((t, i) => (
          <div className="two" key={i}>
            <Field label={`Work ${i + 1}`}>
              <input className="in" list="profile-trades" value={t.trade} onChange={(e) => set('trades', f.trades.map((x, j) => (j === i ? { ...x, trade: e.target.value } : x)))} />
            </Field>
            <Field label={`Years ${i + 1}`}>
              <input className="in" inputMode="numeric" value={t.years} onChange={(e) => set('trades', f.trades.map((x, j) => (j === i ? { ...x, years: e.target.value.replace(/\D/g, '') } : x)))} />
            </Field>
          </div>
        ))}
        <div className="two">
          <Field label="Salary from">{input('minSalary', { inputMode: 'numeric' })}</Field>
          <Field label="Salary to">{input('maxSalary', { inputMode: 'numeric' })}</Field>
        </div>
        <Field label="Salary is">{select(f.salaryPeriod, (v) => set('salaryPeriod', v || 'monthly'), ['monthly', 'daily'])}</Field>
        {f.areas.map((area, i) => (
          <Field key={i} label={`Preferred area ${i + 1}`}>
            {select(area, (v) => set('areas', f.areas.map((x, j) => (j === i ? v : x))), options(area), (v) => v)}
          </Field>
        ))}
        <div className="two">
          <Field label="Shift">{select(f.shift, (v) => set('shift', v), SHIFTS)}</Field>
          <Field label="Job type">{select(f.jobType, (v) => set('jobType', v), JOB_TYPES)}</Field>
        </div>
        <Field label="Home area">{select(f.locality, (v) => set('locality', v), options(f.locality), (v) => v)}</Field>
        <div className="two">
          <Field label="PIN code">{input('pincode', { inputMode: 'numeric', maxLength: 6 })}</Field>
          <Field label="Travels up to (km)">{input('travel', { inputMode: 'numeric' })}</Field>
          {f.areas.map((area, i) => (area ? (
            <Field key={`km-${i}`} label={`Km from ${area}`}>
              <input inputMode="numeric" value={f.areaKm[i] ?? ''} placeholder="same as home" onChange={(e) => set('areaKm', f.areaKm.map((x, j) => (j === i ? e.target.value : x)))} />
            </Field>
          ) : null))}
          <label><input type="checkbox" checked={f.anywhere} onChange={(e) => set('anywhere', e.target.checked)} /> Anywhere in Bengaluru</label>
        </div>
        <Field label="Available from"><input className="in" type="date" value={f.availableFrom} onChange={(e) => set('availableFrom', e.target.value)} /></Field>
      </div>
      <div className="col">
        <h3>About him</h3>
        <Field label="Name">{input('name', { maxLength: 120 })}</Field>
        <Field label="Date of birth"><input className="in" type="date" value={f.dateOfBirth} onChange={(e) => set('dateOfBirth', e.target.value)} /></Field>
        <Field label="Gender">{select(f.gender, (v) => set('gender', v), GENDERS.includes(f.gender) || !f.gender ? GENDERS : [f.gender, ...GENDERS])}</Field>
        <Field label="Last job at">{input('lastEmployer')}</Field>
        <Field label="Last job as">{input('lastRole')}</Field>
        <Field label="Last salary">{input('lastSalary', { inputMode: 'numeric' })}</Field>
        <Field label="Working now">{select(f.working, (v) => set('working', v), ['yes', 'no'])}</Field>
        <Field label="Education">{input('education')}</Field>
        <Field label="Skills (commas)">{input('skills')}</Field>
      </div>
      <div className="col">
        <h3>Save</h3>
        <Field label="Note (optional)">{input('note', { maxLength: 300, placeholder: 'e.g. gave the areas on WhatsApp' })}</Field>
        {error && <p className="s red" role="alert">{error}</p>}
        <div className="row-btns">
          <button type="button" className="b" onClick={onClose} disabled={save.isPending}>Cancel</button>
          <button type="submit" className="b pr" disabled={save.isPending}>Save changes</button>
        </div>
        <p className="s">Saved at once, no approval. Every change shows in the timeline.</p>
      </div>
    </form>
  );
}
