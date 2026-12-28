import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { SendLinkButtons } from '../../../components/SendLinkButtons';
import { SkeletonCard } from '../../../components/Skeleton';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatINR } from '../../../lib/format/money';
import { istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { CopyLinkButton } from '../../call-agent/_lib/CopyLinkButton';
import { fetchCallQuestions, fetchPeople } from '../matchmaker-desk/api';
import { distanceLine, jobName, payLine } from '../matchmaker-desk/fit';
import type { Answer } from '../matchmaker-desk/types';
import './match-outcome.css';

/**
 * The job questions of a call placed from Matches (owner, 28 Dec 2026). They sit in the ONE outcome box every call has
 * (CallOutcomeForm), so the call page and the full-screen "outcome needed" box show the same thing. One Save writes every
 * answer against the one call: POST /matchmaking/seeker-answers or /owner-answers. A "no" here is never a hit.
 */
export const SEEKER_NO_REASONS = [
  ['too_far', 'Too far'],
  ['pay_too_low', 'Pay too low'],
  ['shift', 'Shift / timing'],
  ['kind_of_work', 'Not this kind of work'],
  ['wants_another_job', 'Wants another job'],
  ['other', 'Other (note)'],
] as const;
export const OWNER_NO_REASONS = [
  ['salary', 'Salary'],
  ['experience', 'Experience'],
  ['distance', 'Distance'],
  ['already_filled', 'Already filled'],
  ['other', 'Other (note)'],
] as const;

export interface AskJob {
  vacancyId: string;
  business: string;
  /** The vacancy's title, else its kind of work. */
  trade?: string;
  area: string | null;
  salaryMaxPaise: number | null;
  salaryMinPaise: number | null;
  distanceKm: number | null;
  withinTravel: boolean | null;
  kmOverLimit: number;
  payGapPaise: number;
}
export interface SeekerAsk {
  jobSeekerId: string;
  name: string;
  travelKm: number | null;
  /** null: not known from this list, so no ₹99 hint is shown. */
  paid99: boolean | null;
  jobs: AskJob[];
}

/** The person's jobs for this call, with the travel limit and fee state from the desk's card when it can be read. */
export async function loadSeekerAsk(callId: string, jobSeekerId: string): Promise<SeekerAsk> {
  const q = await fetchCallQuestions(callId);
  const work = q.fits.length ? await fetchPeople(q.fits[0]!.tradeKey).catch(() => null) : null;
  const p = work?.people.find((x) => x.id === jobSeekerId);
  return {
    jobSeekerId,
    name: p?.name ?? 'this person',
    travelKm: p?.travelKm ?? null,
    paid99: p ? p.paid99 : null,
    jobs: q.fits.map((f) => ({ vacancyId: f.vacancyId, business: f.business.name, trade: jobName(f), area: f.area, salaryMinPaise: f.salaryMinPaise, salaryMaxPaise: f.salaryMaxPaise, distanceKm: f.distanceKm, withinTravel: f.withinTravel, kmOverLimit: f.kmOverLimit, payGapPaise: f.payGapPaise })),
  };
}

interface Choice {
  answer?: Answer;
  reason?: string;
  note?: string;
  salaryOk?: 'yes' | 'more';
  more?: string;
  start?: string;
  until?: string;
}
type Next = 'ask_owner' | 'call_back' | 'not_looking' | 'already_got_job';

/** "Business · job": two vacancies of one business must read differently. */
const jobLabel = (j: AskJob) => (j.trade ? `${j.business} · ${j.trade}` : j.business);
const errorText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e));

function useSave(path: string, onSaved: () => void, setError: (s: string | null) => void) {
  const toast = useToast();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post(path, body),
    onSuccess: () => {
      qc.removeQueries({ queryKey: ['call-work', 'home'] });
      void qc.invalidateQueries({ queryKey: ['call-work'] });
      void qc.invalidateQueries({ queryKey: ['contact-outcomes'] });
      void qc.invalidateQueries({ queryKey: ['matches'] });
      toast.success('Answers saved.');
      onSaved();
    },
    onError: (e) => setError(errorText(e)),
  });
}

function Radios<T extends string>({ name, legend, value, options, onChange }: { name: string; legend: string; value: T | undefined; options: ReadonlyArray<readonly [T, string]>; onChange: (v: T) => void }) {
  return (
    <fieldset className="mo-set">
      <legend>{legend}</legend>
      <div className="mo-chips">
        {options.map(([code, label]) => (
          <label key={code} className={`mo-chip${value === code ? ' on' : ''}`}>
            <input type="radio" name={name} value={code} checked={value === code} onChange={() => onChange(code)} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const rupeesToPaise = (v: string) => (/^\d{3,7}$/.test(v) ? Number(v) * 100 : null);

function answerBody(vacancyId: string, c: Choice, salaryMaxPaise: number | null) {
  return {
    vacancyId,
    answer: c.answer!,
    ...(c.answer === 'no' ? { reason: c.reason, ...(c.note?.trim() ? { note: c.note.trim() } : {}) } : {}),
    ...(c.answer === 'maybe' ? { maybeUntil: c.until } : {}),
    ...(c.answer === 'yes'
      ? {
          ...(c.salaryOk === 'yes' && salaryMaxPaise ? { acceptsSalaryPaise: salaryMaxPaise } : {}),
          ...(c.salaryOk === 'more' && rupeesToPaise(c.more ?? '') ? { acceptsSalaryPaise: rupeesToPaise(c.more!)! } : {}),
          ...(c.start ? { canStartOn: c.start } : {}),
        }
      : {}),
  };
}

/** A problem with one answer, in words, or null. */
function choiceProblem(c: Choice, who: string): string | null {
  if (c.answer === 'no' && !c.reason) return `Pick the reason for "no" (${who}).`;
  if (c.answer === 'no' && c.reason === 'other' && !c.note?.trim()) return `Write the note for "Other" (${who}).`;
  if (c.answer === 'maybe' && !c.until) return `Pick the day they will tell by (${who}).`;
  return null;
}

const tomorrowKey = (now: Date) => istDateKey(new Date(now.getTime() + 86_400_000));
const atIST = (date: string, time: string) => new Date(`${date}T${time}:00+05:30`).toISOString();

export function SeekerAnswersForm({ callId, ask, onSaved, footer }: { callId: string; ask: SeekerAsk; onSaved: () => void; footer?: ReactNode }) {
  const now = useNow();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [next, setNext] = useState<Next | ''>('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [days, setDays] = useState<'15' | '30' | '60' | ''>('');
  const [lower, setLower] = useState(false);
  const [km, setKm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useSave('/matchmaking/seeker-answers', onSaved, setError);
  const set = (id: string, patch: Choice) => setChoices((c) => ({ ...c, [id]: { ...c[id], ...patch } }));
  const answered = ask.jobs.filter((j) => choices[j.vacancyId]?.answer);
  const anyYes = answered.some((j) => choices[j.vacancyId]!.answer === 'yes');
  const tooFar = answered.some((j) => choices[j.vacancyId]!.answer === 'no' && choices[j.vacancyId]!.reason === 'too_far');
  const chosen: Next = next || 'ask_owner';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    for (const j of answered) {
      const problem = choiceProblem(choices[j.vacancyId]!, jobLabel(j));
      if (problem) return setError(problem);
    }
    if (chosen === 'ask_owner' && answered.length === 0) return setError('Give the answer for at least one job, or pick what happens next.');
    if (chosen === 'call_back' && (!date || !time)) return setError('Pick the day and time to call back.');
    if (chosen === 'not_looking' && !days) return setError('Pick 15, 30 or 60 days.');
    if (tooFar && lower && !(/^\d{1,3}$/.test(km) && Number(km) >= 1 && (ask.travelKm === null || Number(km) < ask.travelKm))) {
      return setError('The new travel limit must be a whole number of km below the present one.');
    }
    save.mutate({
      callRecordId: callId,
      jobSeekerId: ask.jobSeekerId,
      answers: answered.map((j) => answerBody(j.vacancyId, choices[j.vacancyId]!, j.salaryMaxPaise)),
      next: chosen === 'call_back' ? { type: chosen, at: atIST(date, time) } : chosen === 'not_looking' ? { type: chosen, days: Number(days) } : { type: chosen },
      ...(tooFar && lower ? { lowerTravelKm: Number(km) } : {}),
    });
  };

  return (
    <form onSubmit={submit} noValidate aria-label="Job questions" className="mo">
      <h3 className="mo-title">The answer for each job {ask.name} fits</h3>
      {ask.jobs.map((j) => {
        const c = choices[j.vacancyId] ?? {};
        const pay = j.salaryMaxPaise ?? j.salaryMinPaise;
        return (
          <div key={j.vacancyId} className="mo-job" role="group" aria-label={jobLabel(j)}>
            <b>{jobLabel(j)}{j.area ? ` · ${j.area}` : ''}</b>
            <span className="sub">{distanceLine(j, ask.travelKm).text} · {payLine(j, true).text}</span>
            <Radios name={`answer-${j.vacancyId}`} legend={`Answer for ${jobLabel(j)}`} value={c.answer} options={[['yes', 'Yes'], ['maybe', 'Maybe'], ['no', 'No']]} onChange={(answer) => set(j.vacancyId, { answer })} />
            {c.answer === 'yes' && (
              <>
                {pay !== null && <Radios name={`pay-${j.vacancyId}`} legend={`OK with ${formatINR(pay)}?`} value={c.salaryOk} options={[['yes', 'Yes, OK'], ['more', 'Wants more']]} onChange={(salaryOk) => set(j.vacancyId, { salaryOk })} />}
                {c.salaryOk === 'more' && (
                  <label className="mo-field">Wants (₹ a month)<input inputMode="numeric" value={c.more ?? ''} onChange={(e) => set(j.vacancyId, { more: e.target.value.replace(/\D/g, '') })} /></label>
                )}
                <label className="mo-field">Can start on<input type="date" min={istDateKey(now)} value={c.start ?? ''} onChange={(e) => set(j.vacancyId, { start: e.target.value })} /></label>
              </>
            )}
            {c.answer === 'maybe' && (
              <label className="mo-field">Will tell by<input type="date" min={tomorrowKey(now)} value={c.until ?? ''} onChange={(e) => set(j.vacancyId, { until: e.target.value })} /></label>
            )}
            {c.answer === 'no' && (
              <>
                <Radios name={`reason-${j.vacancyId}`} legend="Why not?" value={c.reason} options={SEEKER_NO_REASONS} onChange={(reason) => set(j.vacancyId, { reason })} />
                {c.reason === 'other' && <label className="mo-field">Note<input maxLength={200} value={c.note ?? ''} onChange={(e) => set(j.vacancyId, { note: e.target.value })} /></label>}
              </>
            )}
          </div>
        );
      })}
      {tooFar && ask.travelKm !== null && (
        <div className="mo-job">
          <label className="mo-check"><input type="checkbox" checked={lower} onChange={(e) => setLower(e.target.checked)} /> Lower the travel limit from {ask.travelKm} km? (changes the profile)</label>
          {lower && <label className="mo-field">New limit (km)<input inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value.replace(/\D/g, ''))} /></label>}
        </div>
      )}
      <Radios
        name="next"
        legend="What next"
        value={chosen}
        options={[['ask_owner', anyYes ? 'Ask the owner' : 'Just save the answers'], ['call_back', 'Call back at…'], ['not_looking', 'Not looking now'], ['already_got_job', 'Already got a job']]}
        onChange={setNext}
      />
      {chosen === 'call_back' && (
        <div className="mo-row">
          <label className="mo-field">Call back on<input type="date" min={istDateKey(now)} value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="mo-field">Time<input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} /></label>
        </div>
      )}
      {chosen === 'not_looking' && <Radios name="days" legend="For how long?" value={days || undefined} options={[['15', '15 days'], ['30', '30 days'], ['60', '60 days']]} onChange={setDays} />}
      {ask.paid99 === false && (
        <div className="mo-hint">
          <span>Say: “₹99 starts your job search and holds your interview place. ₹400 only after you get the job.”</span>
          <div className="mo-send">
            <SendLinkButtons label="Send ₹99 link" testId="mo-send-99" memoryKey={`first_payment:${ask.jobSeekerId}`} run={(channel) => api.post('/consent/links', { jobSeekerId: ask.jobSeekerId, channel, kind: 'first_payment' })} />
            <CopyLinkButton copyPath="/consent/links/copy" copyBody={{ jobSeekerId: ask.jobSeekerId, kind: 'first_payment' }} testId="mo-copy-99" />
          </div>
        </div>
      )}
      {error && <p className="vno" role="alert">{error}</p>}
      <div className="mo-actions">
        <Button type="submit" variant="primary" loading={save.isPending}>Save</Button>
        {footer}
      </div>
    </form>
  );
}

export interface OwnerAsk {
  businessId: string;
  people: Array<{ key: string; vacancyId: string; trade: string; jobSeekerId: string; name: string }>;
}

export async function loadOwnerAsk(callId: string, businessId: string): Promise<OwnerAsk> {
  const q = await fetchCallQuestions(callId);
  return { businessId, people: q.waiting.flatMap((v) => v.people.map((p) => ({ key: `${v.vacancyId}:${p.jobSeekerId}`, vacancyId: v.vacancyId, trade: v.trade, jobSeekerId: p.jobSeekerId, name: p.name }))) };
}

export function OwnerAnswersForm({ callId, ask, onSaved, footer }: { callId: string; ask: OwnerAsk; onSaved: () => void; footer?: ReactNode }) {
  const now = useNow();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useSave('/matchmaking/owner-answers', onSaved, setError);
  const set = (id: string, patch: Choice) => setChoices((c) => ({ ...c, [id]: { ...c[id], ...patch } }));
  const answered = ask.people.filter((p) => choices[p.key]?.answer);
  const anyMaybe = answered.some((p) => choices[p.key]!.answer === 'maybe');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (answered.length === 0) return setError('Give the owner’s answer for at least one person.');
    for (const p of answered) {
      const problem = choiceProblem(choices[p.key]!, p.name);
      if (problem) return setError(problem);
    }
    if (Boolean(date) !== Boolean(time)) return setError('Pick both the day and the time to call the owner back.');
    save.mutate({
      callRecordId: callId,
      businessId: ask.businessId,
      answers: answered.map((p) => ({ ...answerBody(p.vacancyId, choices[p.key]!, null), jobSeekerId: p.jobSeekerId })),
      ...(anyMaybe && date && time ? { callBackAt: atIST(date, time) } : {}),
    });
  };

  return (
    <form onSubmit={submit} noValidate aria-label="Job questions" className="mo">
      <h3 className="mo-title">The owner’s answer for each person waiting</h3>
      {ask.people.map((p) => {
        const c = choices[p.key] ?? {};
        const id = p.key;
        return (
          <div key={id} className="mo-job" role="group" aria-label={p.name}>
            <b>{p.name} · {p.trade}</b>
            <Radios name={`owner-${id}`} legend={`Owner’s answer for ${p.name}`} value={c.answer} options={[['yes', 'Yes, wants to meet'], ['maybe', 'Maybe'], ['no', 'No']]} onChange={(answer) => set(id, { answer })} />
            {c.answer === 'maybe' && <label className="mo-field">Will tell by<input type="date" min={tomorrowKey(now)} value={c.until ?? ''} onChange={(e) => set(id, { until: e.target.value })} /></label>}
            {c.answer === 'no' && (
              <>
                <Radios name={`owner-reason-${id}`} legend="Why not?" value={c.reason} options={OWNER_NO_REASONS} onChange={(reason) => set(id, { reason })} />
                {c.reason === 'other' && <label className="mo-field">Note<input maxLength={200} value={c.note ?? ''} onChange={(e) => set(id, { note: e.target.value })} /></label>}
              </>
            )}
          </div>
        );
      })}
      {anyMaybe && (
        <div className="mo-row">
          <label className="mo-field">Call the owner back on<input type="date" min={istDateKey(now)} value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="mo-field">Time<input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} /></label>
        </div>
      )}
      {error && <p className="vno" role="alert">{error}</p>}
      <div className="mo-actions">
        <Button type="submit" variant="primary" loading={save.isPending}>Save</Button>
        {footer}
      </div>
    </form>
  );
}

/**
 * The job questions for one match call. `normal` is the usual outcome list: still there for "wrong number", "not interested"
 * and the like, and it is all that shows when there is nobody or nothing to ask about.
 */
export function MatchOutcome({ callId, subjectType, subjectId, onSaved, normal }: { callId: string; subjectType: 'job_seeker' | 'business'; subjectId: string; onSaved: () => void; normal: ReactNode }) {
  const [useNormal, setUseNormal] = useState(false);
  const seeker = subjectType === 'job_seeker';
  const q = useQuery({
    queryKey: ['match-ask', callId],
    queryFn: async () => (seeker ? { seeker: await loadSeekerAsk(callId, subjectId), owner: null } : { seeker: null, owner: await loadOwnerAsk(callId, subjectId) }),
    retry: false,
    staleTime: Infinity,
  });
  if (q.isPending) return <SkeletonCard height={160} />;
  const empty = q.data?.seeker ? q.data.seeker.jobs.length === 0 : (q.data?.owner?.people.length ?? 0) === 0;
  const back = (
    <button type="button" className="linkbtn" onClick={() => setUseNormal((v) => !v)}>
      {useNormal ? 'Back to the job questions' : 'Something else (wrong number, not interested…)'}
    </button>
  );
  if (q.error || empty) {
    return (
      <>
        <p className="sub" role="note">
          {q.error ? 'The job questions could not be loaded. Record the call with the list below.' : seeker ? 'No open job fits now. Record the call with the list below.' : 'Nobody is waiting for this owner’s answer. Record the call with the list below.'}
        </p>
        {normal}
      </>
    );
  }
  if (useNormal) return <>{normal}{back}</>;
  return q.data!.seeker
    ? <SeekerAnswersForm callId={callId} ask={q.data!.seeker} onSaved={onSaved} footer={back} />
    : <OwnerAnswersForm callId={callId} ask={q.data!.owner!} onSaved={onSaved} footer={back} />;
}

/** A matched person rang in himself: the normal list plus one optional line (owner, 28 Dec 2026). */
export function FitsLine({ callId, jobSeekerId, onSaved, normal }: { callId: string; jobSeekerId: string; onSaved: () => void; normal: ReactNode }) {
  const [asking, setAsking] = useState(false);
  const q = useQuery({ queryKey: ['match-ask-inbound', callId], queryFn: () => loadSeekerAsk(callId, jobSeekerId), retry: false, staleTime: Infinity });
  const n = q.data?.jobs.length ?? 0;
  if (asking && q.data) return <SeekerAnswersForm callId={callId} ask={q.data} onSaved={onSaved} footer={<button type="button" className="linkbtn" onClick={() => setAsking(false)}>Back to the normal list</button>} />;
  return (
    <>
      {n > 0 && (
        <p className="mo-hint" data-testid="fits-line">
          Fits {n} open {n === 1 ? 'job' : 'jobs'}: ask now? <button type="button" className="linkbtn" onClick={() => setAsking(true)}>Ask now</button>
        </p>
      )}
      {normal}
    </>
  );
}
