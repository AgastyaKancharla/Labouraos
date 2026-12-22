import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { StatusPill } from '../../../components/Badge';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { addDaysToKey, formatLongDateIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { formatLateMinutes } from '../../../lib/format/late';
import { useClock } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { hm, ms, roleLabel } from '../../ceo/_kit/format';
import { agentDayQuery, BREAK_LABEL, CLOSED_LABEL, INTERVIEW_LABEL, STEP_LABEL } from '../Agent-Day/agentDay';

const pct = (v: number | null) => (v === null ? '—' : `${v}%`);

function Row({ children }: { children: ReactNode }) {
  return <li style={{ padding: '6px 0', borderBottom: '1px solid var(--line, #eee)' }}>{children}</li>;
}

/**
 * Agent day: ONE agent, ONE IST day (Today, Yesterday or any date), the whole footprint (owner, 21 Dec 2026): login and
 * breaks, calls, WhatsApp, outcomes, registrations and where those people stand, interviews, and for a field agent the
 * check-ins, visits and businesses added. Read only, counts only: no rupee amount anywhere. API: GET /staff-day/:staffId?date=.
 */
export default function AgentDayOne() {
  const { staffId = '' } = useParams();
  const to = useScreenPath();
  const clock = useClock();
  const today = istDateKey(clock());
  const [params, setParams] = useSearchParams();
  const asked = params.get('date');
  const date = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : today;
  const pick = (next: string) => setParams(next === today ? {} : { date: next }, { replace: true });
  const q = useQuery({ ...agentDayQuery(staffId, date === today ? null : date), enabled: !!staffId, refetchInterval: date === today ? 30000 : false });
  const d = q.data;
  const a = d?.attendance;

  return (
    <div className="lb-page">
      <TopBar
        back={{ to: to('Agent-Day'), label: 'Agent day' }}
        title={d ? `Agent day · ${d.staff.name}` : 'Agent day'}
        subtitle={d ? `${roleLabel(d.staff.role)} · ${d.staff.code}${d.staff.reportsTo ? ` · reports to ${d.staff.reportsTo.name}` : ''}` : 'One agent, one day.'}
      />
      <Card title="Which day">
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <button type="button" className="btn bs lb-btn" aria-pressed={date === today} onClick={() => pick(today)}>Today</button>
          <button type="button" className="btn bs lb-btn" aria-pressed={date === addDaysToKey(today, -1)} onClick={() => pick(addDaysToKey(today, -1))}>Yesterday</button>
          <label className="field">
            <span>Any date</span>
            <input type="date" value={date} max={today} onChange={(e) => e.target.value && pick(e.target.value)} />
          </label>
          <span className="sub">{formatLongDateIST(`${date}T00:00:00+05:30`)} (India time)</span>
        </div>
      </Card>
      {q.error && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.isPending && <SkeletonCard />}
      {d && a && (
        <>
          <Card title="Login and breaks" aside={<span className="sub">{a.dayType ? `Day: ${a.dayType}` : 'No sign-in'}</span>}>
            {!a.loggedIn ? (
              <p className="sub">Did not log in on this day.</p>
            ) : (
              <>
                <StatGrid>
                  <StatTile label="Login" value={a.loginAt ? formatTimeIST(a.loginAt) : '—'} detail={a.lateMinutes > 0 ? `${formatLateMinutes(a.lateMinutes)} late` : 'on time'} tone={a.lateMinutes > 0 ? 'orange' : 'good'} />
                  <StatTile label="Logout" value={a.logoutAt ? formatTimeIST(a.logoutAt) : d.isToday ? 'still working' : '—'} detail={a.closedReason ? CLOSED_LABEL[a.closedReason] ?? a.closedReason : undefined} />
                  <StatTile label="Production" value={hm(a.productionSeconds)} tone="royal" />
                  <StatTile label="Breaks" value={`${a.breaks.count}`} detail={`${hm(a.breakSeconds)} in all${a.breakOverSeconds ? ` · ${hm(a.breakOverSeconds)} over` : ''}`} tone={a.breaks.overCount ? 'red' : 'cyan'} />
                  <StatTile label="Idle" value={hm(a.idleSeconds)} tone={a.idleSeconds ? 'gold' : 'navy'} />
                </StatGrid>
                {a.breaks.items.length > 0 && (
                  <ul aria-label="Breaks" style={{ listStyle: 'none', padding: 0, margin: '12px 0 0' }}>
                    {a.breaks.items.map((b) => (
                      <Row key={b.startedAt}>
                        <strong>{BREAK_LABEL[b.kind] ?? b.kind}</strong> · from {formatTimeIST(b.startedAt)}{b.endedAt ? ` to ${formatTimeIST(b.endedAt)}` : b.running ? ' · still on break' : ''} · {hm(b.seconds)} of {hm(b.allowanceSeconds)}{' '}
                        <StatusPill tone={b.exceeded ? 'danger' : 'good'}>{b.exceeded ? `Over by ${hm(b.overSeconds)}` : 'Within the limit'}</StatusPill>
                      </Row>
                    ))}
                  </ul>
                )}
                <p className="sub" style={{ marginTop: 8 }}>
                  <Link to={`${to('Staff-Timeline', { staffId })}`}>Every status of the day</Link>
                </p>
              </>
            )}
          </Card>

          <Card title="Calls" aside={<Link to={`${to('Calls-Chats')}?${new URLSearchParams({ staff: staffId, days: 'pick', from: date, to: date })}`}>See each call</Link>}>
            <StatGrid>
              <StatTile label="Calls made" value={d.calls.made} tone="royal" />
              <StatTile label="Incoming taken" value={d.calls.taken} tone="cyan" />
              <StatTile label="Answered" value={d.calls.answered} detail={`of ${d.calls.total}`} tone="good" />
              <StatTile label="Connect rate" value={pct(d.calls.connectPercent)} tone="good" />
              <StatTile label="Talk time" value={ms(d.calls.talkSeconds)} tone="navy" />
              <StatTile label={d.staff.role === 'field_agent' ? 'Dialpad calls' : 'From the dial pad'} value={d.calls.dialpad} tone="violet" />
              {d.staff.role === 'call_agent' && <StatTile label="Missed calls called back" value={`${d.calls.missedCalledBack}/${d.calls.missedHanded}`} tone="gold" />}
            </StatGrid>
          </Card>

          {d.whatsapp && (
            <Card title="WhatsApp">
              <StatGrid>
                <StatTile label="Chats given" value={d.whatsapp.received} tone="royal" />
                <StatTile label="Replied" value={d.whatsapp.replied} tone="good" />
                <StatTile label="Reply rate" value={pct(d.whatsapp.replyPercent)} tone="good" />
                <StatTile label="Reply time" value={d.whatsapp.medianReplyMinutes === null ? '—' : `${d.whatsapp.medianReplyMinutes} min`} detail="middle value" tone="cyan" />
                <StatTile label="Within 5 office minutes" value={`${d.whatsapp.answeredFast}/${d.whatsapp.answeredFastOf}`} tone="navy" />
                <StatTile label="Still waiting" value={d.whatsapp.waiting} tone={d.whatsapp.waiting ? 'orange' : 'navy'} />
              </StatGrid>
            </Card>
          )}

          <Card title="Outcomes" aside={<span className="sub">what came of the calls and chats</span>}>
            <StatGrid>
              <StatTile label="Outcomes saved" value={d.outcomes.total} tone="royal" />
              <StatTile label="Calls with no outcome" value={d.outcomes.callsWithoutOutcome} tone={d.outcomes.callsWithoutOutcome ? 'red' : 'good'} />
            </StatGrid>
            {d.outcomes.byOutcome.length > 0 && (
              <ul aria-label="Outcomes" style={{ listStyle: 'none', padding: 0, margin: '12px 0 0' }}>
                {d.outcomes.byOutcome.map((o) => <Row key={o.code}>{o.label}: <strong>{o.count}</strong></Row>)}
              </ul>
            )}
          </Card>

          <Card title="Registrations and consents" aside={<span className="sub">where each person stands now</span>}>
            <StatGrid>
              <StatTile label="Job seekers registered" value={d.registrations.jobSeekers.count} detail={`${d.registrations.jobSeekers.complete} complete`} tone="royal" />
              <StatTile label="Businesses added" value={d.registrations.businesses} tone="cyan" />
              <StatTile label="Partners added" value={d.registrations.partners} tone="violet" />
              <StatTile label="Interviews booked" value={d.registrations.interviews.booked} tone="good" detail={d.registrations.interviews.byStatus.map((s) => `${INTERVIEW_LABEL[s.status] ?? s.status} ${s.count}`).join(' · ') || undefined} />
            </StatGrid>
            {d.registrations.jobSeekers.people.length > 0 && (
              <ul aria-label="Job seekers registered" style={{ listStyle: 'none', padding: 0, margin: '12px 0 0' }}>
                {d.registrations.jobSeekers.people.map((p) => (
                  <Row key={p.id}>
                    <strong>{p.name}</strong> <span className="sub">{p.code}</span> ·{' '}
                    <StatusPill tone={p.step === 'complete' ? 'good' : p.state === 'stuck' ? 'danger' : 'warn'}>{p.step === 'complete' ? 'Complete' : `${STEP_LABEL[p.step] ?? p.step}${p.state === 'stuck' ? ' · stuck' : ''}`}</StatusPill>
                    {p.reason && p.step !== 'complete' ? <span className="sub"> · {p.reason}</span> : null}
                  </Row>
                ))}
              </ul>
            )}
            {d.registrations.jobSeekers.cut && <p className="sub">Showing the newest {d.registrations.jobSeekers.people.length} of {d.registrations.jobSeekers.count}.</p>}
          </Card>

          {d.field && (
            <Card title="Field work">
              <StatGrid>
                <StatTile label="Check-ins" value={d.field.checkIns.count} detail={d.field.checkIns.firstAt ? `${formatTimeIST(d.field.checkIns.firstAt)} to ${formatTimeIST(d.field.checkIns.lastAt ?? d.field.checkIns.firstAt)}` : undefined} tone="cyan" />
                <StatTile label="Visits" value={d.field.visits.count} tone="royal" />
                <StatTile label="Location mismatches" value={d.field.visits.geofenceMismatches} tone={d.field.visits.geofenceMismatches ? 'red' : 'good'} />
                <StatTile label="Businesses added" value={d.field.businessesAdded} tone="good" />
                <StatTile label="Vacancies added" value={d.field.vacanciesAdded} tone="gold" />
              </StatGrid>
              {d.field.visits.items.length > 0 && (
                <ul aria-label="Visits" style={{ listStyle: 'none', padding: 0, margin: '12px 0 0' }}>
                  {d.field.visits.items.map((v) => (
                    <Row key={v.id}>
                      {formatTimeIST(v.at)} · <strong>{v.shop}</strong>{v.outcome ? ` · ${v.outcome.replace(/_/g, ' ')}` : ''}{v.minutes !== null ? ` · ${v.minutes} min` : ''}
                      {v.geofenceFlag ? <> <StatusPill tone="danger">Location mismatch</StatusPill></> : null}
                      {!v.hasBoardPhoto ? <span className="sub"> · no board photo</span> : null}
                    </Row>
                  ))}
                </ul>
              )}
              {d.field.visits.cut && <p className="sub">Showing the newest {d.field.visits.items.length} of {d.field.visits.count} visits.</p>}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
