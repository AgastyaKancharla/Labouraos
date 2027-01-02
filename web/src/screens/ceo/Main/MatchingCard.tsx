import type { UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { formatINR } from '../../../lib/format/money';
import { useScreenPath } from '../../../portals/PortalContext';
import { CountsLine } from '../_kit/CountsLine';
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
  const spread = (b: CcMatching['sameWork']) => `${b.none} have nobody · ${b.oneOrTwo} have 1–2 people · ${b.threeOrMore} have 3 or more`;
  const waiting = (w: { vacancies: number; oldestDays: number }) => `${w.vacancies}${w.vacancies ? ` · longest ${w.oldestDays} ${w.oldestDays === 1 ? 'day' : 'days'}` : ''}`;
  const { businesses, gapFromPaise, gapToPaise } = d.askToRaise;
  const gap = gapFromPaise === null || gapToPaise === null ? '' : gapFromPaise === gapToPaise ? ` · gap ${formatINR(gapFromPaise)}` : ` · gap ${formatINR(gapFromPaise)} to ${formatINR(gapToPaise)}`;
  const lines: Array<{ to: string; label: string; value: string; counts: string }> = [
    { to: to('CA-Matches'), label: `${d.openVacancies} vacancies to fill now · people of the same work`, value: spread(d.sameWork), counts: 'For each vacancy to fill now: how many job seekers of the same trade fit every rule (distance, pay, shift, language).' },
    { to: to('CA-Matches'), label: 'The same vacancies, with related work and gaps to ask about', value: spread(d.withRelated), counts: 'Now also counting people of a related trade, and people who miss one rule (for example, they want more pay). These are the people worth a phone call.' },
    { to: `${to('C-Vacancies')}?status=draft`, label: 'Stuck: owner not confirmed', value: waiting(d.stuck.ownerNotConfirmed), counts: 'Vacancies saved that the owner has not confirmed yet (waiting or draft).' },
    { to: to('C-Biz-Pending'), label: 'Stuck: business check or payment left', value: waiting(d.stuck.businessCheckOrPayment), counts: 'Vacancies whose business is not checked yet or has not paid.' },
    { to: to('JobSeekers'), label: 'People but no vacancy', value: d.peopleWithoutVacancy.map((t) => `${t.trade} ${t.people}`).join(' · ') || 'None', counts: 'Trades where we have job seekers in the pool and no vacancy at all.' },
    { to: `${to('C-Vacancies')}?status=open`, label: 'Recruit for (people we have / people needed)', value: d.recruitFor.map((t) => `${t.trade} ${t.people}/${t.openings}`).join(' · ') || 'None', counts: 'Trades where we have fewer people in the pool than people needed on vacancies to fill now.' },
    { to: to('CA-Matches'), label: 'Ask the business to raise the pay', value: `${businesses} ${businesses === 1 ? 'business' : 'businesses'}${gap}`, counts: 'Businesses where the only thing in the way for a same-trade person is the pay.' },
  ];
  return (
    <Card title="Matching" aside="right now · not tied to the days chosen">
      {lines.map((line) => (
        <Link key={line.label} to={line.to} className="row" style={{ flexWrap: 'wrap', gap: 8, textDecoration: 'none', color: 'var(--text)', fontSize: 13 }}>
          <span style={{ flex: '1 1 240px' }}>{line.label}</span>
          <b>{line.value}</b>
          <span style={{ flexBasis: '100%' }}>
            <CountsLine>{line.counts}</CountsLine>
          </span>
        </Link>
      ))}
    </Card>
  );
}
