import './calls-chats.css';
import { useState, type FormEvent } from 'react';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../auth/AuthProvider';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { addDaysToKey, formatDateTimeIST, formatDayMonthIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { isSearchable } from '../../../lib/search/searchApi';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { RecordingPlayer } from '../../call-agent/_quality/RecordingPlayer';
import { callsPage, KIND_LABEL, length, peopleQuery, type CallFilters, type CallRow, type PersonRow } from './api';

type Days = 'today' | 'yesterday' | 'week' | 'pick';
const DIRECTIONS: Array<[string, string]> = [['', 'All calls'], ['in', 'Incoming'], ['out', 'Outgoing'], ['missed', 'Missed']];
const ANSWERED: Array<[string, string]> = [['', 'Answered or not'], ['yes', 'Answered'], ['no', 'Not answered']];
const LENGTHS: Array<[string, string]> = [['', 'Any length'], ['under1', 'Under 1 minute'], ['1to3', '1 to 3 minutes'], ['over3', 'Over 3 minutes']];

/**
 * Calls and chats (owner, 22 Dec 2026: "it is hard for me to track … how long the call went, who took the call"): one box
 * that finds anyone who called or messaged, registered or not, and under it every call with who took it and how long.
 * Tapping a person opens everything that happened with him in one timeline. The CEO sees everyone, a Manager his tree, a
 * Team Lead his team, a call agent his own people (the server decides).
 */
export default function CallsAndChats() {
  const to = useScreenPath();
  const now = useNow();
  const role = useAuth().session?.staff.role ?? '';
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [text, setText] = useState(q);

  // Every filter lives in the address, so Back from a person returns to the same list.
  const set = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace: true });
  };
  const find = (e: FormEvent) => {
    e.preventDefault();
    set({ q: text.trim() || null });
  };

  return (
    <div className="lb-page">
      <TopBar showSearch={false} title="Calls and chats" subtitle={role === 'call_agent' ? 'Find anyone you called, answered or chatted with, and read everything in one place.' : 'Find anyone who called or messaged, registered or not, and read everything in one place.'} />
      <Card>
        <form role="search" className="cc-find" onSubmit={find}>
          <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Name or phone number" aria-label="Find a person by name, phone number or ID" enterKeyHint="search" autoComplete="off" />
          <Button variant="primary" type="submit">Find</Button>
        </form>
        <p className="cc-hint">Type a name, the full number, the last 4 digits, or an ID such as JS-00096.</p>
      </Card>
      {q ? <People q={q} personPath={(ref) => to('Calls-Chats-Person', { ref })} onClear={() => { setText(''); set({ q: null }); }} /> : <Calls params={params} set={set} now={now} showAgents={role !== 'call_agent'} personPath={(ref) => to('Calls-Chats-Person', { ref })} />}
    </div>
  );
}

function People({ q, personPath, onClear }: { q: string; personPath: (ref: string) => string; onClear: () => void }) {
  const found = useQuery({ ...peopleQuery(q), enabled: isSearchable(q) });
  const people = found.data?.people ?? [];
  return (
    <Card title={found.data ? `${people.length} ${people.length === 1 ? 'person' : 'people'} for "${q}"` : `Looking for "${q}"`} aside={<Button size="compact" onClick={onClear}>Show all calls</Button>}>
      {!isSearchable(q) && <p className="cc-hint">Type at least 2 letters, the last 4 digits or the full number.</p>}
      {found.error && <ErrorState error={found.error} onRetry={() => void found.refetch()} />}
      {found.isLoading && <SkeletonCard height={140} />}
      {found.data && people.length === 0 && <p className="cc-hint">Nobody found. Check the spelling, or try the last 4 digits of the number.</p>}
      {people.length > 0 && (
        <ul className="cc-list" aria-label="People found">
          {people.map((p) => <PersonLine key={p.ref} p={p} to={personPath(p.ref)} />)}
        </ul>
      )}
    </Card>
  );
}

function PersonLine({ p, to }: { p: PersonRow; to: string }) {
  const did = [p.calls ? `${p.calls} ${p.calls === 1 ? 'call' : 'calls'}` : null, p.missed ? `${p.missed} missed` : null, p.hasChat ? 'WhatsApp chat' : null].filter(Boolean).join(' · ');
  return (
    <li className="cc-row">
      <span className="cc-dir" aria-hidden="true">{(p.name ?? '#').trim().charAt(0).toUpperCase()}</span>
      <div>
        <Link className="cc-who" to={to}>{p.name ?? p.phone ?? 'Number not kept'}</Link>
        <span className="cc-tag">{KIND_LABEL[p.kind]}</span>
      </div>
      <span className="cc-when">{p.lastAt ? formatDayMonthIST(p.lastAt) : ''}</span>
      <div className="cc-meta">
        {[p.code, p.name ? p.phone : null, did || 'No calls or chats yet'].filter(Boolean).join(' · ')}
        {p.handlers.length > 0 && <div>With {p.handlers.join(', ')}</div>}
      </div>
    </li>
  );
}

function Calls({ params, set, now, showAgents, personPath }: { params: URLSearchParams; set: (changes: Record<string, string | null>) => void; now: Date; showAgents: boolean; personPath: (ref: string) => string }) {
  const today = istDateKey(now);
  const days = (params.get('days') as Days | null) ?? 'today';
  const picked = { from: params.get('from') ?? today, to: params.get('to') ?? today };
  const range = days === 'yesterday' ? { from: addDaysToKey(today, -1), to: addDaysToKey(today, -1) } : days === 'week' ? { from: addDaysToKey(today, -6), to: today } : days === 'pick' ? picked : { from: today, to: today };
  const value = (key: string) => params.get(key) ?? '';
  const filters: CallFilters = { ...range, staffId: value('staff') || undefined, direction: value('kind') || undefined, answered: value('answered') || undefined, length: value('length') || undefined };
  const live = range.to === today;
  const list = useInfiniteQuery({
    queryKey: ['contact-history', 'calls', filters],
    queryFn: ({ pageParam }) => callsPage(filters, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.hasMore ? last.olderBefore : undefined),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (live && (query.state.data?.pages.length ?? 0) <= 1 ? 30_000 : false),
  });
  const first = list.data?.pages[0];
  const rows = list.data?.pages.flatMap((p) => p.rows) ?? [];
  const oneDay = range.from === range.to;
  const s = first?.summary;
  const select = (key: string, label: string, options: Array<[string, string]>) => (
    <label>
      {label}
      <select value={value(key)} onChange={(e) => set({ [key]: e.target.value || null })}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
  return (
    <>
      <Card>
        <div className="cc-filters">
          <label>
            Days
            <select value={days} onChange={(e) => set({ days: e.target.value === 'today' ? null : e.target.value, ...(e.target.value === 'pick' ? picked : { from: null, to: null }) })}>
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="week">Last 7 days</option>
              <option value="pick">Pick dates</option>
            </select>
          </label>
          {days === 'pick' && (
            <>
              <label>From<input type="date" value={picked.from} max={picked.to} onChange={(e) => e.target.value && set({ from: e.target.value })} /></label>
              <label>To<input type="date" value={picked.to} min={picked.from} max={today} onChange={(e) => e.target.value && set({ to: e.target.value })} /></label>
            </>
          )}
          {showAgents && select('staff', 'Agent', [['', 'Everyone'], ...(first?.agents ?? []).map((a): [string, string] => [a.id, a.name])])}
          {select('kind', 'Calls', DIRECTIONS)}
          {select('answered', 'Answered', ANSWERED)}
          {select('length', 'Length', LENGTHS)}
        </div>
      </Card>
      <StatGrid>
        <StatTile label="Calls" value={s?.calls ?? '—'} tone="royal" loading={list.isPending} />
        <StatTile label="Answered" value={s?.answered ?? '—'} tone="good" loading={list.isPending} />
        <StatTile label="Talk time" value={s ? length(s.talkSec) : '—'} tone="cyan" loading={list.isPending} />
        <StatTile label="Missed rings" value={s?.missed ?? '—'} tone={s?.missed ? 'orange' : 'navy'} loading={list.isPending} />
      </StatGrid>
      <Card title="Calls, newest first">
        {list.error && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
        {list.isPending && <SkeletonCard height={220} />}
        {list.data && rows.length === 0 && <p className="cc-hint">No calls here. Try other days or clear a filter.</p>}
        {rows.length > 0 && (
          <ul className="cc-list" aria-label="Calls">
            {rows.map((r) => <CallLine key={`${r.kind}${r.id}`} r={r} to={personPath(r.ref)} oneDay={oneDay} />)}
          </ul>
        )}
        {list.hasNextPage && (
          <div className="cc-more">
            <Button onClick={() => void list.fetchNextPage()} loading={list.isFetchingNextPage}>Show older calls</Button>
          </div>
        )}
      </Card>
    </>
  );
}

function CallLine({ r, to, oneDay }: { r: CallRow; to: string; oneDay: boolean }) {
  const missed = r.kind === 'missed';
  const what = missed
    ? `Missed call${r.rings > 1 ? `, rang ${r.rings} times` : ''}`
    : `${r.kind === 'in' ? 'Incoming' : 'Outgoing'}, ${r.answered ? length(r.durationSec) : 'not answered'}`;
  const who = missed
    ? r.outcome === 'called_back' ? `Called back${r.staff ? ` by ${r.staff.name}` : ''}` : r.staff ? `With ${r.staff.name}, not called back yet` : 'Nobody has it yet'
    : r.staff ? `${r.kind === 'in' ? 'Taken by' : 'Called by'} ${r.staff.name}` : null;
  return (
    <li className="cc-row">
      <span className={`cc-dir${missed ? ' is-missed' : !r.answered ? ' is-no' : r.kind === 'in' ? ' is-in' : ''}`} aria-hidden="true">{r.kind === 'out' ? '↗' : '↙'}</span>
      <Link className="cc-who" to={to}>{r.name ?? r.phone ?? 'Number not kept'}</Link>
      <span className="cc-when">{oneDay ? formatTimeIST(r.at) : formatDateTimeIST(r.at)}</span>
      <div className="cc-meta">
        <strong>{what}</strong>
        {who ? ` · ${who}` : ''}
        <div>{[r.code ?? KIND_LABEL[r.personKind], r.name ? r.phone : null].filter(Boolean).join(' · ')}</div>
      </div>
      {r.canPlay && <div className="cc-play"><RecordingPlayer callId={r.id} compact label="▶ Play" /></div>}
    </li>
  );
}
