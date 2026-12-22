import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { StatusPill } from '../../../components/Badge';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { SelectField } from '../../../components/fields';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDateIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import '../../ceo/_kit/ceo.css';
import { firstName, useTeam, type Brief } from '../_kit/api';
import { ErrorState } from '../../../components/ErrorState';
import { StuckList, useStuckList } from '../../shared/StuckList';
import { MatchmakerOversight, type MatchmakerView } from '../../shared/MatchmakerOversight';
import { InterviewChangeButtons } from '../../../interviews/InterviewChange';

/** Work list — design T-Work.dc.html, plus N2 (paid, no interview 10+ days) and N3 shortage tasks. */
interface Work {
  summary: { stuck: number; followUpsOverdue: number; interviewsToday: number; resultsOverdue: number };
  stuck: Array<{ jobSeeker: { id: string; code: string; firstName: string }; agent: Brief | null; where: string; hours: number }>;
  /** 5 Dec (M-3): the follow-ups behind "Follow-ups overdue", oldest first (older servers leave it out). */
  followUpsOverdueList?: OverdueFollowUp[];
  /** 4 Dec 2026: canChange — Change time / Cancel interview (the server checks his team again). */
  interviews: Array<{ id: string; at: string; jobSeeker: { code: string; firstName: string }; trade: string | null; business: string; fieldAgent: Brief | null; status: string; canChange?: boolean }>;
  businesses: Array<{ id: string; code: string; name: string; locality: string | null; accountAgent: Brief | null }>;
  fieldAgents: Brief[];
  /** 12 Dec 2026: the matchmaker's waiting results and unpaid fees (counts and ages), who recorded results and how, and the no-shows to review. Older servers leave it out. */
  matchmaker?: MatchmakerView;
}
interface OverdueFollowUp {
  id: string;
  code: string;
  kind: string;
  dueAt: string;
  daysLate: number;
  agent: Brief | null;
  subject: { type: string; id: string; code: string | null; name: string | null };
}
const FOLLOW_UP_KIND: Record<string, string> = {
  not_selected_day_7: 'Not selected · day 7 call',
  not_selected_day_30: 'Not selected · day 30 call',
  not_selected_day_90: 'Not selected · day 90 call',
  placement_check_in_day_7: 'Placement check-in · day 7',
  placement_check_in_day_30: 'Placement check-in · day 30',
  refund_check: 'Refund-check call',
  exit_call: 'Exit call (worker left)',
};
interface Refund {
  rows: Array<{ kind: string; id: string; code: string; name: string | null; trade: string | null; daysLeft: number; agent: { id: string; name: string } | null }>;
}
interface N2 {
  rows: Array<{ jobSeekerId: string; code: string; firstName: string; trade: string | null; daysSincePaid: number; daysLeftOnGuarantee: number; registeredBy: { id: string; name: string } | null }>;
}
interface Shortage {
  id: string;
  trade: string;
  area: string;
  openPositions: number;
  title: string;
}

/**
 * `show` (Team Lead redesign, 21 Dec 2026): 'office' = everything but the field jobs (Team › Open work); 'field' =
 * shortage tasks and "Move a business" (Field). With no `show` it is the whole page as before.
 */
export default function TeamLeadWork({ show = 'all' }: { show?: 'all' | 'office' | 'field' } = {}) {
  const office = show !== 'field';
  const field = show !== 'office';
  const to = useScreenPath();
  const now = useNow();
  const team = useTeam();
  const work = useQuery({ queryKey: ['team-lead', 'work'], queryFn: () => api.get<Work>('/team-lead/work') });
  const stuck = useStuckList();
  const refund = useQuery({ queryKey: ['close-to-refund', 'job_seekers'], queryFn: () => api.get<Refund>('/close-to-refund', { query: { who: 'job_seekers' } }) });
  const n2 = useQuery({ queryKey: ['growth', 'days-to-first-interview'], queryFn: () => api.get<N2>('/growth/days-to-first-interview') });
  const n3 = useQuery({ queryKey: ['growth', 'shortage-tasks'], queryFn: () => api.get<Shortage[]>('/growth/shortage-tasks') });
  const w = work.data;
  const [showFollowUps, setShowFollowUps] = useState(false);
  const followUpColumns: Column<OverdueFollowUp>[] = [
    { key: 'due', header: 'Was due', cell: (r) => `${formatDateIST(r.dueAt)} · ${r.daysLate === 0 ? 'today' : `${r.daysLate} day${r.daysLate === 1 ? '' : 's'} late`}`, sortValue: (r) => r.dueAt },
    {
      key: 'who',
      header: 'Who',
      cell: (r) =>
        r.subject.code ? (
          <Link to={to(r.subject.type === 'business' ? 'C-Business' : 'C-JobSeeker', { id: r.subject.id })}>
            {r.subject.code} · {r.subject.name}
          </Link>
        ) : (
          '—'
        ),
    },
    { key: 'kind', header: 'Call', cell: (r) => FOLLOW_UP_KIND[r.kind] ?? r.kind.replace(/_/g, ' '), filter: 'select', filterValue: (r) => FOLLOW_UP_KIND[r.kind] ?? r.kind },
    { key: 'agent', header: 'Agent', cell: (r) => r.agent?.name ?? '—', filter: 'select', filterValue: (r) => r.agent?.name ?? '—' },
    {
      key: 'act',
      header: '',
      cell: (r) =>
        r.agent && r.agent.name !== 'You' ? (
          <Remind
            staffId={r.agent.id}
            jobSeekerId={r.subject.type === 'job_seeker' ? r.subject.id : undefined}
            name={r.agent.name}
            text={`Overdue follow-up: ${FOLLOW_UP_KIND[r.kind] ?? r.kind.replace(/_/g, ' ')}${r.subject.code ? ` · ${r.subject.code}` : ''} — call today`}
          />
        ) : null,
    },
  ];
  const mgr = team.data?.manager ? firstName(team.data.manager.name) : 'the Manager';

  const refundColumns: Column<Refund['rows'][number]>[] = [
    // 18 Dec 2026: each job seeker opens his profile (before, plain text).
    { key: 'js', header: 'Job seeker', cell: (r) => <div><div className="tl-strong"><Link to={to('C-JobSeeker', { id: r.id })}>{r.code} · {firstName(r.name)}</Link></div><div className="tl-sub">{r.trade ?? ''}</div></div> },
    { key: 'due', header: 'Refund due in', cell: (r) => <StatusPill tone={r.daysLeft <= 5 ? 'danger' : r.daysLeft <= 10 ? 'warn' : 'info'}>{r.daysLeft} day{r.daysLeft === 1 ? '' : 's'}</StatusPill>, sortValue: (r) => r.daysLeft },
    { key: 'agent', header: 'Agent', cell: (r) => r.agent?.name ?? '—' },
    { key: 'act', header: '', cell: (r) => (r.agent ? <Remind staffId={r.agent.id} jobSeekerId={r.id} name={r.agent.name} /> : null) },
  ];
  const n2Columns: Column<N2['rows'][number]>[] = [
    { key: 'js', header: 'Job seeker', cell: (r) => <div><div className="tl-strong"><Link to={to('C-JobSeeker', { id: r.jobSeekerId })}>{r.code} · {r.firstName}</Link></div><div className="tl-sub">{r.trade ?? ''}</div></div> },
    // 18 Dec 2026: the days count from the start of his 30 days (paid and ID checked), not from the payment.
    { key: 'days', header: 'Days into the 30', cell: (r) => `${r.daysSincePaid} days`, sortValue: (r) => r.daysSincePaid },
    { key: 'left', header: 'Guarantee left', cell: (r) => `${r.daysLeftOnGuarantee} days` },
    { key: 'agent', header: 'Agent', cell: (r) => r.registeredBy?.name ?? '—' },
    { key: 'act', header: '', cell: (r) => (r.registeredBy ? <Remind staffId={r.registeredBy.id} jobSeekerId={r.jobSeekerId} name={r.registeredBy.name} text="10+ days into the 30 days, no interview booked yet — find a match today" /> : null) },
  ];
  const interviewColumns: Column<Work['interviews'][number]>[] = [
    { key: 'when', header: 'When', cell: (r) => (istDateKey(r.at) === istDateKey(now) ? formatTimeIST(r.at) : formatDateIST(r.at)), sortValue: (r) => r.at },
    { key: 'js', header: 'Job seeker', cell: (r) => `${r.jobSeeker.firstName}${r.trade ? ` · ${r.trade}` : ''}` },
    { key: 'biz', header: 'Business', cell: (r) => r.business },
    { key: 'fa', header: 'Field agent', cell: (r) => r.fieldAgent?.name ?? '—' },
    { key: 'status', header: 'Status', cell: (r) => <StatusPill tone={r.status === 'Owner result overdue' ? 'danger' : r.status === 'Arrived' ? 'good' : 'info'}>{r.status}</StatusPill> },
    { key: 'change', header: '', cell: (r) => (r.canChange ? <InterviewChangeButtons interviewId={r.id} onDone={() => void work.refetch()} /> : null) },
  ];

  return (
    <div className="lb-page">
      <TopBar showSearch={false} back={{ to: to('T-Home'), label: 'My team' }} title="Work list" subtitle="What is stuck or due today in your team's work." />
      {office && (<>
      <StatGrid>
        {/* 5 Dec (S-8): the same list as the "Stuck registrations" card below (job seekers, businesses, partners). */}
        <StatTile
          label="Stuck registrations"
          value={stuck.data ? stuck.data.rows.length : '—'}
          tone="orange"
          loading={stuck.isPending}
          onClick={() => document.getElementById('tl-work-stuck')?.scrollIntoView({ behavior: 'smooth' })}
        />
        <StatTile
          label="Follow-ups overdue"
          value={w?.summary.followUpsOverdue ?? '—'}
          tone="red"
          loading={work.isPending}
          active={showFollowUps}
          onClick={() => setShowFollowUps((v) => !v)}
        />
        <StatTile label="Interviews today" value={w?.summary.interviewsToday ?? '—'} tone="royal" loading={work.isPending} />
        <StatTile label="Owner results overdue" value={w?.summary.resultsOverdue ?? '—'} tone="gold" loading={work.isPending} />
      </StatGrid>
      {showFollowUps && (
        <Card title={`Follow-ups overdue${w ? ` (${w.summary.followUpsOverdue})` : ''}`} flush>
          <DataTable
            columns={followUpColumns}
            rows={w?.followUpsOverdueList}
            rowKey={(r) => r.id}
            caption="Follow-ups overdue"
            loading={work.isPending}
            error={work.error}
            onRetry={() => void work.refetch()}
            emptyTitle="No follow-up is overdue."
          />
          {w && w.summary.followUpsOverdue > (w.followUpsOverdueList?.length ?? 0) && (
            <div className="tl-note" style={{ padding: '0 18px 14px' }}>The oldest {w.followUpsOverdueList?.length ?? 0} are shown.</div>
          )}
        </Card>
      )}
      <Card title="Close to a refund · call these first" flush>
        <DataTable columns={refundColumns} rows={refund.data?.rows} rowKey={(r) => r.id} caption="Close to a refund" loading={refund.isPending} error={refund.error} onRetry={() => void refund.refetch()} emptyTitle="Nobody in your team is close to a refund." />
        <div className="tl-note" style={{ padding: '0 18px 14px' }}>Refund due within 15 days and no suitable offer yet · these come first in your agents' Call next and matching</div>
      </Card>
      <Card title="No interview 10+ days into the 30 days" flush>
        <DataTable columns={n2Columns} rows={n2.data?.rows} rowKey={(r) => r.jobSeekerId} caption="Job seekers with no interview booked 10 or more days after their 30 days started" loading={n2.isPending} error={n2.error} emptyTitle="Every job seeker has an interview within 10 days of the 30 days starting." />
      </Card>
      </>)}
      {field && (n3.data?.length ?? 0) > 0 && (
        <Card title="Shortage tasks · register this trade here">
          {n3.data!.map((s) => (
            <div className="tl-attn" key={s.id} style={{ gridTemplateColumns: '1fr auto' }}>
              <span>{s.title}</span>
              <StatusPill tone="warn">{s.openPositions} open</StatusPill>
            </div>
          ))}
        </Card>
      )}
      {office && (<>
      {/* 22 Nov: every stuck job seeker, business and partner of the team (GET /profile-stuck/list), with the
          agent each belongs to (assigned, else registered) and the profile box's buttons. */}
      <div id="tl-work-stuck" />
      <Card title={`Stuck registrations${stuck.data ? ` (${stuck.data.rows.length})` : ''}`}>
        {stuck.error ? <ErrorState error={stuck.error} onRetry={() => void stuck.refetch()} /> : null}
        <StuckList
          rows={stuck.data?.rows}
          showOwner
          extra={(r) => {
            const agent = r.ownerId ? team.data?.members.find((m) => m.id === r.ownerId) : undefined;
            if (!agent) return null;
            return (
              <Remind
                staffId={agent.id}
                jobSeekerId={r.kind === 'job_seeker' ? r.id : undefined}
                name={agent.name}
                text={r.kind === 'job_seeker' ? undefined : `${r.code} · ${r.name}: registration not finished — call them`}
              />
            );
          }}
        />
      </Card>
      <MatchmakerOversight view={w?.matchmaker} loading={work.isPending} />
      <Card title="Interviews" flush>
        <DataTable columns={interviewColumns} rows={w?.interviews} rowKey={(r) => r.id} caption="Interviews" loading={work.isPending} error={work.error} emptyTitle="No interviews today and no results overdue." />
        <div className="tl-note" style={{ padding: '0 18px 14px' }}>Owners give the result by OTP or when we call · if there is none, the agent calls them and after 24 hours it shows here</div>
      </Card>
      </>)}
      {field && <MoveBusiness work={w} managerName={mgr} />}
    </div>
  );
}

function Remind({ staffId, jobSeekerId, name, text }: { staffId: string; jobSeekerId?: string; name: string; text?: string }) {
  const toast = useToast();
  const remind = useMutation({
    mutationFn: () => api.post('/team-lead/remind', { staffId, jobSeekerId, text }),
    onSuccess: () => toast.success(`Reminded ${name}`),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not send the reminder'),
  });
  return (
    <Button size="compact" onClick={() => remind.mutate()} loading={remind.isPending}>
      Remind the agent
    </Button>
  );
}

function MoveBusiness({ work, managerName }: { work: Work | undefined; managerName: string }) {
  const [business, setBusiness] = useState('');
  const [agent, setAgent] = useState('');
  const toast = useToast();
  const qc = useQueryClient();
  const move = useMutation({
    mutationFn: () => api.post<{ to: Brief }>(`/team-lead/businesses/${business}/move`, { toStaffId: agent }),
    onSuccess: (res) => {
      toast.success(`Moved to ${res.to.name} · its vacancies, interviews and follow-ups move with it`);
      setBusiness('');
      setAgent('');
      void qc.invalidateQueries({ queryKey: ['team-lead', 'work'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not move the business'),
  });
  return (
    <Card title="Move a business to another agent">
      <div className="ceo-form-row">
        <SelectField
          label="Business"
          value={business}
          onChange={setBusiness}
          placeholder="Pick a business"
          options={[...(work?.businesses ?? []).map((b) => ({ value: b.id, label: `${b.name}${b.locality ? ` · ${b.locality}` : ''} (${b.accountAgent?.name ?? '—'})` }))]}
        />
        <SelectField label="Move to" value={agent} onChange={setAgent} placeholder="Pick a field agent" options={(work?.fieldAgents ?? []).map((a) => ({ value: a.id, label: a.name }))} />
        <div>
          <Button variant="primary" onClick={() => move.mutate()} disabled={!business || !agent} loading={move.isPending}>
            Move business
          </Button>
        </div>
      </div>
      <div className="tl-note">Its vacancies, interviews and follow-ups move with it · moving to another team is done by {managerName}</div>
    </Card>
  );
}
