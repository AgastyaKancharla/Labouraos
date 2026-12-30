import { Fragment } from 'react';
import { staffDayWords as w } from '../../../../i18n/homeTeam';
import { formatDayMonthIST, formatTimeIST, hhmmTo12h, istStartOfDay } from '../../../../lib/format/date';
import { useNow } from '../../../../lib/useNow';
import { duration, timeRange } from './format';
import { HomeSection, periodDaysLabel, ScrollBox } from './HomeShell';
import { SwitchedOff } from './SwitchedOff';
import { Loaded } from './Loaded';
import { axisFor, LEGEND, STATUS_COLOURS, StaffTimeline, TimeScale, type Segment } from './StaffTimeline';
import type { HomeSectionProps } from './types';
import { useHomeQuery } from './useHomeQuery';
import './team.css';

interface Break {
  kind: 'short' | 'lunch';
  n: number;
  startedAt: string;
  endedAt: string | null;
  seconds: number;
  overMinutes: number;
}
type Parts = Record<'late' | 'early' | 'extraBreak' | 'idle' | 'startOfDay' | 'stayedExtra' | 'other', number>;
export interface StaffDayRow {
  staffId: string;
  code: string;
  name: string;
  ymd: string;
  now: string;
  shift: { start: string; end: string };
  loginAt: string | null;
  lateMinutes: number;
  logoutAt: string | null;
  earlyMinutes: number;
  stayedMinutes: number;
  startOfDaySeconds: number;
  productionSeconds: number;
  targetSeconds: number;
  breaks: Break[];
  breakSeconds: number;
  breakAllowanceSeconds: number;
  idle: { startedAt: string; endedAt: string | null }[];
  idleSeconds: number;
  shortSeconds: number;
  shortParts: Parts;
  segments: Segment[];
}
export interface StaffDayAnswer {
  shift: { start: string; end: string; graceMinutes: number; productionSeconds: number; shortBreaks: number; shortBreakMinutes: number; lunchMinutes: number };
  days: string[];
  rows: StaffDayRow[];
  switchedOff?: string[];
  team: { productionSeconds: number; targetSeconds: number; breakSeconds: number; breakAllowanceSeconds: number; overBreak: number; withBreaks: number; late: number; loggedIn: number; lateMinutes: number; shortSeconds: number };
}

/** One day for up to this many people is shown whole: a fixed box hid the last person's day bar below its edge. */
const SHOWN_IN_FULL = 15;

/** "12", "3 h 41". */
const mins = (n: number) => (n < 60 ? String(n) : `${Math.floor(n / 60)} h ${String(n % 60).padStart(2, '0')}`);

/** The parts of the time short, as the design writes them: "late 12 + left early 6 − break time not taken 1 h". */
export function shortWords(parts: Parts, stillIn: boolean): string {
  const items: [number, string, string][] = [
    [parts.late, 'late', 'late'],
    [parts.early, 'left early', 'left early'],
    [parts.extraBreak, 'extra break', 'break time not taken'],
    [parts.idle, 'idle', 'idle'],
    [parts.startOfDay, 'start of day', 'start of day'],
    [-parts.stayedExtra, 'stayed', 'stayed'],
    [parts.other, stillIn ? 'still to go' : 'not counted', 'counted extra'],
  ];
  return items
    .filter(([v]) => v !== 0)
    .map(([v, plus, minus], i) => {
      const sign = v < 0 ? '− ' : i ? '+ ' : '';
      if (v > 0) return `${sign}${plus} ${mins(v)}`;
      return minus === 'stayed' ? `${sign}stayed ${duration(-v * 60)} extra` : `${sign}${minus} ${duration(-v * 60)}`;
    })
    .join(' ');
}

const over = (minutes: number) => (
  <span className={minutes > 0 ? 'h-red' : 'h-grn'}>
    <b>{minutes > 0 ? `+${minutes}` : `−${-minutes}`}</b>
  </span>
);

function Row({ r, many }: { r: StaffDayRow; many: boolean }) {
  const breakOver = Math.round((r.breakSeconds - r.breakAllowanceSeconds) / 60);
  const meter = r.targetSeconds ? Math.min(100, Math.round((r.productionSeconds * 100) / r.targetSeconds)) : 0;
  return (
    <tr className="h-line" data-testid={`staff-${r.code}-${r.ymd}`}>
      <td style={{ whiteSpace: 'nowrap' }}>
        <span className="h-dot" style={{ background: STATUS_COLOURS[r.now] ?? STATUS_COLOURS.available }} />
        <b>{r.name}</b>
        <br />
        <span className="h-sub">
          {w.status[r.now] ?? r.now}
          {many ? ` · ${formatDayMonthIST(istStartOfDay(r.ymd))}` : ''}
        </span>
      </td>
      {!r.loginAt ? (
        <td colSpan={8} className="h-sub" style={{ textAlign: 'left' }}>
          {w.status[r.now] ?? r.now}
        </td>
      ) : (
        <>
          <td>
            <b>{formatTimeIST(r.loginAt)}</b>
            {r.lateMinutes > 0 && (
              <>
                <br />
                <span className="h-sub h-red">{duration(r.lateMinutes * 60)} late</span>
              </>
            )}
          </td>
          <td>{duration(r.startOfDaySeconds) === '0' ? '0 min' : duration(r.startOfDaySeconds)}</td>
          <td>
            <b>{r.logoutAt ? formatTimeIST(r.logoutAt) : '–'}</b>
            {r.earlyMinutes > 0 && (
              <>
                <br />
                <span className="h-sub h-red">{duration(r.earlyMinutes * 60)} early</span>
              </>
            )}
          </td>
          <td>
            <b>{duration(r.productionSeconds)}</b>
            <br />
            <span className="h-sub">
              {r.targetSeconds ? `of ${duration(r.targetSeconds)}` : 'no hours due'}
              {r.shortSeconds > 0 && (
                <>
                  {' · '}
                  <span className="h-red">{duration(r.shortSeconds)} less</span>
                </>
              )}
            </span>
            <div className="h-meter">
              <div style={{ width: `${meter}%`, background: '#16a34a' }} />
            </div>
          </td>
          <td>
            <b>
              {r.breaks.length} break{r.breaks.length === 1 ? '' : 's'}
            </b>
            <div style={{ maxHeight: 120, overflowY: 'auto' }}>
              {r.breaks.map((b) => (
                <div className="h-sub" key={b.startedAt}>
                  {b.kind === 'lunch' ? 'Lunch' : `Short ${b.n}`} · {timeRange(b.startedAt, b.endedAt)} · {duration(b.seconds)} {b.overMinutes !== 0 && over(b.overMinutes)}
                </div>
              ))}
            </div>
          </td>
          <td>
            <b className={breakOver > 0 ? 'h-red' : undefined}>{duration(r.breakSeconds)}</b>
            <br />
            <span className="h-sub">
              of {duration(r.breakAllowanceSeconds)}
              {breakOver > 0 && <> · {over(breakOver)}</>}
            </span>
          </td>
          <td>
            Idle {duration(r.idleSeconds)}
            <div style={{ maxHeight: 120, overflowY: 'auto' }}>
              {r.idle.map((s) => (
                <div className="h-sub" key={s.startedAt}>
                  {timeRange(s.startedAt, s.endedAt)}
                </div>
              ))}
            </div>
          </td>
          <td>
            <b className={r.shortSeconds > 0 ? 'h-red' : 'h-grn'}>{duration(r.shortSeconds)}</b>
            {r.shortSeconds > 0 && (
              <>
                <br />
                <span className="h-sub">{shortWords(r.shortParts, !r.logoutAt)}</span>
              </>
            )}
          </td>
        </>
      )}
    </tr>
  );
}

export function Section3StaffDay({ period }: HomeSectionProps) {
  const query = useHomeQuery<StaffDayAnswer>('staff-day', period, true);
  const now = useNow(60_000);
  const s = query.data?.shift;
  const description = [
    periodDaysLabel(period),
    s && `shift ${hhmmTo12h(s.start)} – ${hhmmTo12h(s.end)} · ${s.graceMinutes} min grace · ${duration(s.productionSeconds)} production · breaks: ${s.shortBreaks} short of ${s.shortBreakMinutes} min + lunch ${s.lunchMinutes} min`,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <HomeSection n={3} title={w.title} description={description}>
      <Loaded query={query}>
        {(data) => {
          const many = data.days.length > 1;
          const axis = axisFor(data.rows, now);
          const t = data.team;
          return (
            <div className="h-card">
              <div className="h-legend">
                {LEGEND.map((k) => (
                  <span key={k}>
                    <span className="h-dot" style={{ background: STATUS_COLOURS[k] }} />
                    {w.status[k]}
                  </span>
                ))}
              </div>
              <div className="h-note">{w.definition}</div>
              {period.from !== period.to && data.days.length === 31 && <span className="h-sub">Showing the latest 31 days of these dates.</span>}
              {data.rows.length === 0 && !data.switchedOff?.length ? (
                <span className="h-sub">{w.none}</span>
              ) : (
                <ScrollBox height={!many && data.rows.length <= SHOWN_IN_FULL ? undefined : 520} label={w.title} testId="staff-scroll">
                  <table className="h-t h-t--staff" style={{ fontSize: 13 }}>
                    <thead>
                      <tr>
                        {[w.cols.person, w.cols.login, w.cols.startOfDay, w.cols.ended, w.cols.production, w.cols.breaks, w.cols.breakTotal, w.cols.idle, w.cols.short(duration(data.shift.productionSeconds))].map((c) => (
                          <th key={c}>{c}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.rows.map((r) => (
                        <Fragment key={`${r.staffId}-${r.ymd}`}>
                          <Row r={r} many={many} />
                          {r.loginAt && (
                            <tr>
                              <td />
                              <td colSpan={8}>
                                <StaffTimeline ymd={r.ymd} loginAt={r.loginAt} logoutAt={r.logoutAt} segments={r.segments} shift={r.shift} axis={axis} now={now} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                      <tr>
                        <td className="h-sub">{w.timeOfDay}</td>
                        <td colSpan={8}>
                          <TimeScale axis={axis} shift={data.shift} />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  <div className="h-team" data-testid="staff-team" style={{ borderTop: '2px solid #0f1d3a', paddingTop: 10, minWidth: 960 }}>
                    <div>
                      <div className="h-sub">{w.teamProduction}</div>
                      <b>{duration(t.productionSeconds)}</b> <span className="h-sub">of {duration(t.targetSeconds)}</span>
                    </div>
                    <div>
                      <div className="h-sub">{w.teamBreaks}</div>
                      <b className={t.overBreak ? 'h-red' : undefined}>{duration(t.breakSeconds)}</b>{' '}
                      <span className="h-sub">
                        of {duration(t.breakAllowanceSeconds)} allowed · {t.overBreak} of {t.loggedIn} went over
                      </span>
                    </div>
                    <div>
                      <div className="h-sub">{w.lateLogins}</div>
                      <b className={t.late ? 'h-red' : undefined}>
                        {t.late} of {t.loggedIn}
                      </b>{' '}
                      <span className="h-sub">total {duration(t.lateMinutes * 60)} late</span>
                    </div>
                    <div>
                      <div className="h-sub">{w.shortOfHours}</div>
                      <b className={t.shortSeconds ? 'h-red' : undefined}>{duration(t.shortSeconds)}</b> <span className="h-sub">across the team</span>
                    </div>
                  </div>
                </ScrollBox>
              )}
              <SwitchedOff names={data.switchedOff} period={period} testId="staff-off" />
            </div>
          );
        }}
      </Loaded>
    </HomeSection>
  );
}
