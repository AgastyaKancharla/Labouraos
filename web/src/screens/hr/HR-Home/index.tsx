import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../../auth/AuthProvider';
import { ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { istPartOfDay } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { firstName } from '../../finance/_kit/labels';
import { isHrToday, percentText, type HrToday } from '../_kit/today';
import { HiringFunnel } from './HiringFunnel';
import { TodayInbox } from './TodayInbox';
import './today.css';
import { staffRoleLabel } from '../../../lib/format/staffRole';

/**
 * HR-Home. The Today page (HR portal plan 4.1, P0-B) reads GET /hr/today: an inbox of what needs HR, people tiles,
 * today's attendance counts, the hiring funnel, headcount by role and the month. HR is money-blind: no amount,
 * no phone number anywhere on this page.
 *
 * If GET /hr/today fails for any reason (not deployed yet, an error, an answer that is not the agreed shape) the page
 * shows `LegacyHome`, the old counts-only page on GET /hr/overview, which is kept unchanged. That is the safety net
 * and the rollback.
 *
 * LegacyHome (HR wave 1c) on GET /hr/overview. Counts only: no person's name, no salary, no customer
 * data. Figures the server does not know come back as null and are simply not shown.
 */
export interface HrOverview {
  headcount: { active: number; notSignedInYet: number; deactivated: number };
  byRole: Record<string, number>;
  joinedLast30Days: number;
  due: { missingDocuments: number | null; esiTimers: number | null; probationEnding: number | null; trainingOpen?: number | null; certificationTestDue?: number | null; insuranceRenewalDays?: number | null; insuranceNotEnrolled?: number | null; confirmedPayWaiting?: number | null; exitsInProgress: number | null };
}

// BUG-HR-04: every HR-managed role appears here, including one with no joining-file column of its own.
const ROLE_LABEL: Record<string, string> = {
  manager: 'Managers',
  team_lead: 'Team leads',
  finance: 'Finance',
  hr: 'HR',
  call_agent: 'Call agents',
  field_agent: 'Field agents',
  quality_auditor: 'Quality auditors',
};

const DUE_LABEL: Record<keyof HrOverview['due'], string> = {
  missingDocuments: 'Joining documents missing',
  esiTimers: 'ESI registrations due',
  probationEnding: 'Probation ending',
  trainingOpen: 'In week-1 training',
  certificationTestDue: 'Week-1 test due',
  confirmedPayWaiting: 'Waiting for the CEO (confirmed pay)',
  insuranceRenewalDays: 'Insurance renews in (days)',
  insuranceNotEnrolled: 'Not enrolled in insurance',
  exitsInProgress: 'Exits in progress',
};

/** One line of "Needs HR today". Insurance renewal reads as a sentence; a negative number means overdue. */
function dueText(k: keyof HrOverview['due'], n: number): string {
  if (k === 'insuranceRenewalDays') return n < 0 ? `Insurance renewal is ${-n} days overdue` : `Insurance renews in ${n} days`;
  if (k === 'insuranceNotEnrolled') return `Not enrolled: ${n}`;
  return `${DUE_LABEL[k]}: ${n}`;
}

function LegacyHome() {
  const t = useT();
  const now = useNow(60_000);
  const { session } = useAuth();
  const query = useQuery({ queryKey: ['hr', 'overview'], queryFn: () => api.get<HrOverview>('/hr/overview') });
  const d = query.data;
  const name = firstName(session?.staff.name);
  const due = d ? (Object.keys(DUE_LABEL) as (keyof HrOverview['due'])[]).filter((k) => d.due[k] !== null && d.due[k] !== undefined) : [];
  return (
    <div className="lb-page">
      <TopBar
        eyebrow="HR"
        title={name ? t(`greeting.${istPartOfDay(now)}`, { name }) : t('screen.HR-Home')}
        subtitle="Who works at Laboura, and what needs HR today."
        showSearch={false}
      />
      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <StatGrid>
            <StatTile label="Working now" value={d?.headcount.active ?? 0} tone="good" loading={query.isPending} />
            <StatTile label="Not signed in yet" value={d?.headcount.notSignedInYet ?? 0} tone="gold" loading={query.isPending} />
            <StatTile label="Joined in the last 30 days" value={d?.joinedLast30Days ?? 0} tone="royal" loading={query.isPending} />
            <StatTile label="Left the company" value={d?.headcount.deactivated ?? 0} tone="navy" loading={query.isPending} />
          </StatGrid>
          {d && due.length > 0 ? (
            <Card title="Needs HR today">
              <ul aria-label="Needs HR today">
                {due.map((k) => (
                  <li key={k}>
                    {dueText(k, d.due[k] as number)}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          {d ? (
            <Card title="By role">
              <ul aria-label="Headcount by role">
                {Object.entries(d.byRole).map(([role, n]) => (
                  <li key={role}>
                    {ROLE_LABEL[role] ?? role}: {n}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}

const TILE_LINKS = {
  working: '?status=active',
  joiningSoon: '?filter=joining_soon',
  notSignedInYet: '?status=pending_invite',
  onProbation: '?filter=probation',
  leftThisMonth: '?status=deactivated&filter=left_this_month',
} as const;

function useGreeting() {
  const t = useT();
  const now = useNow(60_000);
  const { session } = useAuth();
  const name = firstName(session?.staff.name);
  return name ? t(`greeting.${istPartOfDay(now)}`, { name }) : t('screen.HR-Home');
}

function TodayPage({ data }: { data: HrToday }) {
  const to = useScreenPath();
  const title = useGreeting();
  const people = to('HR-People');
  const p = data.people;
  const byRole = Array.isArray(data.byRole) ? data.byRole : [];
  const a = data.attendance;
  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title={title} subtitle="What needs you today, and who works at Laboura." showSearch={false} />
      <div className="hr-today">
        <div className="hr-today__main">
          <TodayInbox rows={data.rows} />
        </div>
        <div className="hr-today__side">
          <StatGrid>
            <StatTile label="Working now" value={p.working} tone="good" to={`${people}${TILE_LINKS.working}`} />
            <StatTile label="Joining soon" value={p.joiningSoon} tone="royal" to={`${people}${TILE_LINKS.joiningSoon}`} />
            <StatTile label="Not signed in yet" value={p.notSignedInYet} tone="gold" to={`${people}${TILE_LINKS.notSignedInYet}`} />
            <StatTile label="On probation" value={p.onProbation} tone="cyan" to={`${people}${TILE_LINKS.onProbation}`} />
            <StatTile label="Left this month" value={p.leftThisMonth} tone="navy" to={`${people}${TILE_LINKS.leftThisMonth}`} />
          </StatGrid>
          {a ? (
            <Card title="Today's attendance" aside="Counts only">
              <StatGrid>
                <StatTile label="Signed in" value={a.signedIn} tone="good" />
                <StatTile label="On leave" value={a.onLeave} tone="royal" />
                <StatTile label="Not in yet" value={a.notIn} tone="gold" />
                <StatTile label="Day off" value={a.off} tone="navy" />
              </StatGrid>
            </Card>
          ) : null}
          <HiringFunnel hiring={data.hiring} />
          {byRole.length > 0 ? (
            <Card title="Headcount by role">
              <table className="hr-today-roles" aria-label="Headcount by role">
                <thead>
                  <tr>
                    <th scope="col">Role</th>
                    <th scope="col">Working</th>
                    <th scope="col">Not signed in yet</th>
                  </tr>
                </thead>
                <tbody>
                  {byRole.map((r) => (
                    <tr key={r.role}>
                      <th scope="row">{staffRoleLabel(r.role)}</th>
                      <td>{r.working}</td>
                      <td>{r.notSignedInYet}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          ) : null}
          <Card title="This month" aside={<ButtonLink to={to('HR-Reports')}>Open HR numbers</ButtonLink>}>
            <StatGrid>
              <StatTile label="Joined" value={data.month.joined} tone="good" />
              <StatTile label="Left" value={data.month.left} tone="navy" />
              <StatTile label="Attrition" value={percentText(data.month.attritionPercent)} tone="royal" />
              <StatTile label="Absenteeism" value={percentText(data.month.absenteeismPercent)} tone="gold" />
            </StatGrid>
          </Card>
        </div>
      </div>
    </div>
  );
}

function TodayLoading() {
  const title = useGreeting();
  return (
    <div className="lb-page" aria-busy="true">
      <TopBar eyebrow="HR" title={title} subtitle="What needs you today, and who works at Laboura." showSearch={false} />
      <StatGrid>
        {['Working now', 'Joining soon', 'Not signed in yet', 'On probation', 'Left this month'].map((label) => (
          <StatTile key={label} label={label} value={0} loading />
        ))}
      </StatGrid>
      <SkeletonCard height={220} />
    </div>
  );
}

export default function HrHome() {
  const query = useQuery({
    queryKey: ['hr', 'today'],
    queryFn: async () => {
      const answer = await api.get<unknown>('/hr/today');
      if (!isHrToday(answer)) throw new Error('GET /hr/today did not answer in the agreed shape');
      return answer;
    },
    // No retry: the old page below is the fallback, so a failure should show it at once.
    retry: false,
  });
  if (query.isPending) return <TodayLoading />;
  if (query.isError) return <LegacyHome />;
  return <TodayPage data={query.data} />;
}
