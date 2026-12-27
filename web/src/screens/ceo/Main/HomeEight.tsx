import { useState } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { BANK_WORDS, HOME_COUNTS } from '../../../i18n/tileWords';
import { scoreboardText as sb } from '../../../i18n/scoreboard';
import { api } from '../../../lib/api/client';
import { formatINR } from '../../../lib/format/money';
import { periodRangeLabel, type Period } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import type { HrToday } from '../../hr/_kit/today';
import { CountsLine } from '../_kit/CountsLine';
import type { CcMoney, CcVerticals } from './useCommandCenter';
import { LeadsDetail } from './LeadsDetail';
import { NeedsUsNowStrip } from './LeadsTile';
import { Section1Tiles, TILE_TITLE, type TileId } from './Section1Tiles';
import './LeadsDetail.css';
import type { ScoreboardData } from './scoreboardTypes';

type Q<T> = Pick<UseQueryResult<T>, 'data' | 'isPending' | 'isError'>;

/** What each tile's numbers count: shown in the box a tile opens, never on the tile (owner, 27 Dec 2026). */
const COUNTS: Record<TileId, string[]> = {
  leads: [HOME_COUNTS.contacted, HOME_COUNTS.leadsAnswered, HOME_COUNTS.leadsWhatsapp, HOME_COUNTS.leadsCalls, HOME_COUNTS.leadsCalledBack, HOME_COUNTS.leadsBoth, HOME_COUNTS.leadsCheck],
  'job-seekers': [HOME_COUNTS.s1JobSeekers],
  businesses: [HOME_COUNTS.s1Businesses],
  money: [HOME_COUNTS.moneyReceived, HOME_COUNTS.bankNotLinked],
  chats: [HOME_COUNTS.s1Chats],
  calls: [HOME_COUNTS.s1Calls],
  staff: [HOME_COUNTS.staff],
};

/**
 * The top of the CEO's Home (owner): the "Needs us now" strip and section 1, the seven tiles he locked on 27 Dec 2026
 * (Section1Tiles.tsx). The days chosen at the top of the page rule them. Tapping a tile opens the box under the grid: what its
 * numbers count and, for Leads, the full picture (answered or not, age, how they came, what they want).
 */
export function HomeEight({ verticals, today, period, money }: { verticals: Q<CcVerticals>; today: { hr: Q<HrToday> }; period: Period; money?: Q<CcMoney> }) {
  const to = useScreenPath();
  const now = useNow(60_000);
  const [open, setOpen] = useState<TileId | null>(null);
  const range = periodRangeLabel(period);
  const board = useQuery({
    queryKey: ['ceo-scoreboard', period.from, period.to],
    queryFn: () => api.get<ScoreboardData>('/ceo/scoreboard', { query: { from: period.from, to: period.to } }),
  });
  const d = board.data;
  const v = verticals.data;
  const eyebrow =
    period.preset === 'today'
      ? sb('sb8.eyebrowToday')
      : period.preset === 'custom'
        ? sb('sb8.eyebrowCustom', { range })
        : sb('sb8.eyebrowRange', { when: sb(period.preset === 'week' ? 'sb8.when.week' : 'sb8.when.month'), range });
  const detail = d?.leadsDetail;
  // Each rupee once: what is probably in Money received already (paid outside) is left out of "not linked" on the tile
  // and explained here, in the box the Money tile opens.
  const bank = money?.data?.bankNotLinked;
  const counted = bank?.probablyCountedPaise ?? 0;
  const bankLines = bank
    ? [
        counted > 0 ? BANK_WORDS.probably(formatINR(counted)) : null,
        bank.totalPaise !== undefined ? BANK_WORDS.split(formatINR(bank.totalPaise), formatINR(bank.linkedPaise ?? 0), formatINR(counted), formatINR(bank.paise - counted)) : null,
      ].filter((line): line is string => line !== null)
    : [];
  const list = `${to('C-Contacted')}?from=${period.from}&to=${period.to}`;
  return (
    <section className="lb-section" aria-labelledby="cc-home-eight" data-testid="ceo-home-eight">
      <div className="eyebrow" id="cc-home-eight">
        {eyebrow}
      </div>
      {board.isError && <p role="alert">{sb('sb.error')}</p>}
      {d?.needsUsNow && <NeedsUsNowStrip needs={d.needsUsNow} period={period} now={now} />}
      <Section1Tiles
        period={period}
        open={open}
        onToggle={(id) => setOpen(open === id ? null : id)}
        data={{
          leads: d?.leadsBox,
          section1: d?.section1,
          moneyPaise: d?.revenueTodayPaise,
          bank: money?.data?.bankNotLinked,
          calls: v?.callCenter,
          staffStarted: v?.staffStarted,
          signedIn: today.hr.data?.attendance?.signedIn,
        }}
      />
      {open && (
        <div className="s1-box" id="h8-tile-box" data-testid="h8-tile-box">
          <strong>{sb(TILE_TITLE[open])}</strong>
          {COUNTS[open].map((line) => (
            <CountsLine key={line}>{line}</CountsLine>
          ))}
          {open === 'money' && bankLines.map((line) => <p key={line}>{line}</p>)}
          {open === 'leads' && (d?.leadsBox?.contactedBefore ?? 0) > 0 && (
            <p data-testid="h8-leads-before">
              <Link to={`${list}&novelty=came_before`}>{sb('sb10.contactedBefore', { n: (d?.leadsBox?.contactedBefore ?? 0).toLocaleString('en-IN') })}</Link>
            </p>
          )}
          {open === 'leads' && detail && <LeadsDetail kind="leads" data={detail} range={range} now={now} listHref={list} onClose={() => setOpen(null)} />}
          {open === 'leads' && d && !detail && <p role="status">{sb('sb8.detailMissing')}</p>}
        </div>
      )}
    </section>
  );
}
