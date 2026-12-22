import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api/client';

/** One day of GET /telephony/missed-calls/summary: counts of PEOPLE (not rings) who rang that IST day. No numbers, no money. */
export interface MissedDayStrip {
  day: string;
  people: number;
  inOfficeHours: number;
  outsideOfficeHours: number;
  reachedByCall: number;
  reachedByWhatsApp: number;
  waitingForReply: number;
  triedNoAnswer: number;
  notTouchedYet: number;
  inChatWaitingForUs: number;
  messagedNoReplyOver24h: number;
  oldestUntouchedHours: number | null;
}

export interface MissedSummary {
  now: string;
  officeHours: string;
  today: MissedDayStrip;
  yesterday: MissedDayStrip;
}

const hours = (h: number | null) => (h === null ? '—' : `${h} h`);

const ROWS: { key: string; label: string; hint?: string; value: (d: MissedDayStrip) => string | number; warn?: boolean }[] = [
  { key: 'people', label: 'People who rang and were missed', value: (d) => d.people },
  { key: 'inOffice', label: 'Rang in office hours', hint: 'Mon–Sat, 9 AM–7 PM, by their first ring of the day', value: (d) => d.inOfficeHours },
  { key: 'outOffice', label: 'Rang outside office hours', value: (d) => d.outsideOfficeHours },
  { key: 'byCall', label: 'Reached by call', hint: 'We called back and they answered, or they rang and someone answered', value: (d) => d.reachedByCall },
  { key: 'byWa', label: 'Reached by WhatsApp', hint: 'A person on our team wrote, then they replied. Automatic messages do not count', value: (d) => d.reachedByWhatsApp },
  { key: 'waiting', label: 'Waiting for their reply', hint: 'We wrote less than 24 hours ago; no reply yet', value: (d) => d.waitingForReply },
  { key: 'noReply', label: 'No reply after 24 hours', value: (d) => d.messagedNoReplyOver24h },
  { key: 'tried', label: 'Tried, no answer', hint: 'We rang and nobody picked up', value: (d) => d.triedNoAnswer },
  { key: 'untouched', label: 'Not touched yet', hint: 'Nothing from us: no call, no message', value: (d) => d.notTouchedYet, warn: true },
  { key: 'inChat', label: 'In chat, waiting for us', hint: 'Their last message is newer than ours', value: (d) => d.inChatWaitingForUs, warn: true },
  { key: 'oldest', label: 'Oldest untouched', hint: 'Hours since the longest-waiting person first rang', value: (d) => hours(d.oldestUntouchedHours), warn: true },
];

/**
 * The summary strip on top of the Missed calls board (owner, 22 Dec 2026): Today | Yesterday, one count per person, by the IST
 * day the phone rang. Read-only; it never closes a missed call (a missed call is Done only when the person is reached).
 */
export function MissedSummaryStrip() {
  const q = useQuery({
    queryKey: ['telephony', 'missed-calls', 'summary'],
    queryFn: () => api.get<MissedSummary>('/telephony/missed-calls/summary'),
    refetchInterval: 60_000,
  });
  const d = q.data;
  return (
    <section className="mcb-strip" data-testid="missed-summary" aria-label="Missed calls, today and yesterday">
      {q.isPending ? (
        <p className="ceo-sub">Loading the summary…</p>
      ) : q.isError || !d ? (
        <p className="ceo-sub">Could not load the summary. Try again.</p>
      ) : (
        <table className="mcb-strip-table">
          <thead>
            <tr>
              <th scope="col">One row per person</th>
              <th scope="col">Today</th>
              <th scope="col">Yesterday</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.key} data-testid={`strip-${r.key}`}>
                <th scope="row" title={r.hint}>{r.label}</th>
                <td className={r.warn && Number(r.value(d.today)) > 0 ? 'mcb-hot' : undefined}>{r.value(d.today)}</td>
                <td className={r.warn && Number(r.value(d.yesterday)) > 0 ? 'mcb-hot' : undefined}>{r.value(d.yesterday)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
