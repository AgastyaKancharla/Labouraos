import { Link } from 'react-router-dom';
import { HOME_COUNTS } from '../../../i18n/tileWords';
import { scoreboardText as sb } from '../../../i18n/scoreboard';
import type { Period } from '../../../lib/period';
import { useScreenPath } from '../../../portals/PortalContext';
import { CountsLine } from '../_kit/CountsLine';
import { waitText } from './LeadsDetail';
import type { LeadsBox, NeedsUsNow } from './scoreboardTypes';
import './LeadsTile.css';

/**
 * The "Needs us now" strip and the "Leads" tile on the CEO Home (owner, 27 Dec 2026). The tile used to be "People who contacted us".
 * Counts of people only: no rupees and no phone numbers.
 *
 * Every number is a link that opens the list of exactly those people (GET /ceo/scoreboard/contacts, the same function counts and
 * lists, so a number equals its list). The sums are written out with the real numbers so the CEO can add them up himself:
 *   Needs us now:  chats waiting + missed calls not called back - in both = people waiting (all days)
 *   Leads check:   WhatsApp + Calls - WhatsApp and call = Leads
 * Kept in its own file so the Home hot spot (HomeEight.tsx) only mounts it.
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

function Row({ label, value, href, testId, sub, tone }: { label: string; value: number; href: string; testId: string; sub?: boolean; tone?: 'warn' }) {
  return (
    <li className={`ceo-leads__row${sub ? ' ceo-leads__row--sub' : ''}${tone ? ` ceo-leads__row--${tone}` : ''}`}>
      <Link to={href} data-testid={testId} aria-label={`${label} ${fmt(value)}`}>
        <span>{label}</span>
        <strong>{fmt(value)}</strong>
      </Link>
    </li>
  );
}

export function LeadsTile({ box, period, detailOpen, onToggleDetail }: { box: LeadsBox; period: Period; detailOpen: boolean; onToggleDetail: () => void }) {
  const to = useScreenPath();
  const list = (filter: string) => `${to('C-Contacted')}?from=${period.from}&to=${period.to}${filter ? `&${filter}` : ''}`;
  const { whatsapp, calls, funnel } = box;
  const steps = [
    { id: 'leads', value: funnel.leads, filter: '' },
    { id: 'registered', value: funnel.registered, filter: 'step=registered' },
    { id: 'paid', value: funnel.paid, filter: 'step=paid' },
    { id: 'meeting', value: funnel.meeting, filter: 'step=meeting' },
    { id: 'selected', value: funnel.selected, filter: 'step=selected' },
    { id: 'joined', value: funnel.joined, filter: 'step=joined' },
  ] as const;
  return (
    <section className="ceo-leads" aria-labelledby="h8-leads-title" data-testid="h8-leads-box">
      <div className="ceo-leads__label" id="h8-leads-title">
        {sb('sb10.leadsTitle')}
      </div>
      <div className="ceo-leads__big">
        <Link to={list('')} className="num-l" data-testid="h8-leads-total" aria-label={`${sb('sb10.leadsTitle')} ${fmt(box.leads)}`}>
          {fmt(box.leads)}
        </Link>
        <span className="ceo-leads__answered" data-testid="h8-leads-answered-line">
          <Link to={list('state=answered')} data-testid="h8-leads-answered">
            {sb('sb10.answered', { n: fmt(box.answered) })}
          </Link>
          {' / '}
          <Link to={list('state=waiting')} data-testid="h8-leads-not-answered">
            {sb('sb10.notAnswered', { n: fmt(box.notAnswered) })}
          </Link>
        </span>
      </div>
      <CountsLine>{HOME_COUNTS.contacted}</CountsLine>
      <CountsLine>{HOME_COUNTS.leadsAnswered}</CountsLine>
      {box.contactedBefore > 0 && (
        <p className="ceo-leads__before" data-testid="h8-leads-before">
          <Link to={list('novelty=came_before')}>{sb('sb10.contactedBefore', { n: fmt(box.contactedBefore) })}</Link>
        </p>
      )}

      <ul className="ceo-leads__lines">
        <Row label={sb('sb10.whatsapp')} value={whatsapp.total} href={list('line=whatsapp')} testId="h8-leads-whatsapp" />
        <Row label={sb('sb8.touched')} value={whatsapp.answered} href={list('line=wa_answered')} testId="h8-leads-wa-answered" sub />
        <Row label={sb('sb8.notTouched')} value={whatsapp.notAnswered} href={list('line=wa_waiting')} testId="h8-leads-wa-waiting" sub tone="warn" />
      </ul>
      <CountsLine>{HOME_COUNTS.leadsWhatsapp}</CountsLine>

      <ul className="ceo-leads__lines">
        <Row label={sb('sb10.calls')} value={calls.total} href={list('line=calls')} testId="h8-leads-calls" />
        <Row label={sb('sb10.missed')} value={calls.missed} href={list('line=missed')} testId="h8-leads-missed" sub />
        <Row label={sb('sb10.calledBack')} value={calls.calledBack} href={list('line=called_back')} testId="h8-leads-called-back" sub />
        <Row label={sb('sb10.notCalledBack')} value={calls.notCalledBack} href={list('line=not_called_back')} testId="h8-leads-not-called-back" sub tone="warn" />
        <Row label={sb('sb10.pickedUp')} value={calls.pickedUp} href={list('line=picked_up')} testId="h8-leads-picked-up" sub />
      </ul>
      <CountsLine>{HOME_COUNTS.leadsCalls}</CountsLine>
      <CountsLine>{HOME_COUNTS.leadsCalledBack}</CountsLine>

      <ul className="ceo-leads__lines">
        <Row label={sb('sb10.both')} value={box.both} href={list('line=both')} testId="h8-leads-both" />
      </ul>
      <CountsLine>{HOME_COUNTS.leadsBoth}</CountsLine>

      <p className="ceo-leads__check" data-testid="h8-leads-check" title={sb('sb10.checkWho')}>
        {sb('sb10.check', {
          whatsapp: fmt(whatsapp.total),
          calls: fmt(calls.total),
          both: fmt(box.both),
          leads: fmt(box.leads),
        })}
      </p>
      <CountsLine>{HOME_COUNTS.leadsCheck}</CountsLine>

      <div className="ceo-leads__funnel" data-testid="h8-leads-funnel">
        <span className="ceo-leads__funnel-title">{sb('sb10.funnel')}</span>
        <ol>
          {steps.map((step) => (
            <li key={step.id}>
              <Link to={list(step.filter)} data-testid={`h8-leads-step-${step.id}`} aria-label={`${sb(`sb10.step.${step.id}`)} ${fmt(step.value)}`}>
                {sb(`sb10.step.${step.id}`)} {fmt(step.value)}
              </Link>
            </li>
          ))}
        </ol>
      </div>
      <CountsLine>{HOME_COUNTS.leadsFunnel}</CountsLine>

      <button type="button" className="btn ceo-leads__detail" data-testid="h8-leads-detail" aria-expanded={detailOpen} aria-controls="h8-detail-leads" onClick={onToggleDetail}>
        {sb('sb8.tapToOpen')}
      </button>
    </section>
  );
}
