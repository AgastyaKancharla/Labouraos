import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { ErrorState } from '../../../components/ErrorState';
import { Modal } from '../../../components/Modal';
import { SkeletonCard } from '../../../components/Skeleton';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDayMonthIST, formatTimeIST } from '../../../lib/format/date';
import { ResultDialog } from '../../call-agent/CA20-Matchmaker/ResultDialog';
import type { WaitingResultRow } from '../../call-agent/CA20-Matchmaker/api';
import { useInterviews } from './api';
import { BusinessName, MatchCallButton, ProfileLink, SendFee, useDeskRole, useRecordLinks } from './parts';
import { INTERVIEW_TABS, type InterviewRow, type InterviewTab, type NoShowRow } from './types';

const TAB_LABEL: Record<InterviewTab, string> = { today: 'Today', upcoming: 'Upcoming', waiting: 'Waiting for went / result', selected: 'Selected · pay and join', noshows: 'No-shows' };
const EMPTY: Record<InterviewTab, string> = { today: 'No interviews today.', upcoming: 'No interviews coming up.', waiting: 'Nothing waiting.', selected: 'Nobody selected yet.', noshows: 'No no-shows.' };
const when = (at: string) => `${formatDayMonthIST(at)} ${formatTimeIST(at)}`;

/** "Interviews and after": booked → went → result → fee → joined. Each row has its next step. */
export function InterviewsBox() {
  const [tab, setTab] = useState<InterviewTab>('today');
  const all = {
    today: useInterviews('today'),
    upcoming: useInterviews('upcoming'),
    waiting: useInterviews('waiting'),
    selected: useInterviews('selected'),
    noshows: useInterviews<NoShowRow>('noshows'),
  };
  const q = all[tab];
  return (
    <section className="card md-section" aria-label="Interviews and after">
      <h2 className="md-h2">Interviews and after</h2>
      <div className="md-tabs" role="tablist" aria-label="Interviews">
        {INTERVIEW_TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {TAB_LABEL[t]} · {all[t].data?.rows.length ?? '…'}
          </button>
        ))}
      </div>
      <div className="md-rows">
        {q.error && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
        {!q.data && !q.error && <SkeletonCard height={100} />}
        {q.data && q.data.rows.length === 0 && <p className="sub">{EMPTY[tab]}</p>}
        {tab === 'noshows'
          ? all.noshows.data?.rows.map((r) => <NoShow key={r.hitId ?? r.interviewId} r={r} />)
          : all[tab].data?.rows.map((r) => <Row key={r.id} r={r} tab={tab} />)}
      </div>
    </section>
  );
}

function useAct() {
  const toast = useToast();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown; done: string }) => api.post(path, body ?? {}),
    onSuccess: (_r, v) => {
      toast.success(v.done);
      void qc.invalidateQueries({ queryKey: ['matches'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : String(e)),
  });
}

/** Did not come: the existing result rules (own answered call to the business, a note), one hit, the notice. */
function NoShowButton({ interviewId, name, label }: { interviewId: string; name: string; label: string }) {
  const act = useAct();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('Owner says the candidate did not come.');
  return (
    <>
      <button type="button" className="btn bs" onClick={() => setOpen(true)}>{label}</button>
      {open && (
        <Modal
          open
          title={`${name} did not come`}
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
              <Button disabled={note.trim().length < 5} loading={act.isPending} onClick={() => act.mutate({ path: `/matchmaking/interviews/${encodeURIComponent(interviewId)}/no-show`, body: { note: note.trim() }, done: 'Saved: one hit, and the notice.' }, { onSuccess: () => setOpen(false) })}>Save the hit</Button>
            </>
          }
        >
          <p className="sub">Call the business first. This adds 1 hit and sends the WhatsApp notice. The person stays in matching.</p>
          <label className="lbl">What the owner said<textarea className="inp" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        </Modal>
      )}
    </>
  );
}

function Row({ r, tab }: { r: InterviewRow; tab: InterviewTab }) {
  const { showPay, role } = useDeskRole();
  const links = useRecordLinks();
  const act = useAct();
  const [result, setResult] = useState<WaitingResultRow | null>(null);
  const seeker = r.jobSeeker;
  const reached = () => act.mutate({ path: `/matchmaking/interviews/${encodeURIComponent(r.id)}/arrived`, done: 'Marked as reached.' });
  const reachButtons = !r.arrivedAt && (
    <>
      <button type="button" className="btn bs" disabled={act.isPending} onClick={reached}>Reached</button>
      {tab === 'waiting' && <NoShowButton interviewId={r.id} name={seeker.name} label="Didn’t reach" />}
    </>
  );
  const callOwner = <MatchCallButton subjectType="business" subjectId={r.business.id} label="Call owner" primary={false} />;
  return (
    <article className="md-irow" aria-label={seeker.name}>
      <div>
        <b>{seeker.name}</b> <span className="sub">{seeker.code}</span>
        <div className="md-badges">
          <span className={`md-pill md-${seeker.paid99 ? 'g' : 'a'}`}>{seeker.paid99 ? (showPay ? 'Paid ₹99' : 'Fee paid') : showPay ? '₹99 not paid' : 'Fee not paid'}</span>
          {seeker.hits && <span className="md-pill md-r">Hit {seeker.hits.count} of {seeker.hits.of}</span>}
        </div>
      </div>
      <div>
        {r.vacancy.trade} · <BusinessName business={r.business} />
        <div className="sub">{r.interviewType === 'phone' ? 'Phone' : 'In person'} · {when(r.startsAt)}</div>
      </div>
      <div className="sub">
        {tab === 'selected' ? (r.placement?.paidAt ? 'Fee paid' : 'Fee not paid') : r.arrivedAt ? `Reached ${formatTimeIST(r.arrivedAt)}` : r.reminder2hSentAt || r.reminderEveSentAt ? 'Reminder sent' : ''}
      </div>
      <div className="md-actions">
        {tab === 'today' && (
          <>
            <MatchCallButton subjectType="job_seeker" subjectId={seeker.id} label="Call candidate" />
            {callOwner}
            {reachButtons}
          </>
        )}
        {tab === 'upcoming' && <ProfileLink to={links.seeker(seeker.code)} label="Change time or cancel" />}
        {tab === 'waiting' && (
          <>
            {reachButtons}
            {callOwner}
            {role !== 'manager' && (
              <button type="button" className="btn bp" onClick={() => setResult({ interviewId: r.id, interviewCode: r.code, jobTitle: r.vacancy.trade, businessId: r.business.id, businessCode: r.business.code, businessName: r.business.name, candidateName: seeker.name, candidateCode: seeker.code, ownerPhoneMasked: '', slotEndsAt: r.startsAt, hoursSinceSlot: 0, ageDays: 0, chaseFrom: r.startsAt, chaseDue: false, candidateAnswer: 'no_answer', resultLinkSentAt: null, task: null })}>
                Selected or not
              </button>
            )}
          </>
        )}
        {tab === 'selected' && (
          <>
            {!r.placement?.paidAt && <SendFee jobSeekerId={seeker.id} paid99={seeker.paid99} />}
            {r.placement && (
              <button type="button" className="btn bs" disabled={act.isPending} onClick={() => act.mutate({ path: `/placements/${encodeURIComponent(r.placement!.id)}/joined`, done: 'Marked as joined.' })}>Mark joined</button>
            )}
          </>
        )}
      </div>
      <ResultDialog row={result} onClose={() => setResult(null)} />
    </article>
  );
}

const tries = (d: NoShowRow['days'][number]) => (d.tries === 0 ? 'no call yet' : `${d.tries} ${d.tries === 1 ? 'call' : 'calls'}${d.answered ? ', reached' : ''}`);

function NoShow({ r }: { r: NoShowRow }) {
  const links = useRecordLinks();
  const act = useAct();
  return (
    <article className="md-irow" aria-label={r.jobSeeker.name}>
      <div>
        <b>{r.jobSeeker.name}</b> <span className="sub">{r.jobSeeker.code}</span>
        {r.hits && <div className="md-badges"><span className="md-pill md-r">Hit {r.hits.count} of {r.hits.of}</span></div>}
      </div>
      <div>
        {[r.trade, r.business].filter(Boolean).join(' · ')}
        <div className="sub">{r.interviewAt ? `No-show ${when(r.interviewAt)}` : 'No-show'}{r.noticeStatus ? ` · notice ${r.noticeStatus === 'call_task' ? 'to be told on a call' : r.noticeStatus}` : ''}</div>
      </div>
      <div className="sub">
        {r.days.map((d) => (
          <div key={d.day}>Day {d.day}: {tries(d)}{d.messageSent ? ' · WhatsApp sent' : ''}</div>
        ))}
      </div>
      <div className="md-actions">
        {r.nextStep === 'add_hit' && r.interviewId && <NoShowButton interviewId={r.interviewId} name={r.jobSeeker.name} label="Add hit" />}
        {r.nextStep === 'call' && <MatchCallButton subjectType="job_seeker" subjectId={r.jobSeeker.id} label="Call" />}
        {r.nextStep === 'send_whatsapp' && r.hitId && (
          <button type="button" className="btn bp" disabled={act.isPending} onClick={() => act.mutate({ path: `/matchmaking/hits/${encodeURIComponent(r.hitId!)}/follow-up-message`, done: 'Message sent.' })}>Send WhatsApp</button>
        )}
        <ProfileLink to={links.seeker(r.jobSeeker.code)} label="Profile →" />
      </div>
    </article>
  );
}
