import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useToast } from '../../../components/Toast';
import { api, apiBlob, buildUrl } from '../../../lib/api/client';
import { addDaysToKey, istDateKey } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { periodFor } from '../../../lib/period';
import { useClock } from '../../../lib/useNow';
import { usePortal } from '../../../portals/PortalContext';
import { useAuth } from '../../../auth/AuthProvider';
import { escapeHtml, htmlTable, printDocument } from '../../ceo/_kit/kit';
import './lists.css';
import { FindList } from '../../../components/fields/FindList';
import { SearchSelect } from '../../../components/fields/SearchSelect';
import { useDismiss } from '../../../lib/useDismiss';

/** Who is looking. Rupee figures are drawn for the CEO only; downloads for the CEO (and a Manager, without money). */
export function useViewer() {
  const { session } = useAuth();
  const role = session?.staff.role;
  return { ceo: role === 'ceo', canDownload: role === 'ceo' || role === 'manager', agent: usePortal().key === 'call-agent' };
}

/** A company price or a salary: the CEO sees "₹", nobody else does. */
export const price = (ceo: boolean, rupees: number, plain: string) => (ceo ? `₹${rupees}` : plain);
export const salary = (ceo: boolean, min: number | null, max: number | null, period: string | null) => {
  if (min === null || max === null) return '';
  const one = (p: number) => (ceo ? formatINR(p) : formatINR(p).replace(/₹\s?/, ''));
  return `${one(min)}–${one(max)}${period === 'daily' ? ' a day' : ''}`;
};

export interface Range {
  key: 'today' | 'yesterday' | 'week' | 'month' | 'all' | 'custom';
  from?: string;
  to?: string;
}

/** The one date choice of the page (IST days). Starts from `?from=&to=` when a link brought them. */
export function useRange() {
  const [params] = useSearchParams();
  const from = params.get('from');
  const to = params.get('to');
  return useState<Range>(from && to ? { key: 'custom', from, to } : { key: 'all' });
}

export function rangeParams(r: Range): { from?: string; to?: string } {
  return { from: r.from || undefined, to: r.to || undefined };
}

export function DateChips({ value, onChange, note }: { value: Range; onChange: (r: Range) => void; note: string }) {
  const clock = useClock();
  const pick = (key: Range['key']) => {
    if (key === 'all') return onChange({ key });
    const today = istDateKey(clock());
    if (key === 'custom') return onChange({ key, from: value.from ?? today, to: value.to ?? today });
    if (key === 'yesterday') {
      const day = addDaysToKey(today, -1);
      return onChange({ key, from: day, to: day });
    }
    const p = periodFor(key, clock());
    onChange({ key, from: p.from, to: p.to });
  };
  const names: [Range['key'], string][] = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'], ['all', 'All time'], ['custom', 'Custom']];
  return (
    <div className="row-btns" role="group" aria-label="Registered in">
      {names.map(([key, name]) => (
        <button key={key} type="button" className={value.key === key ? 'dc on' : 'dc'} aria-pressed={value.key === key} onClick={() => pick(key)}>
          {name}
        </button>
      ))}
      {value.key === 'custom' && (
        <>
          <input type="date" aria-label="From date" value={value.from ?? ''} onChange={(e) => onChange({ ...value, from: e.target.value })} />
          <input type="date" aria-label="To date" value={value.to ?? ''} min={value.from} onChange={(e) => onChange({ ...value, to: e.target.value })} />
        </>
      )}
      <span className="s">{note}</span>
    </div>
  );
}

export interface Option {
  value: string;
  label: string;
  count?: number;
  group?: string;
}

/** The open state of a `<details className="flt">` drop-down, shut like every other one (useDismiss). */
function useDropDetails() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDetailsElement>(null);
  useDismiss(open, (reason) => {
    setOpen(false);
    if (reason === 'escape') ref.current?.querySelector('summary')?.focus();
  }, ref);
  const toggle = (e: React.MouseEvent) => {
    e.preventDefault();
    setOpen((v) => !v);
  };
  return { details: { ref, open }, summary: { onClick: toggle } };
}

/** A multi-choice filter: ticks inside a drop-down. */
export function MultiFilter({ label, any = 'All', options, value, onChange }: { label: string; any?: string; options: Option[]; value: string[]; onChange: (v: string[]) => void }) {
  const picked = options.filter((o) => value.includes(o.value)).map((o) => o.label);
  const drop = useDropDetails();
  return (
    <details className="flt" {...drop.details}>
      <summary {...drop.summary}>
        {label}: <em>{value.length === 0 ? any : value.length === 1 ? (picked[0] ?? value[0]) : `${value.length} chosen`}</em> ▾
      </summary>
      <div className="dd" role="group" aria-label={label}>
        <FindList items={options} text={(o) => o.label} name={label}>
          {(shown) =>
            shown.map((o, i) => (
              <div key={o.value}>
                {o.group && o.group !== shown[i - 1]?.group && <div className="h">{o.group}</div>}
                <label>
                  <span>
                    <input type="checkbox" checked={value.includes(o.value)} onChange={() => onChange(value.includes(o.value) ? value.filter((v) => v !== o.value) : [...value, o.value])} /> {o.label}
                  </span>
                  {o.count !== undefined && <span className="s">{o.count}</span>}
                </label>
              </div>
            ))
          }
        </FindList>
        {options.length === 0 && <span className="s">Nothing to choose yet</span>}
      </div>
    </details>
  );
}

export function SortSelect({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <label className="sort">
      Sort
      <SearchSelect value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </SearchSelect>
    </label>
  );
}

export function Tile({ title, big, sub, children, check, testId }: { title: string; big: ReactNode; sub: string; children: ReactNode; check: string; testId: string }) {
  return (
    <section className="c" aria-label={title} data-testid={testId}>
      <h2 className="t">{title}</h2>
      <div className="big" data-testid={`${testId}-big`}>{big}</div>
      <div className="s">{sub}</div>
      {children}
      <div className="chk" data-testid={`${testId}-check`}>{check}</div>
    </section>
  );
}

export function Line({ label, value, tone, indent, part }: { label: string; value: ReactNode; tone?: 'grn' | 'red'; indent?: boolean; part?: string }) {
  return (
    <div className={`ln${tone ? ` ${tone}` : ''}${indent ? ' in' : ''}`} data-part={part}>
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pager">
      <span aria-live="polite">{total ? `Showing ${(page - 1) * pageSize + 1}–${Math.min(total, page * pageSize)} of ${total}` : 'Showing 0'}</span>
      <div className="row-btns">
        <button type="button" className="b" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          ← Previous
        </button>
        <span>
          Page {page} of {pages}
        </span>
        <button type="button" className="b" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next →
        </button>
      </div>
    </div>
  );
}

/** A table row or card that opens the profile: a click anywhere on it, except on its own controls. */
export function useOpenRow() {
  const navigate = useNavigate();
  return (path: string) => ({
    onClick: (e: React.MouseEvent) => {
      if ((e.target as HTMLElement).closest('a,button,input,select,label,.lb-delete-menu,[role="dialog"]')) return;
      navigate(path);
    },
  });
}

/** Page number that goes back to 1 whenever the filters change. */
export function usePage(filters: unknown) {
  const [page, setPage] = useState(1);
  const key = JSON.stringify(filters);
  useEffect(() => setPage(1), [key]);
  return [page, setPage] as const;
}

export function useDownload(path: string) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (query: Record<string, string | undefined>, filename: string) => {
    setBusy(true);
    try {
      const blob = await apiBlob(buildUrl(path, query));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Downloaded');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Download failed');
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

/** Excel (the server's file, everything or only what the filters show) and a PDF of the rows on screen. */
export function DownloadMenu({ path, name, all, filtered, pdf }: { path: string; name: string; all: Record<string, string | undefined>; filtered: Record<string, string | undefined>; pdf: () => { title: string; headers: string[]; rows: (string | number)[][] } }) {
  const { busy, run } = useDownload(path);
  const drop = useDropDetails();
  return (
    <details className="flt dl" {...drop.details}>
      <summary {...drop.summary}>⬇ Download ▾</summary>
      <div className="dd">
        <button type="button" disabled={busy} onClick={() => void run({ ...all, what: 'all' }, `${name}.csv`)}>
          Excel · everything
        </button>
        <button type="button" disabled={busy} onClick={() => void run({ ...filtered, what: 'filtered' }, `${name}-filtered.csv`)}>
          Excel · only what the filters show
        </button>
        <button
          type="button"
          onClick={() => {
            const d = pdf();
            printDocument(d.title, `<h1>${escapeHtml(d.title)}</h1>${htmlTable(d.headers, d.rows)}`);
          }}
        >
          PDF · this list as you see it
        </button>
        <span className="s">Every download is recorded</span>
      </div>
    </details>
  );
}

export function Steps({ marks }: { marks: { label: string; state: string }[] }) {
  return (
    <div className="steps" style={{ gridTemplateColumns: `repeat(${marks.length},1fr)` }}>
      {marks.map((m) => (
        <div key={m.label} title={`${m.label}: ${m.state}`}>
          <i className={`st-${m.state}`} />
          {m.label}
        </div>
      ))}
    </div>
  );
}

export { api };
