import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { ContactSummary } from '../../../components/SamePersonStrip';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { formatDayMonthIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { RecordingPlayer } from '../_quality/RecordingPlayer';
import { StartWhatsAppButton } from '../_lib/StartWhatsApp';
import { ActionSvg, CallKindIcon, type ActionIcon } from './icons';
import { assignedLines, phoneLines, type CallGroup } from './group';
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
 * The call list, like a mobile phone's (owner, 28 Dec 2026: "exactly how in a mobile phone"): ONE list, every
 * call newest first under Today, Yesterday or its date; calls of one kind with one person right after each other are one
 * line with (n). The icon says which: a handset with the arrow in (green), out (blue), or in and away again (red, missed).
 * A red NAME = a missed call nobody has called back; calling the person, picked up or not, takes the red away.
 * Small round buttons at the end of the line do the rest; a tap on the line shows how long each call was.
 * One small tab beside it (owner, 29 Dec 2026): Assigned calls, only the people handed to this agent who still wait for a call.
 */
export function CallLog({
  rows,
  assigned,
  assignedTotal,
  hasMoreMissed,
  loadingMore,
  onMore,
  ...actions
}: LogActions & {
  rows: RecentCall[];
  /** The missed people handed to this agent, one row each, as loaded so far. */
  assigned: RecentCall[];
  /** How many there are in all, loaded or not. */
  assignedTotal: number;
  hasMoreMissed: boolean;
  loadingMore: boolean;
  onMore: () => void;
}) {
  const t = useT();
  const [openId, setOpenId] = useState<string | null>(null);

  const [tab, setTab] = useState<'all' | 'assigned'>('all');

  const waiting = notCalledBack(rows);
  const toReturn = new Set(waiting.map((r) => r.id));
  const mine = assignedLines(assigned, waiting);
  // People on a page not loaded yet still count.
  const mineCount = mine.length + Math.max(0, assignedTotal - assigned.length);
  const lines = tab === 'assigned' ? mine : phoneLines(rows);
  let day = '';

  return (
    <section className="card ct-log">
      <div className="ct-tabs" role="tablist">
        {(['all', 'assigned'] as const).map((k) => (
          <button key={k} type="button" role="tab" id={`ct-tab-${k}`} aria-selected={tab === k} aria-controls="ct-panel" className={`ct-chip${tab === k ? ' ct-chip--on' : ''}`} onClick={() => setTab(k)}>
            {k === 'all' ? t('call.tab.all') : t('call.tab.assigned', { count: mineCount })}
          </button>
        ))}
      </div>
      <div className="ct-scroll" role="tabpanel" id="ct-panel" aria-labelledby={`ct-tab-${tab}`}>
        {lines.length === 0 && !(tab === 'assigned' && hasMoreMissed) && <p className="ct-help">{t(tab === 'assigned' ? 'call.tab.assignedEmpty' : 'call.recent.empty')}</p>}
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

/** A small round button with an icon; its name is read out and shown on hover. */
function Round({ icon, name, disabled, onClick }: { icon: ActionIcon; name: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`ct-round ct-round--${icon}`} aria-label={name} title={name} disabled={disabled} onClick={onClick}>
      <ActionSvg icon={icon} />
    </button>
  );
}

function Line({ line, red, open, onToggle, onCall, onRegister, onAddOutcome, canRegister, busy }: LogActions & { line: CallLine; red: boolean; open: boolean; onToggle: () => void }) {
  const t = useT();
  const to = useScreenPath();
  const navigate = useNavigate();
  const toast = useToast();
  const portal = usePortal();
  const has = (id: string) => portal.screens.some((x) => x.id === id);
  const [playing, setPlaying] = useState<string | null>(null);
  const [firstMessage, setFirstMessage] = useState(false);
  const r = line.calls[0]!;
  const kind = kindOf(r);
  const who = whoOf(t, r);
  const registered = Boolean(r.subjectType && r.subjectId);
  const recorded = line.calls.find((c) => kindOf(c) !== 'missed' && c.hasRecording);
  const due = [...line.calls].reverse().find(isDue);
  const registerFrom = registered || !canRegister ? undefined : line.calls.find((c) => c.canRegister);

  /** Their chat opens. With no chat yet, a person on record gets the approved first message, sent only on a second press. */
  const chat = useMutation({
    mutationFn: () => api.get<ContactSummary>('/contact-summary', { query: kind === 'missed' ? { callbackTaskId: r.id } : { callRecordId: r.id } }),
    onSuccess: (s) => {
      if (s.chat) navigate(`${to('CA18-WhatsApp')}?c=${encodeURIComponent(s.chat.id)}`);
      else if (registered) setFirstMessage(true);
      else toast.error(t('call.recent.noChat'));
    },
    onError: (e) => toast.error(isApiError(e) ? e.message : t('call.recent.noChat')),
  });

  return (
    <div className="ct-item">
      <div data-testid="call-row" className="ct-row">
        <button type="button" className="ct-tap" aria-expanded={open} onClick={onToggle}>
          <span className={`ct-dir ct-dir--${kind}`} role="img" aria-label={kindLabel(t, kind)} title={kindLabel(t, kind)}>
            <CallKindIcon kind={kind} />
          </span>
          <strong className={red ? 'ct-missed' : undefined}>
            {who}
            {line.calls.length > 1 && ` (${line.calls.length})`}
          </strong>
          <span className="ct-time">{formatTimeIST(r.at)}</span>
        </button>
        <div className="ct-rounds">
          {due && <Round icon="outcome" name={t('call.recent.addOutcome')} onClick={() => onAddOutcome(due, who)} />}
          {registered && r.personCode && has('CA04-Profile') && <Round icon="profile" name={t('call.recent.open')} onClick={() => navigate(to('CA04-Profile', { id: r.personCode! }))} />}
          {registerFrom && <Round icon="register" name={t('call.recent.register')} disabled={busy} onClick={() => onRegister(registerFrom)} />}
          {recorded && <Round icon="play" name={t('mqr.play')} onClick={() => setPlaying(playing === recorded.id ? null : recorded.id)} />}
          {has('CA18-WhatsApp') && <Round icon="whatsapp" name={t('call.recent.whatsapp')} disabled={chat.isPending} onClick={() => chat.mutate()} />}
          {(registered || r.canRedial !== false) && <Round icon="call" name={t('call.match.call', { name: who })} disabled={busy} onClick={() => onCall(r)} />}
        </div>
      </div>
      {playing && (
        <div className="ct-under" data-testid="call-recording">
          <RecordingPlayer key={playing} callId={playing} compact autoStart refusedText={t('call.rec.refused')} />
        </div>
      )}
      {firstMessage && (
        <div className="ct-under">
          <StartWhatsAppButton kind={r.subjectType!} id={r.subjectId!} label={t('call.recent.sendFirst')} />
        </div>
      )}
      {open && (
        <ul className="ct-under ct-calls" data-testid="call-details">
          {line.calls.map((c) => (
            <li key={c.id} className="ct-call-line">
              <span>{istDateKey(c.at) === istDateKey(r.at) ? '' : `${dayText(t, c.at)} · `}{formatTimeIST(c.at)}</span>
              <span className="ct-sub">{kindOf(c) === 'missed' ? kindLabel(t, 'missed') : `${kindLabel(t, kindOf(c))} · ${lengthOf(t, c)}`}</span>
              {line.calls.length > 1 && isDue(c) && <Round icon="outcome" name={t('call.recent.addOutcome')} onClick={() => onAddOutcome(c, who)} />}
              {line.calls.length > 1 && kindOf(c) !== 'missed' && c.hasRecording && <Round icon="play" name={t('mqr.play')} onClick={() => setPlaying(c.id)} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
