import { QueueChip } from '../../shared/QueueChip';
import { useState } from 'react';
import { StaffAvatar } from '../../../components/StaffAvatar';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ButtonLink } from '../../../components/Button';
import { DataTable, type Column } from '../../../components/DataTable';
import { StatusPill } from '../../../components/Badge';
import { Tabs } from '../../../components/Tabs';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDateIST, formatDateTimeIST, formatTimeIST } from '../../../lib/format/date';
import { useScreenPath } from '../../../portals/PortalContext';
import { ActionButton } from '../../ceo/_kit/actions';
import { SetCallingPhoneButton } from '../../shared/staffAccess';
import { hm, ms, roleLabel } from '../../ceo/_kit/format';
import { STATUS_LABEL, firstName, useTeam, type Brief, type PaceRow } from '../_kit/api';
import { useTab } from '../_kit/TabbedPage';
import { minutesText, useTodayBoard } from '../_kit/todayBoard';
import { Player } from '../T-Quality';
import { CallAgentScorecardCard } from '../../../scorecards/Scorecards';
import { formatLateMinutes } from '../../../lib/format/late';

/**
 * One agent (Team Lead redesign, owner 21 Dec 2026). A header (what he is doing now, the week's points) and tabs:
 * Scorecard (the ONE full card; the second table repeating the 10 metrics is gone), Today (what he holds), Calls
 * (recent calls with a Play button and "Audit this call"), Coaching notes, Attendance. The Team Lead sees whole
 * phone numbers on the calls. A field agent is measure only: no target table and no "ask to change a target".
 */
interface OpenWork {
  chatsWaiting: number;
  chatsOver5: number;
  oldestChatMinutes: number | null;
  missedCalls: number;
  missedOver30: number;
  oldestMissedMinutes: number | null;
  callsWithNoOutcome: number;
  followUpsOverdue: number;
  registrationsNotFinished: number;
}
interface AgentDetail {
  /** Work queue (21 Dec 2026), call agents only. */
  workQueue?: string | null;
  staff: Brief & { photoUrl?: string | null };
  main: { label: string; target: number | null; done: number; projection: number; verdict: string | null };
  lateLogins: { count: number; minutes: number };
  leaveLeft: { casual: number; emergency: number; total: number };
  callQuality: number | null;
  targets: Array<PaceRow & { metric: string; label: string }>;
  pendingTargetChanges: Array<{ ref: string; details: { metricLabel?: string; from?: number | null; to?: number } }>;
  attendance: Array<{ id: string; date: string; dayType: string; loginAt: string | null; lateMinutes: number; productionSeconds: number; changed: boolean; leaveKind: string | null }>;
  scoredCalls: Array<{ callId: string; at: string; with: string | null; durationSec: number | null; score: number; note: string | null }>;
  notes: Array<{ id: string; kind: string; text: string; at: string; author: Brief | null; byYou: boolean }>;
  /** What he holds right now (counts only). Older servers leave it out. */
  openWork?: OpenWork;
}
interface CallRow {
  id: string;
  code: string;
  at: string;
  direction: string | null;
  with: string | null;
  phoneLast4: string | null;
  phone?: string | null;
  durationSec: number | null;
  answered: boolean;
  outcome: string | null;
  hasRecording: boolean;
  noRecordingReason: string | null;
  audits: Array<{ id: string; score: number; criticalFail: boolean; byMe: boolean }>;
  auditedByMe: boolean;
}

const DAY_TYPE: Record<string, string> = { full: 'Full day', half: 'Half day', absent: 'Absent', leave: 'Leave', off: 'Day off', open: 'Today' };
const NOTE_KIND: Record<string, string> = { note: '', one_to_one: '1:1 · ', verbal_warning: 'Verbal reminder · ', written_warning: 'Written warning · ', quality_coaching: 'Coaching on an audit · ' };
type TabKey = 'scorecard' | 'today' | 'calls' | 'notes' | 'attendance';

/** Recent calls: Play on every recording, and "Audit this call" opens the Coaching page on that call. */
function RecentCalls({ staffId, name }: { staffId: string; name: string }) {
  const to = useScreenPath();
  const list = useQuery({
    queryKey: ['/team-lead', 'quality', 'agent', staffId, 'recent'],
    queryFn: () => api.get<{ total: number; rows: CallRow[] }>(`/team-lead/quality/agents/${staffId}/calls`),
  });
  const columns: Column<CallRow>[] = [
    { key: 'when', header: 'When', cell: (c) => formatDateTimeIST(c.at), sortValue: (c) => c.at },
    { key: 'with', header: 'Call with', cell: (c) => [c.with, c.phone ?? (c.phoneLast4 ? `…${c.phoneLast4}` : null)].filter(Boolean).join(' · ') || '—' },
    { key: 'len', header: 'Length', cell: (c) => (c.answered ? ms(c.durationSec) : 'Not answered') },
    {
      key: 'play',
      header: 'Recording',
      cell: (c) => (c.hasRecording ? <Player callId={c.id} label="▶ Play" compact /> : <span className="tl-sub">{c.noRecordingReason ?? 'No recording'}</span>),
    },
    {
      key: 'audit',
      header: 'Audit',
      cell: (c) => (
        <span className="tl-inline">
          {c.audits.map((a) => (
            <StatusPill key={a.id} tone={a.criticalFail ? 'danger' : 'good'}>
              {a.criticalFail ? 'Critical fail' : `${a.score} / 100`}
            </StatusPill>
          ))}
          {c.hasRecording && !c.auditedByMe && (
            <ButtonLink size="compact" to={`${to('T-Quality')}?agent=${staffId}&call=${c.id}`}>
              Audit this call
            </ButtonLink>
          )}
        </span>
      ),
    },
  ];
  return (
    <Card title="Recent calls" aside={<Link to={`${to('T-Quality')}?agent=${staffId}`}>All calls and filters</Link>} flush>
      <DataTable columns={columns} rows={list.data?.rows.slice(0, 20)} rowKey={(c) => c.id} caption={`Recent calls of ${name}`} loading={list.isPending} error={list.error} onRetry={() => void list.refetch()} emptyTitle="No calls this week yet." />
      <div className="tl-note" style={{ padding: '0 18px 14px' }}>This week's calls. A recording plays only when you press Play, and every play is logged.</div>
    </Card>
  );
}

function Holding({ work, name }: { work: OpenWork | undefined; name: string }) {
  if (!work) return <Card title="Holding now"><p className="tl-sub">Not available yet.</p></Card>;
  const line = (count: number, one: string, many: string, late?: { count: number; oldest: number | null }) => (
    <div className="tl-attn" style={{ gridTemplateColumns: '1fr auto' }}>
      <span>
        {count} {count === 1 ? one : many}
        {late && late.oldest !== null ? ` · oldest ${minutesText(late.oldest)}` : ''}
      </span>
      {late && late.count > 0 ? <StatusPill tone="danger">{late.count} late</StatusPill> : count === 0 ? <StatusPill tone="good">Clear</StatusPill> : <span />}
    </div>
  );
  return (
    <Card title={`What ${firstName(name)} holds now`}>
      {line(work.chatsWaiting, 'chat waiting for an answer', 'chats waiting for an answer', { count: work.chatsOver5, oldest: work.oldestChatMinutes })}
      {line(work.missedCalls, 'missed call to call back', 'missed calls to call back', { count: work.missedOver30, oldest: work.oldestMissedMinutes })}
      {line(work.callsWithNoOutcome, 'answered call with no outcome', 'answered calls with no outcome')}
      {line(work.followUpsOverdue, 'follow-up overdue', 'follow-ups overdue')}
      {line(work.registrationsNotFinished, 'registration not finished (over 24 hours)', 'registrations not finished (over 24 hours)')}
      <p className="tl-note">Whatever an agent takes stays with that agent. Work moves to a teammate only for approved leave, and comes back after it.</p>
    </Card>
  );
}

export default function TeamLeadAgent() {
  const { id = '' } = useParams();
  const to = useScreenPath();
  const toast = useToast();
  const qc = useQueryClient();
  const team = useTeam();
  const board = useTodayBoard();
  const [note, setNote] = useState('');
  const agent = useQuery({ queryKey: ['team-lead', 'agent', id], queryFn: () => api.get<AgentDetail>(`/team-lead/agents/${id}`) });
  const save = useMutation({
    mutationFn: () => api.post(`/team-lead/agents/${id}/notes`, { text: note }),
    onSuccess: () => {
      toast.success('Note saved');
      setNote('');
      void qc.invalidateQueries({ queryKey: ['team-lead', 'agent', id] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save the note'),
  });
  const a = agent.data;
  const isCall = a?.staff.role === 'call_agent';
  const tabList: { key: TabKey; label: string; count?: number }[] = [
    { key: 'scorecard', label: 'Scorecard' },
    { key: 'today', label: 'Today' },
    { key: 'calls', label: 'Calls' },
    { key: 'notes', label: 'Coaching notes', count: a?.notes.length || undefined },
    { key: 'attendance', label: 'Attendance' },
  ];
  const [tab, setTab] = useTab(tabList, 'scorecard');
  const mgrName = team.data?.manager?.name;
  const mgr = mgrName ? firstName(mgrName) : 'the Manager';
  const back = { to: `${to('T-Team')}?tab=people`, label: 'Team' };
  if (agent.error) return <div className="lb-page"><TopBar showSearch={false} back={back} title="Agent" /><ErrorState error={agent.error} onRetry={() => void agent.refetch()} /></div>;
  if (!a) return <div className="lb-page"><TopBar showSearch={false} back={back} title="Agent" /><SkeletonCard /><SkeletonCard /></div>;
  const he = firstName(a.staff.name);
  const live = board.data?.floor.find((c) => c.staff.id === a.staff.id);
  return (
    <div className="lb-page">
      <TopBar showSearch={false} back={back} title={`${a.staff.name} · ${roleLabel(a.staff.role).toLowerCase()}`} titleBadge={<StaffAvatar name={a.staff.name} photoUrl={a.staff.photoUrl} size="md" />} subtitle={live ? `Now: ${STATUS_LABEL[live.status] ?? live.status}${live.lateMinutes > 0 ? ` · late by ${formatLateMinutes(live.lateMinutes)} today` : ''}` : 'Scorecard, what the agent holds, calls, coaching and attendance.'} actions={<SetCallingPhoneButton id={a.staff.id} name={a.staff.name} />} />
      {a.workQueue && <div className="ceo-note"><QueueChip queue={a.workQueue} /> Only the CEO or your Manager can change it.</div>}
      <StatGrid>
        <StatTile label={a.main.label} value={a.main.target === null ? a.main.done : `${a.main.done} of ${a.main.target}`} tone="royal" />
        {isCall ? (
          <StatTile label="Scorecard" value={a.main.verdict ?? 'Measure only'} tone={a.main.verdict?.startsWith('On target') || a.main.verdict?.startsWith('Ahead') ? 'good' : 'red'} />
        ) : (
          <StatTile label="Targets" value="Measure only" tone="cyan" />
        )}
        <StatTile label="Late logins" value={a.lateLogins.count ? `${a.lateLogins.count} · ${formatLateMinutes(a.lateLogins.minutes)}` : '0'} tone="orange" />
        <StatTile label="Leave left" value={`${a.leaveLeft.total} days`} tone="cyan" />
        <StatTile label="Quality score" value={a.callQuality === null ? '—' : `${a.callQuality} / 100`} tone="gold" />
      </StatGrid>
      <Tabs items={tabList} value={tab} onChange={setTab} label={`${a.staff.name}`}>
        <div className="tl-embedded">
          {tab === 'scorecard' &&
            (isCall ? (
              /* Owner, 21 Dec 2026: a call agent's targets are his scorecard, set by the CEO (no monthly target to ask about). */
              <CallAgentScorecardCard staffId={a.staff.id} targetsHref={to('C-ScorecardTargets')} />
            ) : (
              <Card title="Field agent · measure only">
                <p className="tl-sub" style={{ fontSize: 13 }}>
                  There is no target for field agents yet. {he}'s numbers are counted every month: {a.main.label.toLowerCase()} {a.main.done}
                  {a.targets[1] ? `, ${a.targets[1].label.toLowerCase()} ${a.targets[1].done}` : ''}.
                </p>
                <Link className="tl-link" to={`${to('T-Team')}?tab=field`}>
                  See all field agents
                </Link>
              </Card>
            ))}
          {tab === 'today' && <Holding work={a.openWork} name={a.staff.name} />}
          {tab === 'calls' && (
            <>
              <RecentCalls staffId={a.staff.id} name={a.staff.name} />
              <Card title="Audits of this agent's calls" aside={<Link to={`${to('T-Quality')}?agent=${a.staff.id}`}>Listen to another</Link>}>
                {a.scoredCalls.length === 0 ? (
                  <p className="tl-sub">None of {he}'s calls has been audited yet.</p>
                ) : (
                  <div className="scrollx">
                    <table>
                      <caption className="sr-only">Audited calls</caption>
                      <thead>
                        <tr>
                          <th>When</th>
                          <th>Call with</th>
                          <th>Length</th>
                          <th>Score</th>
                          <th>Note</th>
                        </tr>
                      </thead>
                      <tbody>
                        {a.scoredCalls.map((c) => (
                          <tr key={`${c.callId}-${c.at}-${c.score}`}>
                            <td>{formatDateTimeIST(c.at)}</td>
                            <td>{c.with ?? '—'}</td>
                            <td>{ms(c.durationSec)}</td>
                            <td>{c.score} / 100</td>
                            <td className="tl-sub">{c.note ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </>
          )}
          {tab === 'attendance' && (
            <Card title="Attendance · this month" aside={<span style={{ display: 'flex', gap: 12 }}><Link to={to('Staff-Timeline', { staffId: a.staff.id })}>Day timeline</Link><Link to={`${to('T-Team')}?tab=attendance`}>Full report</Link></span>}>
              <div className="scrollx">
                <table>
                  <caption className="sr-only">Attendance this month</caption>
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Login</th>
                      <th>Work time</th>
                      <th>Counts as</th>
                    </tr>
                  </thead>
                  <tbody>
                    {/* 30 Nov: a day off he worked shows too (its hours are make-up); idle days off stay hidden. */}
                    {a.attendance.filter((d) => d.dayType !== 'off' || d.loginAt).map((d) => (
                      <tr key={d.id ?? d.date}>
                        <td>{formatDateIST(`${d.date}T06:00:00Z`)}</td>
                        <td>
                          {d.loginAt ? formatTimeIST(d.loginAt) : '—'}
                          {d.lateMinutes > 0 && <span className="tl-alert"> · {formatLateMinutes(d.lateMinutes)} late</span>}
                        </td>
                        <td>{d.loginAt ? hm(d.productionSeconds) : '—'}</td>
                        <td>
                          {d.dayType === 'off' && d.loginAt ? 'Day off, worked' : (DAY_TYPE[d.dayType] ?? d.dayType)}
                          {d.changed ? ' · changed' : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          {tab === 'notes' && (
            <Card title="Coaching notes">
              {a.notes.length === 0 ? (
                <p className="tl-sub">No notes yet.</p>
              ) : (
                <div className="tl-chain">
                  {a.notes.map((n) => (
                    <div key={n.id} className="tl-attn" style={{ gridTemplateColumns: '90px 1fr auto' }}>
                      <span className="tl-sub">{formatDateIST(n.at)}</span>
                      <span>
                        {NOTE_KIND[n.kind] ?? ''}
                        {n.text}
                      </span>
                      <span className="tl-sub">{n.byYou ? 'You' : (n.author?.name ?? '—')}</span>
                    </div>
                  ))}
                </div>
              )}
              <label className="field" style={{ marginTop: 12 }}>
                Add a note ({he}, {mgr} and the CEO can see it)
                <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you agreed" rows={3} />
              </label>
              <div className="tl-actions" style={{ marginTop: 10 }}>
                <Button variant="primary" onClick={() => save.mutate()} disabled={!note.trim()} loading={save.isPending}>
                  Save note
                </Button>
                <ActionButton
                  label={`Ask ${mgr} for a written warning`}
                  title={`Ask ${mgr} for a written warning`}
                  description={`A Team Lead can't give a written warning — ${mgr} decides.`}
                  reason={{ label: 'What happened', required: true }}
                  confirmLabel="Send to the Manager"
                  run={({ reason }) => api.post('/requests', { kind: 'written_warning', staffId: a.staff.id, reason, text: reason })}
                  success={`Sent to ${mgr}`}
                />
              </div>
            </Card>
          )}
        </div>
      </Tabs>
    </div>
  );
}
