/** The one row of dropdown filters above the table (approved design). Everything filters in the browser over each vacancy's `keys`. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { homeText as t, type HomeMatchingKey } from '../../../../i18n/homeMatching';
import type { BusinessRow, Footer, VacancyRow } from './matchingTypes';
import { FindList } from '../../../../components/fields/FindList';

export const DIMS = ['status', 'payment', 'openFor', 'seekers', 'area', 'trade', 'need', 'stage', 'agent', 'addedBy'] as const;
export type Dim = (typeof DIMS)[number];
export const SORTS = ['paid_first', 'oldest', 'newest', 'people', 'name'] as const;
export type Sort = (typeof SORTS)[number];

export interface Filters {
  search: string;
  picked: Record<Dim, string[]>;
  sort: Sort;
}

const nonePicked = (): Record<Dim, string[]> => ({ status: [], payment: [], openFor: [], seekers: [], area: [], trade: [], need: [], stage: [], agent: [], addedBy: [] });
export const noFilters = (): Filters => ({ search: '', picked: nonePicked(), sort: 'paid_first' });

const PINNED = 'paidNoInterview';

/** The values of one filter a vacancy carries. */
function valuesOf(v: VacancyRow, dim: Dim): string[] {
  const k = v.keys;
  if (dim === 'payment') return k.paidNoInterview ? [k.payment, PINNED] : [k.payment];
  if (dim === 'area') return k.city ? [k.area, `city:${k.city}`] : [k.area];
  if (dim === 'agent') return [k.agent ?? ''];
  if (dim === 'addedBy') return [k.addedBy ?? ''];
  return [k[dim]];
}

const found = (b: BusinessRow, v: VacancyRow | null, search: string) => {
  const q = search.trim().toLowerCase();
  return !q || [b.name, b.code, b.area, v?.title ?? '', v?.code ?? ''].some((x) => x.toLowerCase().includes(q));
};

const passes = (v: VacancyRow, picked: Filters['picked'], except?: Dim) =>
  DIMS.every((dim) => dim === except || !picked[dim].length || valuesOf(v, dim).some((x) => picked[dim].includes(x)));

/** How many vacancies carry each value of `dim`, with the search and every other filter applied. */
export function countsFor(rows: BusinessRow[], filters: Filters, dim: Dim): Map<string, VacancyRow[]> {
  const out = new Map<string, VacancyRow[]>();
  for (const b of rows) {
    for (const v of b.vacancies) {
      if (!found(b, v, filters.search) || !passes(v, filters.picked, dim)) continue;
      for (const value of valuesOf(v, dim)) out.set(value, [...(out.get(value) ?? []), v]);
    }
  }
  return out;
}

const anyPicked = (picked: Filters['picked']) => DIMS.some((dim) => picked[dim].length > 0);
export const isFiltered = (f: Filters) => anyPicked(f.picked) || f.search.trim() !== '';

/** The businesses to show, each with only its matching vacancies, in the chosen order. */
export function applyFilters(rows: BusinessRow[], filters: Filters): BusinessRow[] {
  const out = rows.flatMap((b) => {
    if (!b.vacancies.length) return !anyPicked(filters.picked) && found(b, null, filters.search) ? [b] : [];
    const vacancies = b.vacancies.filter((v) => found(b, v, filters.search) && passes(v, filters.picked));
    return vacancies.length ? [{ ...b, vacancies }] : [];
  });
  const oldest = (b: BusinessRow) => Math.max(-1, ...b.vacancies.map((v) => v.openDays));
  const newest = (b: BusinessRow) => Math.min(Number.MAX_SAFE_INTEGER, ...b.vacancies.map((v) => v.openDays));
  const people = (b: BusinessRow) => b.vacancies.reduce((n, v) => n + v.people, 0);
  if (filters.sort === 'oldest') return [...out].sort((a, z) => oldest(z) - oldest(a));
  if (filters.sort === 'newest') return [...out].sort((a, z) => newest(a) - newest(z));
  if (filters.sort === 'people') return [...out].sort((a, z) => people(z) - people(a));
  if (filters.sort === 'name') return [...out].sort((a, z) => a.name.localeCompare(z.name));
  return out;
}

/** The footer for the rows shown (the server's own footer is used when nothing is filtered). */
export function footerFor(rows: BusinessRow[]): Footer {
  const all = rows.flatMap((b) => b.vacancies);
  const paid = rows.filter((b) => b.group === 'paid');
  const add = <T,>(list: T[], of: (x: T) => number) => list.reduce((n, x) => n + of(x), 0);
  const dates = paid.flatMap((b) => (b.firstHire.clock?.goesBack ? [b.firstHire.clock.endsOn] : [])).sort();
  return {
    businesses: rows.length,
    vacancies: all.length,
    signed: rows.filter((b) => b.signed).length,
    paidBusinesses: paid.length,
    paidPaise: add(paid, (b) => b.firstHire.amountPaise),
    paidPeople: add(all, (v) => v.paid),
    notPaidPeople: add(all, (v) => v.notPaid),
    people: add(all, (v) => v.people),
    refundFrom: dates[0] ?? null,
    refundTo: dates[dates.length - 1] ?? null,
    ready: rows.filter((b) => b.canSend === 'ready').length,
    stuck: rows.filter((b) => b.canSend === 'stuck').length,
    noVacancy: rows.filter((b) => b.canSend === 'no_vacancy').length,
    interviews: add(all, (v) => v.counts.interviews),
    selected: add(all, (v) => v.counts.selected),
    joined: add(all, (v) => v.counts.joined),
  };
}

interface Option {
  value: string;
  label: string;
  sub?: string;
  count: number;
  className?: string;
}

const FIXED: Partial<Record<Dim, string[]>> = {
  status: ['ready', 'not_signed', 'not_confirmed'],
  payment: [PINNED, 'all', 'partly', 'other_paid', 'started', 'none'],
  openFor: ['d0_2', 'd3_4', 'd5_6', 'd7_13', 'd14p'],
  seekers: ['paid', 'nonePaid', 'nobody'],
  need: ['1', '2_5', '6p'],
  stage: ['none', 'booked', 'selected', 'joined'],
};

/** The options of one filter, with their counts. Values that come from the records (kind of work, cities, people) are read from all rows. */
function optionsFor(rows: BusinessRow[], filters: Filters, dim: Dim): Option[] {
  const counts = countsFor(rows, filters, dim);
  const n = (value: string) => counts.get(value)?.length ?? 0;
  const people = (value: string) => (counts.get(value) ?? []).reduce((sum, v) => sum + v.people, 0);
  const every = [...new Set(rows.flatMap((b) => b.vacancies.flatMap((v) => valuesOf(v, dim))))].sort((a, z) => a.localeCompare(z));
  if (dim === 'area') {
    const cities = every.filter((x) => x.startsWith('city:')).sort((a, z) => n(z) - n(a) || a.localeCompare(z));
    return [
      ...['bengaluru', 'outside'].map((value) => ({ value, label: t(`f.area.${value}` as HomeMatchingKey), count: n(value) })),
      ...cities.map((value) => ({ value, label: value.slice(5), count: n(value), className: 'hm-opt--city' })),
    ];
  }
  const fixed = FIXED[dim];
  if (!fixed) {
    const none = dim === 'agent' ? t('f.agent.none') : t('f.addedBy.none');
    const list = every.map((value) => ({ value, label: value || none, count: n(value) }));
    return dim === 'trade' ? list.sort((a, z) => a.label.localeCompare(z.label)) : list;
  }
  return fixed.map((value) => {
    const partly = value === 'partly' ? counts.get(value)?.[0] : undefined;
    return {
      value,
      label: t(`f.${dim}.${value}` as HomeMatchingKey),
      count: n(value),
      className: value === PINNED ? 'hm-opt--pin' : undefined,
      sub:
        value === 'ready' && dim === 'status' ? t('f.peopleSub', { n: people(value) })
        : partly ? t('row.coversOne', { title: `${partly.title}:`, paid: partly.paid, of: partly.people })
        : dim === 'need' && value === '6p' && n(value) ? t('f.needSub', { v: n(value), p: people(value) })
        : undefined,
    };
  });
}

const checkOf = (options: Option[]) => {
  const parts = options.filter((o) => o.value !== PINNED).map((o) => o.count).filter((c) => c > 0);
  return parts.length ? `${parts.join(' + ')} = ${parts.reduce((a, b) => a + b, 0)}` : '0';
};

function Dropdown({ name, label, on, open, setOpen, className, right, children }: {
  name: string; label: string; on?: boolean; open: string | null; setOpen: (v: string | null) => void; className?: string; right?: boolean; children: ReactNode;
}) {
  const isOpen = open === name;
  return (
    <div className="hm-drop">
      <button type="button" className={`hm-btn ${on ? 'hm-btn--on' : ''} ${className ?? ''}`} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : name)}>
        {label} ▾
      </button>
      {isOpen && (
        <div className={`hm-panel ${right ? 'hm-panel--right' : ''}`} data-testid={`filter-panel-${name}`}>
          {children}
        </div>
      )}
    </div>
  );
}

export function VacancyFilters({ rows, filters, onChange }: { rows: BusinessRow[]; filters: Filters; onChange: (f: Filters) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const toggle = (dim: Dim, value: string) => {
    const now = filters.picked[dim];
    onChange({ ...filters, picked: { ...filters.picked, [dim]: now.includes(value) ? now.filter((x) => x !== value) : [...now, value] } });
  };
  const list = (dim: Dim, options: Option[]) => (
    <FindList items={options} text={(o) => o.label} name={t(`f.${dim}` as HomeMatchingKey)}>
      {(shown) => shown.map((o) => {
      const checked = filters.picked[dim].includes(o.value);
      return (
        <label key={o.value} className={`hm-opt ${o.className ?? ''} ${o.count === 0 ? 'hm-opt--zero' : ''}`}>
          <input type="checkbox" checked={checked} disabled={o.count === 0 && !checked} onChange={() => toggle(dim, o.value)} />
          <span>
            {o.label}
            {o.sub && <small>{o.sub}</small>}
          </span>
          <b>{o.count}</b>
        </label>
      );
    })}
    </FindList>
  );
  const simple = (dim: Dim) => {
    const options = optionsFor(rows, filters, dim);
    const picked = filters.picked[dim].length;
    const check = dim === 'area'
      ? `${checkOf(options.slice(0, 2))}${options.length > 2 ? ` · ${checkOf(options.slice(2))}` : ''}`
      : checkOf(options);
    const label = t(`f.${dim}` as HomeMatchingKey);
    return (
      <Dropdown name={dim} label={picked ? `${label}: ${picked}` : label} on={picked > 0} open={open} setOpen={setOpen}>
        {list(dim, options)}
        <div className="h-chk" data-testid={`filter-check-${dim}`}>{check}</div>
      </Dropdown>
    );
  };
  const moreDims = ['trade', 'need', 'stage', 'agent', 'addedBy'] as const;
  const morePicked = moreDims.reduce((n, dim) => n + filters.picked[dim].length, 0);
  const moreTotal = [...countsFor(rows, filters, 'need').values()].reduce((n, l) => n + l.length, 0);
  const chips = DIMS.flatMap((dim) => {
    if (!filters.picked[dim].length) return [];
    const options = optionsFor(rows, filters, dim);
    return filters.picked[dim].map((value) => ({ dim, value, label: options.find((o) => o.value === value)?.label ?? value }));
  });
  const shown = applyFilters(rows, filters);
  const shownFooter = footerFor(shown);
  const total = rows.reduce((n, b) => n + b.vacancies.length, 0);

  return (
    <div ref={root}>
      <div className="hm-bar">
        <input className="hm-search" type="search" aria-label={t('f.search')} placeholder={t('f.search')} value={filters.search} onChange={(e) => onChange({ ...filters, search: e.target.value })} />
        {simple('status')}
        {simple('payment')}
        {simple('openFor')}
        {simple('seekers')}
        {simple('area')}
        <Dropdown name="more" label={morePicked ? `${t('f.more')}: ${morePicked}` : t('f.more')} on={morePicked > 0} open={open} setOpen={setOpen}>
          {moreDims.map((dim) => (
            <div key={dim} role="group" aria-label={t(`f.${dim}` as HomeMatchingKey)}>
              <div className="hm-grp">{t(`f.${dim}` as HomeMatchingKey)}</div>
              {list(dim, optionsFor(rows, filters, dim))}
            </div>
          ))}
          <div className="h-chk" data-testid="filter-check-more">{t('f.checkMore', { n: moreTotal })}</div>
        </Dropdown>
        <Dropdown name="sort" label={t('f.sort', { name: t(`f.sort.${filters.sort}`) })} className="hm-btn--sort" right open={open} setOpen={setOpen}>
          {SORTS.map((sort) => (
            <button key={sort} type="button" className="hm-opt" aria-pressed={filters.sort === sort} onClick={() => { onChange({ ...filters, sort }); setOpen(null); }}>
              <span>{t(`f.sort.${sort}`)}</span>
              {filters.sort === sort && <b>✓</b>}
            </button>
          ))}
        </Dropdown>
        <button type="button" className="hm-btn" onClick={() => onChange(noFilters())}>{t('f.clear')}</button>
      </div>
      <div className="hm-bar" style={{ marginTop: 8 }}>
        <div className="hm-count" data-testid="filter-count">
          {isFiltered(filters)
            ? t('f.showing', { x: shownFooter.vacancies, n: total, p: shownFooter.people })
            : t('f.showingAll', { b: shownFooter.businesses, v: shownFooter.vacancies, p: shownFooter.people })}{' '}
          <span>{t('f.hint')}</span>
        </div>
        {chips.map((c) => (
          <button key={`${c.dim}:${c.value}`} type="button" className="hm-x" aria-label={t('f.remove', { name: c.label })} onClick={() => toggle(c.dim, c.value)}>
            {c.label} ✕
          </button>
        ))}
      </div>
    </div>
  );
}
