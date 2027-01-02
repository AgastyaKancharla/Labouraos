import { useBusinessCheckRequired } from '../../../lib/api/serverFeatures';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Card } from '../../../components/Card';
import { StatusPill } from '../../../components/Badge';
import { api } from '../../../lib/api/client';
import { useScreenPath } from '../../../portals/PortalContext';
import '../../call-agent/CA-Matches/matches.css';
import { FitLine, Grouped, type Fit, type MatchGroup } from '../../call-agent/CA-Matches/fitBits';

interface Match {
  jobSeekerId: string;
  priority?: boolean;
  daysLeft?: number | null;
  card: { firstName: string; age: number; trade: string; yearsExperience: number; distanceKm: number; matchReasons: string[] };
}
interface Shortlist {
  total: number;
  matches: Match[];
}

/**
 * C-Vacancy "Best matches now": the matching engine's current top candidates
 * for this vacancy (GET /vacancies/:id/shortlist — the same rules agents use),
 * with why they match and whether they were already shown. Below it (owner, 22 Dec 2026), the people the engine
 * leaves out but staff can ask: unpaid, related work, or something short (the Matches tab's answer).
 */
export function BestMatchesCard({ vacancyId, shownIds }: { vacancyId: string; shownIds: string[] }) {
  const checkRequired = useBusinessCheckRequired();
  const to = useScreenPath();
  const q = useQuery({ queryKey: ['vacancies', vacancyId, 'shortlist'], queryFn: () => api.get<Shortlist>(`/vacancies/${vacancyId}/shortlist`) });
  const shown = new Set(shownIds);
  const rows = q.data?.matches ?? [];
  return (
    <Card title="Best matches now" aside={q.data ? `${q.data.total} match${q.data.total === 1 ? '' : 'es'}` : undefined} flush>
      {/* position: relative keeps the screen-reader-only header inside the scroller on a phone. */}
      <div className="scrollx" style={{ position: 'relative' }}>
        <table>
          <caption className="sr-only">Best matches now</caption>
          <thead>
            <tr>
              <th scope="col">Candidate</th>
              <th scope="col">Why</th>
              <th scope="col">
                <span className="sr-only">Shown</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.jobSeekerId}>
                <td>
                  <Link to={to('C-JobSeeker', { id: m.jobSeekerId })}>
                    {m.card.firstName}, {m.card.age}
                  </Link>
                </td>
                <td>
                  {m.card.trade} {m.card.yearsExperience} yrs · {Math.round(m.card.distanceKm * 10) / 10} km
                  {m.priority && m.daysLeft !== null && m.daysLeft !== undefined ? ` · close to a refund (${m.daysLeft} days left)` : ''}
                </td>
                <td>{shown.has(m.jobSeekerId) ? <StatusPill tone="info">Shown</StatusPill> : <StatusPill tone="muted">Not shown yet</StatusPill>}</td>
              </tr>
            ))}
            {q.isPending && (
              <tr>
                <td colSpan={3} className="ceo-sub">
                  Finding matches…
                </td>
              </tr>
            )}
            {q.isError && (
              <tr>
                <td colSpan={3} className="ceo-sub">
                  Matches can't be worked out for this vacancy now (not confirmed, {checkRequired ? 'business not verified' : 'agreement not signed'}, or the trade is not on the list).
                </td>
              </tr>
            )}
            {q.data && rows.length === 0 && (
              <tr>
                <td colSpan={3} className="ceo-sub">
                  No job seeker matches right now. The field agent is told when a new match registers.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <AskFirst vacancyId={vacancyId} />
    </Card>
  );
}

interface Person {
  id: string;
  code: string;
  firstName: string;
  age: number | null;
  trade: string | null;
  paid: boolean;
  fit: Fit;
  group?: MatchGroup;
}

function AskFirst({ vacancyId }: { vacancyId: string }) {
  const to = useScreenPath();
  const q = useQuery({ queryKey: ['matches', 'vacancy', vacancyId, false], queryFn: () => api.get<{ people: Person[] }>(`/matches/vacancies/${vacancyId}/job-seekers`) });
  // Those ready (paid, same work, nothing to ask) are the engine's table above.
  const people = (q.data?.people ?? []).filter((p) => p.group && p.group !== 'ready');
  if (!people.length) return null;
  return (
    <div className="mt-pairs">
      <p className="ceo-sub">Not in the automatic matches. Ask first.</p>
      <Grouped people={people}>
        {(p) => (
          <div className="mt-pair" data-testid="ask-first-person">
            <div className="mt-pair__main">
              <Link to={to('C-JobSeeker', { id: p.code })}>
                <b>{p.firstName}</b>
              </Link>
              {p.age !== null ? ` ${p.age} yrs old · ` : ' '}{p.trade ?? '—'}{' '}
              <span className={`mt-pill ${p.paid ? 'mt-good' : 'mt-warn'}`}>{p.paid ? 'Paid' : 'Not paid yet'}</span>
              <FitLine fit={p.fit} />
            </div>
          </div>
        )}
      </Grouped>
    </div>
  );
}
