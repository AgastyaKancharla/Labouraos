import { useMemo, useRef, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { TopBar } from '../../../components/TopBar';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import type { AreaCount } from '../../../components/AreaPicker';
import { FilterBox } from '../../../components/filter-box/FilterBox';
import { salaryChoices, type FilterGroup } from '../../../components/filter-box/suggest';
import { istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { NeedsAction, useNeedsActionCount } from '../../call-agent/CA-Matches/NeedsAction';
import '../../call-agent/CA-Matches/matches.css';
import { usePortal } from '../../../portals/PortalContext';
import { deskKeys, fetchPeople, useByBusiness, useByWork, useCloseToRefund, useSummary, useWorkPeople } from './api';
import { ByBusiness } from './ByBusiness';
import { ByWork } from './ByWork';
import { CloseToRefundTab } from './CloseToRefund';
import { DeskTiles } from './DeskTiles';
import { NO_FILTERS, wantedBands, type Filters } from './filters';
import { InterviewsBox } from './InterviewsBox';
import { readPlace, writePlace, type DeskPlace } from './match-call';
import { useDeskRole } from './parts';
import { SideBySide } from './SideBySide';
import './desk.css';

type Period = 'today' | 'yesterday' | 'week' | 'month' | 'all' | 'custom';
const PERIODS: ReadonlyArray<[Period, string]> = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'], ['all', 'All time'], ['custom', 'Custom']];
/** The desk started counting in Dec 2026, so "All time" starts here. */
const FIRST_DAY = '2026-01-01';

/** IST calendar days (YYYY-MM-DD) for the date chips. The week starts on Monday. */
export function periodDays(period: Period, now: Date, custom: { from: string; to: string }): { from: string; to: string } {
  const today = istDateKey(now);
  const shift = (days: number) => istDateKey(new Date(now.getTime() - days * 86_400_000));
  if (period === 'yesterday') return { from: shift(1), to: shift(1) };
  if (period === 'week') return { from: shift((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7), to: today };
  if (period === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (period === 'all') return { from: FIRST_DAY, to: today };
  if (period === 'custom') return { from: custom.from || today, to: custom.to || today };
  return { from: today, to: today };
}

/** The matchmaker desk (owner, 28 Dec 2026): job seekers are called by work, owners by business. One component, scoped by role. */
export function MatchmakerDesk() {
  const now = useNow();
  const portal = usePortal();
  const { callAgent, role, showPay } = useDeskRole();
  const section = useRef<HTMLElement>(null);
  const [place] = useState<DeskPlace>(readPlace);
  const [tab, setTab] = useState<NonNullable<DeskPlace['tab']>>(place.tab ?? 'side');
  const [tradeKey, setTradeKey] = useState<string | null>(place.tradeKey ?? null);
  const [businessId, setBusinessId] = useState<string | null>(place.businessId ?? null);
  const [ownerAll, setOwnerAll] = useState(place.ownerAll ?? false);
  const [period, setPeriod] = useState<Period>('today');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => setF((x) => ({ ...x, [key]: value }));
  const days = periodDays(period, now, custom);

  const summary = useSummary(days.from, days.to);
  const work = useByWork();
  const businesses = useByBusiness();
  const refund = useCloseToRefund();
  const needs = useNeedsActionCount();
  const selectedKey = tradeKey && work.data?.rows.some((r) => r.tradeKey === tradeKey) ? tradeKey : work.data?.rows[0]?.tradeKey ?? null;
  const people = useWorkPeople(tab === 'work' || tab === 'owners' ? selectedKey : null);
  // Tab 2 filters only by a work that was picked; with none picked it shows every business.
  const ownerKey = !ownerAll && tradeKey && (!work.data || work.data.rows.some((r) => r.tradeKey === tradeKey)) ? tradeKey : null;
  const ownerTrade = work.data?.rows.find((r) => r.tradeKey === ownerKey)?.trade ?? null;

  // A search looks across every kind of work, not only the one on screen.
  const searching = f.search.trim().length >= 2;
  const others = useQueries({
    queries: (searching ? work.data?.rows ?? [] : []).map((r) => ({ queryKey: deskKeys.people(r.tradeKey), queryFn: () => fetchPeople(r.tradeKey) })),
  });
  const q = f.search.trim().toLowerCase();
  const elsewhere = searching
    ? others.flatMap((o) => (o.data && o.data.tradeKey !== selectedKey && o.data.people.some((p) => p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)) ? [o.data] : []))
    : [];

  const refundBusinessIds = useMemo(() => new Set((refund.data?.businesses ?? []).map((b) => b.id)), [refund.data]);
  const refundDays = useMemo(() => new Map((refund.data?.jobSeekers ?? []).map((s) => [s.id, s.daysLeft])), [refund.data]);
  const areas = useMemo<AreaCount[]>(() => {
    const counts = new Map<string, number>();
    const names = tab === 'owners' ? (businesses.data?.rows ?? []).map((b) => b.area) : (people.data?.people ?? []).map((p) => p.area);
    for (const a of names) if (a) counts.set(a, (counts.get(a) ?? 0) + 1);
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [tab, businesses.data, people.data]);
  const handlers = [...new Set((people.data?.people ?? []).flatMap((p) => p.registeredBy ?? []))].sort();
  const closeCount = (refund.data?.businesses.length ?? 0) + (refund.data?.jobSeekers.length ?? 0);

  const showAllOwners = (all: boolean) => {
    writePlace({ ownerAll: all });
    setOwnerAll(all);
  };
  const go = (next: NonNullable<DeskPlace['tab']>) => {
    // Coming from tab 1, tab 2 keeps the work picked there.
    if (tab === 'work' && next === 'owners') showAllOwners(false);
    writePlace({ tab: next });
    setTab(next);
  };
  const toWork = (key: string) => {
    writePlace({ tradeKey: key, calledId: null });
    setTradeKey(key);
    go('work');
  };
  const pickOwnerWork = (key: string) => {
    showAllOwners(!key);
    if (!key) return;
    writePlace({ tradeKey: key, calledId: null });
    setTradeKey(key);
  };
  const toBusiness = (id: string) => {
    // The business asked for must be on the list, whatever work it needs.
    showAllOwners(true);
    writePlace({ businessId: id });
    setBusinessId(id);
    go('owners');
  };

  /** One choice at a time, kept as '' when none. */
  const one = (key: 'business' | 'fee' | 'signed' | 'paid499' | 'called' | 'hits' | 'handledBy', label: string, options: ReadonlyArray<readonly [string, string]>, words?: string): FilterGroup => ({
    key, label, words, single: true, options: options.map(([value, text]) => ({ value, label: text })), value: f[key] ? [f[key]] : [],
    onChange: (v) => set(key, (v[0] ?? '') as never),
  });
  const mates = people.data?.people ?? [];
  const languages = new Map<string, number>();
  for (const p of mates) for (const l of new Set((p.languages ?? []).map((x) => x.toLowerCase()))) languages.set(l, (languages.get(l) ?? 0) + 1);
  const only: ReadonlyArray<readonly ['closeToRefund' | 'withinTravel' | 'payFits', string]> = tab === 'owners' ? [['closeToRefund', 'Close to refund']] : [['closeToRefund', 'Close to refund'], ['withinTravel', 'Within travel distance'], ['payFits', 'Pay fits']];
  const onlyGroup: FilterGroup = {
    key: 'only', label: 'Show only', options: only.map(([value, label]) => ({ value, label })), value: only.filter(([k]) => f[k]).map(([k]) => k),
    onChange: (v) => setF((x) => ({ ...x, ...Object.fromEntries(only.map(([k]) => [k, v.includes(k)])) })),
  };
  const picked = tab === 'owners' ? ownerKey : selectedKey;
  const shared: FilterGroup[] = [
    {
      key: 'work', label: 'Kind of work', words: 'trade trades job', single: true, required: tab === 'work',
      options: (work.data?.rows ?? []).map((r) => ({ value: r.tradeKey, label: r.trade })), value: picked ? [picked] : [],
      onChange: (v) => (tab === 'owners' ? pickOwnerWork(v[0] ?? '') : v[0] && toWork(v[0])),
    },
    { key: 'areas', label: 'Area', words: 'place location', options: areas.map((a) => ({ value: a.name, label: a.name, count: a.count })), value: f.areas, onChange: (v) => set('areas', v) },
  ];
  const business = one('business', 'Business', (businesses.data?.rows ?? []).map((b) => [b.id, b.name]));
  const signed = one('signed', 'Business signed', [['yes', 'Signed'], ['no', 'Not signed']], 'agreement');
  const firstHire = one('paid499', 'First-hire fee', [['yes', 'Paid'], ['no', 'Not paid']]);
  // Only the filters that change the list on screen; the other two tabs have none.
  const groups: FilterGroup[] = tab === 'owners' ? [...shared, business, onlyGroup, signed, firstHire] : tab !== 'work' ? [] : [
    ...shared,
    ...(showPay ? [{ key: 'salary', label: 'Salary wanted', words: 'pay', options: salaryChoices(mates.map(wantedBands)), value: f.salary, onChange: (v: string[]) => set('salary', v) }] : []),
    { key: 'languages', label: 'Language', words: 'speaks', options: [...languages].sort((a, b) => b[1] - a[1]).map(([l, count]) => ({ value: l, label: l.charAt(0).toUpperCase() + l.slice(1), count })), value: f.languages, onChange: (v) => set('languages', v) },
    business,
    onlyGroup,
    one('fee', 'Job seeker fee', [['paid', 'Paid'], ['not', 'Not paid']]),
    signed,
    firstHire,
    one('called', 'Called?', [['call_back_due', 'Call back due'], ['never_called', 'Never called'], ['tried', 'No answer'], ['called', 'Spoken to']]),
    one('hits', 'Hits', [['yes', 'With a hit'], ['no', 'No hit']]),
    ...(role === 'ceo' || role === 'team_lead' ? [one('handledBy', 'Handled by', handlers.map((h) => [h, h]), 'agent')] : []),
  ];

  return (
    <div className={`lb-page md${callAgent ? ' lb-ca' : ''}`} data-portal={portal.key}>
      <TopBar title="Matches" subtitle="Pick a job on the left: the people who fit are on the right, best match first." />
      <section ref={section} className="card md-section" aria-label="Calling">
        <div className="md-tabs" role="tablist" aria-label="Calling">
          <button type="button" role="tab" aria-selected={tab === 'side'} className={tab === 'side' ? 'on' : ''} onClick={() => go('side')}>Jobs and people, side by side</button>
          <button type="button" role="tab" aria-selected={tab === 'work'} className={tab === 'work' ? 'on' : ''} onClick={() => go('work')}>1 · Call job seekers · by work</button>
          <button type="button" role="tab" aria-selected={tab === 'owners'} className={tab === 'owners' ? 'on' : ''} onClick={() => go('owners')}>2 · Call owners · by business</button>
          <button type="button" role="tab" aria-selected={tab === 'refund'} className={`md-red${tab === 'refund' ? ' on' : ''}`} onClick={() => go('refund')}>3 · Close to refund · {closeCount}</button>
          <button type="button" role="tab" aria-selected={tab === 'needs'} className={tab === 'needs' ? 'on' : ''} onClick={() => go('needs')}>Paid, needs action{needs > 0 ? ` (${needs})` : ''}</button>
        </div>
        {tab !== 'side' && (
          <div className="md-filters">
            <FilterBox
              groups={groups}
              search={f.search}
              onSearch={(v) => set('search', v)}
              searchLabel="Search"
              placeholder="Name, business, JS- / BZ- / VC- code, work, area, language…"
              sort={tab === 'work' ? { value: f.sort, onChange: (v) => set('sort', v as Filters['sort']), options: [['best', 'Best match first'], ['nearest', 'Nearest first'], ['newest', 'Newest first']] } : undefined}
              onClear={() => { setF((x) => ({ ...NO_FILTERS, mine: x.mine })); if (tab === 'owners') showAllOwners(true); }}
            />
            <span className="md-actions">
              <button type="button" className={`md-chip${f.mine ? ' on' : ''}`} aria-pressed={f.mine} onClick={() => set('mine', !f.mine)}>Mine</button>
            </span>
          </div>
        )}
        {tab === 'side' && <SideBySide />}
        {tab === 'work' && elsewhere.length > 0 && (
          <p className="sub" data-testid="search-elsewhere">
            Also found in: {elsewhere.map((w) => <button key={w.tradeKey} type="button" className="linkbtn" onClick={() => toWork(w.tradeKey)}>{w.trade}</button>)}
          </p>
        )}
        {tab === 'work' && <ByWork filters={f} refundBusinessIds={refundBusinessIds} refundDays={refundDays} tradeKey={selectedKey} onTradeKey={setTradeKey} onSearch={(v) => set('search', v)} />}
        {tab === 'owners' && <ByBusiness filters={f} refundBusinessIds={refundBusinessIds} businessId={businessId} onBusiness={setBusinessId} onWork={toWork} tradeKey={ownerKey} trade={ownerTrade} />}
        {tab === 'refund' && <CloseToRefundTab filters={f} onBusiness={toBusiness} />}
        {tab === 'needs' && <NeedsAction portalKey={portal.key} />}
      </section>

      {/* Owner, 31 Dec 2026: the lists come first; the counts are under them. */}
      <div className="card md-bar">
        <div className="md-actions" role="group" aria-label="Dates for tiles A and B">
          {PERIODS.map(([key, label]) => (
            <button key={key} type="button" className={`md-chip${period === key ? ' on' : ''}`} aria-pressed={period === key} onClick={() => setPeriod(key)}>{label}</button>
          ))}
          {period === 'custom' && (
            <>
              <label>From <input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} /></label>
              <label>To <input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} /></label>
            </>
          )}
        </div>
      </div>

      {summary.error && <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />}
      {!summary.data && !summary.error && <SkeletonCard height={220} />}
      {summary.data && <DeskTiles s={summary.data} onRefund={() => { go('refund'); section.current?.scrollIntoView?.({ block: 'start' }); }} />}

      <InterviewsBox />
    </div>
  );
}
