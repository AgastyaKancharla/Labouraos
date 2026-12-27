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
  /** 23 Dec 2026: one stage per person; the five add up to `people` exactly. The fields above overlap and keep their meaning. */
  stages: MissedStages;
}

export interface MissedStages {
  reached: number;
  waiting: number;
  noReply24h: number;
  triedNoAnswer: number;
  notTouched: number;
}

export interface MissedSummary {
  now: string;
  officeHours: string;
  today: MissedDayStrip;
  yesterday: MissedDayStrip;
}

/** `20 h` under a day, `1 day 19 h` over it, `2 days` on the dot, an em dash when nobody is untouched. */
export function waitText(h: number | null): string {
  if (h === null) return '—';
  if (h < 24) return `${h} h`;
  const days = Math.floor(h / 24);
  const rest = Math.floor(h - days * 24);
  return `${days} ${days === 1 ? 'day' : 'days'}${rest > 0 ? ` ${rest} h` : ''}`;
}

type StageKey = keyof MissedStages;

/** The five stages, in the order a person moves through them; the colour is never the only signal (count and words sit next to it). */
export const STAGES: { key: StageKey; label: string; hint: string; color: string }[] = [
  { key: 'reached', label: 'Reached', hint: 'We spoke to them or they replied to our message', color: '#15803d' },
  { key: 'waiting', label: 'Waiting for reply', hint: 'We wrote in the last 24 hours', color: '#1d4ed8' },
  { key: 'noReply24h', label: 'No reply after 24 hours', hint: 'We wrote more than 24 hours ago and they have not replied', color: '#b45309' },
  { key: 'triedNoAnswer', label: 'Tried, no answer', hint: 'We rang and nobody picked up', color: '#c2410c' },
  { key: 'notTouched', label: 'Waiting for us', hint: 'No call and no message from us yet', color: '#b91c1c' },
];

const stageTotal = (st: MissedStages) => STAGES.reduce((n, s) => n + st[s.key], 0);

function DayCard({ title, d, officeHours, id }: { title: string; d: MissedDayStrip; officeHours: string; id: string }) {
  const st = d.stages;
  const total = stageTotal(st);
  const bar = STAGES.filter((s) => st[s.key] > 0);
  const barText = STAGES.map((s) => `${s.label} ${st[s.key]}`).join(', ');
  return (
    <article className="mcb-day" data-testid={`strip-card-${id}`} aria-labelledby={`mcb-day-${id}`}>
      <h3 className="mcb-day-title" id={`mcb-day-${id}`}>{title}</h3>
      {d.people === 0 ? (
        <p className="mcb-empty" data-testid="strip-empty">No missed calls that day</p>
      ) : (
        <>
          <p className="mcb-big">
            <strong data-testid="strip-people">{d.people}</strong> {d.people === 1 ? 'person rang and was missed' : 'people rang and were missed'}
          </p>
          <p className="mcb-small" data-testid="strip-office">
            {d.inOfficeHours} in office hours ({officeHours}), {d.outsideOfficeHours} outside
          </p>
          <div className="mcb-bar" role="img" aria-label={`Where the ${d.people} people are: ${barText}`} data-testid="strip-bar">
            {bar.map((s) => {
              const pct = total > 0 ? (st[s.key] / total) * 100 : 0;
              return (
                <span key={s.key} className="mcb-seg" data-testid={`strip-seg-${s.key}`} data-count={st[s.key]} style={{ width: `${pct}%`, background: s.color }}>
                  {pct >= 9 ? st[s.key] : ''}
                </span>
              );
            })}
          </div>
          <ul className="mcb-legend" data-testid="strip-legend" aria-label="What each colour means">
            {STAGES.filter((s) => st[s.key] > 0).map((s) => (
              <li key={s.key} data-testid={`strip-stage-${s.key}`}>
                <span className="mcb-swatch" style={{ background: s.color }} aria-hidden="true" />
                <span className="mcb-legend-count">{st[s.key]}</span>
                <span className="mcb-legend-text">
                  <strong>{s.label}</strong>
                  <span className="mcb-hint">{s.hint}</span>
                  {s.key === 'reached' ? (
                    <span className="mcb-hint" data-testid="strip-reached-split">
                      {d.reachedByCall} by call, {d.reachedByWhatsApp} by WhatsApp (some people both)
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
          <div className="mcb-needs" data-testid="strip-needs" role="group" aria-label="Needs us now">
            <h4>Needs us now</h4>
            <dl>
              <div data-testid="strip-untouched">
                <dt>Waiting for us</dt>
                <dd className={st.notTouched > 0 ? 'mcb-hot' : undefined}>{st.notTouched}</dd>
              </div>
              <div data-testid="strip-inChat">
                <dt>
                  In chat, they wrote last
                  <span className="mcb-hint">They wrote last and we have not answered. These people are also counted above.</span>
                </dt>
                <dd className={d.inChatWaitingForUs > 0 ? 'mcb-hot' : undefined}>{d.inChatWaitingForUs}</dd>
              </div>
              <div data-testid="strip-oldest">
                <dt>
                  Waiting longest
                  <span className="mcb-hint">How long the person who has waited longest has had nothing from us</span>
                </dt>
                <dd className={d.oldestUntouchedHours !== null ? 'mcb-hot' : undefined}>{waitText(d.oldestUntouchedHours)}</dd>
              </div>
            </dl>
          </div>
        </>
      )}
    </article>
  );
}

/**
 * The summary on top of the Missed calls board (owner, 22 and 23 Dec 2026): Today and Yesterday as two cards (stacked on a
 * phone). Every person is in exactly ONE stage, so the bar and the list add up to the big number; "Needs us now" is the
 * short list to act on. One count per person, by the IST day the phone rang. Read-only; it never closes a missed call.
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
        <div className="mcb-days">
          <DayCard id="today" title="Today" d={d.today} officeHours={d.officeHours} />
          <DayCard id="yesterday" title="Yesterday" d={d.yesterday} officeHours={d.officeHours} />
        </div>
      )}
    </section>
  );
}
