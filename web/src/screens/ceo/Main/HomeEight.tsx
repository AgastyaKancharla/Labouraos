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
import type { CcMoney, CcVerticals } from './useCommandCenter';
import { LeadsDetail } from './LeadsDetail';
import './LeadsDetail.css';
import type { ScoreboardData } from './Scoreboard';

type Q<T> = Pick<UseQueryResult<T>, 'data' | 'isPending' | 'isError'>;

/**
 * The CEO's Home numbers (owner, 23 Dec 2026): the days chosen at the top of the page rule every one of them, and each opens the page behind it.
 * Six come from the CEO scoreboard; the rest come from the Command Center answers already on the page (27 Dec 2026: calls we made and
 * calls to us apart, the missed calls waiting as one number of people, staff as "3 of 5", and the bank money not linked yet).
 * Leads and Could not close open a detail box under the row instead (touched, not touched, age, how they came, what they want).
 * It replaced the old Scoreboard and the four "Today" tiles (the switch ceo_new_menu is gone); everything else on Home stays.
 */
export function HomeEight({ verticals, today, period, money }: { verticals: Q<CcVerticals>; today: { hr: Q<HrToday> }; period: Period; money?: Q<CcMoney> }) {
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
  const bank = money?.data?.bankNotLinked;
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
    // CEO and Finance only (the Home is the CEO's): money in the bank that is not tied to a person yet. It opens the CEO's Money page,
    // where the credits are listed; Finance's own Money today opens its Match screen.
    ...(bank ? [{ id: 'bank-not-linked', label: sb('sb8.bankNotLinked'), value: formatINR(bank.paise), foot: sb('sb8.bankNotLinkedFoot', { count: bank.count }), screen: 'C-Payments' }] : []),
    {
      id: 'calls-made',
      label: sb('sb8.callsMade'),
      value: v?.callCenter.callsMade,
      foot: v ? sb('sb8.callsMadeFoot', { pickedUp: v.callCenter.madePickedUp, percent: v.callCenter.connectPercent }) : '',
      screen: 'C-CallCenter',
    },
    {
      id: 'calls-to-us',
      label: sb('sb8.callsToUs'),
      value: v?.callCenter.incomingPickedUp,
      foot: v ? sb('sb8.callsToUsFoot', { people: v.callCenter.missedPeople, rings: v.callCenter.missedRings }) : '',
      screen: 'C-CallCenter',
    },
    { id: 'missed-waiting', label: sb('sb8.missedWaiting'), value: v?.callCenter.missedWaiting, foot: v ? sb('sb8.missedWaitingFoot') : '', screen: 'C-CallCenter' },
    {
      id: 'staff',
      label: period.preset === 'today' ? sb('sb8.staffToday') : sb('sb8.staffPeriod'),
      value: v?.staffStarted ? sb('sb8.staffValue', { started: v.staffStarted.started, expected: v.staffStarted.expected }) : staff?.signedIn,
      foot: v?.staffStarted || staff ? (period.preset === 'today' && staff ? sb('sb8.staffFootToday', { onLeave: staff.onLeave, notIn: staff.notIn }) : sb('sb8.staffFootPeriod')) : '',
      screen: 'C-Att-Live',
    },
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
      {open && detail && <LeadsDetail kind={open} data={detail} range={range} newLeads={d?.newLeads} now={now} listHref={to('CO-LeadsToday')} onClose={() => setOpen(null)} />}
      {open && d && !detail && <p role="status">{sb('sb8.detailMissing')}</p>}
    </section>
  );
}
