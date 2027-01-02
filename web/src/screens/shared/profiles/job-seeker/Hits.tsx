import { useState } from 'react';
import { Modal } from '../../../../components/Modal';
import { Button } from '../../../../components/Button';
import { useToast } from '../../../../components/Toast';
import { AskToRemoveHit } from '../../../../hits/AskToRemoveHit';
import { api } from '../../../../lib/api/client';
import { isApiError } from '../../../../lib/api/errors';
import { Box } from '../kit/Box';
import { useRefreshProfile, type JobSeekerProfile, type ProfileHit } from './api';
import { humanize, when } from './words';
import { SearchSelect } from '../../../../components/fields/SearchSelect';

/** The four reasons a person can be given a hit by hand (owner, 28 Dec 2026). */
export const HIT_REASONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'no_pickup', label: 'Did not pick up our call' },
  { value: 'offer_declined', label: 'Said no to a job that fits what he asked' },
  { value: 'offer_no_reply', label: 'No reply to a job offer in 48 h' },
  { value: 'interview_no_show', label: 'Did not come to the interview' },
];
const reasonWords = (reason: string) => HIT_REASONS.find((r) => r.value === reason)?.label ?? humanize(reason);

export interface HitDraft {
  reason: string;
  interviewId: string;
}

function AddHit({ profile: p, draft, onClose }: { profile: JobSeekerProfile; draft: HitDraft; onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefreshProfile();
  const [reason, setReason] = useState(draft.reason);
  const [callId, setCallId] = useState('');
  const [interviewId, setInterviewId] = useState(draft.interviewId);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const forfeits = p.hits.count >= p.hits.maxHits - 1;
  const ready = reason !== '' && note.trim().length >= 5;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/job-seekers/${encodeURIComponent(p.id)}/manual-hit`, { reason, note: note.trim(), ...(callId ? { callRecordId: callId } : {}), ...(interviewId ? { interviewId } : {}) });
      toast.success('Hit added');
      refresh();
      onClose();
    } catch (e) {
      setError(isApiError(e) ? e.message : 'Could not add the hit. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="panel" style={{ marginTop: 0 }} role="group" aria-label="Add a hit" data-testid="add-hit">
      <b>Add a hit</b>
      {forfeits && (
        <p className="s red" role="alert">
          {p.hits.count} of {p.hits.maxHits} already · this hit forfeits his account: no more matching or interviews, and no refund.
        </p>
      )}
      <div className="l">Why</div>
      <div className="rad">
        {HIT_REASONS.map((r) => (
          <button key={r.value} type="button" aria-pressed={reason === r.value} onClick={() => setReason(r.value)}>
            {r.label}
          </button>
        ))}
      </div>
      <div className="two">
        <label className="f">
          <span>Which call</span>
          <SearchSelect className="in" value={callId} onChange={(e) => setCallId(e.target.value)}>
            <option value="">No call picked</option>
            {p.reach.recentCalls.map((c) => (
              <option key={c.id} value={c.id}>{[when(c.at), c.answered ? 'answered' : 'not answered', c.by].filter(Boolean).join(' · ')}</option>
            ))}
          </SearchSelect>
        </label>
        <label className="f">
          <span>Which job (if about a job)</span>
          <SearchSelect className="in" value={interviewId} onChange={(e) => setInterviewId(e.target.value)}>
            <option value="">Not about a job</option>
            {p.interviews.map((i) => (
              <option key={i.id} value={i.id}>{i.vacancy.code} · {i.vacancy.trade} · {i.business.name}</option>
            ))}
          </SearchSelect>
        </label>
      </div>
      <label className="f">
        <span>Note (needed)</span>
        <input className="in" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p className="s red" role="alert">{error}</p>}
      <div className="row-btns">
        <button type="button" className="b" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="b pr" disabled={!ready || busy} onClick={() => void save()}>Add this hit</button>
      </div>
      <p className="s">Saying no to a job that does not fit what he asked for is not a hit.</p>
    </div>
  );
}

export function Hits({ profile: p, draft, onDraft }: { profile: JobSeekerProfile; draft: HitDraft | null; onDraft: (d: HitDraft | null) => void }) {
  const toast = useToast();
  const refresh = useRefreshProfile();
  const [undoing, setUndoing] = useState<ProfileHit | null>(null);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const { count, maxHits, list } = p.hits;
  const undo = async () => {
    if (!undoing) return;
    setBusy(true);
    try {
      await api.post(`/job-seeker-hits/${encodeURIComponent(undoing.id)}/reverse`, { reversalReason: why.trim() });
      toast.success('Hit removed');
      setUndoing(null);
      setWhy('');
      refresh();
    } catch (e) {
      toast.error(isApiError(e) ? e.message : 'Could not remove the hit. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box
      id="hits"
      title="Hits"
      height="h-hits"
      testId="hits"
      aside={
        <button type="button" className="b pr sm" onClick={() => onDraft(draft ? null : { reason: '', interviewId: '' })} aria-expanded={draft !== null}>
          Add hit
        </button>
      }
    >
      <div className="slots">
        {Array.from({ length: maxHits }, (_, i) => (
          <div key={i} className={`slot${i < count ? ' on' : i === maxHits - 1 ? ' last' : ''}`} data-testid="hit-slot">
            {i < count ? '✕' : i + 1}
          </div>
        ))}
        <b>
          {count} of {maxHits}
          {count === maxHits - 1 ? ' · one more forfeits his account' : ''}
        </b>
      </div>
      <p className="s">
        On the <b>3rd hit his account is forfeited automatically</b>: he is removed from matching and gets no more interviews, and his payment is not refunded. It is <b>not</b> a ban. Undoing a hit (Team Lead and above, with a reason) brings him back.
      </p>
      {draft && <AddHit key={`${draft.reason}-${draft.interviewId}`} profile={p} draft={draft} onClose={() => onDraft(null)} />}
      {list.length === 0 && <p className="s">No hits yet.</p>}
      {list.map((h) => {
        const dead = Boolean(h.reversedAt || h.supersededAt);
        return (
          <div className={`hit${dead ? ' dead' : ''}`} key={h.id} data-testid={`hit-${h.id}`}>
            <span className={`slot${dead ? '' : ' on'}`} aria-hidden="true">✕</span>
            <div>
              <b>{reasonWords(h.reason)}</b>
              <div className="s">
                {[h.note, h.recordedByName, h.reversedAt ? `removed${h.reversalReason ? `: ${h.reversalReason}` : ''}` : h.supersededAt ? 'from an earlier guarantee' : null].filter(Boolean).join(' · ')}
              </div>
            </div>
            <span className="tm">{when(h.recordedAt)}</span>
            {h.canUndo && (
              <button type="button" className="b sm" onClick={() => setUndoing(h)}>Undo</button>
            )}
          </div>
        );
      })}
      {p.viewer.role === 'call_agent' && count > 0 && <AskToRemoveHit jobSeekerId={p.id} hitCount={count} />}
      <Modal
        open={undoing !== null}
        onClose={() => setUndoing(null)}
        title="Undo this hit"
        dismissible={!busy}
        footer={
          <>
            <Button onClick={() => setUndoing(null)} disabled={busy}>Cancel</Button>
            <Button variant="primary" loading={busy} disabled={!why.trim()} onClick={() => void undo()}>Remove the hit</Button>
          </>
        }
      >
        <p className="sub">Only when the hit was recorded wrongly. The CEO and the Manager are told, and your reason is kept.</p>
        <div className="fld">
          <label htmlFor="hit-undo-why">Why</label>
          <textarea id="hit-undo-why" rows={2} maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} />
        </div>
      </Modal>
    </Box>
  );
}
