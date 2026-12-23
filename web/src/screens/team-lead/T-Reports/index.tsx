import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatusPill } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { formatDateIST, formatTimeIST } from '../../../lib/format/date';
import LeadsToday from '../../shared/LeadsToday/LeadsToday';
import { firstName } from '../_kit/api';
import { TabbedPage, type PageTab } from '../_kit/TabbedPage';
import PastDays from './PastDays';

/**
 * Day report (Team Lead redesign, owner 21 Dec 2026). Today: each agent's numbers in scorecard words, what is still
 * open at close, tomorrow, and the end-of-day note to the Manager: three short boxes (went well / stuck / need from
 * you), sent before 6:30 PM; once sent it is fixed. "Past days" is the old Reports table and "Leads today" the
 * outcome report, both unchanged inside. Counts and points only.
 */
interface AgentDay {
  staff: { id: string; name: string };
  jobSeekersOnboarded: number;
  jobSeekerPayments: number;
  businessOnboarded: number;
  businessPayments: number;
  interviewsHeld: number;
  chatsIn5Percent: number | null;
  missedCallsIn30Percent: number | null;
  /** Reached x of y people (a person is one, however many times they rang). */
  missedPeopleReached?: number;
  missedPeopleTotal?: number;
  recordsCompletePercent: number | null;
  stillOpen: { chatsWaiting: number; missedCalls: number; noOutcome: number };
}
interface Note {
  wentWell: string;
  stuck: string;
  needFromManager: string;
  sent: boolean;
  sentAt: string | null;
  sentLate: boolean;
  savedAt: string;
}
export interface DayReport {
  date: string;
  teamName: string | null;
  manager: { id: string; name: string } | null;
  agents: AgentDay[];
  fieldAgents: Array<{ staff: { id: string; name: string }; visits?: number; businessesOnboarded?: number; interviews?: number; visitsFlagged?: number }>;
  stillOpen: { chatsWaiting: number; chatsWithNobody: number; missedCalls: number; missedCallsWithNobody: number; noOutcome: number };
  week: { agents: number; points: number; pointsTarget: number | null; green: number; amber: number; red: number };
  tomorrow: { date: string; interviewsBooked: number; onLeave: Array<{ id: string; name: string; halfDay: boolean }> };
  note: Note | null;
  noteRules: { maxLength: number; dueBy: string; pastDue: boolean };
}

const KEY = ['team-lead', 'day-report'] as const;
const pct = (n: number | null) => (n === null ? '—' : `${n}%`);

function NoteBox({ report }: { report: DayReport }) {
  const toast = useToast();
  const qc = useQueryClient();
  const sent = report.note?.sent ?? false;
  const [text, setText] = useState({ wentWell: report.note?.wentWell ?? '', stuck: report.note?.stuck ?? '', needFromManager: report.note?.needFromManager ?? '' });
  // A note saved elsewhere (or just sent) replaces what is typed here only when the saved copy changes.
  useEffect(() => {
    if (report.note) setText({ wentWell: report.note.wentWell, stuck: report.note.stuck, needFromManager: report.note.needFromManager });
  }, [report.note?.savedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useMutation({
    mutationFn: (send: boolean) => api.post<{ note: Note }>('/team-lead/day-report', { ...text, send }),
    onSuccess: (res, send) => {
      toast.success(send ? `Sent to ${report.manager ? firstName(report.manager.name) : 'your Manager'}` : 'Saved. Not sent yet.');
      qc.setQueryData<DayReport>(KEY, (old) => (old ? { ...old, note: res.note } : old));
    },
    onError: (e) => toast.error(isApiError(e) ? e.message : 'Could not save the note. Try again.'),
  });
  const mgr = report.manager ? firstName(report.manager.name) : 'your Manager';
  const max = report.noteRules.maxLength;
  const empty = !text.wentWell.trim() && !text.stuck.trim() && !text.needFromManager.trim();
  const box = (field: keyof typeof text, label: string, placeholder: string) => (
    <label className="field">
      {label}
      <textarea value={text[field]} maxLength={max} readOnly={sent} placeholder={sent ? '' : placeholder} onChange={(e) => setText({ ...text, [field]: e.target.value })} rows={3} />
    </label>
  );
  return (
    <Card
      title={`Note to ${mgr}`}
      aside={
        sent ? (
          <StatusPill tone={report.note?.sentLate ? 'warn' : 'good'}>
            Sent {report.note?.sentAt ? formatTimeIST(report.note.sentAt) : ''}
            {report.note?.sentLate ? ' · after 6:30 PM' : ''}
          </StatusPill>
        ) : report.noteRules.pastDue ? (
          <StatusPill tone="danger">Past 6:30 PM · send it now</StatusPill>
        ) : (
          <StatusPill tone="info">Send before 6:30 PM</StatusPill>
        )
      }
    >
      <div className="tl-notebox">
        {box('wentWell', 'What went well', 'One or two lines')}
        {box('stuck', 'What is stuck', 'One or two lines')}
        {box('needFromManager', `What you need from ${mgr}`, 'One or two lines')}
        {sent ? (
          <p className="tl-note">Today's note is sent. It cannot be changed. Tomorrow starts a new one.</p>
        ) : (
          <>
            <div className="tl-actions">
              <Button variant="primary" disabled={empty || !report.manager} loading={save.isPending && save.variables === true} onClick={() => save.mutate(true)}>
                Send to {mgr}
              </Button>
              <Button disabled={save.isPending} loading={save.isPending && save.variables === false} onClick={() => save.mutate(false)}>
                Save for later
              </Button>
            </div>
            <p className="tl-note">
              {report.manager ? `${report.manager.name} gets a bell and reads it on your team page.` : 'You have no Manager above you yet, so the note can be saved but not sent.'} Keep it short. Do not write phone numbers or money amounts here. Once sent it cannot be changed.
            </p>
          </>
        )}
      </div>
    </Card>
  );
}

function Today() {
  const q = useQuery({ queryKey: KEY, queryFn: () => api.get<DayReport>('/team-lead/day-report'), refetchInterval: 60_000 });
  const r = q.data;
  if (q.error && !r) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!r) return <SkeletonCard height={240} />;
  const open = r.stillOpen;
  return (
    <>
      <Card title={`Today · ${formatDateIST(`${r.date}T06:00:00Z`)}`}>
        {r.agents.length === 0 ? (
          <p className="tl-sub">No call agents in your team yet.</p>
        ) : (
          <div className="tl-floor">
            {r.agents.map((a) => (
              <article key={a.staff.id} className="tl-fcard" aria-label={`${a.staff.name} today`}>
                <div className="tl-fcard__name">{a.staff.name}</div>
                <div className="tl-fcard__nums">
                  <div className="tl-fcard__num"><b>{a.jobSeekersOnboarded}</b><span>Job seekers onboarded</span></div>
                  <div className="tl-fcard__num"><b>{a.jobSeekerPayments}</b><span>Job seeker payments</span></div>
                  <div className="tl-fcard__num"><b>{a.interviewsHeld}</b><span>Interviews held</span></div>
                  <div className="tl-fcard__num"><b>{a.businessOnboarded}</b><span>Businesses onboarded</span></div>
                  <div className="tl-fcard__num"><b>{a.businessPayments}</b><span>Business payments</span></div>
                  <div className="tl-fcard__num"><b>{pct(a.recordsCompletePercent)}</b><span>Records complete</span></div>
                </div>
                <div className="tl-fcard__line">
                  <span>Chats in 5 min: {pct(a.chatsIn5Percent)}</span>
                  <span>Missed calls in 30 min: {pct(a.missedCallsIn30Percent)}</span>
                  {(a.missedPeopleTotal ?? 0) > 0 && <span>Reached {a.missedPeopleReached ?? 0} of {a.missedPeopleTotal} people</span>}
                </div>
                <div className="tl-fcard__line">
                  <span className={a.stillOpen.chatsWaiting ? 'is-red' : undefined}>{a.stillOpen.chatsWaiting} chats waiting</span>
                  <span className={a.stillOpen.missedCalls ? 'is-red' : undefined}>{a.stillOpen.missedCalls} missed calls</span>
                  <span className={a.stillOpen.noOutcome ? 'is-red' : undefined}>{a.stillOpen.noOutcome} with no outcome</span>
                </div>
              </article>
            ))}
          </div>
        )}
        {r.fieldAgents.length > 0 && (
          <p className="tl-note">
            Field: {r.fieldAgents.map((f) => `${firstName(f.staff.name)} ${f.visits ?? 0} visits, ${f.businessesOnboarded ?? 0} onboarded`).join(' · ')}
          </p>
        )}
      </Card>
      <div className="two-col">
        <Card title="Still open at close">
          <div className="tl-chain">
            <span>{open.chatsWaiting} {open.chatsWaiting === 1 ? 'chat' : 'chats'} waiting{open.chatsWithNobody ? ` (${open.chatsWithNobody} with nobody)` : ''}</span>
            <span>{open.missedCalls} missed {open.missedCalls === 1 ? 'call' : 'calls'} not called back{open.missedCallsWithNobody ? ` (${open.missedCallsWithNobody} with nobody)` : ''}</span>
            <span>{open.noOutcome} calls and chats with no outcome</span>
          </div>
          <p className="tl-note">Everyone logs out by 6:30 PM. What waits overnight is shared out in the morning.</p>
        </Card>
        <Card title={`Tomorrow · ${formatDateIST(`${r.tomorrow.date}T06:00:00Z`)}`}>
          <div className="tl-chain">
            <span>{r.tomorrow.interviewsBooked} {r.tomorrow.interviewsBooked === 1 ? 'interview' : 'interviews'} booked</span>
            <span>{r.tomorrow.onLeave.length ? `On leave: ${r.tomorrow.onLeave.map((p) => `${p.name}${p.halfDay ? ' (half day)' : ''}`).join(', ')}` : 'Nobody is on leave'}</span>
            <span>
              Week so far: {r.week.points}
              {r.week.pointsTarget !== null ? ` of ${r.week.pointsTarget}` : ''} points
            </span>
          </div>
        </Card>
      </div>
      <NoteBox report={r} />
    </>
  );
}

type Key = 'today' | 'past' | 'leads';

export default function TeamLeadDayReport() {
  const tabs: PageTab<Key>[] = [
    { key: 'today', label: 'Today', render: () => <Today /> },
    { key: 'past', label: 'Past days', render: () => <PastDays /> },
    { key: 'leads', label: 'Leads today', render: () => <LeadsToday /> },
  ];
  return (
    <div className="lb-page">
      <TopBar title="Day report" subtitle="Today in numbers, what is still open, and your note to the Manager." showSearch={false} />
      <TabbedPage tabs={tabs} fallback="today" label="Day report" />
    </div>
  );
}
