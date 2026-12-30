import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { StatusPill } from '../../../components/Badge';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { Tabs } from '../../../components/Tabs';
import { TopBar } from '../../../components/TopBar';
import { inyoraTab as w } from '../../../i18n/inyora';
import { customPeriod, periodFor, type Period } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { PEOPLE_LINES, readPick, usePayments, usePeople, useReport, type PeopleLine, type StoppedKey } from './data';
import { Hero } from './Hero';
import { Improve } from './Improve';
import { Overview } from './Overview';
import { People } from './People';
import { Settings } from './Settings';
import './inyora.css';

type View = 'overview' | 'people' | 'improve' | 'settings';
const VIEWS: readonly View[] = ['overview', 'people', 'improve', 'settings'];
const TONE = { on: 'good', test: 'warn', off: 'danger' } as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The days, the part of the page and the list live in the address, so "back" from a chat returns to the same place. No days in it = today. */
function periodIn(params: URLSearchParams, now: Date): Period {
  const [preset, from, to] = [params.get('p'), params.get('from') ?? '', params.get('to') ?? ''];
  if (preset === 'week' || preset === 'month') return periodFor(preset, now);
  return preset === 'custom' && DAY.test(from) && DAY.test(to) ? customPeriod(from, to) : periodFor('today', now);
}

/**
 * C-Inyora (owner, 29 Dec 2026): everything the WhatsApp sales bot does, what needs the CEO, and every setting of hers. CEO only.
 * Each part asks the server for itself and shows its own error, so one failed answer never blanks the page.
 */
export default function InyoraScreen() {
  const now = useNow(60_000);
  const [params, setParams] = useSearchParams();
  const period = periodIn(params, now);
  const view = VIEWS.find((v) => v === params.get('tab')) ?? 'overview';
  const line = PEOPLE_LINES.find((l) => l === params.get('line')) ?? 'all';
  const stop = params.get('stop') as StoppedKey | null;
  const change = useCallback(
    (next: Record<string, string | null>, replace = false) =>
      setParams((old) => {
        const out = new URLSearchParams(old);
        for (const [key, value] of Object.entries(next)) if (value) out.set(key, value); else out.delete(key);
        return out;
      }, { replace }),
    [setParams],
  );
  const setPeriod = (p: Period) => change(p.preset === 'today' ? { p: null, from: null, to: null } : p.preset === 'custom' ? { p: 'custom', from: p.from, to: p.to } : { p: p.preset, from: null, to: null }, true);
  /** What was tapped sits below the first look on a phone: bring the part it opened into sight. */
  const goTo = (id: string) => setTimeout(() => document.getElementById(id)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 60);
  const show = (next: PeopleLine, at?: StoppedKey) => {
    change({ tab: 'people', line: next === 'all' ? null : next, stop: at ?? null, only: null });
    goTo('inyora-view');
  };
  const open = (next: View) => change({ tab: next === 'overview' ? null : next, line: null, stop: null, only: null });
  const pickReviews = (only: string | null) => {
    change({ only });
    goTo('inyora-view');
  };
  const openSettings = () => {
    open('settings');
    goTo('inyora-view');
  };
  const toPayments = () => {
    if (view !== 'overview') open('overview');
    goTo('inyora-payments');
  };

  const report = useReport(period);
  const payments = usePayments();
  const team = usePeople('needs_team', period);
  const mode = report.data?.switches.mode;
  return (
    <div className="lb-page iny">
      <TopBar
        title={w.title}
        subtitle={w.subtitle}
        titleBadge={mode ? <StatusPill tone={TONE[mode as keyof typeof TONE] ?? 'muted'}>{w.status[mode] ?? w.statusUnknown}</StatusPill> : undefined}
        period={period}
        onPeriodChange={setPeriod}
      />
      {report.data ? (
        <Hero report={report.data} payments={payments} team={team} onSettings={openSettings} onTeam={() => show('needs_team')} onPayments={toPayments} />
      ) : report.error ? (
        <ErrorState error={report.error} onRetry={() => void report.refetch()} />
      ) : (
        <SkeletonCard height={170} />
      )}
      <Tabs label={w.viewsLabel} value={view} onChange={open} items={VIEWS.map((key) => ({ key, label: w.views[key] }))}>
        <div id="inyora-view">
          {view === 'overview' && <Overview report={report} payments={payments} team={team} period={period} onShow={show} onSettings={openSettings} />}
          {view === 'people' && <People line={line} stop={stop} period={period} onLine={(l) => change({ line: l === 'all' ? null : l, stop: null }, true)} />}
          {view === 'improve' && <Improve period={period} pick={readPick(params.get('only'))} onPick={pickReviews} onSettings={openSettings} />}
          {view === 'settings' && <Settings />}
        </div>
      </Tabs>
    </div>
  );
}
