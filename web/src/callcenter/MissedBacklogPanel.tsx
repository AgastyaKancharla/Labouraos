import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api/client';

/** GET /telephony/missed-calls/backlog: one row per person still open (read-only). No money, only words and counts. */
export interface BacklogRow {
  maskedPhone: string;
  rings: number;
  lastRangAt: string | null;
  state: 'open' | 'tried' | 'waiting' | 'done' | 'closed';
  tries: number;
  waitingSince: string | null;
  reopenAt: string | null;
  score: number;
  bucket: 'top' | 'normal' | 'low';
  priority: 1 | 2 | 3;
  kind: 'job_seeker' | 'business' | 'referral' | null;
  trade: string | null;
  wroteOnWhatsApp: boolean;
  askedForCall: boolean;
  inCallPile: boolean;
  holder: { id: string; code: string; name: string } | null;
}
export interface Backlog {
  now: string;
  rows: BacklogRow[];
  counts: { top: number; normal: number; low: number };
  truncated?: boolean;
}

const STATE_WORD: Record<BacklogRow['state'], string> = {
  open: 'Waiting for us',
  tried: 'Tried, no answer',
  waiting: 'Waiting for their reply',
  done: 'Done',
  closed: 'Closed, could not reach',
};
const BUCKET_WORD: Record<BacklogRow['bucket'], string> = { top: 'Top', normal: 'Normal', low: 'Low' };
const PRIORITY_WORD: Record<BacklogRow['priority'], string> = { 1: 'P1 handle now', 2: 'P2 same day', 3: 'P3' };

/**
 * The open missed callers by score, bucket and priority (owner, 23 Dec 2026). Opens on request so the board loads as before.
 * It only reads; the rule that closes a missed call is the switch "reach_rule".
 */
export function MissedBacklogPanel() {
  const [open, setOpen] = useState(false);
  const q = useQuery({
    queryKey: ['telephony', 'missed-calls', 'backlog'],
    queryFn: () => api.get<Backlog>('/telephony/missed-calls/backlog'),
    enabled: open,
    refetchInterval: open ? 60_000 : false,
  });
  const d = q.data;
  return (
    <section className="mcb-strip" data-testid="missed-backlog" aria-label="Open missed callers by priority">
      <button type="button" className="mcb-chip" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? 'Hide' : 'Show'} open callers by priority and score
      </button>
      {!open ? null : q.isPending ? (
        <p className="ceo-sub">Loading…</p>
      ) : q.isError || !d ? (
        <p className="ceo-sub">Could not load the list. Try again.</p>
      ) : (
        <>
          <p className="ceo-sub">
            {d.rows.length} people · Top {d.counts.top} · Normal {d.counts.normal} · Low {d.counts.low}
          </p>
          <table className="mcb-strip-table">
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Rings</th>
                <th scope="col">State</th>
                <th scope="col">Score</th>
                <th scope="col">Bucket</th>
                <th scope="col">Priority</th>
              </tr>
            </thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={r.maskedPhone}>
                  <th scope="row">{r.maskedPhone}{r.trade ? ` · ${r.trade}` : ''}</th>
                  <td>{r.rings}</td>
                  <td>{STATE_WORD[r.state]}{r.tries > 0 ? ` (${r.tries} ${r.tries === 1 ? 'try' : 'tries'})` : ''}</td>
                  <td>{r.score}</td>
                  <td>{BUCKET_WORD[r.bucket]}</td>
                  <td>{PRIORITY_WORD[r.priority]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
