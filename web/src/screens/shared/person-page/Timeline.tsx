import { Button } from '../../../components/Button';
import { formatDateIST, formatDateTimeIST, formatTimeIST } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { FILTERS, type TimelineEvent, type TimelineFilter } from './api';

/** "4 min 10 s", "35 s": how long a call went. */
export function durationText(sec: number | null): string {
  if (sec === null || sec <= 0) return '';
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m} min ${s} s` : `${m} min`;
}

const DELIVERY: Record<string, string> = { received: 'received', queued: 'waiting to send', sent: 'sent', delivered: 'delivered', read: 'read', failed: 'not delivered' };
const LINK_STATE: Record<string, string> = { finished: 'finished', opened: 'opened, not finished', sent: 'sent, not opened', expired: 'expired', cancelled: 'cancelled' };
const PAYMENT_STATE: Record<string, string> = { received: 'received', waiting: 'waiting', failed: 'did not go through' };
const REQUEST_STATE: Record<string, string> = { open: 'waiting', reached: 'reached', cancelled: 'cancelled' };
const words = (code: string) => code.replace(/_/g, ' ');

export interface Line {
  icon: string;
  title: string;
  detail: string | null;
  tone: 'good' | 'warn' | 'bad' | 'plain';
}

/** One line of the timeline in plain words. Pure, so the wording is tested without a screen. */
export function lineOf(e: TimelineEvent): Line {
  switch (e.kind) {
    case 'message': {
      const who = e.by === 'customer' ? 'Person' : e.by === 'staff' ? (e.staffName ?? 'Staff') : e.by === 'bot' ? 'Bot' : e.templateName ? `Automatic (${e.templateName})` : 'Automatic';
      const text = e.text || (e.media ? `(${e.media})` : '');
      return { icon: e.direction === 'in' ? '💬' : '📤', title: `${who}: ${text}`, detail: e.direction === 'out' ? (DELIVERY[e.status] ?? e.status) : null, tone: e.failed ? 'bad' : 'plain' };
    }
    case 'sent':
      return { icon: '📤', title: `${words(e.template)} sent by ${e.channel === 'sms' ? 'SMS' : 'WhatsApp'}${e.times > 1 ? ` (${e.times} times)` : ''}`, detail: DELIVERY[e.status] ?? e.status, tone: e.status === 'failed' ? 'bad' : 'plain' };
    case 'call': {
      const dir = e.direction === 'in' ? 'Incoming call' : 'Call';
      const by = e.staffName ? ` by ${e.staffName}` : '';
      if (!e.answered) return { icon: '☎', title: `${dir}${by}: not answered`, detail: e.outcome, tone: 'warn' };
      const parts = [durationText(e.durationSec), e.recording ? 'recording: yes' : 'recording: no', e.outcome ? `outcome: ${e.outcome}` : ''].filter(Boolean);
      return { icon: '☎', title: `${dir}${by}: answered`, detail: parts.join(' · '), tone: 'good' };
    }
    case 'missed':
      return { icon: '📞', title: e.rings > 1 ? `Missed call, rang ${e.rings} times` : 'Missed call', detail: e.calledBackAt ? `called back${e.staffName ? ` by ${e.staffName}` : ''}` : e.staffName ? `with ${e.staffName}, not called back yet` : 'nobody has called back yet', tone: e.calledBackAt ? 'good' : 'warn' };
    case 'call_request':
      return { icon: '🔔', title: `${e.staffName ?? 'Someone'} asked the call team to ring`, detail: [e.note, REQUEST_STATE[e.status] ?? e.status].filter(Boolean).join(' · '), tone: e.status === 'open' ? 'warn' : 'plain' };
    case 'outcome':
      return { icon: '📝', title: `Outcome: ${e.label}`, detail: [e.note, e.staffName ? `by ${e.staffName}` : ''].filter(Boolean).join(' · ') || null, tone: 'plain' };
    case 'link':
      return {
        icon: '🔗',
        title: `${e.label} ${e.copied ? 'copied' : 'sent'}${e.staffName ? ` by ${e.staffName}` : ' (automatic)'}`,
        detail: `${LINK_STATE[e.state] ?? e.state}${e.finishedAt ? `, ${formatDateTimeIST(e.finishedAt)}` : ''}`,
        tone: e.finished ? 'good' : e.state === 'expired' || e.state === 'cancelled' ? 'bad' : 'warn',
      };
    case 'payment':
      return { icon: '₹', title: `${e.label}: ${PAYMENT_STATE[e.state] ?? e.state}`, detail: e.amountPaise !== undefined ? formatINR(e.amountPaise) : null, tone: e.state === 'received' ? 'good' : e.state === 'failed' ? 'bad' : 'warn' };
    case 'status':
      return { icon: '🏷', title: e.from ? `Status: ${words(e.from)} to ${words(e.to)}` : `Status: ${words(e.to)}`, detail: [e.reason, e.staffName ? `by ${e.staffName}` : ''].filter(Boolean).join(' · ') || null, tone: 'plain' };
    case 'interview':
      return { icon: '🗓', title: `Meeting with ${e.with}: ${words(e.status)}`, detail: `${formatDateTimeIST(e.slotAt)}${e.staffName ? ` · booked by ${e.staffName}` : ''}`, tone: 'plain' };
    case 'match':
      return { icon: '🤝', title: `Matched with ${e.with}`, detail: e.staffName ? `shown by ${e.staffName}` : null, tone: 'plain' };
    case 'change':
      return { icon: '✏️', title: `Details changed${e.staffName ? ` by ${e.staffName}` : ''}`, detail: e.changes.map((c) => (c.from === null ? `${c.label} changed` : `${c.label}: ${c.from} to ${c.to}`)).join(' · '), tone: 'plain' };
    case 'registered':
      return { icon: '✅', title: 'Registered', detail: [e.code, e.staffName ? `by ${e.staffName}` : ''].filter(Boolean).join(' · ') || null, tone: 'plain' };
  }
}

/** Newest first, with a day heading when the day changes. */
function byDay(events: TimelineEvent[]): Array<{ day: string; events: TimelineEvent[] }> {
  const out: Array<{ day: string; events: TimelineEvent[] }> = [];
  for (const e of events) {
    const day = formatDateIST(e.at);
    const last = out[out.length - 1];
    if (last && last.day === day) last.events.push(e);
    else out.push({ day, events: [e] });
  }
  return out;
}

export function Timeline({ events, filter, onFilter, hasMore, loadingMore, onMore, loading }: {
  events: TimelineEvent[];
  filter: TimelineFilter;
  onFilter: (f: TimelineFilter) => void;
  hasMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
  loading: boolean;
}) {
  return (
    <section className="card pp-timeline" aria-label="Timeline" data-testid="timeline">
      <div className="pp-timeline__head">
        <h2 className="pp-h2">Timeline</h2>
        <div className="pp-filters" role="tablist" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} className={`pp-filter${filter === f.id ? ' is-on' : ''}`} onClick={() => onFilter(f.id)} data-testid={`filter-${f.id}`}>
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {loading && <p className="pp-muted">Loading…</p>}
      {!loading && events.length === 0 && <p className="pp-muted" data-testid="timeline-empty">Nothing here yet.</p>}
      {byDay(events).map((d) => (
        <div key={d.day} className="pp-day">
          <h3 className="pp-day__title">{d.day}</h3>
          <ul className="pp-list">
            {d.events.map((e) => {
              const line = lineOf(e);
              return (
                <li key={`${e.kind}-${e.id}`} className={`pp-row pp-row--${line.tone}`} data-testid={`event-${e.kind}`}>
                  <span className="pp-row__icon" aria-hidden="true">{line.icon}</span>
                  <div className="pp-row__body">
                    <div className="pp-row__title">{line.title}</div>
                    {line.detail && <div className="pp-row__detail">{line.detail}</div>}
                  </div>
                  <time className="pp-row__time" dateTime={e.at}>{formatTimeIST(e.at)}</time>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {hasMore && (
        <div className="pp-more">
          <Button onClick={onMore} loading={loadingMore} data-testid="timeline-more">Show older</Button>
        </div>
      )}
    </section>
  );
}
