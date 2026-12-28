import { useMemo, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { TopBar } from '../../../components/TopBar';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { AreaPicker, type AreaCount } from '../../../components/AreaPicker';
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
import { NO_FILTERS, type Filters } from './filters';
import { InterviewsBox } from './InterviewsBox';
import { readPlace, writePlace, type DeskPlace } from './match-call';
import { useDeskRole } from './parts';
import './desk.css';
import { SearchSelect } from '../../../components/fields/SearchSelect';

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

function Select({ label, value, onChange, options, empty = label }: { label: string; value: string; onChange: (v: string) => void; options: ReadonlyArray<readonly [string, string]>; empty?: string }) {
  return (
    <SearchSelect aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </SearchSelect>
  );
}

/** The matchmaker desk (owner, 28 Dec 2026): job seekers are called by work, owners by business. One component, scoped by role. */
export function MatchmakerDesk() {
  const now = useNow();
  const portal = usePortal();
  const { callAgent, role } = useDeskRole();
  const [place] = useState<DeskPlace>(readPlace);
  const [tab, setTab] = useState<NonNullable<DeskPlace['tab']>>(place.tab ?? 'work');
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
  const people = useWorkPeople(selectedKey);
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

  return (
    <div className={`lb-page md${callAgent ? ' lb-ca' : ''}`} data-portal={portal.key}>
      <TopBar title="Matches" subtitle="Call job seekers once per kind of work and offer every job that fits. Then call each owner once about all their vacancies." />
      <div className="card md-bar">
        <input type="search" aria-label="Search" placeholder="Search name, business or JS- / BZ- / VC- code" value={f.search} onChange={(e) => set('search', e.target.value)} />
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
        <span className="md-actions">
          {(role === 'ceo' || role === 'team_lead') && <Select label="Handled by: everyone" value={f.handledBy} onChange={(v) => set('handledBy', v)} options={handlers.map((h) => [h, h])} />}
          <button type="button" className={`md-chip${f.mine ? ' on' : ''}`} aria-pressed={f.mine} onClick={() => set('mine', !f.mine)}>Mine</button>
        </span>
      </div>

      {summary.error && <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />}
      {!summary.data && !summary.error && <SkeletonCard height={220} />}
      {summary.data && <DeskTiles s={summary.data} onRefund={() => go('refund')} />}

      <div className="card md-bar md-filters" role="group" aria-label="Filters">
        <Select
          label="Kind of work"
          empty={tab === 'owners' ? 'All kinds of work' : undefined}
          value={(tab === 'owners' ? ownerKey : selectedKey) ?? ''}
          onChange={(v) => (tab === 'owners' ? pickOwnerWork(v) : v && toWork(v))}
          options={(work.data?.rows ?? []).map((r) => [r.tradeKey, r.trade])}
        />
        <AreaPicker areas={areas} value={f.areas} onChange={(v) => set('areas', v)} />
        <Select label="Business" value={f.business} onChange={(v) => set('business', v)} options={(businesses.data?.rows ?? []).map((b) => [b.id, b.name])} />
        <label><input type="checkbox" checked={f.closeToRefund} onChange={(e) => set('closeToRefund', e.target.checked)} /> Close to refund</label>
        <label><input type="checkbox" checked={f.withinTravel} onChange={(e) => set('withinTravel', e.target.checked)} /> Within travel distance</label>
        <label><input type="checkbox" checked={f.payFits} onChange={(e) => set('payFits', e.target.checked)} /> Pay fits</label>
        <Select label="Job seeker fee" value={f.fee} onChange={(v) => set('fee', v as Filters['fee'])} options={[['paid', 'Paid'], ['not', 'Not paid']]} />
        <Select label="Business signed" value={f.signed} onChange={(v) => set('signed', v as Filters['signed'])} options={[['yes', 'Signed'], ['no', 'Not signed']]} />
        <Select label="First-hire fee" value={f.paid499} onChange={(v) => set('paid499', v as Filters['paid499'])} options={[['yes', 'Paid'], ['no', 'Not paid']]} />
        <Select label="Called?" value={f.called} onChange={(v) => set('called', v as Filters['called'])} options={[['call_back_due', 'Call back due'], ['never_called', 'Never called'], ['tried', 'No answer'], ['called', 'Spoken to']]} />
        <Select label="Hits" value={f.hits} onChange={(v) => set('hits', v as Filters['hits'])} options={[['yes', 'With a hit'], ['no', 'No hit']]} />
        <SearchSelect aria-label="Sort" value={f.sort} onChange={(e) => set('sort', e.target.value as Filters['sort'])}>
          <option value="best">Sort: Best match first</option>
          <option value="nearest">Sort: Nearest first</option>
          <option value="newest">Sort: Newest first</option>
        </SearchSelect>
        <button type="button" className="linkbtn" onClick={() => { setF(NO_FILTERS); if (tab === 'owners') showAllOwners(true); }}>Clear all</button>
      </div>

      <section className="card md-section" aria-label="Calling">
        <div className="md-tabs" role="tablist" aria-label="Calling">
          <button type="button" role="tab" aria-selected={tab === 'work'} className={tab === 'work' ? 'on' : ''} onClick={() => go('work')}>1 · Call job seekers · by work</button>
          <button type="button" role="tab" aria-selected={tab === 'owners'} className={tab === 'owners' ? 'on' : ''} onClick={() => go('owners')}>2 · Call owners · by business</button>
          <button type="button" role="tab" aria-selected={tab === 'refund'} className={`md-red${tab === 'refund' ? ' on' : ''}`} onClick={() => go('refund')}>3 · Close to refund · {closeCount}</button>
          <button type="button" role="tab" aria-selected={tab === 'needs'} className={tab === 'needs' ? 'on' : ''} onClick={() => go('needs')}>Paid, needs action{needs > 0 ? ` (${needs})` : ''}</button>
        </div>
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

      <InterviewsBox />
    </div>
  );
}
