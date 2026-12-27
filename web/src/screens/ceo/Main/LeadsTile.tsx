import { Link } from 'react-router-dom';
import { HOME_COUNTS } from '../../../i18n/tileWords';
import { scoreboardText as sb } from '../../../i18n/scoreboard';
import type { Period } from '../../../lib/period';
import { useScreenPath } from '../../../portals/PortalContext';
import { CountsLine } from '../_kit/CountsLine';
import { waitText } from './LeadsDetail';
import type { NeedsUsNow } from './scoreboardTypes';
import './LeadsTile.css';

/**
 * The "Needs us now" strip on the CEO Home (owner, 27 Dec 2026), above the section 1 tiles (Section1Tiles.tsx).
 * Counts of people only: no rupees and no phone numbers. Every number is a link that opens the list of exactly those people.
 *   chats waiting + missed calls not called back - in both = people waiting (all days)
 */
const fmt = (n: number) => n.toLocaleString('en-IN');

export function NeedsUsNowStrip({ needs, period, now }: { needs: NeedsUsNow; period: Period; now: Date }) {
  const to = useScreenPath();
  const open = (kind: 'all' | 'chat' | 'missed' | 'both') => `${to('C-Contacted')}?from=${period.from}&to=${period.to}&needs=${kind}`;
  return (
    <section className="ceo-needs" aria-labelledby="h8-needs-title" data-testid="h8-needs">
      <div className="ceo-needs__head">
        <span className="ceo-needs__title" id="h8-needs-title">
          {sb('sb10.needsTitle')} · {sb('sb10.needsAllDays')}
        </span>
        <Link to={open('all')} className="ceo-needs__total" data-testid="h8-needs-total" aria-label={sb('sb10.needsOpen', { n: needs.total })}>
          {fmt(needs.total)}
        </Link>
      </div>
      <p className="ceo-needs__sum" data-testid="h8-needs-sum">
        <Link to={open('chat')} data-testid="h8-needs-chats">
          {sb('sb10.chatsWaiting', { n: fmt(needs.chats) })}
        </Link>
        {' + '}
        <Link to={open('missed')} data-testid="h8-needs-missed">
          {sb('sb10.missedNotCalledBack', { n: fmt(needs.missedCalls) })}
        </Link>
        {' − '}
        <Link to={open('both')} data-testid="h8-needs-both">
          {sb('sb10.inBoth', { n: fmt(needs.both) })}
        </Link>
      </p>
      <p className="ceo-needs__note">{needs.total && needs.oldestSince ? sb('sb10.needsOldest', { wait: waitText(needs.oldestSince, now) }) : sb('sb10.needsNone')}</p>
      <CountsLine>{HOME_COUNTS.needsNow}</CountsLine>
    </section>
  );
}
