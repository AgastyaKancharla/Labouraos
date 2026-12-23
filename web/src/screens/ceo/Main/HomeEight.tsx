import { useState } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { scoreboardText as sb } from '../../../i18n/scoreboard';
import { api } from '../../../lib/api/client';
import { formatINR } from '../../../lib/format/money';
import { periodRangeLabel, type Period } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import type { HrToday } from '../../hr/_kit/today';
import type { CcVerticals } from './useCommandCenter';
import { LeadsDetail } from './LeadsDetail';
import './LeadsDetail.css';
import type { ScoreboardData } from './Scoreboard';

type Q<T> = Pick<UseQueryResult<T>, 'data' | 'isPending' | 'isError'>;

/**
 * The CEO's new Home (owner, 23 Dec 2026, switch ceo_new_menu): eight numbers for the days chosen at the top of the page, each opening the page behind it.
 * Nothing new is counted: six come from the CEO scoreboard and two from the Command Center answers already on the page.
 * Leads and Could not close open a detail box under the row instead (touched, not touched, age, how they came, what they want).
 * The Scoreboard and the four "Today" tiles it replaces show these same numbers; everything else on Home stays.
 */
export function HomeEight({ verticals, today, period }: { verticals: Q<CcVerticals>; today: { hr: Q<HrToday> }; period: Period }) {
  const to = useScreenPath();
  const now = useNow(60_000);
  const [open, setOpen] = useState<'leads' | 'not-closed' | null>(null);
  const range = periodRangeLabel(period);
  const board = useQuery({
    queryKey: ['ceo-scoreboard', period.from, period.to],
    queryFn: () => api.get<ScoreboardData>('/ceo/scoreboard', { query: { from: period.from, to: period.to } }),
  });
  const d = board.data;
  const v = verticals.data;
  const staff = today.hr.data?.attendance ?? null;
  const eyebrow =
    period.preset === 'today'
      ? sb('sb8.eyebrowToday')
      : period.preset === 'custom'
        ? sb('sb8.eyebrowCustom', { range })
        : sb('sb8.eyebrowRange', { when: sb(period.preset === 'week' ? 'sb8.when.week' : 'sb8.when.month'), range });
  const leadsDetail = d?.leadsDetail;
  const notClosedDetail = d?.couldNotCloseDetail;
  const tiles: Array<{ id: string; label: string; value: string | number | undefined; foot: string; screen: string; opens?: 'leads' | 'not-closed' }> = [
    {
      id: 'leads',
      label: sb('sb.leads'),
      value: d?.leads,
      foot: d ? (leadsDetail ? sb('sb8.leadsFoot', { touched: leadsDetail.touched, notTouched: leadsDetail.notTouched }) : sb('sb.leadsFoot', { new: d.newLeads })) : '',
      screen: 'CO-LeadsToday',
      opens: 'leads',
    },
    { id: 'closed', label: sb('sb.closed'), value: d?.closed, foot: sb('sb8.closedFoot'), screen: 'JobSeekers' },
    {
      id: 'not-closed',
      label: sb('sb.couldNotClose'),
      value: d?.couldNotClose,
      foot: notClosedDetail ? sb('sb8.notClosedFoot', { notTouched: notClosedDetail.notTouched }) : sb('sb.couldNotCloseFoot'),
      screen: 'CO-LeadsToday',
      opens: 'not-closed',
    },
    { id: 'onboarded', label: sb('sb.onboarded'), value: d?.businessesOnboarded, foot: sb('sb8.onboardedFoot'), screen: 'C-Businesses' },
    { id: 'staffed', label: sb('sb.staffed'), value: d?.businessesStaffed, foot: sb('sb8.staffedFoot'), screen: 'C-Placements' },
    { id: 'revenue', label: sb('sb.revenue'), value: d ? formatINR(d.revenueTodayPaise) : undefined, foot: sb('sb8.revenueFoot'), screen: 'C-Reports' },
    { id: 'calls', label: 'Calls today', value: v?.callCenter.callsToday, foot: v ? `${v.callCenter.connectPercent}% connected · ${v.callCenter.missedToReturn} missed to call back` : '', screen: 'C-CallCenter' },
    { id: 'staff', label: 'Staff today', value: staff?.signedIn, foot: staff ? `${staff.onLeave} on leave · ${staff.notIn} not in yet` : '', screen: 'C-Att-Live' },
  ];
  const detail = open === 'leads' ? leadsDetail : open === 'not-closed' ? notClosedDetail : undefined;
  return (
    <section className="lb-section" aria-labelledby="cc-home-eight" data-testid="ceo-home-eight">
      <div className="eyebrow" id="cc-home-eight">
        {eyebrow}
      </div>
      {board.isError && <p role="alert">{sb('sb.error')}</p>}
      <div className="ceo-minis">
        {tiles.map((tile) =>
          tile.opens ? (
            <button
              key={tile.id}
              type="button"
              className="stage ceo-stage-link ceo-stage-btn"
              data-testid={`h8-${tile.id}`}
              aria-expanded={open === tile.opens}
              aria-controls={tile.opens === 'leads' ? 'h8-detail-leads' : 'h8-detail-not-closed'}
              onClick={() => setOpen(open === tile.opens ? null : (tile.opens as 'leads' | 'not-closed'))}
            >
              <span className="ceo-stage-label">{tile.label}</span>
              <span className="num-l">{tile.value ?? '—'}</span>
              <span className="ceo-stage-foot">{tile.foot}</span>
              <span className="ceo-stage-foot">{sb('sb8.tapToOpen')}</span>
            </button>
          ) : (
            <Link key={tile.id} to={to(tile.screen)} className="stage ceo-stage-link" data-testid={`h8-${tile.id}`}>
              <span className="ceo-stage-label">{tile.label}</span>
              <span className="num-l">{tile.value ?? '—'}</span>
              <span className="ceo-stage-foot">{tile.foot}</span>
            </Link>
          ),
        )}
      </div>
      {period.preset !== 'today' && <p className="ld-what">{sb('sb8.callsStaffNote')}</p>}
      {open && detail && <LeadsDetail kind={open} data={detail} range={range} newLeads={d?.newLeads} now={now} listHref={to('CO-LeadsToday')} onClose={() => setOpen(null)} />}
      {open && d && !detail && <p role="status">{sb('sb8.detailMissing')}</p>}
    </section>
  );
}
