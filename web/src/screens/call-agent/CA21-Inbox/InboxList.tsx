import { inboxText as w } from '../../../i18n/inbox';
import { fill } from '../../../i18n/inbox';
import { waitedText, last4 } from '../CA18-WhatsApp/helpers';
import type { InboxRow } from './api';

/** One row: name or number, state, what we owe, age, rings, badges. No money. */
export function InboxList({ rows, selected, now, onPick }: { rows: InboxRow[]; selected: string | null; now: Date; onPick: (id: string) => void }) {
  return (
    <ul className="ib-list">
      {rows.map((r) => {
        const age = waitedText(r.waitingSince ?? r.lastEventAt, now);
        return (
          <li key={r.id}>
            <button type="button" className={`ib-row${selected === r.id ? ' on' : ''}`} onClick={() => onPick(r.id)}>
              <span className="ib-name">{r.name ?? `${w.newNumber} ${last4(r.phone)}`}</span>
              <span className="ib-meta">
                <span className={`ib-chip s-${r.state}`}>{w.state[r.state as keyof typeof w.state] ?? r.state}</span>
                {r.needsReply && <span className="ib-owes">💬 {w.owes.reply}</span>}
                {r.needsCall && <span className="ib-owes">📞 {w.owes.call}</span>}
                {age && <span className="ib-age">{age}</span>}
                {r.missedRings > 0 && <span className="ib-age">{r.missedRings === 1 ? w.ring1 : fill(w.rings, { n: r.missedRings })}</span>}
                {r.business && <span className="ib-badge">{w.badge.business}</span>}
                {r.paid && <span className="ib-badge">{w.badge.paid}</span>}
                {r.answeredOnWhatsApp && <span className="ib-badge">{w.badge.whatsapp}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
