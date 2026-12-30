import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useHref, useNavigate } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { DataTable, type Column } from '../../../components/DataTable';
import { useAuth } from '../../../auth/AuthProvider';
import { useToast } from '../../../components/Toast';
import { api, type QueryValue } from '../../../lib/api/client';
import { canExportLists, downloadTextFile, logExport, rowsText, toCsv, type ExportLogInfo } from '../../../lib/csv';
import { formatDateIST, formatDayMonthIST, formatTimeIST, weekRangeLabel } from '../../../lib/format/date';
import { ChartTip, useChartTip, type TipContent } from '../../../components/charts/ChartTip';
import { ActivityTimeline, type TimelineTone } from '../../../components/ActivityTimeline';
import { customPeriod, periodFor, periodToUtcRange, type Period } from '../../../lib/period';
import { useClock } from '../../../lib/useNow';
import { useRollingPeriod } from '../../../lib/useRollingPeriod';
import './ceo.css';
import { RecordCardGrid, ViewToggle, useListView, type RecordCardSpec } from '../../../components/RecordCards';
import { SkeletonCard } from '../../../components/Skeleton';
import { ErrorState } from '../../../components/ErrorState';
import { SearchSelect } from '../../../components/fields/SearchSelect';

/** Shared building blocks for the CEO portal screens (part 1). */

/** Rows in one list download (the server's page cap, MAX_PAGE_SIZE). */
export const DOWNLOAD_ROWS = 5000;

export interface PagedResponse<Row, Summary = unknown> {
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
  summary: Summary;
}

/** A list's date filter: null means "any date". */
export type ListPeriod = Period | null;

export function rangeQuery(period: ListPeriod): Record<string, string> {
  return period ? periodToUtcRange(period) : {};
}

/** "Any date / Today / This week / This month / Custom" with from–to for Custom. */
export function DateFilter({ value, onChange, label = 'Date' }: { value: ListPeriod; onChange: (p: ListPeriod) => void; label?: string }) {
  const clock = useClock();
  // Today / This week / This month follow the IST day when the page stays open past midnight.
  useRollingPeriod(value, onChange);
  const preset = value?.preset ?? 'any';
  return (
    <label className="field">
      {label}
      <span className="ceo-dates">
        <SearchSelect
          aria-label={label}
          value={preset}
          onChange={(e) => {
            const v = e.target.value;
            const now = clock();
            if (v === 'any') onChange(null);
            else if (v === 'custom') onChange(customPeriod(value?.from ?? periodFor('month', now).from, value?.to ?? periodFor('today', now).to));
            else onChange(periodFor(v as 'today' | 'week' | 'month', now));
          }}
        >
          <option value="any">Any date</option>
          <option value="today">Today</option>
          <option value="week">This week</option>
          <option value="month">This month</option>
          <option value="custom">Custom</option>
        </SearchSelect>
        {value?.preset === 'custom' && (
          <>
            <input type="date" aria-label="From" value={value.from} onChange={(e) => e.target.value && onChange(customPeriod(e.target.value, value.to))} />
            <input type="date" aria-label="To" value={value.to} onChange={(e) => e.target.value && onChange(customPeriod(value.from, e.target.value))} />
          </>
        )}
      </span>
    </label>
  );
}

export function SearchField({ value, onChange, placeholder, label = 'Search' }: { value: string; onChange: (v: string) => void; placeholder: string; label?: string }) {
  return (
    <label className="field ceo-grow">
      {label}
      <input type="search" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function SelectFilter({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly { value: string; label: string }[];
}) {
  return (
    <label className="field">
      {label}
      <SearchSelect value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </SearchSelect>
    </label>
  );
}

export function FilterPanel({ children }: { children: ReactNode }) {
  return <div className="panel ceo-filters">{children}</div>;
}

/** Waits until typing pauses before the search goes to the server. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

/** A server-paged CEO list: filters, page and the query, with the page reset when a filter changes. */
export function useCeoList<Row, Extra = object, Summary = unknown>(path: string, filters: Record<string, QueryValue>, pageSize = 25) {
  const [page, setPage] = useState(1);
  const key = JSON.stringify(filters);
  useEffect(() => setPage(1), [key]);
  const query = useQuery({
    queryKey: ['ceo', path, filters, page, pageSize],
    queryFn: () => api.get<PagedResponse<Row, Summary> & Extra>(path, { query: { ...filters, page, pageSize } }),
    placeholderData: keepPreviousData,
  });
  return { query, page, setPage, pageSize, filters, path };
}

/** The table, the "Showing x of y" line with Previous/Next, and the Excel download of every matching row. */
export function PagedTable<Row>({
  list,
  columns,
  rowKey,
  caption,
  download,
  onOpen,
  note,
  emptyTitle = 'No rows match these filters. Change a filter to see more.',
  card,
}: {
  list: { query: { data?: { rows: Row[]; total: number }; isPending: boolean; error: unknown; refetch: () => unknown }; page: number; setPage: (p: number) => void; pageSize: number; filters: Record<string, QueryValue>; path: string };
  columns: readonly Column<Row>[];
  rowKey: (row: Row) => string;
  caption: string;
  download: string;
  onOpen?: (row: Row) => void;
  note?: ReactNode;
  emptyTitle?: string;
  /** Owner, 20 Dec 2026: the same rows as cards with a details panel; the table stays behind "Table". */
  card?: (row: Row) => RecordCardSpec;
}) {
  const { session } = useAuth();
  const [view, setView] = useListView();
  const showCards = Boolean(card) && view === 'cards';
  const toast = useToast();
  const [downloading, setDownloading] = useState(false);
  const data = list.query.data;
  const total = data?.total ?? 0;
  const from = total ? (list.page - 1) * list.pageSize + 1 : 0;
  const to = Math.min(total, list.page * list.pageSize);
  const pages = Math.max(1, Math.ceil(total / list.pageSize));
  const canDownload = canExportLists(session?.staff.role);

  const doDownload = async () => {
    setDownloading(true);
    try {
      const all = await api.get<{ rows: Row[]; total?: number }>(list.path, { query: { ...list.filters, page: 1, pageSize: DOWNLOAD_ROWS } });
      const csvColumns = columns.filter((c) => c.csv).map((c) => ({ header: c.header, value: c.csv as (r: Row) => string | number | null | undefined }));
      // The server audit-logs this read itself (a page of 500+ rows: export-audit.ts).
      downloadTextFile(`${download}.csv`, toCsv(all.rows, csvColumns), undefined, { serverLogged: true });
      const total = all.total ?? all.rows.length;
      // At most DOWNLOAD_ROWS rows per file, newest first: say so instead of silently dropping the rest (export check 5 Dec, D8).
      if (total > all.rows.length) toast.show(`Downloaded the first ${all.rows.length.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')} rows. Narrow the dates to download the rest.`);
      else toast.success(`Downloaded ${rowsText(all.rows.length)}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Download failed');
    } finally {
      setDownloading(false);
    }
  };

  const downloadButton = canDownload ? (
    <Button onClick={() => void doDownload()} loading={downloading} disabled={!total}>
      Download (Excel)
    </Button>
  ) : undefined;
  return (
    <div className="panel" style={{ padding: '6px 18px 14px' }}>
      {card && (
        <div className="rc-bar">
          {showCards && downloadButton}
          <ViewToggle value={view} onChange={setView} />
        </div>
      )}
      {showCards ? (
        list.query.isPending ? (
          <SkeletonCard height={180} />
        ) : list.query.error ? (
          <ErrorState error={list.query.error} onRetry={() => void list.query.refetch()} />
        ) : (
          <RecordCardGrid rows={data?.rows ?? []} rowKey={rowKey} card={card!} empty={<p className="sub" style={{ padding: '12px 0' }}>{emptyTitle}</p>} />
        )
      ) : (
      <DataTable
        columns={columns}
        rows={data?.rows}
        rowKey={rowKey}
        caption={caption}
        loading={list.query.isPending}
        error={list.query.error}
        onRetry={() => void list.query.refetch()}
        emptyTitle={emptyTitle}
        pageSize={Math.max(1, data?.rows.length ?? list.pageSize)}
        onRowClick={onOpen}
        toolbar={downloadButton}
      />
      )}
      {!list.query.isPending && !list.query.error && (
        <div className="ceo-pager">
          <span aria-live="polite">{total ? `Showing ${from}–${to} of ${total}` : 'Showing 0'}</span>
          <div>
            <Button onClick={() => list.setPage(list.page - 1)} disabled={list.page <= 1}>
              ← Previous
            </Button>
            <span>
              Page {list.page} of {pages}
            </span>
            <Button onClick={() => list.setPage(list.page + 1)} disabled={list.page >= pages}>
              Next →
            </Button>
          </div>
        </div>
      )}
      {note && <div className="ceo-note">{note}</div>}
    </div>
  );
}

/** "Open →" in a table row; rows also open on click/Enter. */
export function OpenLink({ to, label = 'Open →' }: { to: string; label?: string }) {
  const navigate = useNavigate();
  const href = useHref(to);
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        navigate(to);
      }}
    >
      {label}
    </a>
  );
}

export function Kv({ rows }: { rows: readonly [ReactNode, ReactNode][] }) {
  return (
    <div className="kv">
      {rows.map(([k, v], i) => (
        <FragmentPair key={i} k={k} v={v} />
      ))}
    </div>
  );
}
function FragmentPair({ k, v }: { k: ReactNode; v: ReactNode }) {
  return (
    <>
      <span>{k}</span>
      <span>{v ?? '—'}</span>
    </>
  );
}

export interface TimelineEvent {
  at: string;
  text: ReactNode;
  tone?: string;
  aside?: ReactNode;
}

/** The same single timeline as the call agent's History: day headings, a line through the dots, newest first. */
export function Timeline({ events, empty = 'Nothing recorded yet.' }: { events: readonly TimelineEvent[]; empty?: string }) {
  const now = Date.now();
  const sorted = [...events].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  const toneFor = (tone?: string): TimelineTone => (!tone ? 'info' : tone.includes('gold') ? 'gold' : tone.includes('good') ? 'good' : tone.includes('bad') || tone.includes('red') ? 'bad' : 'info');
  return (
    <ActivityTimeline
      events={sorted.map((e, i) => ({ key: `${e.at}-${i}`, at: e.at, tone: toneFor(e.tone), glyph: '•', title: e.text, detail: e.aside || undefined }))}
      labels={{ today: 'Today', yesterday: 'Yesterday', showEarlier: (n) => `Show earlier (${n})`, empty }}
      dayKey={formatDateIST}
      dayLabel={formatDayMonthIST}
      timeLabel={formatTimeIST}
      todayKey={formatDateIST(now)}
      yesterdayKey={formatDateIST(now - 24 * 60 * 60 * 1000)}
      firstCount={12}
    />
  );
}

export function Hits({ count, max = 3 }: { count: number; max?: number }) {
  return (
    <span className="ceo-hits" role="img" aria-label={`${count} of ${max} no-shows`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={i < count ? 'ceo-hit on' : 'ceo-hit'} />
      ))}
      {/* The number in words too, the same "1 of 3" the profile shows (B5, 5 Dec): dots alone read as blank. */}
      <span className="ceo-hits-n" aria-hidden="true">{count} of {max}</span>
    </span>
  );
}

/** One column of `Bars`. `sub` is a small line under the label ("running"); `tipLabel` is the longer label in the hover box. */
export interface BarItem {
  label: string;
  value: number;
  sub?: string;
  tipLabel?: string;
}

/**
 * A week for `Bars`: its real dates, Monday to Sunday ("21–27 Dec"), and the week that has not finished marked "running"
 * (owner, 27 Dec 2026). An answer from an older server has only the first day: the week is then the 7 days from it.
 */
export function weekBarItem(w: { week: string; weekEnd?: string; running?: boolean }, value: number): BarItem {
  const label = weekRangeLabel(w.week, w.weekEnd);
  return { label, value, sub: w.running ? 'running' : undefined, tipLabel: w.running ? `${label} (this week, still running)` : label };
}

/**
 * Bars for a few columns (weeks, months). Hovering or tapping a column shows the shared ChartTip: its label, its number
 * (named by `name`) and, in plain words, what the number counts (`meaning`). `weekly` makes room for a two-line date
 * label and the "running" line without changing the height of the chart.
 */
export function Bars({
  items,
  warm,
  format,
  name = 'Total',
  meaning,
  weekly,
}: {
  items: readonly BarItem[];
  warm?: boolean;
  format: (v: number) => string;
  name?: string;
  meaning?: string;
  weekly?: boolean;
}) {
  const tip = useChartTip();
  const max = Math.max(1, ...items.map((i) => i.value));
  const tallest = weekly ? 78 : 110;
  return (
    <>
      <div
        className={`bars ceo-bars${warm ? ' warm' : ''}${weekly ? ' weekly' : ''}`}
        role="img"
        aria-label={items.map((i) => `${i.tipLabel ?? i.label}: ${format(i.value)}`).join(', ')}
      >
        {items.map((i, idx) => (
          <div className="bar-col" key={i.label} {...tip.bind(i.label, { label: i.tipLabel ?? i.label, lines: [{ name, value: format(i.value), meaning }] })}>
            <span className="bval">{format(i.value)}</span>
            <div className={idx === items.length - 1 ? 'bar last' : 'bar'} style={{ height: `${Math.max(4, Math.round((i.value / max) * tallest))}px` }} />
            <span className={weekly ? 'blabel blabel-w' : 'blabel'}>{i.label}</span>
            {weekly && <span className="blabel-sub">{i.sub ?? '\u00a0'}</span>}
          </div>
        ))}
      </div>
      <ChartTip tip={tip.shown} />
    </>
  );
}

/**
 * One bar of a list (a trade, an area, an agent). Hovering or tapping the row shows the shared ChartTip with the exact
 * name, the number and what it counts. `name` / `meaning` say what the number is; `content` replaces the whole box when a
 * row needs more than one number.
 */
export function HBar({
  label,
  value,
  max,
  right,
  warm,
  name,
  meaning,
  tipLabel,
  tipValue,
  content,
}: {
  label: ReactNode;
  value: number;
  max: number;
  right: ReactNode;
  warm?: boolean;
  name?: string;
  meaning?: string;
  tipLabel?: string;
  /** The number as the box reads it, when it is not just `right`. */
  tipValue?: string;
  content?: TipContent;
}) {
  const tip = useChartTip();
  const text = tipLabel ?? (typeof label === 'string' ? label : '');
  const box: TipContent = content ?? { label: text, lines: [{ name: name ?? 'Total', value: tipValue ?? String(typeof right === 'string' || typeof right === 'number' ? right : value), meaning }] };
  return (
    <>
      <div className="hbar-row" style={{ marginBottom: 8 }} {...tip.bind(text || String(value), box, { at: 'pointer' })}>
        <span>{label}</span>
        <div className="track">
          <div className={warm ? 'fill warm' : 'fill'} style={{ width: `${max > 0 ? Math.round((value / max) * 100) : 0}%` }} />
        </div>
        <b style={{ textAlign: 'right' }}>{right}</b>
      </div>
      <ChartTip tip={tip.shown} />
    </>
  );
}

export function dateOrDash(iso: string | null | undefined): string {
  return iso ? formatDateIST(iso) : '—';
}

export function humanize(code: string | null | undefined): string {
  if (!code) return '—';
  const s = code.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Opens a print window with a simple document — the browser's "Save as PDF" makes the PDF. */
export function printDocument(title: string, bodyHtml: string, info: ExportLogInfo = {}): boolean {
  // A print/PDF of records is an export too (CEO export check 5 Dec, D5).
  logExport(info);
  const w = window.open('', '_blank', 'noopener=no,width=900,height=700');
  if (!w) return false;
  w.document.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font-family:system-ui,sans-serif;font-size:12px;color:#0b1e4a;margin:24px}h1{font-size:18px}table{border-collapse:collapse;width:100%;margin-top:12px}th,td{border:1px solid #c3ceea;padding:6px 8px;text-align:left}th{background:#eef3fb}</style></head><body>${bodyHtml}</body></html>`,
  );
  w.document.close();
  w.focus();
  w.print();
  return true;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

export function htmlTable(headers: readonly string[], rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return `<table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c === null || c === undefined ? '—' : String(c))}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}

/** Options for a filter dropdown from a facet list. */
export function facetOptions(allLabel: string, values: readonly string[] | undefined, label: (value: string) => string = (v) => v): { value: string; label: string }[] {
  return [{ value: '', label: allLabel }, ...(values ?? []).map((v) => ({ value: v, label: label(v) }))];
}

export function useStableFilters<T extends Record<string, QueryValue>>(filters: T): T {
  const key = JSON.stringify(filters);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => filters, [key]);
}
