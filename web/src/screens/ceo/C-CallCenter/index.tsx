import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { DataTable, type Column } from '../../../components/DataTable';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { StatusPill } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { formatDateTimeIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { formatMobile } from '../../../lib/format/phone';
import { Tabs } from '../../../components/Tabs';
import { periodFor, periodToUtcRange, type Period } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { ActionButton } from '../_kit/actions';
import { hm, initials, liveLabel, ms } from '../_kit/format';
import { humanize } from '../_kit/kit';
import { rightNow } from '../C-Att-Live';
import { ByAuditType } from '../../team-lead/T-Quality/ByAuditType';
import { CallPanel } from '../../team-lead/T-Quality';

/** Call center — design C-CallCenter.dc.html. Calls are counted by the calling system, never typed. */
interface AgentRow {
  staff: { id: string; code: string; name: string; team: string | null };
  now: { status: string; since: string | null; overBreak: boolean; idleSeconds: number } | null;
  calls: number;
  answered: number;
  connectPercent: number;
  talkSeconds: number;
  registered: number;
  interviews: number;
  productionSeconds: number;
  missedReturned?: number;
  qualityAverage?: number | null;
  audits?: number;
}
interface CallCenter {
  summary: { calls: number; connectPercent: number; missedToReturn: number; missedNotReturned?: number; missedReturned?: number; linesInUse: number; lineCapacity: number; averageTalkSeconds: number | null; agentsIdleNow: number };
  rows: AgentRow[];
  missed: { id: string; at: string; phone: string; callerName: string | null; jobSeeker: { id: string; code: string; name: string } | null; status: string; assignedTo: { id: string; name: string } | null; assignedAt?: string | null; firstAttemptAt?: string | null; completedAt?: string | null }[];
  recordings: { id: string; code: string; at: string; purpose: string | null; direction: string | null; durationSec: number | null; agent: { id: string; name: string } | null; audits?: { score: number; criticalFail: boolean; byMe: boolean }[] }[];
  followUps: { key: string; label: string; due: number; done: number; overdue: number }[];
  stuck: { id: string; code: string; name: string; step: string; reason: string | null; since: string; days: number }[];
  agents: { id: string; name: string }[];
}

const STEP: Record<string, string> = { phone: 'Mobile check', consent: 'Consent', selfie: 'Selfie', idCheck: 'ID check', payment: 'Payment' };

export default function CallCenterScreen() {
  const to = useScreenPath();
  const now = useNow();
  const [period, setPeriod] = useState<Period>(() => periodFor('today', now));
  const [tab, setTab] = useState<'missed' | 'recordings' | 'followups' | 'stuck'>('missed');
  const [scoring, setScoring] = useState<string | null>(null);
  const range = periodToUtcRange(period);
  const cc = useQuery({ queryKey: ['ceo', 'call-center', range], queryFn: () => api.get<CallCenter>('/ceo/call-center', { query: range }), refetchInterval: 15_000 });
  const d = cc.data;
  const s = d?.summary;
  const today = period.preset === 'today';



  const columns: Column<AgentRow>[] = [
    { key: 'av', header: '', cell: (r) => <span className="avatar av-royal" style={{ width: 28, height: 28, fontSize: 10.5 }}>{initials(r.staff.name)}</span> },
    { key: 'agent', header: 'Agent', cell: (r) => r.staff.name, filter: 'text', filterValue: (r) => r.staff.name, sortValue: (r) => r.staff.name, csv: (r) => r.staff.name },
    { key: 'now', header: 'Now', cell: (r) => (r.now ? <StatusPill tone={r.now.overBreak ? 'danger' : liveLabel(r.now.status).tone}>{rightNow({ ...r.now, staff: { ...r.staff, role: 'call_agent' }, loginAt: null, lateMinutes: 0, productionSeconds: 0, breakSeconds: 0, breakOverSeconds: 0, idle: r.now.status === 'idle' }, now)}</StatusPill> : '—'), filter: 'select', filterValue: (r) => liveLabel(r.now?.status).label, csv: (r) => r.now?.status },
    { key: 'calls', header: 'Calls', cell: (r) => r.calls, sortValue: (r) => r.calls, csv: (r) => r.calls, align: 'right' },
    { key: 'answered', header: 'Answered', cell: (r) => r.answered, sortValue: (r) => r.answered, csv: (r) => r.answered, align: 'right' },
    { key: 'connect', header: 'Connect', cell: (r) => `${r.connectPercent}%`, sortValue: (r) => r.connectPercent, csv: (r) => r.connectPercent, align: 'right' },
    { key: 'talk', header: 'Talk time', cell: (r) => hm(r.talkSeconds), sortValue: (r) => r.talkSeconds, csv: (r) => hm(r.talkSeconds), hideOnPhone: true },
    { key: 'reg', header: 'Registered', cell: (r) => r.registered, sortValue: (r) => r.registered, csv: (r) => r.registered, align: 'right' },
    { key: 'int', header: 'Interviews', cell: (r) => r.interviews, sortValue: (r) => r.interviews, csv: (r) => r.interviews, align: 'right', hideOnPhone: true },
    { key: 'prod', header: 'Production', cell: (r) => hm(r.productionSeconds), sortValue: (r) => r.productionSeconds, csv: (r) => hm(r.productionSeconds), hideOnPhone: true },
    // 19 Dec 2026 (owner): missed calls they returned and their call quality in the period.
    { key: 'missedBack', header: 'Missed calls returned', cell: (r) => r.missedReturned ?? 0, sortValue: (r) => r.missedReturned ?? 0, csv: (r) => r.missedReturned ?? 0, align: 'right', hideOnPhone: true },
    { key: 'quality', header: 'Quality', cell: (r) => (r.qualityAverage === null || r.qualityAverage === undefined ? '—' : `${r.qualityAverage} (${r.audits ?? 0})`), sortValue: (r) => r.qualityAverage ?? -1, csv: (r) => r.qualityAverage ?? '', align: 'right' },
  ];
  const tabItems = [
    { key: 'missed' as const, label: 'Missed calls', count: s?.missedNotReturned },
    { key: 'recordings' as const, label: 'Recordings to review', count: d?.recordings.filter((r) => !r.audits?.length).length },
    { key: 'followups' as const, label: 'Follow-up calls', count: d?.followUps.reduce((t, f) => t + f.overdue, 0) || undefined },
    { key: 'stuck' as const, label: 'Stuck registrations', count: d?.stuck.length },
  ];
  const agentOptions = (d?.agents ?? []).map((a) => ({ value: a.id, label: a.name }));

  return (
    <div className="lb-page">
      <TopBar back={{ to: to('Main'), label: 'Command Center' }} title="Call center" subtitle="How calls are going, who is on calls, missed calls and recordings to score." period={period} onPeriodChange={setPeriod} />
      <StatGrid>
        <StatTile label={today ? 'Calls today' : 'Calls'} value={s?.calls ?? '—'} tone="navy" loading={cc.isPending} />
        <StatTile label="Connect rate" value={s ? `${s.connectPercent}%` : '—'} tone="cyan" loading={cc.isPending} />
        <StatTile label="Missed calls not called back" value={s?.missedNotReturned ?? '—'} tone="gold" loading={cc.isPending} />
        <StatTile label="Lines in use" value={s ? `${s.linesInUse} / ${s.lineCapacity}` : '—'} tone="navy" loading={cc.isPending} />
        <StatTile label="Average talk time" value={s ? ms(s.averageTalkSeconds) : '—'} tone="good" loading={cc.isPending} />
        <StatTile label="Agent idle now" value={s?.agentsIdleNow ?? '—'} tone="red" loading={cc.isPending} to={to('C-Att-Live')} />
      </StatGrid>
      <div className="panel" style={{ padding: '6px 18px 14px' }}>
        <DataTable columns={columns} rows={d?.rows} rowKey={(r) => r.staff.id} caption="Call agents" loading={cc.isPending} error={cc.error} onRetry={() => void cc.refetch()} download={`call-center-${period.from}-${period.to}`} emptyTitle="No call agents yet." />
        <div className="ceo-note">Live · calls are counted by the calling system, never typed · quality is the average of every audit of their calls in this period (a critical fail counts as 0)</div>
      </div>
      <ByAuditType url="/ceo/quality/by-type" from={period.from} to={period.to} />
      <div className="panel" style={{ padding: '6px 18px 14px' }}>
        <Tabs items={tabItems} value={tab} onChange={setTab} label="Call center lists">
          {tab === 'missed' && <MissedCalls d={d} now={now} agentOptions={agentOptions} />}
          {tab === 'recordings' && <Recordings d={d} onScore={setScoring} />}
          {tab === 'followups' && <FollowUps d={d} />}
          {tab === 'stuck' && <Stuck d={d} />}
        </Tabs>
      </div>
      {scoring && <CallPanel key={scoring} base="/ceo" flagGoesTo="you" callId={scoring} onClose={() => setScoring(null)} />}
    </div>
  );
}

type Data = CallCenter | undefined;

/** Owner, 19 Dec 2026: "What does missed call to return mean?" Said in plain words on the tab itself. */
function MissedCalls({ d, now, agentOptions }: { d: Data; now: Date; agentOptions: { value: string; label: string }[] }) {
  const when = (at: string) => (istDateKey(at) === istDateKey(now) ? formatTimeIST(at) : formatDateTimeIST(at));
  return (
    <>
      <p className="ceo-sub" style={{ margin: '10px 0' }}>
        Someone rang the Laboura number and nobody picked up. Every missed call must be called back. <b>Not called back</b> = still waiting; give it to an agent if nobody has it.
      </p>
      {d && !d.missed.length ? (
        <p className="ceo-sub">No missed calls in this period.</p>
      ) : (
        <div className="scrollx">
          <table>
            <thead><tr><th>Rang at</th><th>Number</th><th>Who it is</th><th>Status</th><th /></tr></thead>
            <tbody>
              {d?.missed.map((m) => (
                <tr key={m.id}>
                  <td>{when(m.at)}</td>
                  <td>{formatMobile(m.phone)}</td>
                  <td>{m.jobSeeker ? `${m.jobSeeker.name} · ${m.jobSeeker.code}` : (m.callerName ?? 'New number')}</td>
                  <td>
                    {m.status === 'completed' ? (
                      <StatusPill tone="good">{`Called back${m.assignedTo ? ` by ${m.assignedTo.name}` : ''}${m.completedAt ? ` · ${when(m.completedAt)}` : ''}`}</StatusPill>
                    ) : m.assignedTo ? (
                      <StatusPill tone="warn">{`Not called back · with ${m.assignedTo.name}${m.firstAttemptAt ? ` · tried ${when(m.firstAttemptAt)}` : ''}`}</StatusPill>
                    ) : (
                      <StatusPill tone="danger">Not called back · nobody has it</StatusPill>
                    )}
                  </td>
                  <td>
                    {m.status !== 'completed' && !m.assignedTo && (
                      <ActionButton label="Assign" title="Give this missed call to an agent" choice={{ label: 'Agent', options: agentOptions }} run={({ choice }) => api.post(`/telephony/callbacks/${m.id}/assign`, { staffId: choice })} success="Missed call assigned" disabled={!agentOptions.length} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Recordings to review: listen and score right here (owner, 19 Dec 2026). The same form and rules as every audit. */
function Recordings({ d, onScore }: { d: Data; onScore: (id: string) => void }) {
  return (
    <>
      <p className="ceo-sub" style={{ margin: '10px 0' }}>Recorded calls in this period. Open one to listen and give it a quality score.</p>
      {d && !d.recordings.length ? (
        <p className="ceo-sub">No recordings in this period.</p>
      ) : (
        <div className="scrollx">
          <table>
            <thead><tr><th>Call</th><th>Agent</th><th>Length</th><th>What to check</th><th>Scores</th><th /></tr></thead>
            <tbody>
              {d?.recordings.map((r) => {
                const mine = r.audits?.find((a) => a.byMe);
                return (
                  <tr key={r.id}>
                    <td>{humanize(r.purpose ?? 'general')} · {formatTimeIST(r.at)}</td>
                    <td>{r.agent?.name ?? '—'}</td>
                    <td>{r.durationSec ? ms(r.durationSec) : '—'}</td>
                    <td>{r.purpose === 'verification' ? 'Consent script read fully?' : r.purpose === 'exit_call' ? 'Did the person ask?' : 'Politeness, accuracy'}</td>
                    <td>
                      {r.audits?.length ? r.audits.map((a, i) => <StatusPill key={i} tone={a.criticalFail ? 'danger' : a.score >= 80 ? 'good' : 'warn'}>{`${a.byMe ? 'You' : 'Audit'} ${a.score}`}</StatusPill>) : <span className="ceo-sub">Not scored</span>}
                    </td>
                    <td>
                      <Button onClick={() => onScore(r.id)}>{mine ? 'Open' : '▶ Listen and score'}</Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function FollowUps({ d }: { d: Data }) {
  return (
    <>
      <p className="ceo-sub" style={{ margin: '10px 0' }}>Calls the software asks agents to make: catch people who joined without telling us, and check before a refund.</p>
      <div className="scrollx">
        <table>
          <thead><tr><th>Type</th><th>Due</th><th>Done</th><th>Overdue</th></tr></thead>
          <tbody>
            {d?.followUps.map((f) => (
              <tr key={f.key}>
                <td>{f.label}</td>
                <td>{f.due}</td>
                <td>{f.done}</td>
                <td>{f.overdue ? <StatusPill tone="warn">{String(f.overdue)}</StatusPill> : 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Stuck({ d }: { d: Data }) {
  return (
    <>
      <p className="ceo-sub" style={{ margin: '10px 0' }}>Job seekers who started registering over a day ago and have not paid, and the step they stopped at. Agents send the links.</p>
      {d && !d.stuck.length ? (
        <p className="ceo-sub">Nobody is stuck registering.</p>
      ) : (
        <div className="scrollx">
          <table>
            {/* Rev 211: the CEO keeps the view of where each person is stuck; links are sent by agents only. */}
            <thead><tr><th>Person</th><th>Stuck at</th><th>Since</th></tr></thead>
            <tbody>
              {d?.stuck.map((p) => (
                <tr key={p.id}>
                  <td>{p.name} · {p.code}</td>
                  <td>{STEP[p.step] ?? humanize(p.step)}{p.reason ? ` · ${humanize(p.reason).toLowerCase()}` : ''}</td>
                  <td>{p.days} day{p.days === 1 ? '' : 's'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
