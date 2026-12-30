import './charts.css';
import { ChartTip, useChartTip, type TipLine } from './ChartTip';

export type StackTone = 'light' | 'royal' | 'green' | 'grey' | 'cyan';

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * Horizontal stacked bars, one row per item. Every row's length is in proportion to the biggest row's total;
 * the parts inside a row are in the order of `parts`. A row with `onClick` is a button.
 *
 * Hovering or tapping a row shows the shared ChartTip: the exact name, the total (named by `totalName`), each part with
 * what it counts, and any `lines` the row adds. With `maxHeight` the rows sit in a box of that height that scrolls inside
 * the chart (see ScrollBars), so a long list never makes the chart taller; `noun` ("trades") is only used for the grey
 * line under a scrolling box.
 */
export function StackedBars(props: {
  rows: readonly { name: string; parts: readonly number[]; right?: string; onClick?: () => void; lines?: readonly TipLine[] }[];
  parts: readonly { name: string; tone: StackTone; meaning?: string }[];
  label: string;
  empty: string;
  /** What the row's total counts, in a word: "People", "People needed". Default "In all". */
  totalName?: string;
  /** Plain words for what the total counts. */
  totalMeaning?: string;
  /** Turns the scroll box on: the rows sit in a box this many pixels tall at most. */
  maxHeight?: number;
  noun?: string;
}) {
  const { rows, parts, label, empty, totalName = 'In all', totalMeaning, maxHeight, noun } = props;
  const tip = useChartTip();
  const max = Math.max(0, ...rows.map((r) => sum(r.parts)));
  if (rows.length === 0 || max === 0) {
    return (
      <div className="chart">
        <p className="chart-empty">{empty}</p>
      </div>
    );
  }

  const describe = (r: { name: string; parts: readonly number[] }) => {
    const bits = parts
      .map((p, i) => ({ p, v: r.parts[i] ?? 0 }))
      .filter((x) => x.v > 0)
      .map((x) => `${x.v} ${x.p.name.toLowerCase()}`);
    return `${r.name}: ${sum(r.parts)} in all${bits.length > 0 ? ` (${bits.join(', ')})` : ''}`;
  };

  const tipFor = (r: (typeof rows)[number]) => ({
    label: r.name,
    lines: [
      { name: totalName, value: String(sum(r.parts)), meaning: totalMeaning },
      ...parts
        .map((p, i) => ({ p, v: r.parts[i] ?? 0 }))
        .filter((x) => x.v > 0 && parts.length > 1)
        .map((x) => ({ name: x.p.name, value: String(x.v), meaning: x.p.meaning })),
      ...(r.lines ?? []),
    ],
    hint: r.onClick ? 'Tap to open the list' : undefined,
  });

  const scrolls = maxHeight !== undefined;
  const list = (
    <div className="sbars" role="img" aria-label={`${label}. ${rows.map(describe).join('; ')}.`}>
      {rows.map((r) => {
        const total = sum(r.parts);
        const bound = tip.bind(r.name, tipFor(r), { pin: !r.onClick, at: 'pointer' });
        const inner = (
          <>
            <span className="sbars-name">{r.name}</span>
            <span className="sbars-track">
              {parts.map((p, i) => {
                const v = r.parts[i] ?? 0;
                if (v <= 0) return null;
                return <span key={p.name} className={`sbars-seg tone-${p.tone}`} style={{ width: `${(v / max) * 100}%` }} />;
              })}
            </span>
            <span className="sbars-right">{r.right ?? String(total)}</span>
          </>
        );
        return r.onClick ? (
          <button
            key={r.name}
            type="button"
            className="sbars-row sbars-btn"
            aria-label={describe(r)}
            {...bound}
            onClick={(e) => {
              bound.onClick(e);
              r.onClick?.();
            }}
          >
            {inner}
          </button>
        ) : (
          <div key={r.name} className="sbars-row" {...bound}>
            {inner}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="chart">
      {scrolls ? (
        <div
          className="sbars-scroll"
          style={{ ['--sbars-max' as string]: `${maxHeight}px` }}
          // tabIndex: a keyboard user has to be able to scroll the box
          tabIndex={0}
          role="group"
          aria-label={`${label}: ${rows.length} rows, scrolls`}
          onScroll={tip.clear}
        >
          {list}
        </div>
      ) : (
        list
      )}
      <ChartTip tip={tip.shown} />
      {scrolls && rows.length > 6 && (
        <p className="sbars-scrollnote">
          {rows.length} {noun ?? 'rows'}, biggest first. Scroll to see the rest.
        </p>
      )}

      <ul className="chart-legend">
        {parts.map((p) => (
          <li key={p.name}>
            <span className={`chart-swatch tone-${p.tone}`} aria-hidden="true" />
            {p.name}
          </li>
        ))}
      </ul>

      {/* The box hides, not the table: a table grows past "1px high" and left a long blank under the page. */}
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              {parts.map((p) => (
                <th scope="col" key={p.name}>
                  {p.name}
                </th>
              ))}
              <th scope="col">Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <th scope="row">{r.name}</th>
                {parts.map((p, i) => (
                  <td key={p.name}>{r.parts[i] ?? 0}</td>
                ))}
                <td>{sum(r.parts)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
