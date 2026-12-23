import type { UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { formatINR } from '../../../lib/format/money';
import { useScreenPath } from '../../../portals/PortalContext';
import type { CcMatching } from './useCommandCenter';

/**
 * "Matching" on the Command Center (owner, 22 Dec 2026): where vacancies and job seekers are not meeting, and what to
 * do. Counts only (GET /matches/overview); every line opens the list behind it.
 */
export function MatchingCard({ query }: { query: Pick<UseQueryResult<CcMatching>, 'data' | 'isError' | 'error' | 'refetch'> }) {
  const to = useScreenPath();
  const d = query.data;
  if (query.isError) {
    return (
      <Card title="Matching">
        <ErrorState error={query.error} onRetry={() => void query.refetch()} compact />
      </Card>
    );
  }
  if (!d) return null;
  const spread = (b: CcMatching['sameWork']) => `${b.none} with nobody · ${b.oneOrTwo} with 1–2 · ${b.threeOrMore} with 3 or more`;
  const waiting = (w: { vacancies: number; oldestDays: number }) => `${w.vacancies}${w.vacancies ? ` · longest ${w.oldestDays} ${w.oldestDays === 1 ? 'day' : 'days'}` : ''}`;
  const { businesses, gapFromPaise, gapToPaise } = d.askToRaise;
  const gap = gapFromPaise === null || gapToPaise === null ? '' : gapFromPaise === gapToPaise ? ` · gap ${formatINR(gapFromPaise)}` : ` · gap ${formatINR(gapFromPaise)} to ${formatINR(gapToPaise)}`;
  const lines: Array<{ to: string; label: string; value: string }> = [
    { to: to('CA-Matches'), label: `${d.openVacancies} open vacancies · same work`, value: spread(d.sameWork) },
    { to: to('CA-Matches'), label: 'With related work and gaps to ask about', value: spread(d.withRelated) },
    { to: `${to('C-Vacancies')}?status=draft`, label: 'Stuck: owner not confirmed', value: waiting(d.stuck.ownerNotConfirmed) },
    { to: to('C-Biz-Pending'), label: 'Stuck: business check or payment left', value: waiting(d.stuck.businessCheckOrPayment) },
    { to: to('JobSeekers'), label: 'People but no vacancy', value: d.peopleWithoutVacancy.map((t) => `${t.trade} ${t.people}`).join(' · ') || 'None' },
    { to: `${to('C-Vacancies')}?status=open`, label: 'Recruit for (people / openings)', value: d.recruitFor.map((t) => `${t.trade} ${t.people}/${t.openings}`).join(' · ') || 'None' },
    { to: to('CA-Matches'), label: 'Ask the business to raise the pay', value: `${businesses} ${businesses === 1 ? 'business' : 'businesses'}${gap}` },
  ];
  return (
    <Card title="Matching" aside="right now">
      {lines.map((line) => (
        <Link key={line.label} to={line.to} className="row" style={{ flexWrap: 'wrap', gap: 8, textDecoration: 'none', color: 'var(--text)', fontSize: 13 }}>
          <span style={{ flex: '1 1 240px' }}>{line.label}</span>
          <b>{line.value}</b>
        </Link>
      ))}
    </Card>
  );
}
