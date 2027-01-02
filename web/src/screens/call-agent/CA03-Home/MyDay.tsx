import { useState } from 'react';
import { shownTarget, shownValue, useScorecards, type ScorecardMetric } from '../../../scorecards/Scorecards';
import { durationHM } from '../_lib/format';
import { useMyDay, type MyDayRange } from './api';

const RANGES: Array<{ key: MyDayRange; word: string }> = [
  { key: 'today', word: 'Today' },
  { key: 'yesterday', word: 'Yesterday' },
  { key: 'week', word: 'This week' },
];

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="lb-h-tile-box" data-testid="day-tile">
      <div className="lbl">{label}</div>
      <div className="v">{value}</div>
      <div className="sub">{sub}</div>
    </div>
  );
}

/** "My day": the agent's own numbers. Counts only, never rupees. */
export function MyDayTiles() {
  const [range, setRange] = useState<MyDayRange>('today');
  const q = useMyDay(range);
  const d = q.data;
  const n = (v: number | undefined) => (v === undefined ? '—' : String(v));
  return (
    <section aria-label="My day" data-testid="my-day" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="lb-h-head">
        <h2 className="h2">My day</h2>
        <div role="group" aria-label="Which days" style={{ display: 'flex', gap: 6 }}>
          {RANGES.map((r) => (
            <button key={r.key} type="button" className={`tag ${range === r.key ? 'tb' : 'tn'} lb-ca-chip`} aria-pressed={range === r.key} onClick={() => setRange(r.key)}>
              {r.word}
            </button>
          ))}
        </div>
      </div>
      {q.isError ? (
        <p className="sub">Could not load your numbers. Try again in a minute.</p>
      ) : (
        <div className="lb-h-tiles">
          <Tile label="Calls received" value={n(d && d.received.picked + d.received.missed)} sub={d ? `picked ${d.received.picked} · missed ${d.received.missed}` : ''} />
          {d?.rings && <Tile label="Rang your phone" value={String(d.rings.rang)} sub={`picked ${d.received.picked} · missed ${d.rings.missed}`} />}
          <Tile label="Calls dialled" value={n(d && d.dialled.connected + d.dialled.noAnswer)} sub={d ? `connected ${d.dialled.connected} · no answer ${d.dialled.noAnswer}` : ''} />
          <Tile label="Talk time" value={d ? durationHM(d.talkSeconds) : '—'} sub={d && d.answered > 0 ? `average call ${Math.max(1, Math.round(d.talkSeconds / d.answered / 60))} min` : 'average call —'} />
          <Tile label="Hours worked" value={d ? durationHM(d.workedSeconds) : '—'} sub="from attendance" />
          <Tile label="Conversion" value={d && d.conversionPercent !== null ? `${d.conversionPercent}%` : '—'} sub="registered ÷ calls answered" />
          <Tile label="Job seekers registered" value={n(d?.jobSeekers.registered)} sub={d ? `consent done ${d.jobSeekers.consented}` : ''} />
          <Tile label="₹99 payments" value={n(d?.jobSeekerPayments)} sub="count" />
          <Tile label="Businesses registered" value={n(d?.businesses.registered)} sub={d ? `agreements signed ${d.businesses.onboarded}` : ''} />
          <Tile label="Business payments" value={n(d?.businessPayments)} sub="count" />
          <Tile label="Interviews booked" value={n(d?.interviews)} sub="by you" />
        </div>
      )}
    </section>
  );
}

/** Red under 40% of the target, amber under 80%, green from 80%. */
export function barFor(m: Pick<ScorecardMetric, 'value' | 'target'>): { percent: number; colour: string } | null {
  const target = m.target?.min;
  if (m.value === null || !target) return null;
  const percent = Math.round((m.value / target) * 100);
  return { percent: Math.min(100, percent), colour: percent < 40 ? '#dc2626' : percent < 80 ? '#d97706' : '#16a34a' };
}

/** "My week · targets": one tile per metric of the scorecard. */
export function WeekTargets() {
  const q = useScorecards();
  const me = q.data?.agents[0];
  if (q.isError || (q.data && me?.kind !== 'call_agent')) return null;
  const points = me?.pointsDetail;
  return (
    <section aria-label="My week · targets" data-testid="week-targets" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="lb-h-head">
        <h2 className="h2">My week · targets</h2>
        {me && (
          <span className="sub">
            {me.probation ? `Day ${me.probation.day} of ${me.probation.of} of probation · ` : ''}
            {me.periodLabel}
            {points ? ` · points ${points.value}${points.target !== null ? ` of ${points.target}` : ''}` : ''}
          </span>
        )}
      </div>
      {!q.data && <p className="sub">Loading…</p>}
      <div className="lb-h-tiles">
        {(me?.metrics ?? [])
          .filter((m) => m.key !== 'points')
          .map((m) => {
            const bar = barFor(m);
            return (
              <div className="lb-h-tile-box" key={m.key} data-testid="target-tile">
                <div className="lbl">{m.label}</div>
                <span className="v">{shownValue(m)}</span> <span className="sub">{shownTarget(m) ? `of ${shownTarget(m)}` : 'no target'}</span>
                <div className="lb-h-bar" aria-hidden="true">
                  {bar && <i data-colour={bar.colour} style={{ width: `${bar.percent}%`, background: bar.colour }} />}
                </div>
              </div>
            );
          })}
      </div>
    </section>
  );
}
