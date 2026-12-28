import { NoAnswerNote } from '../../../phone/NoAnswerNote';
import { useCallActions } from '../../call-agent/_lib/useCallActions';
import { StartWhatsAppButton } from '../../call-agent/_lib/StartWhatsApp';
import { type Distance } from '../../call-agent/CA-Matches/fitBits';
import { useNumberChoice } from '../NumberPicker';
import { ResultMenu } from './ResultMenu';
import type { WorkPerson, WorkVacancy } from './types';
import { markChip, triesText, wantsVsJob } from './workText';

/**
 * The part of a person's row that is the same on every screen that shows a vacancy's people (owner, 26 Dec 2026): how far he
 * is, in big words; his languages and shift; what he wants beside what the job pays; how many times we tried; a live interview
 * somewhere else; and what an agent has already learned (Interested, Call back at …). Words and counts only: no fee here.
 */
export function PersonWorkLines({ p, job, now }: { p: Pick<WorkPerson, 'minSalaryPaise' | 'maxSalaryPaise' | 'salaryPeriod' | 'languages' | 'shiftPreference' | 'liveInterviews' | 'tries' | 'marks'> & { distance?: Distance }; job: WorkVacancy; now?: Date }) {
  const tries = triesText(p.tries, now);
  const chips = (p.marks ?? []).map((m) => markChip(m)).filter((x): x is string => Boolean(x));
  const facts = [
    p.languages?.length ? `Speaks ${p.languages.join(', ')}` : null,
    p.shiftPreference ? `Wants ${p.shiftPreference} shift` : null,
  ].filter(Boolean);
  return (
    <span className="wc-lines">
      <span className="wc-pay">{wantsVsJob(p, job)}</span>
      {facts.length > 0 && <span className="wc-facts">{facts.join(' · ')}</span>}
      {(tries || chips.length > 0 || (p.liveInterviews ?? 0) > 0 || p.tries?.hardToReach) && (
        <span className="mt-chips">
          {tries && <span className="mt-pill mt-grey" data-testid="tries">{tries}</span>}
          {p.tries?.hardToReach && <span className="mt-pill mt-warn">Hard to reach</span>}
          {chips.map((c) => <span key={c} className="mt-pill mt-info" data-testid="mark-chip">{c}</span>)}
          {(p.liveInterviews ?? 0) > 0 && (
            <span className="mt-pill mt-info" data-testid="other-interview">
              {p.liveInterviews === 1 ? 'Has another meeting fixed' : `Has ${p.liveInterviews} other meetings fixed`}
            </span>
          )}
        </span>
      )}
    </span>
  );
}

/** Call, WhatsApp and Result for one person on one vacancy; the Call is linked to the vacancy for the call history. */
export function PersonContactButtons({ p, job, callAgent }: { p: { id: string; code: string; firstName: string }; job: Pick<WorkVacancy, 'id'>; callAgent: boolean }) {
  const { call, placing } = useCallActions();
  const callNumber = useNumberChoice('job_seeker', p.id, 'call', callAgent);
  return (
    <>
      {callAgent && (
        <>
          {callNumber.picker}
          <button
            type="button"
            className="btn bs"
            disabled={placing}
            onClick={() => call({ subjectType: 'job_seeker', subjectId: p.id, purpose: 'general', relatedType: 'vacancy', relatedId: job.id, ...(callNumber.extraNumberId ? { extraNumberId: callNumber.extraNumberId } : {}) })}
          >
            ☎ Call
          </button>
          <NoAnswerNote subjectId={p.id} />
          <StartWhatsAppButton kind="job_seeker" id={p.id} label="💬 WhatsApp" />
        </>
      )}
      <ResultMenu vacancyId={job.id} person={p} />
    </>
  );
}
