import { api } from '../../../lib/api/client';
import { formatDateTimeIST } from '../../../lib/format/date';
import { useToast } from '../../../components/Toast';
import { inboxText as w } from '../../../i18n/inbox';
import type { TimelineEvent } from './api';

const mmss = (s: number | null) => (s === null ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);

/** Everything that happened with this number, oldest first, newest last. */
export function Timeline({ events, hasMore, onOlder }: { events: TimelineEvent[]; hasMore: boolean; onOlder: () => void }) {
  const toast = useToast();
  const play = async (id: string) => {
    try {
      const r = await api.get<{ url?: string }>(`/calls/${encodeURIComponent(id)}/recording`);
      if (r?.url) window.open(r.url, '_blank', 'noopener');
    } catch {
      toast.error(w.failed);
    }
  };
  return (
    <div className="ib-timeline" role="log" aria-label={w.timeline}>
      {hasMore && (
        <button type="button" className="ib-older" onClick={onOlder}>
          {w.older}
        </button>
      )}
      {events.length === 0 && <p className="ib-empty">{w.noEvents}</p>}
      {events.map((e) => {
        const when = formatDateTimeIST(e.at);
        if (e.kind === 'message') {
          const who = e.by === 'person' ? e.staffName ?? w.event.person : w.event[e.by];
          return (
            <div key={`m${e.id}`} className={`ib-ev msg ${e.direction}`}>
              <div className="ib-ev-head">{who} · {when}</div>
              <div className="ib-ev-body">{e.text || (e.media ? w.event.media : '')}</div>
              {e.failed && <div className="ib-ev-bad">{w.event.failed}</div>}
            </div>
          );
        }
        if (e.kind === 'missed_ring') {
          return (
            <div key={`r${e.id}`} className="ib-ev sys">
              📵 {w.event.missed} · {when}
            </div>
          );
        }
        if (e.kind === 'call') {
          return (
            <div key={`c${e.id}`} className="ib-ev sys">
              📞 {e.direction === 'inbound' ? w.event.callIn : w.event.callOut} · {e.answered ? `${w.event.answered} ${mmss(e.durationSec)}` : w.event.notAnswered}
              {e.staffName ? ` · ${e.staffName}` : ''} · {when}
              {e.hasRecording && (
                <button type="button" className="ib-play" onClick={() => void play(e.callRecordId)}>
                  {w.event.play}
                </button>
              )}
            </div>
          );
        }
        return (
          <div key={`o${e.id}`} className="ib-ev sys">
            ✅ {w.event.outcome}: {e.label}
            {e.staffName ? ` · ${e.staffName}` : ''} · {when}
            {e.note && <div className="ib-ev-body">{e.note}</div>}
          </div>
        );
      })}
    </div>
  );
}
