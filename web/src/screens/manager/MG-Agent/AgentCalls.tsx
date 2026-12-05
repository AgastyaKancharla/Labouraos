import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatTimeIST, istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { ms } from '../../ceo/_kit/format';

interface AgentCall {
  id: string;
  code: string;
  at: string;
  direction: string | null;
  answered: boolean;
  durationSec: number | null;
  subject: { type: string; id: string | null; code: string | null } | null;
  hasRecording: boolean;
}

/**
 * 5 Dec 2026 (Manager browser test S12): the agent's calls on a day — the list the Call center
 * note points to — with "Listen" when a recording is kept (GET /calls/:id/recording, audited).
 */
export function AgentCalls({ staffId }: { staffId: string }) {
  const now = useNow();
  const today = istDateKey(now);
  const [day, setDay] = useState(today);
  const toast = useToast();
  const q = useQuery({
    queryKey: ['manager', 'agent-calls', staffId, day],
    queryFn: () => api.get<{ date: string; calls: AgentCall[] }>(`/manager/agents/${encodeURIComponent(staffId)}/calls`, { query: { date: day } }),
  });
  // Codex (PR 279): the tab opens in the click itself, so a popup blocker lets it through; it gets
  // the signed link when it arrives, and closes again if the link cannot be made.
  const listen = async (id: string) => {
    const tab = window.open('', '_blank');
    try {
      const res = await api.get<{ url: string }>(`/calls/${encodeURIComponent(id)}/recording`);
      if (tab) {
        tab.opener = null;
        tab.location.href = res.url;
      } else {
        window.open(res.url, '_blank', 'noopener');
      }
    } catch (e) {
      tab?.close();
      toast.error(e instanceof ApiError ? e.message : 'Could not open the recording');
    }
  };
  const calls = q.data?.calls ?? [];
  return (
    <Card
      title={`Calls · ${day === today ? 'today' : day}${q.data ? ` (${calls.length})` : ''}`}
      aside={
        <label className="field" style={{ margin: 0 }}>
          <span className="sr-only">Day</span>
          <input type="date" aria-label="Day of calls" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} />
        </label>
      }
    >
      <div className="scrollx" style={{ maxHeight: 360, overflowY: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Who</th>
              <th>Way</th>
              <th>Answered</th>
              <th>Length</th>
              <th>Recording</th>
            </tr>
          </thead>
          <tbody>
            {calls.map((c) => (
              <tr key={c.id}>
                <td>{formatTimeIST(c.at)}</td>
                <td>{c.subject?.code ?? '—'}</td>
                <td>{c.direction === 'inbound' ? 'In' : 'Out'}</td>
                <td>{c.answered ? 'Yes' : 'No'}</td>
                <td>{c.durationSec ? ms(c.durationSec) : '—'}</td>
                <td>{c.hasRecording ? <Button size="compact" onClick={() => void listen(c.id)}>Listen</Button> : '—'}</td>
              </tr>
            ))}
            {q.data && calls.length === 0 && (
              <tr>
                <td colSpan={6}>No calls that day.</td>
              </tr>
            )}
            {q.isError && (
              <tr>
                <td colSpan={6}>Could not load the calls.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
