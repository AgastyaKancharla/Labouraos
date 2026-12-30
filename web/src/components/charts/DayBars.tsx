import './charts.css';
import { useState } from 'react';
import { formatDayMonthIST } from '../../lib/format/date';
import { ChartTip, useChartTip } from './ChartTip';

export type DayTone = 'light' | 'royal' | 'cyan' | 'orange';

export interface DaySeries {
  name: string;
  values: readonly number[];
  tone: DayTone;
  /** Plain words for what the number counts, shown in the hover and tap box ("Job seekers saved that day."). */
  meaning?: string;
}

/** A yyyy-mm-dd IST day as "23 Dec". */
function dayLabel(day: string): string {
  return formatDayMonthIST(new Date(`${day}T12:00:00+05:30`));
}

/**
 * A whole-number scale from 0 with at most 3 grid lines: 1..3 for tiny values, otherwise a 1/2/5 step.
 * `top` is the highest grid line (the top of the plot).
 */
export function niceScale(max: number): { top: number; ticks: number[] } {
  const m = Math.max(1, Math.ceil(max));
  if (m <= 3) return { top: m, ticks: Array.from({ length: m }, (_, i) => i + 1) };
  for (let mag = 1; ; mag *= 10) {
    for (const f of [1, 2, 5]) {
      const step = f * mag;
      const n = Math.ceil(m / step);
      if (n <= 3) return { top: n * step, ticks: Array.from({ length: n }, (_, i) => (i + 1) * step) };
    }
  }
}

const W = 360; // drawing width; the svg scales to the card
const PAD_TOP = 14; // room for the value above the tallest bar
const PAD_BOTTOM = 18; // room for the day labels
const PAD_RIGHT = 6;

/**
 * Vertical bars, one column per day. One or two series; the second is drawn narrower, on top of the first.
 * Plain SVG. Each day is a focusable column: hovering, tapping or focusing it shows the shared ChartTip (the day, each
 * number and what it counts) and its line of text under the chart. The numbers are also in a visually hidden table.
 */
export function DayBars(props: {
  days: readonly string[];
  series: readonly { name: string; values: readonly number[]; tone: DayTone; meaning?: string }[];
  format?: (value: number) => string;
  height?: number;
  label: string;
  empty: string;
  /**
   * Own words for the columns, one per entry of `days` (Inyora's page: hours of one day, or days that may not end today).
   * `full` is read in the box and the line under the chart; `short` is printed under the column ('' prints nothing). Without it
   * the columns are days and the last one is today.
   */
  columns?: readonly { full: string; short: string }[];
}) {
  const { days, series, label, empty, columns } = props;
  const format = props.format ?? String;
  const plotH = props.height ?? 150;
  const [picked, setPicked] = useState<number | null>(null);
  const tip = useChartTip();

  const n = days.length;
  const valueAt = (s: DaySeries, i: number) => s.values[i] ?? 0;
  const allZero = n === 0 || series.every((s) => days.every((_, i) => valueAt(s, i) === 0));
  if (allZero) {
    return (
      <div className="chart">
        <p className="chart-empty">{empty}</p>
      </div>
    );
  }

  const max = Math.max(...series.flatMap((s) => days.map((_, i) => valueAt(s, i))));
  const { top, ticks } = niceScale(max);
  const axisLabels = ['0', ...ticks.map((t) => format(t))];
  const left = Math.min(56, 8 + Math.max(...axisLabels.map((l) => l.length)) * 5.4);
  const plotW = W - left - PAD_RIGHT;
  const slot = plotW / n;
  const wide = Math.min(slot * 0.72, 26);
  const narrow = wide * 0.55;
  const totalH = PAD_TOP + plotH + PAD_BOTTOM;
  const yOf = (v: number) => PAD_TOP + plotH - (v / top) * plotH;
  const barH = (v: number) => (v <= 0 ? 0 : Math.max(2, (v / top) * plotH));
  const nameOf = (i: number) => columns?.[i]?.full ?? `${dayLabel(days[i])}${i === n - 1 ? ' (today so far)' : ''}`;
  const showValues = n <= 14;
  const labelStep = n <= 14 ? 2 : 5;

  // A printed value must not overlap its neighbour: when the text is wider than a column, print every other one,
  // counting back from today (the last column).
  const widest = Math.max(...series.flatMap((s) => days.map((_, i) => format(valueAt(s, i)).length)));
  const everyOther = widest * 4.8 > slot;

  const lineFor = (i: number) => {
    const parts = series.map((s) => `${format(valueAt(s, i))} ${s.name.toLowerCase()}`);
    return `${nameOf(i)}: ${parts.join(', ')}`;
  };
  const ariaLabel = `${label}${columns ? '' : `, last ${n} days`}. ${days.map((_, i) => lineFor(i)).join('; ')}.`;

  return (
    <div className="chart">
      <svg
        className="chart-svg"
        viewBox={`0 0 ${W} ${totalH}`}
        role="img"
        aria-label={ariaLabel}
        preserveAspectRatio="xMidYMid meet"
      >
        {ticks.map((t) => (
          <g key={t}>
            <line className="chart-grid" x1={left} x2={W - PAD_RIGHT} y1={yOf(t)} y2={yOf(t)} />
            <text className="chart-axis" x={left - 4} y={yOf(t) + 3} textAnchor="end">
              {format(t)}
            </text>
          </g>
        ))}
        <line className="chart-base" x1={left} x2={W - PAD_RIGHT} y1={yOf(0)} y2={yOf(0)} />
        <text className="chart-axis" x={left - 4} y={yOf(0) + 3} textAnchor="end">
          0
        </text>

        {days.map((day, i) => {
          const x0 = left + i * slot;
          const cx = x0 + slot / 2;
          const isToday = !columns && i === n - 1;
          const printed = columns ? (columns[i]?.short ?? '') : isToday ? 'today' : dayLabel(day);
          const showLabel = columns ? printed !== '' : (n - 1 - i) % labelStep === 0;
          const text = lineFor(i);
          let lastLabelY = Infinity;
          const bound = tip.bind(String(i), {
            label: nameOf(i),
            lines: series.map((s) => ({ name: s.name, value: format(valueAt(s, i)), meaning: s.meaning })),
          });
          return (
            <g
              key={day}
              className={picked === i ? 'cbar on' : 'cbar'}
              tabIndex={0}
              aria-label={text}
              {...bound}
              onClick={(e) => {
                setPicked(i);
                bound.onClick(e);
              }}
              onFocus={(e) => {
                setPicked(i);
                bound.onFocus(e);
              }}
              onMouseEnter={(e) => {
                setPicked(i);
                bound.onMouseEnter(e);
              }}
            >
              <rect className="cbar-hit" x={x0} y={PAD_TOP} width={slot} height={plotH + 2} />
              {series.map((s, si) => {
                const v = valueAt(s, i);
                const w = si === 0 ? wide : narrow;
                const h = barH(v);
                return (
                  <rect
                    key={s.name}
                    className={`cbar-fill tone-${s.tone}`}
                    x={cx - w / 2}
                    y={yOf(0) - h}
                    width={w}
                    height={h}
                    rx={2}
                  />
                );
              })}
              {showValues &&
                (!everyOther || (n - 1 - i) % 2 === 0) &&
                series.map((s, si) => {
                  const v = valueAt(s, i);
                  if (v <= 0) return null;
                  const y = yOf(0) - barH(v) - 3;
                  // The second series' number is left out when it would sit on top of the first one's.
                  if (si > 0 && Math.abs(y - lastLabelY) < 10) return null;
                  lastLabelY = Math.min(lastLabelY, y);
                  return (
                    <text key={s.name} className="chart-val" x={cx} y={y} textAnchor="middle">
                      {format(v)}
                    </text>
                  );
                })}
              {showLabel && (
                <text className={isToday ? 'chart-axis today' : 'chart-axis'} x={cx} y={PAD_TOP + plotH + 13} textAnchor="middle">
                  {printed}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <ChartTip tip={tip.shown} />

      {series.length > 1 && (
        <ul className="chart-legend">
          {series.map((s) => (
            <li key={s.name}>
              <span className={`chart-swatch tone-${s.tone}`} aria-hidden="true" />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <p className="chart-pick" aria-live="polite">
        {picked === null ? 'Tap a bar to see its numbers.' : lineFor(picked)}
      </p>

      {/* The box hides, not the table: a table grows past "1px high" and left a long blank under the page. */}
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">{columns ? 'When' : 'Day'}</th>
              {series.map((s) => (
                <th scope="col" key={s.name}>
                  {s.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((day, i) => (
              <tr key={day}>
                <th scope="row">{nameOf(i)}</th>
                {series.map((s) => (
                  <td key={s.name}>{format(valueAt(s, i))}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
