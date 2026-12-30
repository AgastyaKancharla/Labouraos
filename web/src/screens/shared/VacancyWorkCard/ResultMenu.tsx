import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { istLocalInputToIso } from '../../../lib/format/date';
import { useScreenPath } from '../../../portals/PortalContext';
import { NOT_FOR_JOB_CHOICES, NOT_LOOKING_CHOICES } from './workText';
import { useDismiss } from '../../../lib/useDismiss';

/**
 * "Result" on a person's row (owner, 26 Dec 2026): what the agent learned about this person for this vacancy. One tap for
 * Interested / No answer, a date for Call back and Not looking now, a reason for Not for this job, and a confirm for the
 * two that block him. The server keeps the rules (POST /vacancy-marks); this only collects the answer.
 */
type Step = null | 'menu' | 'call_back' | 'not_for_job' | 'not_looking' | 'never_call' | 'wrong_number' | 'too_far_next';

const RESULT_DONE: Record<string, string> = {
  interested: 'Saved: interested',
  no_answer: 'Saved: no answer',
  call_back: 'Saved: call back',
  not_for_job: 'Taken off this vacancy',
  not_looking: 'Saved: not looking now',
  never_call: 'He will not be called again',
  wrong_number: 'Marked wrong number',
};

export function ResultMenu({ vacancyId, person }: { vacancyId: string; person: { id: string; code: string; firstName: string } }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>(null);
  const [at, setAt] = useState('');
  const [until, setUntil] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post<{ result: string }>('/vacancy-marks', { vacancyId, jobSeekerId: person.id, ...body }),
    onSuccess: async (res, vars) => {
      toast.success(RESULT_DONE[res?.result ?? String(vars.result)] ?? 'Saved');
      await qc.invalidateQueries({ queryKey: ['matches'] });
      setStep(vars.result === 'not_for_job' && vars.reason === 'too_far' ? 'too_far_next' : null);
      setAt('');
      setUntil('');
      setReason('');
      setNote('');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save the result. Try again.'),
  });
  const menu = useRef<HTMLDivElement>(null);
  // Only the first list of choices is a drop-down; a half-filled form stays until Back or Save.
  useDismiss(step === 'menu', () => setStep(null), menu);
  const send = (body: Record<string, unknown>) => save.mutate(body);
  const busy = save.isPending;
  const cancel = <button type="button" className="linkbtn" onClick={() => setStep(step === 'menu' ? null : 'menu')}>Back</button>;

  if (step === null) {
    return <button type="button" className="btn bs" aria-label={`Result for ${person.firstName}`} onClick={() => setStep('menu')}>Result ▾</button>;
  }
  return (
    <div ref={menu} className="wc-result" role="group" aria-label={`Result for ${person.firstName}`} data-testid="result-menu">
      {step === 'menu' && (
        <>
          <button type="button" className="btn bs" disabled={busy} onClick={() => send({ result: 'interested' })}>Interested</button>
          <button type="button" className="btn bs" disabled={busy} onClick={() => send({ result: 'no_answer' })}>No answer</button>
          <button type="button" className="btn bs" onClick={() => setStep('call_back')}>Call back</button>
          <button type="button" className="btn bs" onClick={() => setStep('not_for_job')}>Not for this job</button>
          <button type="button" className="btn bs" onClick={() => setStep('not_looking')}>Not looking now</button>
          <button type="button" className="btn bs" onClick={() => setStep('never_call')}>Never call me</button>
          <button type="button" className="btn bs" onClick={() => setStep('wrong_number')}>Wrong number</button>
          <button type="button" className="linkbtn" onClick={() => setStep(null)}>Close</button>
        </>
      )}
      {step === 'call_back' && (
        <form
          className="wc-result__form"
          onSubmit={(e) => {
            e.preventDefault();
            const iso = istLocalInputToIso(at);
            if (!iso) return toast.error('Pick the day and time to call back');
            send({ result: 'call_back', callBackAt: iso });
          }}
        >
          <label>Call back at<input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></label>
          <button type="submit" className="btn bp" disabled={busy || !at}>Save call back</button>
          {cancel}
        </form>
      )}
      {step === 'not_for_job' && (
        <form
          className="wc-result__form"
          onSubmit={(e) => {
            e.preventDefault();
            send({ result: 'not_for_job', reason, ...(note.trim() ? { note: note.trim() } : {}) });
          }}
        >
          <fieldset>
            <legend>Why is he not for this job?</legend>
            {NOT_FOR_JOB_CHOICES.map(([value, label]) => (
              <label key={value} className="wc-result__radio">
                <input type="radio" name={`nfj-${person.id}`} value={value} checked={reason === value} onChange={() => setReason(value)} /> {label}
              </label>
            ))}
          </fieldset>
          {reason === 'other' && <label>Write why (at least 3 letters)<input type="text" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></label>}
          <button type="submit" className="btn bp" disabled={busy || !reason || (reason === 'other' && note.trim().length < 3)}>Take off this vacancy</button>
          {cancel}
        </form>
      )}
      {step === 'not_looking' && (
        <form
          className="wc-result__form"
          onSubmit={(e) => {
            e.preventDefault();
            send({ result: 'not_looking', reason, untilDate: until });
          }}
        >
          <fieldset>
            <legend>Why is he not looking now?</legend>
            {NOT_LOOKING_CHOICES.map(([value, label]) => (
              <label key={value} className="wc-result__radio">
                <input type="radio" name={`nl-${person.id}`} value={value} checked={reason === value} onChange={() => setReason(value)} /> {label}
              </label>
            ))}
          </fieldset>
          <label>Ask him again on<input type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></label>
          <button type="submit" className="btn bp" disabled={busy || !reason || !until}>Save</button>
          {cancel}
        </form>
      )}
      {(step === 'never_call' || step === 'wrong_number') && (
        <div className="wc-result__form">
          <p className="sub">
            {step === 'never_call'
              ? `${person.firstName} asked not to be called. He will be hidden from every list and nobody can call him. You must have just spoken to him.`
              : `This is not ${person.firstName}'s number. He will be hidden from every list until his number is fixed. You must have just called this number.`}
          </p>
          <button type="button" className="btn bd" disabled={busy} onClick={() => send({ result: step })}>
            {step === 'never_call' ? 'Yes, never call him' : 'Yes, wrong number'}
          </button>
          {cancel}
        </div>
      )}
      {step === 'too_far_next' && <TooFarNext person={person} onDone={() => setStep(null)} />}
    </div>
  );
}

/** After "too far": which areas are OK for him? He may travel further, or have other areas to add on his profile. */
function TooFarNext({ person, onDone }: { person: { id: string; code: string; firstName: string }; onDone: () => void }) {
  const to = useScreenPath();
  const toast = useToast();
  const qc = useQueryClient();
  const [km, setKm] = useState('');
  const patch = useMutation({
    mutationFn: () => api.patch(`/job-seekers/${encodeURIComponent(person.id)}`, { travelDistanceKm: Number(km) }),
    onSuccess: async () => {
      toast.success('Saved how far he will travel');
      await qc.invalidateQueries({ queryKey: ['matches'] });
      onDone();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save. Try again.'),
  });
  const number = Number(km);
  return (
    <div className="wc-result__form" data-testid="too-far-next">
      <p><b>Which areas are OK for {person.firstName}?</b></p>
      <label>Will travel up to (km)<input type="number" min={1} max={100} inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} /></label>
      <button type="button" className="btn bp" disabled={patch.isPending || !Number.isFinite(number) || number < 1 || number > 100} onClick={() => patch.mutate()}>Save distance</button>
      <Link className="btn bs" to={to('PP-Person', { id: person.code })}>Pick his areas on his profile</Link>
      <button type="button" className="linkbtn" onClick={onDone}>Skip</button>
    </div>
  );
}
