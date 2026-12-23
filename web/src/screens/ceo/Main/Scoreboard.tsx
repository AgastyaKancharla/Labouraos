import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';
import { addDaysToKey, formatDayMonthIST, istDateKey, istStartOfDay } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { useNow } from '../../../lib/useNow';
import { scoreboardText as sb } from '../../../i18n/scoreboard';

/** GET /ceo/scoreboard (CEO only). Rupee totals are only ever here; no other role's screen reads this. */
export interface ScoreboardData {
  date: string;
  leads: number;
  newLeads: number;
  closed: number;
  closedDefinition: 'job_seeker_paid_499';
  couldNotClose: number;
  couldNotCloseReasons: { code: string; label: string; count: number }[];
  couldNotCloseNoReason: number;
  businessesOnboarded: number;
  businessesStaffed: number;
  revenueTodayPaise: number;
  /** Added 23 Dec 2026: the range asked for, and the lead breakdowns (counts of people only). Absent from an older server. */
  from?: string;
  to?: string;
  leadsDetail?: LeadBreakdown;
  couldNotCloseDetail?: LeadBreakdown;
}

export type LeadAgeGroup = 'today' | 'yesterday' | 'days_2_7' | 'older';
export type LeadSource = 'chat' | 'missed_call' | 'answered_call';

/** One breakdown of people: every split adds up to `total`. */
export interface LeadBreakdown {
  total: number;
  touched: number;
  notTouched: number;
  needsUsNow: { count: number; oldestWaitingSince: string | null };
  byAge: { group: LeadAgeGroup; total: number; touched: number; notTouched: number }[];
  bySource: { source: LeadSource; count: number }[];
  byType: { jobSeeker: number; business: number; notKnown: number };
  byTrade: { trades: { trade: string; count: number }[]; notKnown: number };
}

function Tile({ label, value, foot, testId }: { label: string; value: string | number; foot: string; testId: string }) {
  return (
    <div className="stage" data-testid={testId}>
      <span className="ceo-stage-label">{label}</span>
      <span className="num-l">{value}</span>
      <span className="ceo-stage-foot">{foot}</span>
    </div>
  );
}

/** The CEO's day at the top of the Command Center: leads, closed, not closed, businesses, revenue. */
export function Scoreboard() {
  const now = useNow(60_000);
  const todayKey = istDateKey(now);
  const [day, setDay] = useState<string | null>(null);
  const date = day ?? todayKey;
  const query = useQuery({ queryKey: ['ceo-scoreboard', date], queryFn: () => api.get<ScoreboardData>('/ceo/scoreboard', { query: { date } }) });
  const d = query.data;
  const yesterdayKey = addDaysToKey(todayKey, -1);

  return (
    <section className="lb-section" aria-labelledby="cc-scoreboard" data-testid="ceo-scoreboard">
      <div className="eyebrow" id="cc-scoreboard">
        {sb('sb.title')} · {date === todayKey ? sb('sb.today') : date === yesterdayKey ? sb('sb.yesterday') : formatDayMonthIST(istStartOfDay(date))}
      </div>
      <div className="ceo-minis" style={{ marginBottom: 8 }}>
        <button type="button" className="btn" aria-label={sb('sb.previous')} onClick={() => setDay(addDaysToKey(date, -1))}>
          ←
        </button>
        <button type="button" className="btn" aria-label={sb('sb.todayLabel')} aria-pressed={date === todayKey} onClick={() => setDay(null)}>
          {sb('sb.today')}
        </button>
        <button type="button" className="btn" aria-label={sb('sb.yesterdayLabel')} aria-pressed={date === yesterdayKey} onClick={() => setDay(yesterdayKey)}>
          {sb('sb.yesterday')}
        </button>
        <button type="button" className="btn" aria-label={sb('sb.next')} disabled={date >= todayKey} onClick={() => setDay(addDaysToKey(date, 1))}>
          →
        </button>
      </div>
      {query.isError && (
        <p role="alert">
          {sb('sb.error')}{' '}
          <button type="button" className="btn" onClick={() => void query.refetch()}>
            {sb('sb.retry')}
          </button>
        </p>
      )}
      {d && (
        <>
          <div className="ceo-minis">
            <Tile testId="sb-leads" label={sb('sb.leads')} value={d.leads} foot={sb('sb.leadsFoot', { new: d.newLeads })} />
            <Tile testId="sb-closed" label={sb('sb.closed')} value={d.closed} foot={sb('sb.closedFoot')} />
            <Tile testId="sb-not-closed" label={sb('sb.couldNotClose')} value={d.couldNotClose} foot={sb('sb.couldNotCloseFoot')} />
            <Tile testId="sb-onboarded" label={sb('sb.onboarded')} value={d.businessesOnboarded} foot={sb('sb.onboardedFoot')} />
            <Tile testId="sb-staffed" label={sb('sb.staffed')} value={d.businessesStaffed} foot={sb('sb.staffedFoot')} />
            <Tile testId="sb-revenue" label={sb('sb.revenue')} value={formatINR(d.revenueTodayPaise)} foot={sb('sb.revenueFoot')} />
          </div>
          {(d.couldNotCloseReasons.length > 0 || d.couldNotCloseNoReason > 0) && (
            <div data-testid="sb-reasons" style={{ marginTop: 8 }}>
              <span className="ceo-stage-label">{sb('sb.whyNot')}: </span>
              {d.couldNotCloseReasons.map((r) => `${r.label} ${r.count}`).join(' · ')}
              {d.couldNotCloseNoReason > 0 && `${d.couldNotCloseReasons.length ? ' · ' : ''}${sb('sb.noReason')} ${d.couldNotCloseNoReason}`}
            </div>
          )}
        </>
      )}
    </section>
  );
}
