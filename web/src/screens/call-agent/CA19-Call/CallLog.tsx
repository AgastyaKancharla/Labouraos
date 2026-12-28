import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useContactSummary, useSeen, type ContactSummary } from '../../../components/SamePersonStrip';
import { useT } from '../../../i18n/I18nProvider';
import { formatDayMonthIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { RecordingPlayer } from '../_quality/RecordingPlayer';
import { StartWhatsAppButton } from '../_lib/StartWhatsApp';
import { groupCalls, type CallGroup } from './group';
import { inProgress, isDue, kindOf, onDay, standingOf, type CallKind, type DayFilter, type LogFilter, type RecentCall, type Standing } from './log';

/** The server keeps this many dialled/received calls (last 14 days). */
const RECENT_CALLS_CAP = 80;
const FILTERS: LogFilter[] = ['all', 'dialled', 'received', 'missed'];
const DAYS: DayFilter[] = ['today', 'yesterday', 'fortnight'];

type T = ReturnType<typeof useT>;

export interface LogActions {
  onCall: (row: RecentCall) => void;
  onRegister: (row: RecentCall) => void;
  onAddOutcome: (row: RecentCall, who: string) => void;
  canRegister: boolean;
  busy: boolean;
}

const lenText = (sec: number | null): string => {
  const s = Math.max(0, Math.round(sec ?? 0));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
};
/** "8:20 PM", with the date in front when it is not today. */
const when = (iso: string) => (istDateKey(iso) === istDateKey(new Date()) ? formatTimeIST(iso) : `${formatDayMonthIST(iso)}, ${formatTimeIST(iso)}`);

const kindLabel = (t: T, k: CallKind) => (k === 'missed' ? t('call.recent.missed') : k === 'received' ? t('call.recent.in') : t('call.recent.out'));
function outcomeOfCall(t: T, r: RecentCall): string {
  if (r.answered) return t('call.recent.talked', { len: lenText(r.durationSec) });
  if (r.status === 'failed') return t('call.recent.failed');
  if (inProgress(r)) return t('call.recent.ringing');
  return t('call.recent.noAnswer');
}
const whoOf = (t: T, r: RecentCall) => r.name ?? r.phone ?? (r.last4 ? `••••${r.last4}` : t('call.recent.hidden'));

interface Person {
  g: CallGroup<RecentCall>;
  s: Standing;
  /** The call the line talks about: the newest one that fits the chosen tab and day. */
  shown: RecentCall;
}

export function CallLog({
  rows,
  notLoaded,
  hasMoreMissed,
  loadingMore,
  onMore,
  ...actions
}: LogActions & {
  rows: RecentCall[];
  /** People with an open missed call whose pages are not loaded yet (the server's true total less what is here). */
  notLoaded: number;
  hasMoreMissed: boolean;
  loadingMore: boolean;
  onMore: () => void;
}) {
  const t = useT();
  const [filter, setFilter] = useState<LogFilter>('all');
  const [day, setDay] = useState<DayFilter>('today');
  const [needs, setNeeds] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [showReturned, setShowReturned] = useState(false);

  // One line per person; the tabs and dates choose which people are listed, never what their history holds.
  const people = groupCalls(rows).map((g) => ({ g, s: standingOf(g.calls) }));
  const matching = (f: LogFilter, d: DayFilter): Person[] =>
    people
      .flatMap(({ g, s }) => {
        const shown = g.calls.find((c) => (f === 'all' || kindOf(c) === f) && onDay(c.at, d));
        return shown ? [{ g, s, shown }] : [];
      })
      .sort((a, b) => Date.parse(b.shown.at) - Date.parse(a.shown.at));
  // Owner, 28 Dec 2026: Missed holds only people still waiting (the same rule as the red (n)); a new ring brings them back.
  const listed = (f: LogFilter, d: DayFilter): Person[] => (f === 'missed' ? matching(f, d).filter((p) => p.s.waiting > 0) : matching(f, d));
  const returned = filter === 'missed' && !needs ? matching('missed', day).filter((p) => p.s.waiting === 0) : [];
  const ours = rows.filter((r) => kindOf(r) !== 'missed');
  const capped = ours.length >= RECENT_CALLS_CAP && ours.every((r) => onDay(r.at, day));
  const countText = (f: LogFilter): string => {
    const n = listed(f, day).length + (day === 'fortnight' && (f === 'all' || f === 'missed') ? notLoaded : 0);
    return `${n}${capped && f !== 'missed' ? '+' : ''}`;
  };
  // "Needs action" looks at the whole log, whatever day is chosen: nothing owed should hide behind a date.
  const needsCount = people.filter((p) => p.s.needsAction).length + notLoaded;
  const lines = needs ? listed(filter, 'fortnight').filter((p) => p.s.needsAction) : listed(filter, day);
  const today = istDateKey(new Date());

  const renderList = (list: Person[], greyed = false) => {
    let lastDay = today;
    return (
      <ul className={`ct-list${greyed ? ' ct-list--returned' : ''}`} data-testid={greyed ? 'returned-list' : undefined}>
        {list.map((p) => {
          const d = istDateKey(p.shown.at);
          const header = d !== lastDay ? formatDayMonthIST(p.shown.at) : null;
          lastDay = d;
          return (
            <li key={p.g.key}>
              {header && <div className="ct-day">{header}</div>}
              <Line {...p} open={openKey === p.g.key} onToggle={() => setOpenKey(openKey === p.g.key ? null : p.g.key)} {...actions} />
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <section className="card ct-log">
      <div className="ct-log__head">
        <div className="ct-chips" role="group" aria-label={t('call.filter.label')}>
          {FILTERS.map((f) => (
            <button key={f} type="button" className={`ct-tab${filter === f ? ' ct-tab--on' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {t(`call.filter.${f}`)} ({countText(f)})
            </button>
          ))}
        </div>
        <button type="button" className={`ct-chip ct-needs${needs ? ' ct-needs--on' : ''}`} aria-pressed={needs} onClick={() => setNeeds(!needs)}>
          {t('call.filter.needs', { count: needsCount })}
        </button>
      </div>
      <div className="ct-log__days">
        <div className="ct-chips" role="group" aria-label={t('call.day.label')}>
          {DAYS.map((d) => (
            <button
              key={d}
              type="button"
              className={`ct-chip${!needs && day === d ? ' ct-chip--on' : ''}`}
              aria-pressed={!needs && day === d}
              onClick={() => {
                setDay(d);
                setNeeds(false);
              }}
            >
              {t(`call.day.${d}`)}
            </button>
          ))}
        </div>
        <span className="ct-sub">{t('call.legend')}</span>
      </div>
      <div className="ct-scroll">
        {lines.length === 0 && <p className="ct-help">{t(rows.length === 0 ? 'call.recent.empty' : needs ? 'call.recent.nothingDue' : 'call.recent.emptyFilter')}</p>}
        {renderList(lines)}
        {hasMoreMissed && (filter === 'all' || filter === 'missed') && (
          <button type="button" className="btn bs" disabled={loadingMore} onClick={onMore}>
            {loadingMore ? t('call.recent.loadingMore') : t('call.recent.showMore', { left: notLoaded })}
          </button>
        )}
        {returned.length > 0 && (
          <>
            <button type="button" className="ct-chip ct-returned" aria-expanded={showReturned} onClick={() => setShowReturned(!showReturned)}>
              {t(showReturned ? 'call.missed.hideReturned' : 'call.missed.showReturned', { count: returned.length })}
            </button>
            {showReturned && renderList(returned, true)}
          </>
        )}
      </div>
    </section>
  );
}

function Line({
  g,
  s,
  shown: r,
  open,
  onToggle,
  onCall,
  onRegister,
  onAddOutcome,
  canRegister,
  busy,
}: LogActions & Person & { open: boolean; onToggle: () => void }) {
  const t = useT();
  const to = useScreenPath();
  const portal = usePortal();
  const canChat = portal.screens.some((x) => x.id === 'CA18-WhatsApp');
  const kind = kindOf(r);
  const who = whoOf(t, r);
  const registered = Boolean(r.subjectType && r.subjectId);
  const profile = registered && r.personCode && portal.screens.some((x) => x.id === 'CA04-Profile') ? to('CA04-Profile', { id: r.personCode }) : null;
  const canCall = registered || r.canRedial !== false;
  const registerFrom = registered ? null : (g.calls.find((c) => c.canRegister) ?? null);
  const recorded = g.calls.find((c) => kindOf(c) !== 'missed' && c.hasRecording) ?? null;
  const callWord = s.waiting ? 'call.recent.callBack' : s.retry ? 'call.recent.callAgain' : 'call.people.call';

  const { ref, seen } = useSeen<HTMLDivElement>(false);
  const summary = useContactSummary(kind === 'missed' ? { callbackTaskId: r.id } : { callRecordId: r.id }, seen && canChat);
  const [messaging, setMessaging] = useState(false);
  const chatId = summary.data?.chat?.id ?? null;

  return (
    <div className="ct-item" ref={ref}>
      <div data-testid="call-row" className="ct-row">
        <span className={`ct-dir ct-dir--${kind}`} role="img" aria-label={kindLabel(t, kind)}>
          {kind === 'dialled' ? '↗' : '↙'}
        </span>
        <div className="ct-who">
          <div className="ct-name">
            <strong>{profile ? <Link to={profile}>{who}</Link> : who}</strong>
            {s.waiting > 0 && (
              <span className="ct-waiting" data-testid="missed-count" title={t('call.line.waiting', { count: s.waiting })}>
                ({s.waiting})
              </span>
            )}
            {registered ? (
              <span className="ct-pill ct-pill--blue">
                {t(`call.kind.${r.subjectType!}`)}
                {r.personCode ? ` · ${r.personCode}` : ''}
              </span>
            ) : (
              <span className="ct-pill ct-pill--grey">{t('call.line.notRegistered')}</span>
            )}
          </div>
          <div className="ct-what">
            <b className={kind === 'missed' ? 'ct-missed' : undefined}>
              {kindLabel(t, kind)} · {formatTimeIST(r.at)}
            </b>
            {kind !== 'missed' && ` · ${outcomeOfCall(t, r)}`}
            <button type="button" className="ct-more" aria-expanded={open} onClick={onToggle}>
              {open ? '▴' : '▾'} {t(g.calls.length === 1 ? 'call.group.one' : 'call.group.many', { count: g.calls.length })}
            </button>
          </div>
          <div className="ct-state">
            {s.waiting > 0 && !s.retry && <span className="ct-pill ct-pill--red">{t('call.state.notCalledBack')}</span>}
            {s.returned && (
              <span className="ct-pill ct-pill--green">
                {s.returned.by && kindOf(s.returned.by) === 'received'
                  ? t('call.state.rangAgain', { time: when(s.returned.by.at), len: lenText(s.returned.by.durationSec) })
                  : s.returned.by
                    ? t('call.state.calledBackTalked', { time: when(s.returned.by.at), len: lenText(s.returned.by.durationSec) })
                    : t('call.state.calledBack', { time: s.returned.at ? when(s.returned.at) : '' })}
              </span>
            )}
            {s.retry && (
              <span className="ct-pill ct-pill--amber">
                {s.retry.retryAt && Date.parse(s.retry.retryAt) > Date.now() ? t('call.state.retryAfter', { time: when(s.retry.retryAt) }) : t('call.state.retryNow')}
              </span>
            )}
            {s.due.length > 0 ? (
              <button type="button" className="ct-outcome" onClick={() => onAddOutcome(s.due[0]!, who)}>
                {t('call.recent.addOutcome')}
              </button>
            ) : (
              s.done && <span className="ct-pill ct-pill--green">{t('call.state.outcomeAdded', { label: s.done.outcomeLabel! })}</span>
            )}
          </div>
          {canChat && summary.data && <div className="ct-sub">{plainLine(t, summary.data, registered)}</div>}
          {recorded && !open && <Recording id={recorded.id} />}
        </div>
        <div className="ct-btns">
          {canRegister && registerFrom && (
            <button type="button" className="btn bs lb-btn" disabled={busy} onClick={() => onRegister(registerFrom)}>
              {t('call.recent.register')}
            </button>
          )}
          {profile && (
            <Link className="btn bs lb-btn" to={profile}>
              {t('call.recent.open')}
            </Link>
          )}
          {canChat && chatId ? (
            <Link className="btn bs lb-btn" to={`${to('CA18-WhatsApp')}?c=${encodeURIComponent(chatId)}`}>
              {t('call.recent.whatsapp')}
            </Link>
          ) : (
            canChat &&
            registered &&
            (messaging ? (
              <StartWhatsAppButton kind={r.subjectType!} id={r.subjectId!} label={t('call.recent.sendFirst')} />
            ) : (
              <button type="button" className="btn bs lb-btn" onClick={() => setMessaging(true)}>
                {t('call.recent.whatsapp')}
              </button>
            ))
          )}
          {canCall && (
            <button type="button" className="btn bg lb-btn" disabled={busy} onClick={() => onCall(r)}>
              {t(callWord)}
            </button>
          )}
        </div>
      </div>
      {open && (
        <ul className="ct-calls" data-testid="call-group-list" aria-label={t('call.group.list', { name: who })}>
          {g.calls.map((c) => {
            const k = kindOf(c);
            return (
              <li key={`${k}:${c.id}`} className="ct-call-item">
                <div className="ct-call-line">
                  <span className="ct-sub">
                    {formatDayMonthIST(c.at)}, {formatTimeIST(c.at)}
                  </span>
                  <b className={`ct-kind ct-kind--${k}`}>{kindLabel(t, k)}</b>
                  {k !== 'missed' && <span>{outcomeOfCall(t, c)}</span>}
                  <span className="ct-sub">{t('call.line.you')}</span>
                  {isDue(c) ? (
                    <button type="button" className="ct-outcome" data-testid="add-outcome-item" onClick={() => onAddOutcome(c, who)}>
                      {t('call.recent.addOutcome')}
                    </button>
                  ) : (
                    k !== 'missed' && c.outcomeLabel && <span className="ct-pill ct-pill--green">✓ {c.outcomeLabel}</span>
                  )}
                </div>
                {k !== 'missed' && c.hasRecording && <Recording id={c.id} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Recording({ id }: { id: string }) {
  const t = useT();
  return (
    <div className="ct-rec" data-testid="call-recording">
      <RecordingPlayer callId={id} compact refusedText={t('call.rec.refused')} />
    </div>
  );
}

/** WhatsApp, last talk and who has it, in one plain line. */
export function plainLine(t: T, s: ContactSummary, registered: boolean): string {
  const date = (iso: string) => formatDayMonthIST(iso);
  const c = s.chat;
  const chat = !c
    ? t('call.line.noChat')
    : c.waitingSince || c.lastMessageFrom === 'them'
      ? t('call.line.chatWaiting')
      : c.lastAgentReplyAt
        ? t('call.line.chatted', { date: date(c.lastAgentReplyAt) })
        : t('call.line.chatAuto');
  const k = s.calls;
  const talk = !k.latestAt ? t('call.line.noCalls') : k.latestAnswered ? t('call.line.lastTalk', { date: date(k.latestAt) }) : t('call.line.lastNoAnswer', { date: date(k.latestAt) });
  const owner = s.owner ?? s.missedCalls.holder ?? k.latestBy;
  const by = owner ? t(registered ? 'call.line.theirAgent' : 'call.line.handledBy', { name: owner.name }) : t('call.line.nobody');
  return [chat, talk, by].join(' · ');
}
