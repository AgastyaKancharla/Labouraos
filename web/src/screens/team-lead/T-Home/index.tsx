import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button, ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { StatusPill } from '../../../components/Badge';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { useAuth } from '../../../auth/AuthProvider';
import { api } from '../../../lib/api/client';
import { istPartOfDay } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useBadgeCount } from '../../../portals/badges';
import { useScreenPath } from '../../../portals/PortalContext';
import { firstName, liveText, statusTone, useLive, useTargets, useTeam, useToday, useWaiting, waitedFor } from '../_kit/api';
import { RequestActions, RequestWants, RequestWho } from '../_kit/requests';
import { heroLine, monthName, TeamTargetsTable } from '../_kit/targets';
import { BusinessNumbers, CloseToRefund } from '../_kit/business';
import { WhatsAppOverview } from '../_kit/WhatsAppOverview';

/** Team Lead home — design T-Home.dc.html: my team today. */
interface N2 {
  total: number;
  rows: Array<{ jobSeekerId: string; code: string; firstName: string; trade: string | null; daysSincePaid: number; daysLeftOnGuarantee: number; registeredBy: { name: string } | null }>;
}
interface ShortageTask {
  id: string;
  trade?: string;
  tradeName?: string;
  area?: string;
  areaName?: string;
  openPositions: number;
}
interface WorkSummary {
  summary: { stuck: number; followUpsOverdue: number; interviewsToday: number; resultsOverdue: number };
  stuck: Array<{ agent: { name: string } | null }>;
}
interface VisitsSummary {
  summary: { toCheck: number; toCheckAllDays?: number };
  rows: Array<{ agent: { name: string } | null; shop: string; durationSeconds: number | null; flags: unknown[]; check: unknown }>;
}

export default function TeamLeadHome() {
  const to = useScreenPath();
  const now = useNow();
  const { session } = useAuth();
  const team = useTeam();
  const targets = useTargets();
  const live = useLive();
  const today = useToday();
  const waiting = useWaiting();
  const n2 = useQuery({ queryKey: ['growth', 'days-to-first-interview'], queryFn: () => api.get<N2>('/growth/days-to-first-interview') });
  const n3 = useQuery({ queryKey: ['growth', 'shortage-tasks'], queryFn: () => api.get<ShortageTask[] | { rows: ShortageTask[] }>('/growth/shortage-tasks') });
  const work = useQuery({ queryKey: ['team-lead', 'work'], queryFn: () => api.get<WorkSummary>('/team-lead/work') });
  const visits = useQuery({ queryKey: ['team-lead', 'visits', 'today'], queryFn: () => api.get<VisitsSummary>('/team-lead/visits') });
  // Same numbers as the menu badges (one shared request); null while loading or if the request fails.
  // Visit proof is read from the page's own visits result below, so /team-lead/visits is not asked for twice.
  const loginCodes = useBadgeCount('login-codes');
  const registrations = useBadgeCount('registrations-to-check');
  const quality = useQuery({ queryKey: ['team-lead', 'quality'], queryFn: () => api.get<{ summary: { auditsLeft: number } }>('/team-lead/quality') });
  const [showAllN2, setShowAllN2] = useState(false);

  const info = team.data;
  const teamName = info?.teamName ?? 'Your team';
  const manager = info?.manager;
  const t = targets.data;
  const behind = t?.agents.filter((a) => a.target !== null).sort((a, b) => (a.projection / (a.target || 1)) - (b.projection / (b.target || 1)))[0];
  const hero = t ? heroLine(t.team, behind ? { name: behind.staff.name, done: behind.done, target: behind.target, label: behind.mainLabel } : null) : null;
  const part = istPartOfDay(now);
  const greeting = `Good ${part}, ${firstName(session?.staff.name)}`;
  const waitingRows = waiting.data ?? [];
  const todayFor = (id: string) => today.data?.agents.find((a) => a.staff.id === id);
  const shortage = Array.isArray(n3.data) ? n3.data : (n3.data?.rows ?? []);

  const overBreak = live.data?.people.filter((p) => p.overBreak) ?? [];
  // Same number as the menu badge (M-2, 5 Dec): every unchecked flagged visit of the last 30 days; hidden if the request failed.
  const visitProof = visits.data ? (visits.data.summary.toCheckAllDays ?? visits.data.summary.toCheck) : null;
  const shortVisits = visits.data?.rows.filter((v) => v.flags.length && !v.check) ?? [];
  const stuckByAgent = Object.entries(
    (work.data?.stuck ?? []).reduce<Record<string, number>>((acc, row) => {
      const name = firstName(row.agent?.name);
      acc[name] = (acc[name] ?? 0) + 1;
      return acc;
    }, {}),
  )
    .map(([name, n]) => `${name} ${n}`)
    .join(', ');
  const attention: Array<{ label: string; color: string; text: string; link: string; linkLabel: string }> = [];
  // The busiest jobs first: people who cannot start work until you act.
  if (loginCodes) attention.push({ label: 'Login', color: 'var(--red-raw)', text: `${loginCodes} ${loginCodes === 1 ? 'person is' : 'people are'} waiting for a login code or password reset`, link: to('T-LoginCodes'), linkLabel: 'Login codes' });
  if (registrations) attention.push({ label: 'Registrations', color: 'var(--orange-raw)', text: `${registrations} ${registrations === 1 ? 'registration' : 'registrations'} to check`, link: to('T-Verify'), linkLabel: 'Check registrations' });
  if (visitProof) attention.push({ label: 'Proof', color: 'var(--orange-raw)', text: `${visitProof} shop ${visitProof === 1 ? 'visit' : 'visits'} to check for proof`, link: to('T-Visits'), linkLabel: 'Visit proof' });
  for (const p of overBreak) attention.push({ label: 'Break', color: 'var(--red-raw)', text: `${p.staff.name} is over the break`, link: to('T-Attendance-Live'), linkLabel: 'Live board' });
  if (work.data?.summary.stuck) attention.push({ label: 'Stuck', color: 'var(--orange-raw)', text: `${work.data.summary.stuck} registration links not finished for over 24 hours (${stuckByAgent})`, link: to('T-Work'), linkLabel: 'Work list' });
  if (work.data?.summary.resultsOverdue) attention.push({ label: 'Owners', color: 'var(--gold-raw)', text: `${work.data.summary.resultsOverdue} interview results overdue from owners`, link: to('T-Work'), linkLabel: 'Work list' });
  // 18 Dec 2026: the days count from the start of his 30 days (paid and ID checked), not from the payment.
  if (n2.data?.total) attention.push({ label: 'Interviews', color: 'var(--orange-raw)', text: `${n2.data.total} job seekers with no interview booked 10+ days into their 30 days`, link: to('T-Work'), linkLabel: 'Work list' });
  for (const s of shortage.slice(0, 3)) attention.push({ label: 'Shortage', color: 'var(--orange-raw)', text: `${s.tradeName ?? s.trade ?? 'Trade'}, ${s.areaName ?? s.area ?? 'area'}: ${s.openPositions} open, no job seeker nearby · send agents to register this trade`, link: to('T-Work'), linkLabel: 'Work list' });
  for (const v of shortVisits.slice(0, 3)) attention.push({ label: 'Visits', color: 'var(--red-raw)', text: `${v.agent?.name ?? 'An agent'}: one visit at ${v.shop}${v.durationSeconds !== null ? ` lasted ${Math.max(1, Math.round(v.durationSeconds / 60))} minutes` : ' needs a check'}`, link: to('T-Visits'), linkLabel: 'Visit proof' });
  if (quality.data?.summary.auditsLeft) attention.push({ label: 'Quality', color: 'var(--royal)', text: `${quality.data.summary.auditsLeft} call audits left this week`, link: to('T-Quality'), linkLabel: 'Choose a call' });

  return (
    <div className="lb-page">
      <TopBar
        eyebrow={`Team Lead · ${teamName}${manager ? ` · reports to ${manager.name} (Manager)` : ''}`}
        title={greeting}
        subtitle={`${teamName} today: who is working, what got done, and whether the month's targets will be reached.`}
        showSearch={false}
        actions={
          <>
            <ButtonLink to={to('T-Reports')}>Daily report</ButtonLink>
            <ButtonLink to={to('T-Requests')} variant="primary">
              Requests ({waitingRows.length})
            </ButtonLink>
          </>
        }
      />

      {targets.error ? (
        <ErrorState error={targets.error} onRetry={() => void targets.refetch()} />
      ) : !t || !hero ? (
        <SkeletonCard height={90} />
      ) : (
        <div className="panel lb-hero-panel tl-hero">
          <div>
            <div className="eyebrow">
              {teamName} · {monthName(t.month)} · day {t.dayOfMonth} of {t.daysInMonth} · {t.daysLeft} days left
            </div>
            <h2>{hero.title}</h2>
            <p>{hero.sub}</p>
          </div>
          <div className="tl-pills">
            <StatusPill tone="good">{hero.reached} will be reached</StatusPill>
            {hero.short > 0 && <StatusPill tone="danger">{hero.short} will fall short</StatusPill>}
          </div>
          <div className="swoosh lb-hero__swoosh" aria-hidden="true" />
        </div>
      )}

      <Card icon="callCenter" tone="cyan" title="Right now" aside={<ButtonLink to={to('T-Attendance-Live')}>Live board</ButtonLink>}>
        {live.error ? (
          <ErrorState error={live.error} onRetry={() => void live.refetch()} compact />
        ) : (
          <div className="scrollx">
            <table>
              <caption className="sr-only">Who is working right now</caption>
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Today so far</th>
                </tr>
              </thead>
              <tbody>
                {(live.data?.people ?? []).map((p) => {
                  const c = todayFor(p.staff.id);
                  const field = p.staff.role === 'field_agent';
                  return (
                    <tr key={p.staff.id}>
                      <td>
                        <Link to={to('T-Agent', { id: p.staff.id })}>{p.staff.name}</Link>
                      </td>
                      <td>{field ? 'Field' : 'Call'}</td>
                      <td>
                        <StatusPill tone={statusTone(p)}>{liveText(p, now)}</StatusPill>
                      </td>
                      <td className="tl-sub">
                        {c ? (field ? `${c.visits} visits · ${c.businesses} businesses · ${c.interviews} interviews` : `${c.calls} calls · ${c.registered} registered · ${c.paid} paid`) : '…'}
                      </td>
                    </tr>
                  );
                })}
                {live.data && live.data.people.length === 0 && (
                  <tr>
                    <td colSpan={4} className="tl-sub">
                      Nobody in your team yet. New people are added by your Manager or the CEO.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card icon="flags" tone="red" title="Needs your attention">
        {attention.length === 0 ? (
          <p className="tl-sub">Nothing needs you right now.</p>
        ) : (
          <div>
            {attention.map((a, i) => (
              <div className="tl-attn" key={i}>
                <span className="tl-sub">{a.label}</span>
                <span className="dot" style={{ background: a.color }} />
                <span>{a.text}</span>
                <Link to={a.link}>{a.linkLabel}</Link>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card icon="requests" tone="orange" title="Waiting for you" aside={<ButtonLink to={to('T-Requests')}>All requests ({waitingRows.length})</ButtonLink>}>
        {waiting.error ? (
          <ErrorState error={waiting.error} onRetry={() => void waiting.refetch()} compact />
        ) : (
          <div className="scrollx">
            <table>
              <caption className="sr-only">Requests waiting for you</caption>
              <thead>
                <tr>
                  <th>Who</th>
                  <th>Wants</th>
                  <th>Waiting</th>
                </tr>
              </thead>
              <tbody>
                {waitingRows.slice(0, 5).map((r) => (
                  <tr key={r.ref}>
                    <td>
                      <RequestWho request={r} />
                    </td>
                    <td>
                      <div style={{ display: 'grid', gap: 8, minWidth: 240 }}>
                        <RequestWants request={r} />
                        <RequestActions request={r} managerName={manager?.name} />
                      </div>
                    </td>
                    <td>{waitedFor(r.createdAt, now)}</td>
                  </tr>
                ))}
                {waiting.data && waitingRows.length === 0 && (
                  <tr>
                    <td colSpan={3} className="tl-sub">
                      Nothing is waiting for you.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        <div className="tl-note">Requests you don't answer in 24 hours also go to {manager ? `${firstName(manager.name)} (Manager)` : 'the Manager'}</div>
      </Card>

      <WhatsAppOverview />

      <StatGrid>
        {/* 18 Dec 2026 (owner: every number opens what is behind it): each tile opens its list or the day's report. */}
        <StatTile label="Calls today" value={today.data?.totals.calls ?? '—'} tone="royal" loading={today.isPending} to={to('T-Reports')} />
        <StatTile label="Registered today" value={today.data?.totals.registered ?? '—'} tone="cyan" loading={today.isPending} to={to('T-Reports')} />
        <StatTile label="Paid and ID checked today" value={today.data?.totals.paid ?? '—'} tone="good" loading={today.isPending} to={to('T-Reports')} />
        <StatTile label="Shop visits today" value={today.data?.totals.visits ?? '—'} tone="orange" loading={today.isPending} to={to('T-Visits')} />
        <StatTile label="Interviews today" value={today.data?.totals.interviews ?? '—'} tone="gold" loading={today.isPending} to={to('C-Interviews')} />
      </StatGrid>
      {/* 5 Dec (S-2/S-3): the same rule as Reports, said once under the tiles. */}
      <p className="tl-note" data-testid="today-rule">
        Your agents plus your own work
        {today.data?.lead ? ` (you: ${today.data.lead.calls} calls · ${today.data.lead.registered} registered · ${today.data.lead.paid} paid · ${today.data.lead.interviews} interviews)` : ''}
        , the same as Reports. Paid = paid the ₹499 and ID checked (his 30 days started), for the agent each job seeker belongs to. Each interview counts once, for the agent who booked it, so the rows add up to the tile.
      </p>

      <BusinessNumbers />

      <CloseToRefund selfId={session?.staff.id} />

      <Card icon="targets" tone="gold" title={`Team targets · ${t ? monthName(t.month) : ''}`} aside={<ButtonLink to={to('T-Targets')}>Each agent</ButtonLink>}>
        {targets.error ? <ErrorState error={targets.error} compact /> : t ? <TeamTargetsTable rows={t.team} month={t.month} daysInMonth={t.daysInMonth} /> : <SkeletonCard />}
        <div className="tl-note">
          At this speed = where the team ends on {t?.daysInMonth ?? 30} {t ? monthName(t.month).slice(0, 3) : ''} if it keeps doing the same amount every day
        </div>
      </Card>

      {n2.data && n2.data.rows.length > 0 && (
        <Card icon="interviews" tone="navy" title="No interview 10+ days into the 30 days" aside={<span className="tl-sub">Book an interview before the refund comes close</span>}>
          <div className="scrollx">
            <table>
              <caption className="sr-only">Job seekers with no interview booked 10 or more days after their 30 days started</caption>
              <thead>
                <tr>
                  <th>Job seeker</th>
                  <th>Trade</th>
                  <th>Days into the 30</th>
                  <th>Guarantee left</th>
                  <th>Agent</th>
                </tr>
              </thead>
              <tbody>
                {(showAllN2 ? n2.data.rows : n2.data.rows.slice(0, 10)).map((row) => (
                  <tr key={row.jobSeekerId}>
                    <td>
                      <Link to={to('C-JobSeeker', { id: row.jobSeekerId })}>
                        {row.code} · {row.firstName}
                      </Link>
                    </td>
                    <td>{row.trade ?? '—'}</td>
                    <td>{row.daysSincePaid} days</td>
                    <td>{row.daysLeftOnGuarantee} days</td>
                    <td>{row.registeredBy?.name ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* 18 Dec 2026: the list said nothing about the rows past the first 10. */}
          {n2.data.rows.length > 10 && (
            <Button size="compact" onClick={() => setShowAllN2((v) => !v)} aria-expanded={showAllN2}>
              {showAllN2 ? 'Show the first 10' : `Show all ${n2.data.rows.length}`}
            </Button>
          )}
        </Card>
      )}
    </div>
  );
}
