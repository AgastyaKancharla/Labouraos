import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { DataTable, type Column } from '../../../components/DataTable';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { StatusPill } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { CALL_COUNTS } from '../../../i18n/tileWords';
import { api } from '../../../lib/api/client';
import { formatTimeIST } from '../../../lib/format/date';
import { Tabs } from '../../../components/Tabs';
import { periodFor, periodToUtcRange, type Period } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { hm, initials, liveLabel, ms } from '../_kit/format';
import { humanize } from '../_kit/kit';
import { rightNow } from '../C-Att-Live';
import { ByAuditType } from '../../team-lead/T-Quality/ByAuditType';
import { CallPanel } from '../../team-lead/T-Quality';
import { MissedCallsBoard } from '../../../callcenter/MissedCallsBoard';

/** Call center — design C-CallCenter.dc.html. Calls are counted by the calling system, never typed. */
interface AgentRow {
  /** `ended` is true for an agent whose login was switched off but who did work in the period. */
  staff: { id: string; code: string; name: string; team: string | null; ended?: boolean };
  now: { status: string; since: string | null; overBreak: boolean; idleSeconds: number } | null;
  /** Calls we made, and how many of them the person picked up. */
  made: number;
  madePickedUp: number;
  connectPercent: number;
  /** Calls to us that this agent picked up. */
  incomingPickedUp: number;
  talkSeconds: number;
  registered: number;
  interviews: number;
  productionSeconds: number;
  missedReturned?: number;
  qualityAverage?: number | null;
  audits?: number;
}
interface CallCenter {
  summary: {
    made: number;
    madePickedUp: number;
    connectPercent: number;
    incomingPickedUp: number;
    missedPeople: number;
    missedRings: number;
    missedNotReturned?: number;
    missedNotReturnedRings?: number;
    missedNotReturnedToday?: number;
    missedReturned?: number;
    averageTalkSeconds: number | null;
    agentsIdleNow: number;
  };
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
  type ListTab = 'missed' | 'recordings' | 'followups' | 'stuck';
  // 23 Dec 2026: the regrouped CEO menu opens a list by address (?tab=recordings); with no ?tab the page opens as before.
  const [params] = useSearchParams();
  const asked = params.get('tab');
  const askedTab = (['missed', 'recordings', 'followups', 'stuck'] as const).find((k) => k === asked);
  const [tab, setTab] = useState<ListTab>(askedTab ?? 'missed');
  useEffect(() => {
    if (askedTab) setTab(askedTab);
  }, [askedTab]);
  const [scoring, setScoring] = useState<string | null>(null);
  const range = periodToUtcRange(period);
  const cc = useQuery({ queryKey: ['ceo', 'call-center', range], queryFn: () => api.get<CallCenter>('/ceo/call-center', { query: range }), refetchInterval: 15_000 });
  const d = cc.data;
  const s = d?.summary;



  const columns: Column<AgentRow>[] = [
    { key: 'av', header: '', cell: (r) => <span className="avatar av-royal" style={{ width: 28, height: 28, fontSize: 10.5 }}>{initials(r.staff.name)}</span> },
    { key: 'agent', header: 'Agent', cell: (r) => (r.staff.ended ? `${r.staff.name} (login switched off)` : r.staff.name), filter: 'text', filterValue: (r) => r.staff.name, sortValue: (r) => r.staff.name, csv: (r) => r.staff.name },
    { key: 'now', header: 'Now', cell: (r) => (r.now ? <StatusPill tone={r.now.overBreak ? 'danger' : liveLabel(r.now.status).tone}>{rightNow({ ...r.now, staff: { ...r.staff, role: 'call_agent' }, loginAt: null, lateMinutes: 0, productionSeconds: 0, breakSeconds: 0, breakOverSeconds: 0, idle: r.now.status === 'idle' }, now)}</StatusPill> : '—'), filter: 'select', filterValue: (r) => liveLabel(r.now?.status).label, csv: (r) => r.now?.status },
    { key: 'made', header: 'Calls we made', cell: (r) => r.made, sortValue: (r) => r.made, csv: (r) => r.made, align: 'right' },
    { key: 'madePickedUp', header: 'Picked up', cell: (r) => r.madePickedUp, sortValue: (r) => r.madePickedUp, csv: (r) => r.madePickedUp, align: 'right' },
    { key: 'connect', header: 'Picked up %', cell: (r) => `${r.connectPercent}%`, sortValue: (r) => r.connectPercent, csv: (r) => r.connectPercent, align: 'right' },
    { key: 'incoming', header: 'Calls to us picked up', cell: (r) => r.incomingPickedUp, sortValue: (r) => r.incomingPickedUp, csv: (r) => r.incomingPickedUp, align: 'right' },
    { key: 'talk', header: 'Talk time', cell: (r) => hm(r.talkSeconds), sortValue: (r) => r.talkSeconds, csv: (r) => hm(r.talkSeconds), hideOnPhone: true },
    { key: 'reg', header: 'Registered', cell: (r) => r.registered, sortValue: (r) => r.registered, csv: (r) => r.registered, align: 'right' },
    { key: 'int', header: 'Meetings fixed', cell: (r) => r.interviews, sortValue: (r) => r.interviews, csv: (r) => r.interviews, align: 'right', hideOnPhone: true },
    { key: 'prod', header: 'Hours worked', cell: (r) => hm(r.productionSeconds), sortValue: (r) => r.productionSeconds, csv: (r) => hm(r.productionSeconds), hideOnPhone: true },
    // 19 Dec 2026 (owner): missed calls they returned and their call quality in the period.
    { key: 'missedBack', header: 'Missed callers called back', cell: (r) => r.missedReturned ?? 0, sortValue: (r) => r.missedReturned ?? 0, csv: (r) => r.missedReturned ?? 0, align: 'right', hideOnPhone: true },
    { key: 'quality', header: 'Quality', cell: (r) => (r.qualityAverage === null || r.qualityAverage === undefined ? '—' : `${r.qualityAverage} (${r.audits ?? 0})`), sortValue: (r) => r.qualityAverage ?? -1, csv: (r) => r.qualityAverage ?? '', align: 'right' },
  ];
  const tabItems = [
    { key: 'missed' as const, label: 'Missed calls', count: s?.missedNotReturned },
    { key: 'recordings' as const, label: 'Recordings to score', count: d?.recordings.filter((r) => !r.audits?.length).length },
    { key: 'followups' as const, label: 'Follow-up calls', count: d?.followUps.reduce((t, f) => t + f.overdue, 0) || undefined },
    { key: 'stuck' as const, label: 'Registered, not paid', count: d?.stuck.length },
  ];

  return (
    <div className="lb-page">
      <TopBar back={{ to: to('Main'), label: 'Command Center' }} title="Call center" subtitle="How calls are going, who is on calls, missed calls and recordings to score." period={period} onPeriodChange={setPeriod} />
      {/* 27 Dec 2026 (owner): calls we made and calls to us are never added together; the connect rate is for the calls we made only. */}
      <StatGrid>
        <StatTile label="Calls we made" value={s?.made ?? '—'} tone="navy" loading={cc.isPending} counts={CALL_COUNTS.made} />
        <StatTile label="Calls we made: picked up" value={s?.madePickedUp ?? '—'} tone="good" loading={cc.isPending} detail={s ? `${s.connectPercent}% of the calls we made` : undefined} counts={CALL_COUNTS.madePickedUp} />
        <StatTile label="Calls to us: picked up" value={s?.incomingPickedUp ?? '—'} tone="cyan" loading={cc.isPending} counts={CALL_COUNTS.toUsPickedUp} />
        <StatTile label="Calls to us: missed, people" value={s?.missedPeople ?? '—'} tone="orange" loading={cc.isPending} detail={s ? `${s.missedRings} rings in these days` : undefined} counts={CALL_COUNTS.toUsMissed} />
        <StatTile label="Missed calls waiting, all days" value={s?.missedNotReturned ?? '—'} tone="gold" loading={cc.isPending} detail={s?.missedNotReturnedRings !== undefined ? `${s.missedNotReturnedRings} rings` : undefined} counts={CALL_COUNTS.missedWaiting} />
        <StatTile label="Missed calls waiting, rang today" value={s?.missedNotReturnedToday ?? '—'} tone="gold" loading={cc.isPending} counts={CALL_COUNTS.missedToday} />
        <StatTile label="Average talk time" value={s ? ms(s.averageTalkSeconds) : '—'} tone="good" loading={cc.isPending} counts={CALL_COUNTS.talk} />
        <StatTile label="Agents idle now" value={s?.agentsIdleNow ?? '—'} tone="red" loading={cc.isPending} to={to('C-Att-Live')} counts={CALL_COUNTS.idle} />
      </StatGrid>
      <div className="panel" style={{ padding: '6px 18px 14px' }}>
        <DataTable columns={columns} rows={d?.rows} rowKey={(r) => r.staff.id} caption="Call agents" loading={cc.isPending} error={cc.error} onRetry={() => void cc.refetch()} download={`call-center-${period.from}-${period.to}`} emptyTitle="No call agents yet." />
        <div className="ceo-note">Live · calls are counted by the calling system, never typed · quality is the average score of the calls checked in this period (a critical fail counts as 0) · hours worked is the time in a working state</div>
      </div>
      <ByAuditType url="/ceo/quality/by-type" from={period.from} to={period.to} />
      <div className="panel" style={{ padding: '6px 18px 14px' }}>
        <Tabs items={tabItems} value={tab} onChange={setTab} label="Call center lists">
          {tab === 'missed' && <MissedCallsBoard now={now} />}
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

/** Recordings to score: listen and score right here (owner, 19 Dec 2026). The same form and rules as every audit. */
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
