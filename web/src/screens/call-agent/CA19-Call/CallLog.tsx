import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useContactSummary } from '../../../components/SamePersonStrip';
import { useT } from '../../../i18n/I18nProvider';
import { formatDayMonthIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { RecordingPlayer } from '../_quality/RecordingPlayer';
import { StartWhatsAppButton } from '../_lib/StartWhatsApp';
import { phoneLines, type CallGroup } from './group';
import { inProgress, isDue, kindOf, notCalledBack, type CallKind, type RecentCall } from './log';

type T = ReturnType<typeof useT>;
type CallLine = CallGroup<RecentCall>;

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
const kindLabel = (t: T, k: CallKind) => (k === 'missed' ? t('call.recent.missed') : k === 'received' ? t('call.recent.in') : t('call.recent.out'));
function lengthOf(t: T, r: RecentCall): string {
  if (r.answered) return lenText(r.durationSec);
  if (r.status === 'failed') return t('call.recent.failed');
  if (inProgress(r)) return t('call.recent.ringing');
  return t('call.recent.noAnswer');
}
const whoOf = (t: T, r: RecentCall) => r.name ?? r.phone ?? (r.last4 ? `••••${r.last4}` : t('call.recent.hidden'));
function dayText(t: T, at: string, now = new Date()): string {
  const key = istDateKey(at);
  if (key === istDateKey(now)) return t('call.day.today');
  if (key === istDateKey(new Date(now.getTime() - 24 * 60 * 60_000))) return t('call.day.yesterday');
  return formatDayMonthIST(at);
}

/**
 * The call list, like a mobile phone's (owner, 28 Dec 2026: "exactly how in a mobile phone", and no tabs): ONE list, every
 * call newest first under Today, Yesterday or its date; calls of one kind with one person right after each other are one
 * line with (n). Red = a missed call nobody has called back; calling the person, picked up or not, takes the red away.
 * Everything else is behind a tap on the line.
 */
export function CallLog({
  rows,
  hasMoreMissed,
  loadingMore,
  onMore,
  ...actions
}: LogActions & {
  rows: RecentCall[];
  hasMoreMissed: boolean;
  loadingMore: boolean;
  onMore: () => void;
}) {
  const t = useT();
  const [openId, setOpenId] = useState<string | null>(null);

  const toReturn = new Set(notCalledBack(rows).map((r) => r.id));
  const lines = phoneLines(rows);
  let day = '';

  return (
    <section className="card ct-log">
      <div className="ct-scroll">
        {lines.length === 0 && <p className="ct-help">{t('call.recent.empty')}</p>}
        <ul className="ct-list">
          {lines.map((line) => {
            const text = dayText(t, line.calls[0]!.at);
            const header = text !== day ? text : null;
            day = text;
            return (
              <li key={line.key}>
                {header && <div className="ct-day">{header}</div>}
                <Line line={line} red={line.calls.some((c) => toReturn.has(c.id))} open={openId === line.key} onToggle={() => setOpenId(openId === line.key ? null : line.key)} {...actions} />
              </li>
            );
          })}
        </ul>
        {hasMoreMissed && (
          <button type="button" className="btn bs ct-older" disabled={loadingMore} onClick={onMore}>
            {t(loadingMore ? 'call.recent.loadingMore' : 'call.recent.showOlder')}
          </button>
        )}
      </div>
    </section>
  );
}

function Line({ line, red, open, onToggle, ...actions }: LogActions & { line: CallLine; red: boolean; open: boolean; onToggle: () => void }) {
  const t = useT();
  const r = line.calls[0]!;
  const kind = kindOf(r);
  const canCall = Boolean(r.subjectType && r.subjectId) || r.canRedial !== false;
  return (
    <div className="ct-item">
      <div data-testid="call-row" className="ct-row">
        <button type="button" className="ct-tap" aria-expanded={open} onClick={onToggle}>
          <span className={`ct-dir${red ? ' ct-dir--missed' : ''}`} role="img" aria-label={kindLabel(t, kind)}>
            {kind === 'dialled' ? '↗' : '↙'}
          </span>
          <strong className={red ? 'ct-missed' : undefined}>
            {whoOf(t, r)}
            {line.calls.length > 1 && ` (${line.calls.length})`}
          </strong>
          <span className="ct-time">{formatTimeIST(r.at)}</span>
        </button>
        {canCall && (
          <button type="button" className="btn bg lb-btn" aria-label={t('call.match.call', { name: whoOf(t, r) })} disabled={actions.busy} onClick={() => actions.onCall(r)}>
            {t('call.people.call')}
          </button>
        )}
      </div>
      {open && <Details line={line} {...actions} />}
    </div>
  );
}

/** What a phone shows on a tap: each call with its length, and what can be done with the person. */
function Details({ line, onRegister, onAddOutcome, canRegister, busy }: LogActions & { line: CallLine }) {
  const t = useT();
  const to = useScreenPath();
  const portal = usePortal();
  const has = (id: string) => portal.screens.some((x) => x.id === id);
  const r = line.calls[0]!;
  const who = whoOf(t, r);
  const registered = Boolean(r.subjectType && r.subjectId);
  const canChat = has('CA18-WhatsApp');
  const summary = useContactSummary(kindOf(r) === 'missed' ? { callbackTaskId: r.id } : { callRecordId: r.id }, canChat);
  const chatId = summary.data?.chat?.id ?? null;
  const registerFrom = registered ? null : (line.calls.find((c) => c.canRegister) ?? null);
  return (
    <div className="ct-details" data-testid="call-details">
      <ul className="ct-calls">
        {line.calls.map((c) => (
          <li key={c.id} className="ct-call-line">
            <span>{formatTimeIST(c.at)}</span>
            <span className="ct-sub">{kindOf(c) === 'missed' ? kindLabel(t, 'missed') : `${kindLabel(t, kindOf(c))} · ${lengthOf(t, c)}`}</span>
            {isDue(c) && (
              <button type="button" className="ct-outcome" onClick={() => onAddOutcome(c, who)}>
                {t('call.recent.addOutcome')}
              </button>
            )}
            {kindOf(c) !== 'missed' && c.hasRecording && (
              <div className="ct-rec" data-testid="call-recording">
                <RecordingPlayer callId={c.id} compact refusedText={t('call.rec.refused')} />
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="ct-actions">
        {registered && r.personCode && has('CA04-Profile') && (
          <Link className="btn bs lb-btn" to={to('CA04-Profile', { id: r.personCode })}>
            {t('call.recent.open')}
          </Link>
        )}
        {canChat && chatId && (
          <Link className="btn bs lb-btn" to={`${to('CA18-WhatsApp')}?c=${encodeURIComponent(chatId)}`}>
            {t('call.recent.whatsapp')}
          </Link>
        )}
        {canChat && !chatId && registered && <StartWhatsAppButton kind={r.subjectType!} id={r.subjectId!} label={t('call.recent.whatsapp')} />}
        {canRegister && registerFrom && (
          <button type="button" className="btn bs lb-btn" disabled={busy} onClick={() => onRegister(registerFrom)}>
            {t('call.recent.register')}
          </button>
        )}
      </div>
    </div>
  );
}
