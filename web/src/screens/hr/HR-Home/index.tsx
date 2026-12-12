import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../../auth/AuthProvider';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { istPartOfDay } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { firstName } from '../../finance/_kit/labels';

/**
 * HR-Home (HR wave 1c, shell) on GET /hr/overview. Counts only: no person's name, no salary, no customer
 * data. The rest of the day's list (missing documents, ESI timers, probation due, exits) arrives with the
 * waves that build those records; until then those figures come back as null and are simply not shown.
 */
export interface HrOverview {
  headcount: { active: number; notSignedInYet: number; deactivated: number };
  byRole: Record<string, number>;
  joinedLast30Days: number;
  due: { missingDocuments: number | null; esiTimers: number | null; probationEnding: number | null; trainingOpen?: number | null; certificationTestDue?: number | null; insuranceRenewalDays?: number | null; insuranceNotEnrolled?: number | null; confirmedPayWaiting?: number | null; exitsInProgress: number | null };
}

const ROLE_LABEL: Record<string, string> = {
  manager: 'Managers',
  team_lead: 'Team leads',
  finance: 'Finance',
  hr: 'HR',
  call_agent: 'Call agents',
  field_agent: 'Field agents',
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

export default function HrHome() {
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
