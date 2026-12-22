import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api/client';
import { formatTimeIST } from '../lib/format/date';

/** GET /messages/health (21 Dec 2026): today's counts only; no phone numbers, no rupees. */
export interface MessageHealth {
  sent: number;
  failed: number;
  topFailureCode: string | null;
  topFailureLine: string | null;
  lastFailureAt: string | null;
  missedCallMessageOn: boolean;
}

/**
 * "WhatsApp message health": sent vs failed today, the top Meta failure code with a plain line, and the last
 * failure time. Small and standalone: shown for the CEO, Manager and Team Lead on their missed-call screens.
 * Shows nothing if the numbers cannot be loaded.
 */
export function MessageHealthTile() {
  const q = useQuery({ queryKey: ['messages', 'health'], queryFn: () => api.get<MessageHealth>('/messages/health'), refetchInterval: 60_000 });
  const d = q.data;
  if (!d) return null;
  const bad = d.failed > 0;
  return (
    <div
      data-testid="message-health"
      className="ceo-sub"
      style={{ margin: '10px 0', padding: '8px 12px', border: `1px solid ${bad ? 'rgba(254,41,1,0.40)' : 'rgba(28,154,108,0.40)'}`, borderRadius: 8 }}
    >
      <strong>WhatsApp message health, today</strong>
      <div>
        Sent {d.sent} · Failed {d.failed}
        {d.lastFailureAt ? ` · last failure ${formatTimeIST(d.lastFailureAt)}` : ''}
      </div>
      {d.topFailureCode ? (
        <div>
          Top failure: {d.topFailureCode}. {d.topFailureLine}
        </div>
      ) : null}
      {!d.missedCallMessageOn ? <div>The automatic missed-call message is switched off.</div> : null}
    </div>
  );
}
