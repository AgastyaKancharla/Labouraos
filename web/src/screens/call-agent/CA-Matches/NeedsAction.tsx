import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { api } from '../../../lib/api/client';
import { useScreenPath } from '../../../portals/PortalContext';

/**
 * "Paid, needs action" (owner, 21 Dec 2026): people and shops that already paid us but cannot be matched yet because a detail
 * is missing. One row each, with what is missing and a button that opens the place to fill it in. Rule-based list from
 * GET /matches/needs-action; no phone number, no amount.
 */
interface NeedsAnswer {
  summary: { businesses: number; jobSeekers: number };
  businesses: Array<{ id: string; code: string; name: string; area: string | null; needs: string[]; nextStep: string }>;
  jobSeekers: Array<{ id: string; code: string; firstName: string; trade: string | null; area: string | null; needs: string[]; nextStep: string }>;
}

const KEY = ['matches', 'needs-action'];
const load = () => api.get<NeedsAnswer>('/matches/needs-action');

/** How many rows need action, for the tab label. Zero while loading or when the list cannot be read. */
export function useNeedsActionCount(): number {
  const q = useQuery({ queryKey: KEY, queryFn: load, refetchInterval: 120_000 });
  return q.data ? q.data.summary.businesses + q.data.summary.jobSeekers : 0;
}

export function NeedsAction({ portalKey }: { portalKey: string }) {
  const to = useScreenPath();
  const callAgent = portalKey === 'call-agent';
  const q = useQuery({ queryKey: KEY, queryFn: load, refetchInterval: 120_000 });
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <SkeletonCard height={160} />;
  const d = q.data;
  if (d.businesses.length === 0 && d.jobSeekers.length === 0) {
    return <div className="card"><p className="sub">Nothing waiting. Every shop and job seeker who paid has the details we need.</p></div>;
  }
  return (
    <div className="mt-needs" data-testid="needs-action">
      <p className="sub">They already paid, but we cannot match them until the missing detail is filled in.</p>
      {d.businesses.length > 0 && (
        <section className="card mt-needs__group" aria-label="Paid businesses">
          <h3 className="mt-all-title">Businesses that paid ({d.businesses.length})</h3>
          {d.businesses.map((b) => (
            <div key={b.id} className="mt-needs__row" data-testid="needs-business">
              <span>
                <b>{b.name}</b> <span className="sub">· {b.code}{b.area ? ` · ${b.area}` : ''}</span>{' '}
                {b.needs.map((n) => <span key={n} className="mt-pill mt-warn">{n}</span>)}
              </span>
              <Link
                className="btn bp"
                to={callAgent ? `${to('CA09-AddVacancy')}?business=${encodeURIComponent(b.code)}` : to('C-Business', { id: b.code })}
              >
                {callAgent ? 'Add vacancy' : 'Open business'}
              </Link>
            </div>
          ))}
        </section>
      )}
      {d.jobSeekers.length > 0 && (
        <section className="card mt-needs__group" aria-label="Paid job seekers">
          <h3 className="mt-all-title">Job seekers who paid ({d.jobSeekers.length})</h3>
          {d.jobSeekers.map((s) => (
            <div key={s.id} className="mt-needs__row" data-testid="needs-seeker">
              <span>
                <b>{s.firstName}</b> <span className="sub">· {s.code}{s.trade ? ` · ${s.trade}` : ''}{s.area ? ` · ${s.area}` : ''}</span>{' '}
                {s.needs.map((n) => <span key={n} className="mt-pill mt-warn">Missing: {n}</span>)}
              </span>
              <Link className="btn bp" to={callAgent ? to('CA04-Profile', { id: s.code }) : to('C-JobSeeker', { id: s.code })}>{s.nextStep}</Link>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
