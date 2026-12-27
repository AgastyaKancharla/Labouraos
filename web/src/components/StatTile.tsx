import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CountsLine } from '../screens/ceo/_kit/CountsLine';

/**
 * The `.stat` tile used across the portal screens: a short coloured bar, a
 * big number and a label. `tone` colours the bar (and the number for
 * warning tones) exactly like the designs.
 */
export type StatTone = 'royal' | 'good' | 'gold' | 'orange' | 'red' | 'cyan' | 'navy' | 'violet';

const TONE: Record<StatTone, { bar: string; value?: string; border?: string }> = {
  royal: { bar: 'var(--royal)' },
  navy: { bar: 'var(--navy)' },
  cyan: { bar: 'var(--cyan-raw)' },
  good: { bar: 'var(--good)', value: 'var(--good)', border: 'rgba(28,154,108,0.40)' },
  gold: { bar: 'var(--gold-raw)', value: 'var(--amber)', border: 'rgba(252,206,0,0.70)' },
  orange: { bar: 'var(--orange-raw)', value: 'var(--critical)', border: 'rgba(251,104,0,0.45)' },
  red: { bar: 'var(--red-raw)', value: 'var(--tomato)', border: 'rgba(254,41,1,0.40)' },
  // Start of day (22 Nov).
  violet: { bar: '#7A4FC4', value: '#5B3A99', border: 'rgba(122,79,196,0.40)' },
};

export interface StatTileProps {
  label: ReactNode;
  value: ReactNode;
  tone?: StatTone;
  /** Extra line under the label ("team avg 21"). */
  detail?: ReactNode;
  /** The grey "what this counts" line, one plain sentence (27 Dec 2026). Every number tile on the CEO screens carries one. */
  counts?: ReactNode;
  /** Makes the whole tile a link to the list behind the number. */
  to?: string;
  /** Makes the whole tile a button, e.g. one that sets the list's filter to the rows behind the number. */
  onClick?: () => void;
  /** The tile's filter is the one applied now (shown pressed). */
  active?: boolean;
  loading?: boolean;
}

export function StatTile({ label, value, tone = 'royal', detail, counts, to, onClick, active, loading }: StatTileProps) {
  const t = TONE[tone];
  const body = (
    <>
      <span className="bar-top" style={{ background: t.bar }} />
      {loading ? (
        <span className="lb-skeleton" style={{ height: 26, width: '60%' }} aria-hidden="true" />
      ) : (
        <b style={t.value ? { color: t.value } : undefined}>{value}</b>
      )}
      <span className="lb-stat__label">{label}</span>
      {detail && <span className="lb-stat__detail">{detail}</span>}
      <CountsLine>{counts}</CountsLine>
    </>
  );
  const style = t.border ? { borderColor: t.border } : undefined;
  if (to) {
    return (
      <Link to={to} className="stat lb-stat lb-stat--link" style={style} aria-busy={loading || undefined}>
        {body}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={Boolean(active)}
        className={`stat lb-stat lb-stat--link${active ? ' lb-stat--active' : ''}`}
        style={style}
        aria-busy={loading || undefined}
      >
        {body}
      </button>
    );
  }
  return (
    <div className="stat lb-stat" style={style} aria-busy={loading || undefined}>
      {body}
    </div>
  );
}

/** Responsive grid for a row of StatTiles (auto-fit, 150 px minimum like the designs). */
export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="lb-stat-grid">{children}</div>;
}
