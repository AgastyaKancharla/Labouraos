import { useState, type ReactNode } from 'react';
import './activity-timeline.css';

export type TimelineTone = 'good' | 'bad' | 'info' | 'gold' | 'plain';

export interface ActivityEvent {
  key: string;
  /** ISO time: the events must arrive newest first. */
  at: string;
  tone: TimelineTone;
  /** One short symbol inside the dot (☎ ✉ ₹ ✓). */
  glyph: string;
  title: ReactNode;
  /** A smaller second line (who, how long, what was said). */
  detail?: ReactNode;
  /** What happened because of this event (messages sent after a missed call): shown under it, on the same line of time. */
  sub?: ReactNode[];
  /** Buttons that belong to the event. */
  actions?: ReactNode;
}

export interface ActivityLabels {
  today: string;
  yesterday: string;
  showEarlier: (n: number) => string;
  empty: string;
}

interface Props {
  events: readonly ActivityEvent[];
  labels: ActivityLabels;
  /** Counts line above the timeline ("2 calls · 3 messages"). */
  summary?: ReactNode;
  /** How many events show before "Show earlier". */
  firstCount?: number;
  /** Local day key (the screen's own IST rule) and the readable times, supplied by the screen. */
  dayKey: (iso: string) => string;
  dayLabel: (iso: string) => string;
  timeLabel: (iso: string) => string;
  todayKey: string;
  yesterdayKey: string;
}

/**
 * One vertical timeline: a day heading, then each event on the line with its time, what happened, and (under it) what the
 * system did because of it. One place to read the story, newest first, so nobody has to cross-check another tab.
 */
export function ActivityTimeline({ events, labels, summary, firstCount = 8, dayKey, dayLabel, timeLabel, todayKey, yesterdayKey }: Props) {
  const [all, setAll] = useState(false);
  if (events.length === 0) return <p className="sub">{labels.empty}</p>;
  const shown = all ? events : events.slice(0, firstCount);
  const hidden = events.length - shown.length;
  let lastDay = '';
  return (
    <div className="lb-atl" data-testid="activity-timeline">
      {summary && <div className="lb-atl-summary">{summary}</div>}
      <ol className="lb-atl-list">
        {shown.map((e) => {
          const day = dayKey(e.at);
          const heading = day !== lastDay ? (day === todayKey ? labels.today : day === yesterdayKey ? labels.yesterday : dayLabel(e.at)) : null;
          lastDay = day;
          return (
            <li key={e.key} className="lb-atl-item">
              {heading && <div className="lb-atl-day">{heading}</div>}
              <div className="lb-atl-row">
                <span className="lb-atl-time">{timeLabel(e.at)}</span>
                <span className={`lb-atl-dot lb-atl-${e.tone}`} aria-hidden="true">{e.glyph}</span>
                <div className="lb-atl-body">
                  <div className="lb-atl-title">{e.title}</div>
                  {e.detail && <div className="lb-atl-detail">{e.detail}</div>}
                  {e.sub && e.sub.length > 0 && (
                    <ul className="lb-atl-sub">
                      {e.sub.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  )}
                  {e.actions}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {hidden > 0 && (
        <button type="button" className="btn bs lb-atl-more" onClick={() => setAll(true)}>
          {labels.showEarlier(hidden)}
        </button>
      )}
    </div>
  );
}
