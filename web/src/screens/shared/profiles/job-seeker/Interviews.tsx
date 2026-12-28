import { useState } from 'react';
import { ResendResultLink } from '../../../../components/ResendResultLink';
import { useToast } from '../../../../components/Toast';
import { ReportWorkerLeft } from '../../../../claims/WorkerLeft';
import { InterviewChangeButtons } from '../../../../interviews/InterviewChange';
import { api } from '../../../../lib/api/client';
import { isApiError } from '../../../../lib/api/errors';
import { ChangeJoiningDate } from '../../../../placements/ChangeJoiningDate';
import { Box } from '../kit/Box';
import { LinkActions } from '../kit/LinkTracker';
import { StepRow, type Step, type StepTone } from '../kit/StepRow';
import { useRefreshProfile, type JobSeekerProfile, type ProfileInterview, type ProfileInterviewStep, type ProfileStepState } from './api';
import { trackerRows } from './MoneySection';
import { dayMonth, fullDate, humanize, pay, when } from './words';

const TONE: Record<ProfileStepState, StepTone> = { done: 'ok', waiting: 'wt', failed: 'bad', todo: 'no', not_needed: 'no' };

function titleOf(s: ProfileInterviewStep, manager: boolean): string {
  switch (s.key) {
    case 'offered':
      return 'Offered';
    case 'reply':
      return s.detail === 'yes' ? 'He said YES' : s.detail === 'no' ? 'He said NO' : s.detail === 'no_reply' ? 'No reply in 48 h' : 'His reply';
    case 'interview':
      return 'Interview';
    case 'result':
      return s.detail === 'selected' ? 'Result: Selected' : s.detail === 'not_selected' ? 'Result: Not selected' : s.detail === 'candidate_no_show' ? 'Did not come' : 'Result';
    case 'balance':
      return manager ? 'Balance' : '₹400 balance';
    case 'joining_date':
      return 'Joining date';
    case 'joined':
      return 'Joined';
  }
}

export function stepsOf(i: ProfileInterview, manager: boolean): Step[] {
  return i.steps.map((s) => {
    const extra = s.key === 'interview' && s.detail ? humanize(s.detail) : s.key === 'result' && s.detail === 'selected' && i.selectedSalaryPaise ? `salary ${pay(i.selectedSalaryPaise, manager)}` : null;
    const at = s.at ? (s.key === 'joining_date' || s.key === 'joined' ? (s.at.length === 10 ? fullDate(s.at) : dayMonth(s.at)) : when(s.at)) : null;
    const fallback = s.state === 'waiting' ? 'waiting' : s.state === 'not_needed' ? 'not needed' : '—';
    return { key: s.key, title: titleOf(s, manager), tone: TONE[s.state], text: [at, s.by, extra].filter(Boolean).join(' · ') || fallback };
  });
}

function status(i: ProfileInterview, manager: boolean): { text: string; tone: string } {
  const failed = i.steps.find((s) => s.state === 'failed');
  if (failed) return { text: titleOf(failed, manager), tone: 'r' };
  if (i.steps.find((s) => s.key === 'joined')?.state === 'done') return { text: 'Joined', tone: 'g' };
  if (['cancelled', 'declined'].includes(i.status)) return { text: humanize(i.status), tone: 'gy' };
  const waiting = i.steps.find((s) => s.state === 'waiting');
  return { text: waiting ? `Waiting · ${titleOf(waiting, manager).toLowerCase()}` : humanize(i.status), tone: 'a' };
}

function Row({ profile: p, interview: i, onHit }: { profile: JobSeekerProfile; interview: ProfileInterview; onHit: (reason: string, interviewId: string) => void }) {
  const manager = p.viewer.role === 'manager';
  const toast = useToast();
  const refresh = useRefreshProfile();
  const [busy, setBusy] = useState(false);
  const step = (key: ProfileInterviewStep['key']) => i.steps.find((s) => s.key === key);
  const run = async (call: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await call();
      toast.success(done);
      refresh();
    } catch (e) {
      toast.error(isApiError(e) ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };
  // His answer on a call is recorded against that answered call.
  const answered = p.reach.recentCalls.find((c) => c.answered);
  const reply = step('reply');
  const balance = step('balance');
  const balanceRow = balance && (balance.state === 'waiting' || balance.state === 'todo') && step('result')?.detail === 'selected' ? trackerRows(p).find((r) => r.key === 'balance' && r.button) : undefined;
  const live = ['offered', 'confirmed'].includes(i.status) && step('result')?.state !== 'done' && step('result')?.state !== 'failed';
  const s = status(i, manager);
  const placement = i.placement && i.placement.status !== 'cancelled' ? i.placement : null;
  return (
    <div role="group" aria-label={`${i.vacancy.code} ${i.business.name}`} data-testid={`interview-${i.id}`} style={{ display: 'grid', gap: 8 }}>
      <div className="hd">
        <div>
          <b>
            {i.vacancy.code} · {i.vacancy.trade} · {i.business.name}
            {i.business.locality ? `, ${i.business.locality}` : ''}
          </b>
          {i.vacancy.salaryMinPaise !== null && <span className="s"> · {pay(i.vacancy.salaryMinPaise, manager)} a month</span>}
        </div>
        <span className={`p ${s.tone}`}>{s.text}</span>
      </div>
      <StepRow steps={stepsOf(i, manager)} label={`Steps for ${i.vacancy.code}`} />
      <div className="row-btns">
        {i.status === 'offered' && reply?.state === 'waiting' && (
          <>
            <button type="button" className="b" disabled={busy || !answered} onClick={() => void run(() => api.post(`/interviews/${i.id}/call-reply`, { callRecordId: answered!.id, answer: 'accepted_offer' }), 'Saved: he said yes')}>
              He said yes
            </button>
            <button type="button" className="b" disabled={busy || !answered} onClick={() => void run(() => api.post(`/interviews/${i.id}/call-reply`, { callRecordId: answered!.id, answer: 'rejected_offer' }), 'Saved: he said no')}>
              He said no
            </button>
            {!answered && <span className="s">needs an answered call first</span>}
          </>
        )}
        {reply?.detail === 'no_reply' && (
          <button type="button" className="b" onClick={() => onHit('offer_no_reply', i.id)}>Add hit: no reply to offer</button>
        )}
        {live && <InterviewChangeButtons interviewId={i.id} onDone={refresh} />}
        {step('result')?.state === 'waiting' && <ResendResultLink interviewId={i.id} />}
        {balanceRow && <LinkActions row={balanceRow} onDone={refresh} />}
        {placement && !placement.joinedDate && (
          <>
            <ChangeJoiningDate placementId={placement.id} current={placement.joiningDate} onDone={refresh} />
            <button type="button" className="b" disabled={busy} onClick={() => void run(() => api.post(`/placements/${placement.id}/joined`, {}), 'Marked joined')}>
              Mark joined
            </button>
          </>
        )}
        {placement?.joinedDate && <ReportWorkerLeft placementId={placement.id} workerName={p.header.name} variant="secondary" />}
      </div>
    </div>
  );
}

export function Interviews({ profile, onHit }: { profile: JobSeekerProfile; onHit: (reason: string, interviewId: string) => void }) {
  return (
    <Box id="jobs" title="Interviews and joining · step by step" testId="interviews">
      {profile.interviews.length === 0 ? (
        <p className="s">
          No interview yet. It starts when someone presses <b>Book interview</b> in Job matching (or in Matches) for a vacancy that fits him. Each interview then gets one row here, filled step by step.
        </p>
      ) : (
        <div className="sc" style={{ maxHeight: 380 }}>
          {profile.interviews.map((i) => (
            <Row key={i.id} profile={profile} interview={i} onHit={onHit} />
          ))}
        </div>
      )}
    </Box>
  );
}
