import { RecordingPlayer } from '../_quality/RecordingPlayer';
import '../_lib/console.css';
import './call.css';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TopBar } from '../../../components/TopBar';
import { Tabs } from '../../../components/Tabs';
import { useToast } from '../../../components/Toast';
import { useAuth } from '../../../auth/AuthProvider';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { formatDayMonthIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { isSearchable, useSearch } from '../../../lib/search/searchApi';
import { LiveCallPanel } from '../../../phone/LiveCallPanel';
import { usePhone } from '../../../phone/PhoneProvider';
import { RowStrip } from '../../../components/SamePersonStrip';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { seedRegistrationDraft } from '../CA18-WhatsApp/api';
import { groupCalls } from './group';
import { outcomeOwedBy } from '../_lib/useCallActions';

type SubjectType = 'job_seeker' | 'business' | 'referral';
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'] as const;

interface DialKnown {
  known: true;
  subjectType: SubjectType;
  subjectId: string;
  matches: number;
}
interface DialUnknown {
  known: false;
  callRecordId: string;
  callCode: string;
  prefill: string;
}
type DialResult = DialKnown | DialUnknown;

type CallKind = 'dialled' | 'received' | 'missed';
type LogFilter = 'all' | CallKind;

interface RecentCall {
  id: string;
  /** Older answers leave it out: then the direction says it. */
  kind?: CallKind;
  direction: 'inbound' | 'outbound';
  status: string;
  answered: boolean;
  durationSec: number | null;
  at: string;
  subjectType: SubjectType | null;
  subjectId: string | null;
  name: string | null;
  personCode: string | null;
  /** The last 4 digits of a number we do not have; never the number. */
  last4?: string | null;
  /** The whole number (owner, 17 Dec 2026). */
  phone?: string | null;
  canRedial?: boolean;
  canRegister?: boolean;
  /** A recording of this call is kept: the agent can play it (owner, 16 Dec 2026). */
  hasRecording?: boolean;
  /** Answered, but no outcome saved yet: show "Add outcome" so it can be done later (owner, 21 Dec 2026). */
  needsOutcome?: boolean;
}

const kindOf = (r: RecentCall): CallKind => r.kind ?? (r.direction === 'inbound' ? 'received' : 'dialled');

const lenText = (sec: number | null): string => {
  const s = Math.max(0, Math.round(sec ?? 0));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
};

type T = ReturnType<typeof useT>;
const dirIcon = (kind: CallKind) => (kind === 'dialled' ? '↗' : '↙');
const dirLabel = (t: T, kind: CallKind) => (kind === 'missed' ? t('call.recent.missed') : kind === 'received' ? t('call.recent.in') : t('call.recent.out'));
/** What happened on one call: Missed, Answered · 2 min, No answer, … */
function stateText(t: T, r: RecentCall): string {
  if (kindOf(r) === 'missed') return t('call.recent.missed');
  if (r.answered) return t('call.recent.answered', { len: lenText(r.durationSec) });
  if (r.status === 'failed') return t('call.recent.failed');
  if (['initiated', 'ringing', 'in_progress', 'answered'].includes(r.status)) return t('call.recent.ringing');
  return t('call.recent.noAnswer');
}

/** Place a call to someone who is on a record: the same request as Call on their profile. */
function usePlaceKnown() {
  return useMutation({
    mutationFn: (v: { subjectType: SubjectType; subjectId: string }) =>
      api.post<{ callRecordId: string }>('/calls', { subjectType: v.subjectType, subjectId: v.subjectId, purpose: 'general' }),
  });
}

/**
 * The Call tab (7 Dec 2026), the same for everyone who calls from the office: a dial pad, the live call (mute, hold, keypad,
 * hand-over, three-way), recent calls, and a person search with a Call button. A typed number that is on a record is called
 * through that record; a number we do not have is called as a new number and the agent is asked to add the details after.
 */
export default function CallTab() {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const to = useScreenPath();
  const portal = usePortal();
  const { session } = useAuth();
  const phone = usePhone();
  const qc = useQueryClient();
  const [digits, setDigits] = useState('');
  const [tab, setTab] = useState<'recent' | 'people'>('recent');
  const [unknown, setUnknown] = useState<DialUnknown | null>(null);
  const [filter, setFilter] = useState<LogFilter>('all');
  const placeKnown = usePlaceKnown();
  const can = (id: string) => portal.screens.some((s) => s.id === id);

  const recent = useQuery({
    queryKey: ['call-tab', 'recent'],
    queryFn: () => api.get<RecentCall[]>('/call-tab/recent'),
    refetchInterval: 15_000,
  });
  // 23 Dec 2026: every open missed person (one row each, newest ring first), 50 at a time, with the true total for the chip.
  const missedPages = useInfiniteQuery({
    queryKey: ['call-tab', 'missed'],
    queryFn: ({ pageParam }) => api.get<MissedPage>(`/call-tab/missed?offset=${pageParam}&limit=${MISSED_PAGE}`),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.hasMore ? all.reduce((n, p) => n + p.rows.length, 0) : undefined),
    refetchInterval: 15_000,
    retry: false,
  });
  const fromList = (recent.data ?? []).filter((r) => kindOf(r) !== 'missed');
  const missedRows = missedPages.data ? missedPages.data.pages.flatMap((p) => p.rows) : (recent.data ?? []).filter((r) => kindOf(r) === 'missed');
  const allRows = [...fromList, ...missedRows].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const missedTotal = missedPages.data ? missedPages.data.pages[0]!.total : missedRows.length;

  const fail = (e: unknown) => {
    toast.error(isApiError(e) ? e.message : t('call.dial.failed'));
    // 21 Dec 2026: blocked because the last answered call has no outcome: open that call's outcome box.
    const owed = outcomeOwedBy(e);
    if (owed && can('CA05-OnCall')) navigate(to('CA05-OnCall', { id: owed }));
  };
  const notReady = phone?.state.kind !== 'ready';
  const refreshSoon = () => void qc.invalidateQueries({ queryKey: ['call-tab'] });

  const dial = useMutation({
    mutationFn: (number: string) => api.post<DialResult>('/call-tab/dial', { phone: number }),
    onSuccess: (res) => {
      if (res.known) {
        placeKnown.mutate({ subjectType: res.subjectType, subjectId: res.subjectId }, { onSuccess: refreshSoon, onError: fail });
        return;
      }
      setUnknown(res);
      refreshSoon();
    },
    onError: fail,
  });

  /** "Call again" on a number we do not have: the server looks the number up, the browser never holds it. */
  const redial = useMutation({
    mutationFn: (row: RecentCall) =>
      api.post<DialResult>(kindOf(row) === 'missed' ? `/call-tab/missed/${row.id}/call` : `/call-tab/recent/${row.id}/redial`, {}),
    onSuccess: (res) => {
      if (res.known) {
        placeKnown.mutate({ subjectType: res.subjectType, subjectId: res.subjectId }, { onSuccess: refreshSoon, onError: fail });
        return;
      }
      setUnknown(res);
      refreshSoon();
    },
    onError: fail,
  });
  /** "Register" on a row: a registration prefill from the server, then the registration opens with it. */
  const registerRow = useMutation({
    mutationFn: (row: RecentCall) =>
      api.post<{ prefill: string }>(kindOf(row) === 'missed' ? `/call-tab/missed/${row.id}/prefill` : `/call-tab/recent/${row.id}/prefill`, {}),
    onSuccess: (res) => {
      seedRegistrationDraft('job-seeker', session?.staff.id, { prefillRef: res.prefill });
      navigate(to('CA08-Register'));
    },
    onError: fail,
  });
  const callRow = (row: RecentCall) => {
    if (notReady) {
      toast.error(t('call.dial.notReady'));
      return;
    }
    if (row.subjectType && row.subjectId) {
      placeKnown.mutate({ subjectType: row.subjectType, subjectId: row.subjectId }, { onSuccess: refreshSoon, onError: fail });
      return;
    }
    setUnknown(null);
    redial.mutate(row);
  };

  const press = (k: string) => setDigits((d) => (d + k).replace(/[^\d]/g, '').slice(0, 13));
  const startDial = () => {
    if (notReady) {
      toast.error(t('call.dial.notReady'));
      return;
    }
    if (digits.replace(/\D/g, '').length < 10) {
      toast.error(t('call.dial.badNumber'));
      return;
    }
    setUnknown(null);
    dial.mutate(digits);
  };
  const callPerson = (subjectType: SubjectType, subjectId: string) => {
    if (notReady) {
      toast.error(t('call.dial.notReady'));
      return;
    }
    placeKnown.mutate({ subjectType, subjectId }, { onSuccess: refreshSoon, onError: fail });
  };

  const inCall = phone?.state.kind === 'live' || phone?.state.kind === 'ringing';
  const lastCallId = phone?.callRecordId ?? null;
  const canRecord = can('CA05-OnCall');
  const canRegister = can('CA08-Register');

  const addDetails = () => {
    if (!unknown) return;
    seedRegistrationDraft('job-seeker', session?.staff.id, { prefillRef: unknown.prefill });
    navigate(to('CA08-Register'));
  };

  return (
    <div className="lb-page lb-ca">
      <TopBar icon="callCenter" iconTone="navy" title={t('call.title')} subtitle={t('call.sub')} />
      <div className="ct-grid">
        <div className="ct-left">
          {inCall ? (
            <LiveCallPanel />
          ) : (
            <section className="card ct-dial" aria-label={t('call.dial.title')}>
              <h2 className="ct-h">{t('call.dial.title')}</h2>
              <input
                className="ct-number"
                inputMode="tel"
                value={digits}
                placeholder={t('call.dial.placeholder')}
                aria-label={t('call.dial.placeholder')}
                onChange={(e) => setDigits(e.target.value.replace(/[^\d]/g, '').slice(0, 13))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') startDial();
                }}
              />
              <div className="ct-keys">
                {KEYS.map((k) => (
                  <button key={k} type="button" className="ct-key" onClick={() => press(k)} aria-label={`dial ${k}`}>
                    {k}
                  </button>
                ))}
              </div>
              <div className="ct-actions">
                <button type="button" className="btn bs" onClick={() => setDigits((d) => d.slice(0, -1))} aria-label={t('call.dial.back')}>
                  ⌫
                </button>
                <button type="button" className="btn bg ct-call" onClick={startDial} disabled={dial.isPending || placeKnown.isPending}>
                  {t('call.dial.call')}
                </button>
              </div>
              <p className="ct-help">{t('call.dial.help')}</p>
            </section>
          )}

          {unknown && (
            <section className="card ct-note" role="status">
              <strong>{t('call.unknown.title')}</strong>
              <p>{t('call.unknown.body')}</p>
              <div className="ct-actions">
                {canRegister && !inCall && (
                  <button type="button" className="btn bg" onClick={addDetails}>
                    {t('call.unknown.add')}
                  </button>
                )}
                <button type="button" className="btn bs" onClick={() => setUnknown(null)}>
                  {t('call.unknown.dismiss')}
                </button>
              </div>
            </section>
          )}

          {!inCall && lastCallId && canRecord && (
            <section className="card ct-note">
              <strong>{t('call.last.title')}</strong>
              <div className="ct-actions">
                <Link className="btn bg" to={to('CA05-OnCall', { id: lastCallId })}>
                  {t('call.last.open')}
                </Link>
              </div>
            </section>
          )}
        </div>

        <div className="ct-right">
          <Tabs
            label={t('call.title')}
            value={tab}
            onChange={setTab}
            items={[
              { key: 'recent', label: t('call.tab.recent') },
              { key: 'people', label: t('call.tab.people') },
            ]}
          >
            {tab === 'recent' ? (
              <Recent
                rows={allRows}
                missedTotal={missedTotal}
                hasMoreMissed={Boolean(missedPages.hasNextPage)}
                loadingMore={missedPages.isFetchingNextPage}
                onMore={() => void missedPages.fetchNextPage()}
                filter={filter}
                onFilter={setFilter}
                onCall={callRow}
                onRegister={(row) => registerRow.mutate(row)}
                canRegister={canRegister}
                busy={redial.isPending || placeKnown.isPending || registerRow.isPending}
                to={to}
                can={can}
              />
            ) : (
              <People onCall={callPerson} />
            )}
          </Tabs>
          <TodayLinks can={can} to={to} />
        </div>
      </div>
    </div>
  );
}

const MISSED_PAGE = 50;
/** The server keeps this many dialled/received calls (last 14 days). */
const RECENT_CALLS_CAP = 80;
interface MissedPage {
  rows: RecentCall[];
  total: number;
  hasMore: boolean;
}

const FILTERS: LogFilter[] = ['all', 'dialled', 'received', 'missed'];

function Recent({
  rows,
  missedTotal,
  hasMoreMissed,
  loadingMore,
  onMore,
  filter,
  onFilter,
  onCall,
  onRegister,
  canRegister,
  busy,
  to,
  can,
}: {
  rows: RecentCall[];
  /** The true number of people with an open missed call (the list may hold only the first pages). */
  missedTotal: number;
  hasMoreMissed: boolean;
  loadingMore: boolean;
  onMore: () => void;
  filter: LogFilter;
  onFilter: (f: LogFilter) => void;
  onCall: (row: RecentCall) => void;
  onRegister: (row: RecentCall) => void;
  canRegister: boolean;
  busy: boolean;
  to: ReturnType<typeof useScreenPath>;
  can: (id: string) => boolean;
}) {
  const t = useT();
  const [openKey, setOpenKey] = useState<string | null>(null);
  if (rows.length === 0) return <p className="ct-help">{t('call.recent.empty')}</p>;
  // Dialled / received are the last RECENT_CALLS_CAP calls: say "80+" only when that cap was reached. Missed is the true count.
  const capped = (f: 'dialled' | 'received') => rows.filter((r) => kindOf(r) === f).length;
  const callsShown = rows.filter((r) => kindOf(r) !== 'missed').length;
  const count = (f: LogFilter): string => {
    if (f === 'missed') return String(missedTotal);
    if (f === 'all') return `${callsShown + missedTotal}${callsShown >= RECENT_CALLS_CAP ? '+' : ''}`;
    const n = capped(f);
    return callsShown >= RECENT_CALLS_CAP ? `${n}+` : String(n);
  };
  const shown = filter === 'all' ? rows : rows.filter((r) => kindOf(r) === filter);
  const today = istDateKey(new Date());
  let lastDay = '';
  return (
    <>
      <div className="ct-chips" role="group" aria-label={t('call.filter.label')}>
        {FILTERS.map((f) => (
          <button key={f} type="button" className={`ct-chip${filter === f ? ' ct-chip--on' : ''}`} aria-pressed={filter === f} onClick={() => onFilter(f)}>
            {t(`call.filter.${f}`)} ({count(f)})
          </button>
        ))}
      </div>
      {shown.length === 0 && <p className="ct-help">{t('call.recent.emptyFilter')}</p>}
      <ul className="ct-list">
        {groupCalls(shown).map((g) => {
          const r = g.calls[0];
          const kind = kindOf(r);
          const day = g.day;
          const header = day !== lastDay && day !== today ? formatDayMonthIST(r.at) : null;
          const firstOfDay = day !== lastDay;
          lastDay = day;
          const many = g.calls.length > 1;
          const open = many && openKey === g.key;
          const profile = r.personCode && r.subjectType === 'job_seeker' && can('CA04-Profile') ? to('CA04-Profile', { id: r.personCode }) : null;
          const who = r.name ?? (r.phone ? t('call.recent.newNumber', { number: r.phone }) : r.last4 ? t('call.recent.unknownLast4', { last4: r.last4 }) : t('call.recent.unknown'));
          const canCall = Boolean(r.subjectType && r.subjectId) || r.canRedial !== false;
          const newNumber = !(r.subjectType && r.subjectId);
          const missedCount = g.calls.filter((c) => kindOf(c) === 'missed').length;
          // The oldest answered call in this group that still owes an outcome (the one the next-call block points at).
          const owedCall = [...g.calls].reverse().find((c) => c.needsOutcome && kindOf(c) !== 'missed') ?? null;
          return (
            <li key={`${kind}:${r.id}`} className="ct-li">
              {firstOfDay && header && <div className="ct-day">{header}</div>}
              <div data-testid="call-row" className={`ct-row${kind === 'missed' ? ' ct-row--missed' : ''}`}>
                <span className={`ct-dir ct-dir--${kind}`} role="img" aria-label={dirLabel(t, kind)}>
                  {dirIcon(kind)}
                </span>
                <span className="ct-who">
                  <strong className={kind === 'missed' ? 'ct-missed' : undefined}>
                    {profile ? <Link to={profile}>{r.name}</Link> : who}
                    {many && <span className="ct-count"> ({g.calls.length})</span>}
                  </strong>
                  <span className="ct-sub">
                    {r.name && r.phone ? `${r.phone} · ` : ''}
                    {many && missedCount > 0 ? `${t('call.group.missed', { count: missedCount })} · ` : ''}
                    {stateText(t, r)} · {formatTimeIST(r.at)}
                  </span>
                </span>
                {many && (
                  <button
                    type="button"
                    className="btn bs lb-btn"
                    aria-expanded={open}
                    aria-label={t(open ? 'call.group.hide' : 'call.group.show', { count: g.calls.length })}
                    onClick={() => setOpenKey(open ? null : g.key)}
                  >
                    {open ? '▴' : '▾'} {g.calls.length}
                  </button>
                )}
                {owedCall && can('CA05-OnCall') && (
                  <Link
                    className="btn bg lb-btn"
                    data-testid="add-outcome"
                    title={t('call.recent.addOutcomeHint')}
                    to={to('CA05-OnCall', { id: owedCall.id })}
                  >
                    {t('call.recent.addOutcome')}
                  </Link>
                )}
                {newNumber && canRegister && r.canRegister && (
                  <button type="button" className="btn bs lb-btn" disabled={busy} onClick={() => onRegister(r)}>
                    {t('call.recent.register')}
                  </button>
                )}
                {canCall && (
                  <button type="button" className="btn bs lb-btn" disabled={busy} onClick={() => onCall(r)}>
                    {t('call.recent.callAgain')}
                  </button>
                )}
              </div>
              {can('CA18-WhatsApp') && <RowStrip source={kind === 'missed' ? { callbackTaskId: r.id } : { callRecordId: r.id }} />}
              {!many && kind !== 'missed' && r.hasRecording && (
                <div className="ct-rec" data-testid="call-recording">
                  <RecordingPlayer callId={r.id} compact />
                </div>
              )}
              {open && (
                <ul className="ct-calls" data-testid="call-group-list" aria-label={t('call.group.list', { name: r.name ?? who })}>
                  {g.calls.map((c) => {
                    const k = kindOf(c);
                    return (
                      <li key={`${k}:${c.id}`} className="ct-call-item">
                        <div className="ct-call-line">
                          <span className={`ct-dir ct-dir--${k}`} role="img" aria-label={dirLabel(t, k)}>
                            {dirIcon(k)}
                          </span>
                          <span className={k === 'missed' ? 'ct-missed' : undefined}>{dirLabel(t, k)}</span>
                          <span className="ct-sub">
                            {k === 'missed' ? '' : `${stateText(t, c)} · `}
                            {formatTimeIST(c.at)}
                          </span>
                        </div>
                        {k !== 'missed' && c.needsOutcome && can('CA05-OnCall') && (
                          <Link className="btn bg lb-btn" data-testid="add-outcome-item" to={to('CA05-OnCall', { id: c.id })}>
                            {t('call.recent.addOutcome')}
                          </Link>
                        )}
                        {k !== 'missed' && c.hasRecording && (
                          <div className="ct-rec" data-testid="call-recording">
                            <RecordingPlayer callId={c.id} compact />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {hasMoreMissed && (filter === 'all' || filter === 'missed') && (
        <button type="button" className="btn bs" disabled={loadingMore} onClick={onMore}>
          {loadingMore ? t('call.recent.loadingMore') : t('call.recent.showMore', { left: Math.max(0, missedTotal - rows.filter((r) => kindOf(r) === 'missed').length) })}
        </button>
      )}
    </>
  );
}

function People({ onCall }: { onCall: (type: SubjectType, id: string) => void }) {
  const t = useT();
  const [q, setQ] = useState('');
  const search = useSearch(q, null);
  const rows = (search.data?.results ?? []).filter((r) => r.type === 'job_seeker' || r.type === 'business' || r.type === 'referral');
  return (
    <div className="ct-people">
      <input className="ct-number" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('call.people.placeholder')} aria-label={t('call.people.placeholder')} />
      <p className="ct-help">{t('call.people.help')}</p>
      {isSearchable(q) && !search.isLoading && rows.length === 0 && <p className="ct-help">{t('call.people.none')}</p>}
      <ul className="ct-list">
        {rows.map((r) => (
          <li key={`${r.type}:${r.id}`} className="ct-row">
            <span className="ct-who">
              <strong>{r.name}</strong>
              <span className="ct-sub">
                {r.code} · {r.maskedPhone ?? ''}
              </span>
            </span>
            <button type="button" className="btn bg lb-btn" onClick={() => onCall(r.type as SubjectType, r.id)}>
              {t('call.people.call')}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TodayLinks({ can, to }: { can: (id: string) => boolean; to: ReturnType<typeof useScreenPath> }) {
  const t = useT();
  const links = [
    can('CA10-FollowUps') && { to: to('CA10-FollowUps'), label: t('call.today.followUps') },
    can('T-MissedCalls') && { to: to('T-MissedCalls'), label: t('call.today.missed') },
    can('CA18-WhatsApp') && { to: to('CA18-WhatsApp'), label: t('call.today.whatsapp') },
  ].filter(Boolean) as { to: string; label: string }[];
  if (links.length === 0) return null;
  return (
    <section className="card ct-today">
      <h3 className="ct-h">{t('call.today.title')}</h3>
      <ul className="ct-links">
        {links.map((l) => (
          <li key={l.to}>
            <Link to={l.to}>{l.label}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
