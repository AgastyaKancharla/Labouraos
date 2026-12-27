import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { StatusPill } from '../../../components/Badge';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { Skeleton } from '../../../components/Skeleton';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { CountsLine } from '../_kit/CountsLine';
import { liveLabel } from '../_kit/format';
import { HOME_COUNTS } from '../../../i18n/tileWords';
import { BREAK_STATUSES, BUSY_STATUSES, NOT_WORKING_STATUSES, liveBoardQuery, rightNow, type LiveRow } from '../_kit/liveBoard';

/**
 * "Who's doing what now" (owner, 18 Dec 2026: "today morning I want to see which agent is doing what … I was not
 * able to find where … I can see it in team leader console"). The same live board the Team Lead console and the
 * CEO's live board read (GET /attendance/live, one cache key), cut to the call agents, field agents and Team Leads
 * who are signed in, each with what they are doing right now and, for a field agent on a visit, at which shop.
 * Each name opens the person; "Full live board" opens C-Att-Live.
 */
const ROLES = ['call_agent', 'field_agent', 'team_lead'];
const ROLE_SHORT: Record<string, string> = { call_agent: 'Call', field_agent: 'Field', team_lead: 'Team Lead' };
/** How many people the card lists before "and N more on the live board". */
export const WHO_SHOWN = 12;
/** The board moves every few seconds; the card asks again this often. */
const WHO_POLL_MS = 15_000;

/** Busy first, then free, then the ones to look at (idle, breaks, problems), then Start of day. */
const RANK: Record<string, number> = { on_call: 0, after_call_notes: 1, on_visit: 2, travelling: 3, available: 4, team_meeting: 5, training: 5, one_to_one: 5, short_break: 6, lunch: 6, idle: 7, system_problem: 8, start_of_day: 9 };

export function whoIsWorking(people: LiveRow[]): LiveRow[] {
  return people
    .filter((p) => ROLES.includes(p.staff.role) && !NOT_WORKING_STATUSES.includes(p.status))
    .map((p, i) => ({ p, i }))
    .sort((a, b) => (RANK[a.p.status] ?? 10) - (RANK[b.p.status] ?? 10) || a.i - b.i)
    .map((x) => x.p);
}

export function WhoIsDoingWhat() {
  const to = useScreenPath();
  const now = useNow(WHO_POLL_MS);
  const board = useQuery({ ...liveBoardQuery, refetchInterval: WHO_POLL_MS, refetchIntervalInBackground: false });
  const all = (board.data?.people ?? []).filter((p) => ROLES.includes(p.staff.role));
  const working = whoIsWorking(all);
  const shown = working.slice(0, WHO_SHOWN);
  const count = (pred: (p: LiveRow) => boolean) => working.filter(pred).length;
  const chips: [string, number, Parameters<typeof StatusPill>[0]['tone']][] = [
    ['on a call', count((p) => p.status === 'on_call' || p.status === 'after_call_notes'), 'info'],
    ['on a visit', count((p) => p.status === 'on_visit' || p.status === 'travelling'), 'info'],
    ['active', count((p) => p.status === 'available'), 'good'],
    ['on a break', count((p) => BREAK_STATUSES.includes(p.status)), 'warn'],
    ['idle', count((p) => p.status === 'idle'), 'warn'],
    ['not in yet', all.filter((p) => p.status === 'not_logged_in').length, 'danger'],
  ];

  return (
    <div data-testid="ceo-who">
      <Card title="Who's doing what now" icon="attendance" tone="royal" aside={<Link to={to('C-Att-Live')}>Full live board →</Link>}>
        {board.isError ? (
          <ErrorState error={board.error} onRetry={() => void board.refetch()} compact />
        ) : board.isPending ? (
          <Skeleton height={72} />
        ) : (
          <>
            <div className="ceo-who__counts" aria-label="Right now in numbers">
              <StatusPill tone="blue">{working.length} signed in</StatusPill>
              {chips
                .filter(([, n]) => n > 0)
                .map(([label, n, tone]) => (
                  <StatusPill key={label} tone={tone}>
                    {n} {label}
                  </StatusPill>
                ))}
            </div>
            <CountsLine>{HOME_COUNTS.who}</CountsLine>
            {shown.length === 0 ? (
              <p className="ceo-sub">Nobody is signed in right now.</p>
            ) : (
              <ul className="ceo-who__list" aria-label="Who is doing what">
                {shown.map((p) => (
                  <li className="ceo-who__row" key={p.staff.id} data-staff={p.staff.code}>
                    <Link className="ceo-who__name" to={to('C-Att-Person', { staffId: p.staff.id })} title={`${p.staff.name} · ${p.staff.code}`}>
                      {p.staff.name}
                    </Link>
                    <span className="ceo-who__role">{ROLE_SHORT[p.staff.role] ?? p.staff.role}</span>
                    <span className="ceo-who__now">
                      <StatusPill tone={p.overBreak ? 'danger' : BUSY_STATUSES.includes(p.status) ? 'info' : liveLabel(p.status).tone}>{rightNow(p, now)}</StatusPill>
                      {p.atBusiness &&
                        (p.atBusiness.id ? (
                          <Link className="ceo-who__where" to={to('C-Business', { id: p.atBusiness.id })}>
                            at {p.atBusiness.name}
                          </Link>
                        ) : (
                          <span className="ceo-who__where">at {p.atBusiness.name}</span>
                        ))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {working.length > shown.length && (
              <p className="ceo-sub" style={{ marginTop: 8 }}>
                <Link to={to('C-Att-Live')}>and {working.length - shown.length} more on the live board →</Link>
              </p>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
