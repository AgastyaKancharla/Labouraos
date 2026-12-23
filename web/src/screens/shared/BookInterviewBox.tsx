import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/ErrorState';
import { SkeletonCard } from '../../components/Skeleton';
import { api } from '../../lib/api/client';
import { ApiError } from '../../lib/api/errors';
import { formatDayMonthIST, formatTimeIST } from '../../lib/format/date';
import { useClock } from '../../lib/useNow';
import { PayGate, payBlocked } from './payGate';

/**
 * Book an interview from Matches (owner, 21 Dec 2026). Works for a call agent, a Team Lead, a Manager and the CEO: it reads
 * only /matches/book-options and /matches/follow-up-agents (open to all of them), never the call-agent-only screens.
 *
 * - A senior must pick the "Agent who follows up": that agent gets the credit, the follow-up call and the reminders.
 * - A shop that paid but is not field-checked shows a warning and cannot be booked until the tick is on (decision 8).
 * - Only a Ready + Ready pair reaches this box, and the server checks the matching rules again; an unpaid job seeker is
 *   refused there.
 */
interface BookOptions {
  vacancy: { id: string; code: string; trade: string; roleTitle: string | null; area: string | null; business: { name: string; code: string } };
  jobSeeker: { id: string; code: string; firstName: string };
  interviewType: string;
  slots: Array<{ id: string; startsAt: string; endsAt: string; placesLeft: number | null }>;
  walkIn: { start: string; end: string };
  firstInterviewAtOffice: boolean;
  warning: { code: string; message: string } | null;
  canPickAgent: boolean;
  /** Switch pay_before_interview: an unpaid job seeker cannot be booked (22 Dec 2026). */
  payGate?: PayGate | null;
}
interface Agent {
  id: string;
  code: string;
  name: string;
  role: string;
}

export function BookInterviewBox({ vacancyId, jobSeekerId, onClose }: { vacancyId: string; jobSeekerId: string; onClose: () => void }) {
  const options = useQuery({
    queryKey: ['matches', 'book-options', vacancyId, jobSeekerId],
    queryFn: () => api.get<BookOptions>(`/matches/book-options/${encodeURIComponent(vacancyId)}/${encodeURIComponent(jobSeekerId)}`),
  });
  if (options.error) return <ErrorState error={options.error} onRetry={() => void options.refetch()} />;
  if (!options.data) return <SkeletonCard height={160} />;
  return <BookForm o={options.data} onClose={onClose} />;
}

function BookForm({ o, onClose }: { o: BookOptions; onClose: () => void }) {
  const qc = useQueryClient();
  const clock = useClock();
  const agents = useQuery({
    queryKey: ['matches', 'follow-up-agents'],
    queryFn: () => api.get<Agent[]>('/matches/follow-up-agents'),
    enabled: o.canPickAgent,
  });
  const future = o.slots.filter((s) => new Date(s.startsAt).getTime() > clock().getTime());
  const open = future.filter((s) => s.placesLeft === null || s.placesLeft > 0);
  const [slotId, setSlotId] = useState(open[0]?.id ?? '');
  const walkInDays = open.length === 0 && o.interviewType === 'walk_in' ? nextWalkInDays(o.walkIn.start, clock()) : [];
  const [walkInDate, setWalkInDate] = useState(walkInDays[0]?.key ?? '');
  const [agentId, setAgentId] = useState('');
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [atOffice, setAtOffice] = useState(o.firstInterviewAtOffice);
  const [done, setDone] = useState<{ dueAt: string | null } | null>(null);
  const book = useMutation({
    mutationFn: (interviewType?: 'laboura_office') =>
      api.post<{ id: string; replyDueAt?: string }>('/interviews', {
        vacancyId: o.vacancy.id,
        jobSeekerId: o.jobSeeker.id,
        ...(open.length === 0 && walkInDate ? { walkInDate } : { slotId }),
        ...(interviewType ? { interviewType } : {}),
        ...(o.canPickAgent ? { onBehalfOfStaffId: agentId } : {}),
        ...(o.warning ? { acknowledgeNotFieldChecked: sure } : {}),
      }),
    onSuccess: (interview) => {
      void qc.invalidateQueries({ queryKey: ['matches'] });
      setDone({ dueAt: interview.replyDueAt ?? null });
    },
    onError: (err) => {
      if (err instanceof ApiError && /owner's home/.test(err.message)) setAtOffice(true);
      setError(err instanceof ApiError ? err.message : String(err));
    },
  });
  const picked = agents.data?.find((a) => a.id === agentId);
  if (done) {
    return (
      <div className="mt-book mt-book--done" role="status">
        <p><b>Offer sent to {o.jobSeeker.firstName}.</b> {o.payGate?.on ? 'He gets the shop address after he pays the Rs 400 balance.' : 'He gets the address and area in his confirmation message.'}</p>
        {o.canPickAgent && picked && <p className="sub">{picked.name} follows up with him.</p>}
        <button type="button" className="btn bs" onClick={onClose}>Close</button>
      </div>
    );
  }
  const noDay = open.length === 0 && walkInDays.length === 0;
  const needsAgent = o.canPickAgent && !agentId;
  const needsTick = Boolean(o.warning) && !sure;
  const unpaid = payBlocked(o.payGate);
  const canSend = !unpaid && !noDay && !needsAgent && !needsTick && (open.length > 0 ? Boolean(slotId) : Boolean(walkInDate));
  return (
    <div className="mt-book" data-testid="book-box" role="group" aria-label={`Book interview for ${o.jobSeeker.firstName}`}>
      <p className="mt-book__title">
        <b>Book {o.jobSeeker.firstName}</b> for {o.vacancy.roleTitle || o.vacancy.trade} at {o.vacancy.business.name}
        <span className="sub"> · {o.vacancy.code}{o.vacancy.area ? ` · ${o.vacancy.area}` : ''}</span>
      </p>
      {payBlocked(o.payGate) && <p className="vno" role="alert" data-testid="book-unpaid">{o.payGate.reason}</p>}
      {o.warning && (
        <div className="warn" role="alert" data-testid="book-warning">
          <b>Not field-checked yet.</b> {o.warning.message}
          <label className="mt-check mt-book__tick">
            <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> I understand, book anyway
          </label>
        </div>
      )}
      {o.canPickAgent && (
        <label className="mt-book__field">
          <span className="lbl">Agent who follows up</span>
          <select aria-label="Agent who follows up" value={agentId} onChange={(e) => setAgentId(e.target.value)}>
            <option value="">Pick an agent…</option>
            {(agents.data ?? []).map((a) => (
              <option key={a.id} value={a.id}>{a.name} · {a.role === 'field_agent' ? 'field agent' : 'call agent'}</option>
            ))}
          </select>
          <span className="sub">This agent gets the credit and calls him after the booking.</span>
        </label>
      )}
      <fieldset className="mt-book__slots">
        <legend className="lbl">Pick the interview</legend>
        {noDay && <p className="sub">No open slot for this job.</p>}
        {walkInDays.length > 0 && (
          <>
            <p className="sub">Walk-in, {clock12(o.walkIn.start)} to {clock12(o.walkIn.end)}</p>
            {walkInDays.map((d) => (
              <label key={d.key} className={`opt${walkInDate === d.key ? ' on' : ''}`}>
                <input type="radio" name="walk-in-day" value={d.key} checked={walkInDate === d.key} onChange={() => setWalkInDate(d.key)} /> {d.label}
              </label>
            ))}
          </>
        )}
        {future.map((s) => {
          const full = s.placesLeft !== null && s.placesLeft <= 0;
          return (
            <label key={s.id} className={`opt${slotId === s.id ? ' on' : ''}${full ? ' dis' : ''}`}>
              <input type="radio" name="slot" value={s.id} checked={slotId === s.id} disabled={full} onChange={() => setSlotId(s.id)} />{' '}
              {formatDayMonthIST(s.startsAt)}, {formatTimeIST(s.startsAt)} to {formatTimeIST(s.endsAt)}
              {s.placesLeft !== null && ` · ${s.placesLeft} places left`}
            </label>
          );
        })}
      </fieldset>
      {error && <p className="vno" role="alert">{error}</p>}
      <div className="mt-book__actions">
        {atOffice && (
          <button type="button" className="btn bp" data-testid="book-at-office" disabled={!canSend || book.isPending} onClick={() => { setError(null); book.mutate('laboura_office'); }}>
            Book at the Laboura office
          </button>
        )}
        {!atOffice && (
          <Button variant="primary" disabled={!canSend} loading={book.isPending} onClick={() => { setError(null); book.mutate(undefined); }}>
            Send the offer
          </Button>
        )}
        <button type="button" className="btn bs" onClick={onClose}>Cancel</button>
      </div>
      <p className="sub">The offer goes to him by WhatsApp and SMS. The shop's name stays hidden until he says yes.</p>
    </div>
  );
}

/** "18:00" → "6:00 PM". */
function clock12(clock: string): string {
  const [h, m] = clock.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The next 7 walk-in days in India time: today only while today's walk-in has not started (the server refuses a started day). */
function nextWalkInDays(start: string, now: Date): Array<{ key: string; label: string }> {
  const ist = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const first = clock < start ? 0 : 1;
  const days: Array<{ key: string; label: string }> = [];
  for (let i = first; i < first + 7; i++) {
    const d = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);
    days.push({ key: ist(d), label: new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' }).format(d) });
  }
  return days;
}
