import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { StatusTone } from './Badge';
import { formatINR } from '../lib/format/money';
import { Modal } from './Modal';
import './record-cards.css';

/**
 * Record cards (owner, 20 Dec 2026: "show them as cards; click one and the details open"). One pattern for the
 * Businesses, Job seekers and Vacancies lists: a card per record with the location on its own line and the status
 * as a sentence that wraps, a side panel with the details and "Open full page →", and a Cards | Table switch. The
 * table is today's table, unchanged (the Excel download is built from it), so nothing is removed.
 */
export type ListView = 'cards' | 'table';
const VIEW_KEY = 'laboura_list_view';

/** Cards by default; the choice is remembered on this computer. */
export function useListView(): [ListView, (v: ListView) => void] {
  const [view, setView] = useState<ListView>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'cards';
    } catch {
      return 'cards';
    }
  });
  const set = (v: ListView) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* private window: the choice lasts for this page only */
    }
  };
  return [view, set];
}

export function ViewToggle({ value, onChange }: { value: ListView; onChange: (v: ListView) => void }) {
  return (
    <div className="rc-toggle" role="group" aria-label="View">
      <button type="button" aria-pressed={value === 'cards'} className={value === 'cards' ? 'on' : ''} onClick={() => onChange('cards')}>
        ▦ Cards
      </button>
      <button type="button" aria-pressed={value === 'table'} className={value === 'table' ? 'on' : ''} onClick={() => onChange('table')}>
        ☰ Table
      </button>
    </div>
  );
}

/** A coloured dot and the status sentence; wraps onto two lines instead of being cut. */
export function StatusLine({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <span className={`rc-status rc-status--${tone}`}>
      <span className="rc-status__dot" aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}

/** 📍 area · city · PIN; "Area not set" in amber when nothing is known (so missing places are seen at a glance). */
export function LocationLine({ area, city, pincode, hideCity }: { area?: string | null; city?: string | null; pincode?: string | null; hideCity?: boolean }) {
  const parts = [area, hideCity ? null : city, pincode].map((x) => (x ?? '').trim()).filter(Boolean);
  // "Bengaluru" said twice ("Bengaluru · Bengaluru") reads like a mistake.
  const unique = parts.filter((p, i) => parts.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i);
  return unique.length ? (
    <span className="rc-loc">📍 {unique.join(' · ')}</span>
  ) : (
    <span className="rc-loc rc-loc--missing">📍 Area not set</span>
  );
}

export interface RecordCardSpec {
  title: ReactNode;
  /** Small text beside the title (a badge). */
  badge?: ReactNode;
  /** Line under the title: type · code. */
  sub?: ReactNode;
  location?: ReactNode;
  status?: { tone: StatusTone; label: ReactNode };
  tags?: ReactNode;
  lines?: ReactNode[];
  /** Quiet facts at the foot of the card. */
  foot?: ReactNode;
  /** A button kept outside the card's click area (Assign, Reassign). */
  action?: ReactNode;
  /** What the side panel shows. */
  panel: ReactNode;
  panelTitle: ReactNode;
  /** The full page ("Open full page →"). */
  fullPage: string;
  label: string;
}

/** The cards, one button each (Enter opens), and the details panel for the one opened. */
export function RecordCardGrid<Row>({ rows, rowKey, card, empty }: { rows: Row[]; rowKey: (r: Row) => string; card: (r: Row) => RecordCardSpec; empty?: ReactNode }) {
  const [open, setOpen] = useState<string | null>(null);
  const opened = rows.find((r) => rowKey(r) === open);
  const spec = opened ? card(opened) : null;
  if (!rows.length) return <>{empty ?? null}</>;
  return (
    <>
      <ul className="rc-grid" aria-label="Cards">
        {rows.map((r) => {
          const c = card(r);
          return (
            <li key={rowKey(r)} className="rc-card" data-testid="record-card">
              <button type="button" className="rc-card__main" onClick={() => setOpen(rowKey(r))} aria-label={`${c.label}. Open details`}>
                <span className="rc-card__title">
                  <b>{c.title}</b>
                  {c.badge}
                </span>
                {c.sub && <span className="rc-card__sub">{c.sub}</span>}
                {c.location}
                {c.status && <StatusLine tone={c.status.tone}>{c.status.label}</StatusLine>}
                {c.tags && <span className="rc-card__tags">{c.tags}</span>}
                {(c.lines ?? []).filter(Boolean).map((line, i) => (
                  <span key={i} className="rc-card__line">{line}</span>
                ))}
                {c.foot && <span className="rc-card__foot">{c.foot}</span>}
              </button>
              {c.action && <div className="rc-card__action">{c.action}</div>}
            </li>
          );
        })}
      </ul>
      <Modal open={Boolean(spec)} onClose={() => setOpen(null)} title={spec?.panelTitle ?? ''} width={520} side>
        {spec && (
          <div className="rc-panel" data-testid="record-panel">
            {spec.status && <StatusLine tone={spec.status.tone}>{spec.status.label}</StatusLine>}
            {spec.location}
            {spec.panel}
            <Link className="btn bp rc-panel__full" to={spec.fullPage}>Open full page →</Link>
          </div>
        )}
      </Modal>
    </>
  );
}

/** Label / value rows inside a panel. */
export function PanelFacts({ rows }: { rows: Array<[string, ReactNode]> }) {
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false);
  return (
    <dl className="rc-facts">
      {shown.map(([label, value]) => (
        <div key={label} className="rc-facts__row">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One trade of a business's live vacancies: how many positions and what is offered (paise; null when not known). */
export interface HiringTrade {
  trade: string;
  positions: number;
  salaryMinPaise?: number | null;
  salaryMaxPaise?: number | null;
  salaryPeriod?: string | null;
}

/** "₹18,000–22,000" (the top only when higher than the bottom), "₹12,000/day" for a daily wage; null when no salary is known. */
export function salaryText(t: Pick<HiringTrade, 'salaryMinPaise' | 'salaryMaxPaise' | 'salaryPeriod'>): string | null {
  const min = t.salaryMinPaise ?? null;
  if (min === null) return null;
  const max = t.salaryMaxPaise ?? null;
  const top = max !== null && max > min ? `–${formatINR(max).replace('₹', '')}` : '';
  return `${formatINR(min)}${top}${t.salaryPeriod === 'daily' ? '/day' : ''}`;
}

/**
 * "Head chef ₹18,000–22,000 · Kitchen helper × 2 ₹12,000" (owner, 21 Dec 2026): the trades a business is hiring for
 * with what each offers. At most 3 trades then "+N more", unless `all`. null when nothing is open. An older answer
 * without salaries reads "Cook × 2 · Helper".
 */
export function hiringText(trades: HiringTrade[] | undefined | null, opts: { all?: boolean } = {}): string | null {
  if (!trades || trades.length === 0) return null;
  const list = opts.all ? trades : trades.slice(0, 3);
  const shown = list.map((t) => [t.positions > 1 ? `${t.trade} × ${t.positions}` : t.trade, salaryText(t)].filter(Boolean).join(' '));
  return !opts.all && trades.length > 3 ? `${shown.join(' · ')} · +${trades.length - 3} more` : shown.join(' · ');
}
