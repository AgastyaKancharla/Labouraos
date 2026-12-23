import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { scoreboardText as sb } from '../../../i18n/scoreboard';
import { api } from '../../../lib/api/client';
import { istDateKey } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import type { HrToday } from '../../hr/_kit/today';
import type { CcVerticals } from './useCommandCenter';
import type { ScoreboardData } from './Scoreboard';

type Q<T> = Pick<UseQueryResult<T>, 'data' | 'isPending' | 'isError'>;

/**
 * The CEO's new Home (owner, 23 Dec 2026, switch ceo_new_menu): eight numbers for today, each opening the page behind it.
 * Nothing new is counted: six come from the CEO scoreboard and two from the Command Center answers already on the page.
 * The Scoreboard and the four "Today" tiles it replaces show these same numbers; everything else on Home stays.
 */
export function HomeEight({ verticals, today }: { verticals: Q<CcVerticals>; today: { hr: Q<HrToday> } }) {
  const to = useScreenPath();
  const now = useNow(60_000);
  const date = istDateKey(now);
  const board = useQuery({ queryKey: ['ceo-scoreboard', date], queryFn: () => api.get<ScoreboardData>('/ceo/scoreboard', { query: { date } }) });
  const d = board.data;
  const v = verticals.data;
  const staff = today.hr.data?.attendance ?? null;
  const tiles: Array<{ id: string; label: string; value: string | number | undefined; foot: string; screen: string }> = [
    { id: 'leads', label: sb('sb.leads'), value: d?.leads, foot: d ? sb('sb.leadsFoot', { new: d.newLeads }) : '', screen: 'CO-LeadsToday' },
    { id: 'closed', label: sb('sb.closed'), value: d?.closed, foot: sb('sb.closedFoot'), screen: 'JobSeekers' },
    { id: 'not-closed', label: sb('sb.couldNotClose'), value: d?.couldNotClose, foot: sb('sb.couldNotCloseFoot'), screen: 'CO-LeadsToday' },
    { id: 'onboarded', label: sb('sb.onboarded'), value: d?.businessesOnboarded, foot: sb('sb.onboardedFoot'), screen: 'C-Businesses' },
    { id: 'staffed', label: sb('sb.staffed'), value: d?.businessesStaffed, foot: sb('sb.staffedFoot'), screen: 'C-Placements' },
    { id: 'revenue', label: sb('sb.revenue'), value: d ? formatINR(d.revenueTodayPaise) : undefined, foot: sb('sb.revenueFoot'), screen: 'C-Reports' },
    { id: 'calls', label: 'Calls today', value: v?.callCenter.callsToday, foot: v ? `${v.callCenter.connectPercent}% connected · ${v.callCenter.missedToReturn} missed to call back` : '', screen: 'C-CallCenter' },
    { id: 'staff', label: 'Staff today', value: staff?.signedIn, foot: staff ? `${staff.onLeave} on leave · ${staff.notIn} not in yet` : '', screen: 'C-Att-Live' },
  ];
  return (
    <section className="lb-section" aria-labelledby="cc-home-eight" data-testid="ceo-home-eight">
      <div className="eyebrow" id="cc-home-eight">
        Today in eight numbers
      </div>
      {board.isError && <p role="alert">{sb('sb.error')}</p>}
      <div className="ceo-minis">
        {tiles.map((tile) => (
          <Link key={tile.id} to={to(tile.screen)} className="stage ceo-stage-link" data-testid={`h8-${tile.id}`}>
            <span className="ceo-stage-label">{tile.label}</span>
            <span className="num-l">{tile.value ?? '—'}</span>
            <span className="ceo-stage-foot">{tile.foot}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
