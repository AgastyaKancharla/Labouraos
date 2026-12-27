import { Link } from 'react-router-dom';
import { ChartTip, useChartTip } from '../../../components/charts/ChartTip';
import { scoreboardText as sb, type ScoreboardKey } from '../../../i18n/scoreboard';
import type { LeadAgeGroup, LeadBreakdown, LeadSource } from './scoreboardTypes';
import './LeadsDetail.css';

/**
 * The box under the eight numbers when the CEO taps Leads or Could not close (owner, 23 Dec 2026): how many people, how many
 * touched and not touched, how long ago they first reached us, how, and what they want. Every line says in plain words what it
 * counts. Counts of people only: no rupees and no phone numbers.
 */

const AGE_ORDER: LeadAgeGroup[] = ['today', 'yesterday', 'days_2_7', 'older'];
const SOURCE_ORDER: LeadSource[] = ['chat', 'missed_call', 'answered_call'];

/** "35 min", "5 hours", "9 days": how long the longest-waiting person has waited. */
export function waitText(sinceIso: string, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(sinceIso).getTime()) / 60_000));
  if (minutes < 60) return sb('sb8.waitMinutes', { n: Math.max(1, minutes) });
  const hours = Math.round(minutes / 60);
  if (hours < 48) return sb('sb8.waitHours', { n: hours });
  return sb('sb8.waitDays', { n: Math.round(hours / 24) });
}

function Section({ title, what, children, testId }: { title: string; what: string; children: React.ReactNode; testId: string }) {
  return (
    <div className="ld-section" data-testid={testId}>
      <h4>{title}</h4>
      <p className="ld-what">{what}</p>
      {children}
    </div>
  );
}

export function LeadsDetail({ kind, data, range, newLeads, now, listHref, onClose }: {
  kind: 'leads' | 'not-closed';
  data: LeadBreakdown;
  /** "1–23 Dec" */
  range: string;
  newLeads?: number;
  now: Date;
  listHref: string;
  onClose: () => void;
}) {
  const id = kind === 'leads' ? 'h8-detail-leads' : 'h8-detail-not-closed';
  const touchedPct = data.total ? (data.touched / data.total) * 100 : 0;
  const tradeRows = data.byTrade.trades;
  const tip = useChartTip();
  return (
    <section className="ld-box" id={id} data-testid={id} aria-label={sb(kind === 'leads' ? 'sb8.leadsTitle' : 'sb8.notClosedTitle', { range })}>
      <div className="ld-head">
        <div>
          <h3 className="ld-title">{sb(kind === 'leads' ? 'sb8.leadsTitle' : 'sb8.notClosedTitle', { range })}</h3>
          <p className="ld-what">{kind === 'leads' ? sb('sb8.leadsWhat', { new: newLeads ?? 0 }) : sb('sb8.notClosedWhat')}</p>
        </div>
        <button type="button" className="btn" onClick={onClose}>
          {sb('sb8.close')}
        </button>
      </div>

      <div data-testid="ld-touched">
        <div className="ld-bar" role="img" aria-label={sb('sb8.touchedBar')} data-touched={data.touched} data-not-touched={data.notTouched}>
          <span
            className="ld-bar__touched"
            style={{ width: `${touchedPct}%` }}
            {...tip.bind('touched', { label: sb('sb8.touched'), lines: [{ name: sb('sb8.touched'), value: String(data.touched), meaning: sb('sb8.touchedWhat') }] }, { at: 'pointer' })}
          />
          <span
            className="ld-bar__not"
            style={{ width: `${data.total ? 100 - touchedPct : 0}%` }}
            {...tip.bind('not', { label: sb('sb8.notTouched'), lines: [{ name: sb('sb8.notTouched'), value: String(data.notTouched), meaning: sb('sb8.notTouchedWhat') }] }, { at: 'pointer' })}
          />
        </div>
        <ChartTip tip={tip.shown} />
        <ul className="ld-legend">
          <li>
            <i className="ld-dot ld-bar__touched" />
            <span>
              <strong>
                {sb('sb8.touched')} {data.touched}
              </strong>
              <br />
              <span className="ld-what">{sb('sb8.touchedWhat')}</span>
            </span>
          </li>
          <li>
            <i className="ld-dot ld-bar__not" />
            <span>
              <strong>
                {sb('sb8.notTouched')} {data.notTouched}
              </strong>
              <br />
              <span className="ld-what">{sb('sb8.notTouchedWhat')}</span>
            </span>
          </li>
        </ul>
      </div>

      <div className={data.needsUsNow.count ? 'ld-needs' : 'ld-needs ld-needs--none'} data-testid="ld-needs">
        <strong>{sb('sb8.needsNow')}</strong>
        <br />
        {data.needsUsNow.count && data.needsUsNow.oldestWaitingSince
          ? sb('sb8.needsNowSome', { count: data.needsUsNow.count, wait: waitText(data.needsUsNow.oldestWaitingSince, now) })
          : sb('sb8.needsNowNone')}
      </div>

      <Section title={sb('sb8.ageTitle')} what={sb('sb8.ageWhat')} testId="ld-age">
        <table className="ld-table">
          <thead>
            <tr>
              <th scope="col">{sb('sb8.ageGroup')}</th>
              <th scope="col">{sb('sb8.people')}</th>
              <th scope="col">{sb('sb8.touched')}</th>
              <th scope="col">{sb('sb8.notTouched')}</th>
            </tr>
          </thead>
          <tbody>
            {AGE_ORDER.map((g) => {
              const row = data.byAge.find((a) => a.group === g) ?? { group: g, total: 0, touched: 0, notTouched: 0 };
              return (
                <tr key={g} data-group={g}>
                  <th scope="row">{sb(`sb8.age.${g}` as ScoreboardKey)}</th>
                  <td>{row.total}</td>
                  <td>{row.touched}</td>
                  <td>{row.notTouched}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>

      <Section title={sb('sb8.sourceTitle')} what={sb('sb8.sourceWhat')} testId="ld-source">
        <ul className="ld-list">
          {SOURCE_ORDER.map((s) => (
            <li key={s} data-source={s}>
              <span>{sb(`sb8.source.${s}` as ScoreboardKey)}</span>
              <strong>{data.bySource.find((x) => x.source === s)?.count ?? 0}</strong>
            </li>
          ))}
        </ul>
      </Section>

      <Section title={sb('sb8.typeTitle')} what={sb('sb8.typeWhat')} testId="ld-type">
        <ul className="ld-list">
          <li data-type="jobSeeker">
            <span>{sb('sb8.type.jobSeeker')}</span>
            <strong>{data.byType.jobSeeker}</strong>
          </li>
          <li data-type="business">
            <span>{sb('sb8.type.business')}</span>
            <strong>{data.byType.business}</strong>
          </li>
          <li data-type="notKnown">
            <span>{sb('sb8.notKnown')}</span>
            <strong>{data.byType.notKnown}</strong>
          </li>
        </ul>
      </Section>

      <Section title={sb('sb8.tradeTitle')} what={sb('sb8.tradeWhat')} testId="ld-trade">
        <ul className="ld-list">
          {tradeRows.map((t) => (
            <li key={t.trade} data-trade={t.trade}>
              <span>{t.trade}</span>
              <strong>{t.count}</strong>
            </li>
          ))}
          <li data-trade="">
            <span>{sb('sb8.notKnown')}</span>
            <strong>{data.byTrade.notKnown}</strong>
          </li>
        </ul>
      </Section>

      <Link to={listHref} data-testid="ld-open-list">
        {sb('sb8.openList')}
      </Link>
    </section>
  );
}
